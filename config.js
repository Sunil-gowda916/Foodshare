const mongoose = require('mongoose');

function databaseUri(variable = 'MONGODB_URI') {
  const uri = process.env[variable];
  if (!uri || !/^mongodb(?:\+srv)?:\/\/[^/]+\/[^/?]+(?:\?|$)/.test(uri)) {
    throw new Error(`Set ${variable} in .env to a MongoDB URI with an explicit database name.`);
  }
  return uri;
}

function startupConfig() {
  const port = Number(process.env.PORT || 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('Set PORT in .env to an integer between 1 and 65535.');
  }
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32 || secret.startsWith('replace-')) {
    throw new Error('Set SESSION_SECRET in .env to a random secret of at least 32 characters. See README.md.');
  }
  return { port, secret, production: process.env.NODE_ENV === 'production', uri: databaseUri() };
}

async function connectDatabase(uri) {
  try {
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
    await mongoose.connection.db.command({ ping: 1 });
  } catch (error) {
    await mongoose.disconnect().catch(() => {});
    throw new Error(`MongoDB is unavailable (${error.name}). Start MongoDB or check the URI, account and network access in .env, then run npm.cmd run db:ping.`);
  }
  return mongoose.connection;
}

module.exports = { databaseUri, startupConfig, connectDatabase };
