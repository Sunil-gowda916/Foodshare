const mongoose = require('mongoose');
const createApp = require('./app');
const { startupConfig, connectDatabase } = require('./config');
const { User } = require('./models/user');
const Donation = require('./models/donation');

async function start() {
  const { port, secret, production, uri } = startupConfig();
  const connection = await connectDatabase(uri);
  await Promise.all([User.init(), Donation.init()]);
  const app = await createApp({ connection, secret, production });
  const server = app.listen(port, '127.0.0.1');
  server.once('listening', () => console.log(`FoodShare is listening on http://127.0.0.1:${port}`));
  server.once('error', async (error) => {
    console.error(error.code === 'EADDRINUSE'
      ? `Port ${port} is already in use. Stop the other server or set a new PORT in .env.`
      : `The HTTP server could not start (${error.code}).`);
    process.exitCode = 1;
    await mongoose.disconnect();
  });
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => server.close(async () => {
      await mongoose.disconnect();
    }));
  }
}

start().catch(async (error) => {
  console.error(error.message);
  process.exitCode = 1;
  await mongoose.disconnect();
});
