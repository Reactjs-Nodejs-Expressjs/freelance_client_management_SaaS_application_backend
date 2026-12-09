const mongoose = require('mongoose');

let connectionPromise = null;

const connectDB = async () => {
  if (mongoose.connection.readyState === 1) {
    return mongoose.connection;
  }
  if (connectionPromise) {
    return connectionPromise;
  }

  const uri = process.env.MONGO_URI || 'mongodb://localhost:27017/strategic-brand-solutions';
  if (!process.env.MONGO_URI && process.env.NODE_ENV === 'production') {
    console.error('WARNING: MONGO_URI is not set in production environment.');
  }

  connectionPromise = mongoose
    .connect(uri, {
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

module.exports = connectDB;
