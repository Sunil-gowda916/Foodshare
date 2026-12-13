const path = require('node:path');
const express = require('express');
const session = require('express-session');
const { MongoStore } = require('connect-mongo');
const helmet = require('helmet');
const { router: auth, COOKIE_NAME } = require('./routes/auth');
const donationRoutes = require('./routes/donations');
const donationSources = require('./models/donation-sources');
const { list } = require('./services/donations');
const { listNgos } = require('./services/ngo-directory');
const { HttpError, loadUser, requireRole, sameSiteWrites, errorHandler } = require('./middleware/http');

async function createApp({ connection, secret, production = false, clock = () => new Date(), log = console.log,
  sessionStore }) {
  const app = express();
  app.disable('x-powered-by');
  if (production) app.set('trust proxy', 'loopback');
  app.set('views', path.join(__dirname, 'views'));
  app.set('view engine', 'ejs');
  app.locals.roles = { donor: 'Food Donor', ngo: 'NGO', admin: 'Admin' };
  app.locals.donationSources = donationSources;

  app.use(helmet(production ? {} : {
    strictTransportSecurity: false,
    contentSecurityPolicy: { directives: { upgradeInsecureRequests: null } }
  }));
  app.use('/assets', express.static(path.join(__dirname, 'public')));
  app.use((req, res, next) => {
    const startedAt = Date.now();
    res.set('Cache-Control', 'no-store');
    res.on('finish', () => {
      log(`${req.method} ${req.route?.path ?? '(unmatched)'} ${res.statusCode} ${Date.now() - startedAt}ms`);
    });
    next();
  });
  app.use('/api', sameSiteWrites, express.json({ limit: '16kb' }));
  let store = sessionStore;
  if (!store) {
    const collectionName = 'sessions';
    // Finish the TTL index before startup can close the shared MongoDB connection.
    await connection.db.collection(collectionName).createIndex({ expires: 1 }, { expireAfterSeconds: 0 });
    store = MongoStore.create({
      client: connection.getClient(), dbName: connection.name, collectionName, autoRemove: 'disabled'
    });
    store.on('error', (error) => console.error('Session store:', error.name));
  }
  app.use(session({
    name: COOKIE_NAME,
    secret,
    store,
    resave: false,
    saveUninitialized: false,
    cookie: { httpOnly: true, sameSite: 'lax', secure: production, maxAge: 8 * 60 * 60 * 1000 }
  }));
  app.use(loadUser);
  app.use('/api/auth', auth);
  app.use('/api/donations', donationRoutes(clock));
  app.get('/api/admin/donations', requireRole('admin'), async (req, res) => {
    res.json({ donations: await list(req.user, undefined, clock()) });
  });
  app.get('/api/admin/ngos', requireRole('admin'), async (req, res) => {
    res.json({ ngos: await listNgos() });
  });
  app.use('/api', (req, res, next) => next(new HttpError(404, 'API route not found.')));
  app.get('/', (req, res) => req.user ? res.redirect('/dashboard') : res.render('auth', { adminPortal: false }));
  app.get('/admin/sign-in', (req, res) => {
    if (req.user?.role === 'admin') return res.redirect('/admin');
    res.render('auth', { adminPortal: true });
  });
  app.get('/admin', (req, res) => {
    if (req.user?.role !== 'admin') return res.redirect('/admin/sign-in');
    res.render('dashboard', { user: req.user });
  });
  app.get('/dashboard', (req, res) => {
    if (!req.user) return res.redirect('/');
    if (req.user.role === 'admin') return res.redirect('/admin');
    res.render('dashboard', { user: req.user });
  });
  app.use((req, res) => res.status(404).type('text').send('Page not found.'));
  app.use(errorHandler);
  return app;
}

module.exports = createApp;
