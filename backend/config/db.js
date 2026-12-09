const mongoose = require('mongoose');

const DB_NAMES = {
  main: process.env.DB_MAIN || 'strategic-brand-solutions',
  users: process.env.DB_USERS || 'strategic-users',
  analytics: process.env.DB_ANALYTICS || 'strategic-analytics',
  logs: process.env.DB_LOGS || 'strategic-logs',
};

let connectionPromise = null;

const getMongoUri = () => {
  return (
    process.env.MONGODB_URI ||
    process.env.MONGO_URI ||
    `mongodb://localhost:27017/${DB_NAMES.main}`
  );
};

const connectDB = async () => {
  if (mongoose.connection.readyState === 1) {
    return mongoose.connection;
  }
  if (connectionPromise) {
    return connectionPromise;
  }

  const uri = getMongoUri();
  if (!process.env.MONGODB_URI && !process.env.MONGO_URI && process.env.NODE_ENV === 'production') {
    console.error('WARNING: MONGODB_URI / MONGO_URI is not set in production environment.');
  }

  connectionPromise = mongoose
    .connect(uri, {
      dbName: DB_NAMES.main,
      serverSelectionTimeoutMS: 10000,
    })
    .then((conn) => {
      console.log(`MongoDB Connected: ${conn.connection.host}`);
      return conn.connection;
    })
    .catch((error) => {
      console.error(`Database connection error: ${error.message}`);
      connectionPromise = null;
      return null;
    });

  return connectionPromise;
};

const getDb = (dbName) => mongoose.connection.useDb(dbName, { useCache: true });
const getMainDb = () => getDb(DB_NAMES.main);
const getUsersDb = () => getDb(DB_NAMES.users);
const getAnalyticsDb = () => getDb(DB_NAMES.analytics);
const getLogsDb = () => getDb(DB_NAMES.logs);

module.exports = connectDB;
module.exports.connectDB = connectDB;
module.exports.DB_NAMES = DB_NAMES;
module.exports.getMongoUri = getMongoUri;
module.exports.getDb = getDb;
module.exports.getMainDb = getMainDb;
module.exports.getUsersDb = getUsersDb;
module.exports.getAnalyticsDb = getAnalyticsDb;
module.exports.getLogsDb = getLogsDb;
