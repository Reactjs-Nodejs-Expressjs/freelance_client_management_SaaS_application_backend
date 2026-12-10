const path = require('path');
const dotenv = require('dotenv');
const { collection, getDocsFromServer, limit, query } = require('firebase/firestore');
const { firestore, isAdminSdk, adminInitError, projectId } = require('./firebase');
const { enableFallback, isFallbackActive, getLastFirestoreError } = require('../utils/firestoreModel');

dotenv.config({ path: path.join(__dirname, '..', '.env') });
dotenv.config();

let dbReady = false;
let connectionPromise = null;

const connectDB = async () => {
  if (dbReady) return firestore;
  if (connectionPromise) return connectionPromise;

  if (adminInitError) {
    console.warn(`[Firebase Admin SDK] ${adminInitError}`);
  }

  const checkPromise = Promise.race([
    isAdminSdk
      ? firestore.collection('users').limit(1).get()
      : getDocsFromServer(query(collection(firestore, 'users'), limit(1))),
    new Promise((_, reject) => setTimeout(() => reject(new Error('Firestore server check timed out')), 4000)),
  ]);

  connectionPromise = checkPromise
    .then(() => {
      dbReady = true;
      console.log(
        `Cloud Firestore Connected (${isAdminSdk ? 'Firebase Admin SDK' : 'Firebase Client SDK'}): ${projectId || 'unknown'}`
      );
      return firestore;
    })
    .catch((error) => {
      enableFallback(error);
      dbReady = true;
      return firestore;
    });

  return connectionPromise;
};

const isDbReady = () => dbReady;

const getDbStatus = () => {
  const fallbackActive = isFallbackActive();
  const firestoreConnected = dbReady && !fallbackActive;
  const activeDb = fallbackActive
    ? 'local-json-fallback'
    : isAdminSdk
    ? 'cloud-firestore-admin'
    : 'cloud-firestore-client';

  return {
    activeDb,
    firestoreConnected,
    fallbackActive,
    isAdminSdk,
    adminInitError: adminInitError || null,
    firestoreError: getLastFirestoreError() || null,
    projectId: projectId || null,
  };
};

module.exports = connectDB;
module.exports.connectDB = connectDB;
module.exports.isDbReady = isDbReady;
module.exports.getDbStatus = getDbStatus;
module.exports.firestore = firestore;
