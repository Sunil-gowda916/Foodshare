const mongoose = require('mongoose');
const { databaseUri, connectDatabase } = require('../config');

async function main() {
  const connection = await connectDatabase(databaseUri());
  console.log(`MongoDB ping OK for ${connection.name}.`);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
}).finally(() => mongoose.disconnect());
