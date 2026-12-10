const fs = require('fs');
const path = require('path');
const { doc, getDocFromServer, setDoc, deleteDoc, collection, getDocsFromServer, limit, query } = require('firebase/firestore');
const { firestore, isAdminSdk, adminInitError, projectId } = require('./config/firebase');

const APP_COLLECTIONS = [
  'users',
  'projects',
  'payments',
  'messages',
  'notifications',
  'home_cards',
  'notes',
  'schedules',
  'contacts',
  'feedbacks',
  'deleted_clients',
];

function withTimeout(promise, ms = 5000) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error(`Timed out after ${ms}ms`)), ms)),
  ]);
}

async function runTests() {
  console.log('=== Firebase Cloud Firestore Connection Test ===');
  console.log('Project ID:', projectId);

  // 1. Initialize Firebase Admin SDK
  console.log('\n[Test 1] Initialize Firebase Admin SDK:');
  if (isAdminSdk) {
    console.log('  PASS: Firebase Admin SDK initialized.');
  } else {
    console.log('  INFO: Firebase Admin SDK not active ->', adminInitError);
    console.log('  Falling back to Firebase Client SDK for Firestore probe.');
  }

  // 2. Connect to Firestore
  console.log('\n[Test 2] Connect to Firestore:');
  try {
    if (isAdminSdk) {
      await withTimeout(firestore.collection('_connection_test').limit(1).get());
    } else {
      await withTimeout(getDocsFromServer(query(collection(firestore, '_connection_test'), limit(1))));
    }
    console.log('  PASS: Connected to Cloud Firestore.');
  } catch (err) {
    console.error('  FAIL: Could not connect to Cloud Firestore ->', err.code || '', err.message);
    process.exit(1);
  }

  // 3. Read a test document
  console.log('\n[Test 3] Read test document (_connection_test/probe):');
  const testDocId = 'probe';
  if (isAdminSdk) {
    const snap = await withTimeout(firestore.collection('_connection_test').doc(testDocId).get());
    console.log('  PASS: Read succeeded. Exists:', snap.exists);
  } else {
    const snap = await withTimeout(getDocFromServer(doc(firestore, '_connection_test', testDocId)));
    console.log('  PASS: Read succeeded. Exists:', snap.exists());
  }

  // 4. Write a test document
  console.log('\n[Test 4] Write test document (_connection_test/probe):');
  const payload = { ok: true, testedAt: new Date().toISOString(), source: 'test_firestore.js' };
  if (isAdminSdk) {
    await withTimeout(firestore.collection('_connection_test').doc(testDocId).set(payload));
  } else {
    await withTimeout(setDoc(doc(firestore, '_connection_test', testDocId), payload));
  }
  console.log('  PASS: Write succeeded.');

  // 5. Read the written document
  console.log('\n[Test 5] Read written test document:');
  if (isAdminSdk) {
    const snap = await withTimeout(firestore.collection('_connection_test').doc(testDocId).get());
    console.log('  PASS: Data:', snap.data());
  } else {
    const snap = await withTimeout(getDocFromServer(doc(firestore, '_connection_test', testDocId)));
    console.log('  PASS: Data:', snap.data());
  }

  // 6. Delete only the temporary test document
  console.log('\n[Test 6] Delete temporary test document (_connection_test/probe):');
  if (isAdminSdk) {
    await withTimeout(firestore.collection('_connection_test').doc(testDocId).delete());
  } else {
    await withTimeout(deleteDoc(doc(firestore, '_connection_test', testDocId)));
  }
  console.log('  PASS: Deleted temporary test document.');

  // 7. Verify existing application collections & compare with local JSON
  console.log('\n[Test 7] Verify application collections vs local fallback:');
  const fallbackPath = path.join(__dirname, 'data', 'firestore-fallback.json');
  const localDb = fs.existsSync(fallbackPath) ? JSON.parse(fs.readFileSync(fallbackPath, 'utf8')) : {};

  for (const colName of APP_COLLECTIONS) {
    let remoteCount = 0;
    if (isAdminSdk) {
      const snap = await withTimeout(firestore.collection(colName).get());
      remoteCount = snap.size;
    } else {
      const snap = await withTimeout(getDocsFromServer(collection(firestore, colName)));
      remoteCount = snap.size;
    }
    const localCount = Object.keys(localDb[colName] || {}).length;
    console.log(`  - ${colName}: Firestore=${remoteCount}, LocalFallback=${localCount}`);
  }

  console.log('\n=== All 7 Firestore tests passed! ===');
  process.exit(0);
}

runTests().catch((err) => {
  console.error('Unexpected test error:', err);
  process.exit(1);
});
