const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  deleteDoc,
  query,
  where,
} = require('firebase/firestore');
const { firestore, isAdminSdk } = require('../config/firebase');

const modelRegistry = new Map();
const FALLBACK_FILE = path.join(__dirname, '..', 'data', 'firestore-fallback.json');
let useLocalFallback = false;
let fallbackWarned = false;
let lastFirestoreError = null;

function withTimeout(promise, ms = 4000) {
  return Promise.race([
    promise,
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error('Firestore request timed out (unavailable/permission-denied)')), ms)
    ),
  ]);
}

function isFirestoreBlockedError(err) {
  if (!err) return false;
  const code = String(err.code || '').toLowerCase();
  const msg = String(err.message || '');
  return (
    code === 'permission-denied' ||
    code === 'unavailable' ||
    /permission_denied|permission denied|client is offline|timed out/i.test(msg)
  );
}

function enableFallback(err) {
  useLocalFallback = true;
  lastFirestoreError = err?.message || String(err || 'permission-denied');
  if (!fallbackWarned) {
    fallbackWarned = true;
    console.warn(
      `[Firestore Fallback] Cloud Firestore unavailable (${lastFirestoreError}). Using local JSON store at backend/data/firestore-fallback.json until Firestore is enabled in Firebase Console.`
    );
  }
}

function isFallbackActive() {
  return useLocalFallback;
}

function getLastFirestoreError() {
  return lastFirestoreError;
}

