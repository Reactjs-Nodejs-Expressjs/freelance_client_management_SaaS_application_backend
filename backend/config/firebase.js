const fs = require('fs');
const path = require('path');
const dotenv = require('dotenv');
const admin = require('firebase-admin');
const { initializeApp, getApps, getApp } = require('firebase/app');
const { getFirestore } = require('firebase/firestore');

// Load .env before reading Firebase environment variables
dotenv.config({ path: path.join(__dirname, '..', '.env') });
dotenv.config();

const projectId = process.env.FIREBASE_PROJECT_ID;

const firebaseConfig = {
  apiKey: process.env.FIREBASE_API_KEY,
  authDomain: process.env.FIREBASE_AUTH_DOMAIN,
  projectId,
  storageBucket: process.env.FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.FIREBASE_APP_ID,
  measurementId: process.env.FIREBASE_MEASUREMENT_ID,
};

let isAdminSdk = false;
let adminInitError = null;
let firestore = null;
let app = null;

function loadServiceAccountFromEnv() {
  if (process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
    return JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON);
  }
  const saPath = process.env.FIREBASE_SERVICE_ACCOUNT_PATH || process.env.GOOGLE_APPLICATION_CREDENTIALS;
  if (saPath) {
    const resolved = path.isAbsolute(saPath) ? saPath : path.join(__dirname, '..', saPath);
    if (!fs.existsSync(resolved)) {
      throw new Error(`Service account file not found at: ${resolved}`);
    }
    return JSON.parse(fs.readFileSync(resolved, 'utf8'));
  }
  return null;
}

try {
  const serviceAccount = loadServiceAccountFromEnv();
  if (serviceAccount) {
    if (!admin.apps.length) {
      admin.initializeApp({
        credential: admin.credential.cert(serviceAccount),
        projectId: projectId || serviceAccount.project_id,
      });
    }
    firestore = admin.firestore();
    isAdminSdk = true;
    console.log(`Firebase Admin SDK initialized for project: ${projectId || serviceAccount.project_id}`);
  } else {
    adminInitError =
      'No service account configured (set FIREBASE_SERVICE_ACCOUNT_PATH, GOOGLE_APPLICATION_CREDENTIALS, or FIREBASE_SERVICE_ACCOUNT_JSON in backend/.env).';
  }
} catch (err) {
  adminInitError = `Firebase Admin SDK init failed: ${err.message}`;
}

if (!firestore) {
  app = getApps().length ? getApp() : initializeApp(firebaseConfig);
  firestore = getFirestore(app);
}

module.exports = {
  app,
  admin,
  firestore,
  isAdminSdk,
  adminInitError,
  projectId,
  firebaseConfig,
};