function readFallbackDb() {
  try {
    if (!fs.existsSync(FALLBACK_FILE)) return {};
    const raw = fs.readFileSync(FALLBACK_FILE, 'utf8');
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function writeFallbackDb(data) {
  const dir = path.dirname(FALLBACK_FILE);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(FALLBACK_FILE, JSON.stringify(data, null, 2), 'utf8');
}

function generateId() {
  return crypto.randomBytes(12).toString('hex');
}

function isPlainObject(val) {
  return val !== null && typeof val === 'object' && !Array.isArray(val) && !(val instanceof Date);
}

/**
 * Recursively converts Firestore Timestamps and ISO date strings (for createdAt/Date fields) to JS Date objects.
 */
function deserializeValue(val, keyName = '') {
  if (val === null || val === undefined) return val;
  if (typeof val === 'object' && typeof val.toDate === 'function') {
    return val.toDate();
  }
  if (
    typeof val === 'string' &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(val) &&
    /(At|Date|date)$/.test(keyName)
  ) {
    return new Date(val);
  }
  if (Array.isArray(val)) {
    return val.map((item) => deserializeValue(item));
  }
  if (isPlainObject(val)) {
    const out = {};
    for (const [k, v] of Object.entries(val)) {
      out[k] = deserializeValue(v, k);
    }
    return out;
  }
  return val;
}

/**
 * Recursively strips undefined values and non-serializable helpers for Firestore writes.
 */
function serializeForFirestore(val) {
  if (val === undefined) return null;
  if (val === null) return null;
  if (val instanceof Date) return val;
  if (Array.isArray(val)) {
    return val.map((item) => serializeForFirestore(item));
  }
  if (isPlainObject(val)) {
    const out = {};
    for (const [k, v] of Object.entries(val)) {
      if (v === undefined || typeof v === 'function') continue;
      if (k === '__v' || k === 'id') continue;
      out[k] = serializeForFirestore(v);
    }
    return out;
  }
  return val;
}

/**
 * Wraps a subdocument array with Mongoose-like .id(subId) and .pull(subId) helpers.
 */
function wrapSubdocArray(arr) {
  if (!Array.isArray(arr)) return arr;
  Object.defineProperty(arr, 'id', {
    value(subId) {
      if (!subId) return null;
      const target = String(subId);
      return this.find((item) => item && (String(item._id) === target || String(item.id) === target)) || null;
    },
    enumerable: false,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(arr, 'pull', {
    value(subId) {
      const target = String(subId && subId._id ? subId._id : subId);
      const idx = this.findIndex((item) => item && (String(item._id) === target || String(item.id) === target));
      if (idx !== -1) this.splice(idx, 1);
      return this;
    },
    enumerable: false,
    configurable: true,
    writable: true,
  });
  return arr;
}

function normalizeComparable(val) {
  if (val instanceof Date) return val.getTime();
  if (val && typeof val === 'object' && val._id) return String(val._id);
  return val;
}

function getNestedValue(obj, pathStr) {
  const parts = pathStr.split('.');
  let cur = obj;
  for (const part of parts) {
    if (cur === null || cur === undefined) return undefined;
    cur = cur[part];
  }
  return cur;
}

function matchesCondition(docValue, cond) {
  if (cond === null || cond === undefined) {
    return docValue === null || docValue === undefined;
  }

  if (cond instanceof RegExp) {
    return typeof docValue === 'string' && cond.test(docValue);
  }

  if (isPlainObject(cond)) {
    const ops = Object.keys(cond);
    const hasMongoOp = ops.some((k) => k.startsWith('$'));
    if (hasMongoOp) {
      for (const [op, opVal] of Object.entries(cond)) {
        if (op === '$ne') {
          if (normalizeComparable(docValue) === normalizeComparable(opVal)) return false;
        } else if (op === '$in') {
          const list = Array.isArray(opVal) ? opVal.map(normalizeComparable) : [];
          if (Array.isArray(docValue)) {
            const docVals = docValue.map(normalizeComparable);
            if (!docVals.some((v) => list.includes(v))) return false;
          } else if (!list.includes(normalizeComparable(docValue))) {
            return false;
          }
        } else if (op === '$nin') {
          const list = Array.isArray(opVal) ? opVal.map(normalizeComparable) : [];
          if (list.includes(normalizeComparable(docValue))) return false;
        } else if (op === '$exists') {
          const exists = docValue !== undefined && docValue !== null;
          if (Boolean(opVal) !== exists) return false;
        } else if (op === '$regex') {
          const flags = cond.$options || '';
          const regex = opVal instanceof RegExp ? opVal : new RegExp(opVal, flags);
          if (typeof docValue !== 'string' || !regex.test(docValue)) return false;
        } else if (op === '$options') {
          // Handled with $regex
        } else if (op === '$gt') {
          if (!(normalizeComparable(docValue) > normalizeComparable(opVal))) return false;
        } else if (op === '$gte') {
          if (!(normalizeComparable(docValue) >= normalizeComparable(opVal))) return false;
        } else if (op === '$lt') {
          if (!(normalizeComparable(docValue) < normalizeComparable(opVal))) return false;
        } else if (op === '$lte') {
          if (!(normalizeComparable(docValue) <= normalizeComparable(opVal))) return false;
        }
      }
      return true;
    }
  }

  if (Array.isArray(docValue)) {
    const target = normalizeComparable(cond);
    return docValue.some((item) => normalizeComparable(item) === target);
  }

  return normalizeComparable(docValue) === normalizeComparable(cond);
}

function matchesFilter(docObj, filter) {
  if (!filter || Object.keys(filter).length === 0) return true;

  for (const [key, val] of Object.entries(filter)) {
    if (key === '$or') {
      if (!Array.isArray(val) || !val.some((sub) => matchesFilter(docObj, sub))) {
        return false;
      }
    } else if (key === '$and') {
      if (!Array.isArray(val) || !val.every((sub) => matchesFilter(docObj, sub))) {
        return false;
      }
    } else {
      const docVal = getNestedValue(docObj, key);
      if (!matchesCondition(docVal, val)) return false;
    }
  }
  return true;
}

function applySelectToObj(obj, selectStr) {
  if (!selectStr || !obj || typeof obj !== 'object') return obj;
  const tokens = selectStr.trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return obj;

  const isExclusion = tokens.every((t) => t.startsWith('-'));
  if (isExclusion) {
    const excluded = new Set(tokens.map((t) => t.slice(1)));
    const copy = Array.isArray(obj) ? [...obj] : { ...obj };
    for (const key of excluded) {
      delete copy[key];
    }
    return copy;
  }

  const included = new Set(tokens.filter((t) => !t.startsWith('-')));
  included.add('_id');
  included.add('id');
  const copy = {};
  for (const key of included) {
    if (obj[key] !== undefined) {
      copy[key] = obj[key];
    }
  }
  return copy;
}

class FirestoreQuery {
  constructor(executor) {
    this._executor = executor;
    this._populates = [];
    this._sort = null;
    this._select = null;
    this._skip = 0;
    this._limit = null;
    this._lean = false;
  }

  populate(pathOrObj, select) {
    if (typeof pathOrObj === 'string') {
      this._populates.push({ path: pathOrObj, select: select || null, model: null });
    } else if (pathOrObj && typeof pathOrObj === 'object') {
      this._populates.push({
        path: pathOrObj.path,
        select: pathOrObj.select || null,
        model: pathOrObj.model || null,
      });
    }
    return this;
  }

  sort(sortObj) {
    this._sort = sortObj;
    return this;
  }

  select(selectStr) {
    this._select = selectStr;
    return this;
  }

  skip(n) {
    this._skip = Number(n) || 0;
    return this;
  }

  limit(n) {
    this._limit = Number(n);
    return this;
  }

  lean() {
    this._lean = true;
    return this;
  }

  async exec() {
    return this._executor({
      populates: this._populates,
      sort: this._sort,
      select: this._select,
      skip: this._skip,
      limit: this._limit,
      lean: this._lean,
    });
  }

  then(resolve, reject) {
    return this.exec().then(resolve, reject);
  }

  catch(reject) {
    return this.exec().catch(reject);
  }
}

function createFirestoreModel(name, collectionName, schemaConfig = {}) {
  const {
    defaults = {},
    lowercase = [],
    trim = [],
    subdocArrays = [],
    refs = {},
    preSave = null,
    methods = {},
  } = schemaConfig;

  async function storageGetById(id) {
    if (useLocalFallback) {
      const db = readFallbackDb();
      const raw = (db[collectionName] || {})[String(id)];
      return raw ? { id: String(id), data: raw } : null;
    }
    try {
      if (isAdminSdk) {
        const snap = await withTimeout(firestore.collection(collectionName).doc(String(id)).get());
        return snap.exists ? { id: snap.id, data: snap.data() } : null;
      }
      const snap = await withTimeout(getDoc(doc(firestore, collectionName, String(id))));
      return snap.exists() ? { id: snap.id, data: snap.data() } : null;
    } catch (err) {
      if (isFirestoreBlockedError(err)) {
        enableFallback(err);
        return storageGetById(id);
      }
      throw err;
    }
  }

  async function storageGetAll(filter = {}) {
    if (useLocalFallback) {
      const db = readFallbackDb();
      const col = db[collectionName] || {};
      return Object.entries(col).map(([id, data]) => ({ id, data }));
    }
    try {
      const simpleEntry = Object.entries(filter || {}).find(
        ([k, v]) =>
          !k.startsWith('$') &&
          !k.includes('.') &&
          k !== '_id' &&
          (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean')
      );
      if (isAdminSdk) {
        let q = firestore.collection(collectionName);
        if (simpleEntry) q = q.where(simpleEntry[0], '==', simpleEntry[1]);
        const snap = await withTimeout(q.get());
        const list = [];
        snap.forEach((docSnap) => {
          list.push({ id: docSnap.id, data: docSnap.data() });
        });
        return list;
      }
      const colRef = collection(firestore, collectionName);
      let q = colRef;
      if (simpleEntry) {
        q = query(colRef, where(simpleEntry[0], '==', simpleEntry[1]));
      }
      const snap = await withTimeout(getDocs(q));
      const list = [];
      snap.forEach((docSnap) => {
        list.push({ id: docSnap.id, data: docSnap.data() });
      });
      return list;
    } catch (err) {
      if (isFirestoreBlockedError(err)) {
        enableFallback(err);
        return storageGetAll(filter);
      }
      throw err;
    }
  }

  async function storageSet(id, payload) {
    if (useLocalFallback) {
      const db = readFallbackDb();
      if (!db[collectionName]) db[collectionName] = {};
      db[collectionName][String(id)] = JSON.parse(JSON.stringify(payload));
      writeFallbackDb(db);
      return;
    }
    try {
      if (isAdminSdk) {
        await withTimeout(firestore.collection(collectionName).doc(String(id)).set(payload));
        return;
      }
      await withTimeout(setDoc(doc(firestore, collectionName, String(id)), payload));
    } catch (err) {
      if (isFirestoreBlockedError(err)) {
        enableFallback(err);
        return storageSet(id, payload);
      }
      throw err;
    }
  }

  async function storageDelete(id) {
    if (useLocalFallback) {
      const db = readFallbackDb();
      if (db[collectionName]) {
        delete db[collectionName][String(id)];
        writeFallbackDb(db);
      }
      return;
    }
    try {
      if (isAdminSdk) {
        await withTimeout(firestore.collection(collectionName).doc(String(id)).delete());
        return;
      }
      await withTimeout(deleteDoc(doc(firestore, collectionName, String(id))));
    } catch (err) {
      if (isFirestoreBlockedError(err)) {
        enableFallback(err);
        return storageDelete(id);
      }
      throw err;
    }
  }

  function applyDefaultsAndTransforms(rawData, isNew = false) {
    const data = { ...rawData };

    if (isNew) {
      for (const [k, defVal] of Object.entries(defaults)) {
        if (data[k] === undefined) {
          data[k] = typeof defVal === 'function' ? defVal() : structuredClone(defVal);
        }
      }
      if (!data.createdAt && defaults.createdAt === undefined) {
        data.createdAt = new Date();
      }
    }

    for (const field of trim) {
      if (typeof data[field] === 'string') {
        data[field] = data[field].trim();
      }
    }
    for (const field of lowercase) {
      if (typeof data[field] === 'string') {
        data[field] = data[field].toLowerCase();
      }
    }

    for (const arrField of subdocArrays) {
      if (Array.isArray(data[arrField])) {
        data[arrField] = data[arrField].map((item) => {
          if (!item || typeof item !== 'object') return item;
          const sub = { ...item };
          if (!sub._id) sub._id = generateId();
          sub.id = String(sub._id);
          if (arrField === 'updates' || arrField === 'messages') {
            if (!sub.createdAt) sub.createdAt = new Date();
          }
          return sub;
        });
        wrapSubdocArray(data[arrField]);
      }
    }

    return data;
  }

  function hydrateDoc(id, rawData, isNew = false) {
    const deserialized = deserializeValue(rawData);
    const data = applyDefaultsAndTransforms(deserialized, isNew);
    data._id = String(id);
    data.id = String(id);

    const originalSnapshot = { ...data };
    const docInstance = Object.assign(data, {});

    for (const [mName, mFn] of Object.entries(methods)) {
      Object.defineProperty(docInstance, mName, {
        value: mFn.bind(docInstance),
        enumerable: false,
        configurable: true,
        writable: true,
      });
    }

    Object.defineProperty(docInstance, 'isModified', {
      value(field) {
        return docInstance[field] !== originalSnapshot[field];
      },
      enumerable: false,
      configurable: true,
    });

    Object.defineProperty(docInstance, 'toObject', {
      value() {
        const plain = {};
        for (const [k, v] of Object.entries(docInstance)) {
          plain[k] = v;
        }
        return plain;
      },
      enumerable: false,
      configurable: true,
    });

    Object.defineProperty(docInstance, 'toJSON', {
      value() {
        return docInstance.toObject();
      },
      enumerable: false,
      configurable: true,
    });

    Object.defineProperty(docInstance, 'save', {
      async value() {
        const prepared = applyDefaultsAndTransforms(docInstance, false);
        Object.assign(docInstance, prepared);

        if (preSave) {
          await preSave.call(docInstance);
        }

        const payload = serializeForFirestore(docInstance);
        delete payload._id;
        await storageSet(docInstance._id, payload);
        Object.assign(originalSnapshot, { ...docInstance });
        return docInstance;
      },
      enumerable: false,
      configurable: true,
    });

    Object.defineProperty(docInstance, 'deleteOne', {
      async value() {
        await storageDelete(docInstance._id);
        return { deletedCount: 1 };
      },
      enumerable: false,
      configurable: true,
    });

    return docInstance;
  }

  async function resolvePopulates(docs, populates) {
    if (!populates || populates.length === 0 || docs.length === 0) return;

    for (const pop of populates) {
      const { path: popPath, select, model } = pop;
      const targetModel = model || (refs[popPath] ? modelRegistry.get(refs[popPath]) : null);
      if (!targetModel) continue;

      if (popPath.includes('.')) {
        const [arrField, subField] = popPath.split('.');
        const ids = new Set();
        for (const d of docs) {
          const arr = d[arrField];
          if (Array.isArray(arr)) {
            for (const item of arr) {
              if (item && item[subField] && typeof item[subField] !== 'object') {
                ids.add(String(item[subField]));
              }
            }
          }
        }
        if (ids.size === 0) continue;
        const refDocs = await targetModel._fetchByIds(Array.from(ids));
        const refMap = new Map(refDocs.map((r) => [String(r._id), r]));
        for (const d of docs) {
          const arr = d[arrField];
          if (Array.isArray(arr)) {
            for (const item of arr) {
              if (item && item[subField] && typeof item[subField] !== 'object') {
                const found = refMap.get(String(item[subField]));
                if (found) {
                  item[subField] = select ? applySelectToObj(found.toObject(), select) : found;
                }
              }
            }
          }
        }
      } else {
        const ids = new Set();
        for (const d of docs) {
          const val = d[popPath];
          if (Array.isArray(val)) {
            val.forEach((v) => {
              if (v && typeof v !== 'object') ids.add(String(v));
            });
          } else if (val && typeof val !== 'object') {
            ids.add(String(val));
          }
        }
        if (ids.size === 0) continue;
        const refDocs = await targetModel._fetchByIds(Array.from(ids));
        const refMap = new Map(refDocs.map((r) => [String(r._id), r]));

        for (const d of docs) {
          const val = d[popPath];
          if (Array.isArray(val)) {
            d[popPath] = val.map((v) => {
              if (!v || typeof v === 'object') return v;
              const found = refMap.get(String(v));
              if (!found) return v;
              return select ? applySelectToObj(found.toObject(), select) : found;
            });
          } else if (val && typeof val !== 'object') {
            const found = refMap.get(String(val));
            if (found) {
              d[popPath] = select ? applySelectToObj(found.toObject(), select) : found;
            }
          }
        }
      }
    }
  }

  function applySort(docs, sortSpec) {
    if (!sortSpec) return docs;
    let entries = [];
    if (typeof sortSpec === 'string') {
      entries = sortSpec
        .trim()
        .split(/\s+/)
        .filter(Boolean)
        .map((t) => (t.startsWith('-') ? [t.slice(1), -1] : [t, 1]));
    } else {
      entries = Object.entries(sortSpec);
    }
    if (entries.length === 0) return docs;

    return [...docs].sort((a, b) => {
      for (const [field, dir] of entries) {
        const av = normalizeComparable(getNestedValue(a, field));
        const bv = normalizeComparable(getNestedValue(b, field));
        if (av === bv) continue;
        if (av === undefined || av === null) return 1;
        if (bv === undefined || bv === null) return -1;
        const cmp = av < bv ? -1 : 1;
        return dir === -1 || dir === 'desc' ? -cmp : cmp;
      }
      return 0;
    });
  }

  async function fetchFiltered(filter = {}) {
    if (filter && filter._id && typeof filter._id === 'string' && Object.keys(filter).length === 1) {
      const found = await storageGetById(filter._id);
      return found ? [hydrateDoc(found.id, found.data)] : [];
    }

    const entries = await storageGetAll(filter);
    const allDocs = entries.map((e) => hydrateDoc(e.id, e.data));
    return allDocs.filter((d) => matchesFilter(d, filter));
  }

  function applyUpdatePayload(targetObj, update) {
    const next = { ...targetObj };
    const hasOps = Object.keys(update).some((k) => k.startsWith('$'));

    if (!hasOps) {
      Object.assign(next, update);
      return next;
    }

    if (update.$set) {
      Object.assign(next, update.$set);
    }
    if (update.$unset) {
      for (const k of Object.keys(update.$unset)) {
        delete next[k];
      }
    }
    if (update.$inc) {
      for (const [k, v] of Object.entries(update.$inc)) {
        next[k] = (Number(next[k]) || 0) + Number(v);
      }
    }
    if (update.$push) {
      for (const [k, v] of Object.entries(update.$push)) {
        const arr = Array.isArray(next[k]) ? [...next[k]] : [];
        if (v && typeof v === 'object' && Array.isArray(v.$each)) {
          arr.push(...v.$each);
        } else {
          arr.push(v);
        }
        next[k] = arr;
      }
    }
    if (update.$pull) {
      for (const [k, v] of Object.entries(update.$pull)) {
        if (Array.isArray(next[k])) {
          const target = normalizeComparable(v);
          next[k] = next[k].filter((item) => normalizeComparable(item) !== target);
        }
      }
    }
    return next;
  }

  const Model = {
    modelName: name,
    collectionName,

    async _fetchByIds(ids) {
      const uniqueIds = [...new Set(ids.filter(Boolean).map(String))];
      const results = await Promise.all(
        uniqueIds.map(async (id) => {
          const found = await storageGetById(id);
          return found ? hydrateDoc(found.id, found.data) : null;
        })
      );
      return results.filter(Boolean);
    },

    find(filter = {}) {
      return new FirestoreQuery(async (opts) => {
        let docs = await fetchFiltered(filter);
        docs = applySort(docs, opts.sort);
        if (opts.skip > 0) docs = docs.slice(opts.skip);
        if (opts.limit !== null && opts.limit !== undefined) docs = docs.slice(0, opts.limit);
        await resolvePopulates(docs, opts.populates);
        if (opts.select) {
          docs = docs.map((d) => applySelectToObj(d.toObject(), opts.select));
        }
        return docs;
      });
    },

    findOne(filter = {}) {
      return new FirestoreQuery(async (opts) => {
        let docs = await fetchFiltered(filter);
        docs = applySort(docs, opts.sort);
        const docItem = docs[0] || null;
        if (!docItem) return null;
        await resolvePopulates([docItem], opts.populates);
        if (opts.select) {
          return applySelectToObj(docItem.toObject(), opts.select);
        }
        return docItem;
      });
    },

    findById(id) {
      return new FirestoreQuery(async (opts) => {
        if (!id) return null;
        const found = await storageGetById(id);
        if (!found) return null;
        const docItem = hydrateDoc(found.id, found.data);
        await resolvePopulates([docItem], opts.populates);
        if (opts.select) {
          return applySelectToObj(docItem.toObject(), opts.select);
        }
        return docItem;
      });
    },

    async create(data) {
      if (Array.isArray(data)) {
        return Promise.all(data.map((item) => Model.create(item)));
      }
      const id = data._id ? String(data._id) : generateId();
      const docInstance = hydrateDoc(id, data, true);

      if (preSave) {
        const origIsModified = docInstance.isModified;
        Object.defineProperty(docInstance, 'isModified', {
          value: () => true,
          enumerable: false,
          configurable: true,
        });
        await preSave.call(docInstance);
        Object.defineProperty(docInstance, 'isModified', {
          value: origIsModified,
          enumerable: false,
          configurable: true,
        });
      }

      const payload = serializeForFirestore(docInstance);
      delete payload._id;
      await storageSet(id, payload);
      return docInstance;
    },

    async insertMany(docs) {
      if (!Array.isArray(docs)) return [];
      return Promise.all(docs.map((item) => Model.create(item)));
    },

    findByIdAndUpdate(id, update, options = {}) {
      return new FirestoreQuery(async (opts) => {
        if (!id) return null;
        const found = await storageGetById(id);
        if (!found) return null;

        const existing = hydrateDoc(found.id, found.data);
        const merged = applyUpdatePayload(existing.toObject(), update);
        const updatedDoc = hydrateDoc(found.id, merged, false);

        if (preSave && (update.password || (update.$set && update.$set.password))) {
          await preSave.call(updatedDoc);
        }

        const payload = serializeForFirestore(updatedDoc);
        delete payload._id;
        await storageSet(found.id, payload);

        const result = options.new ? updatedDoc : existing;
        await resolvePopulates([result], opts.populates);
        if (opts.select) {
          return applySelectToObj(result.toObject(), opts.select);
        }
        return result;
      });
    },

    async findByIdAndDelete(id) {
      if (!id) return null;
      const found = await storageGetById(id);
      if (!found) return null;
      const existing = hydrateDoc(found.id, found.data);
      await storageDelete(found.id);
      return existing;
    },

    async updateMany(filter = {}, update = {}) {
      const docs = await fetchFiltered(filter);
      await Promise.all(
        docs.map(async (d) => {
          const merged = applyUpdatePayload(d.toObject(), update);
          const updatedDoc = hydrateDoc(d._id, merged, false);
          const payload = serializeForFirestore(updatedDoc);
          delete payload._id;
          await storageSet(d._id, payload);
        })
      );
      return { matchedCount: docs.length, modifiedCount: docs.length };
    },

    async deleteMany(filter = {}) {
      const docs = await fetchFiltered(filter);
      await Promise.all(docs.map((d) => storageDelete(d._id)));
      return { deletedCount: docs.length };
    },

    async countDocuments(filter = {}) {
      const docs = await fetchFiltered(filter);
      return docs.length;
    },
  };

  modelRegistry.set(name, Model);
  return Model;
}

module.exports = {
  createFirestoreModel,
  modelRegistry,
  generateId,
  enableFallback,
  isFallbackActive,
  getLastFirestoreError,
};
