const { Router } = require('express');
const { promisify } = require('node:util');
const bcrypt = require('bcryptjs');
const { matchedData } = require('express-validator');
const { User, publicUser } = require('../models/user');
const { HttpError, validated, requireRole } = require('../middleware/http');
const validation = require('../middleware/validation');

const COOKIE_NAME = 'food.sid';
const router = Router();

router.post('/register', validation.register, validated, async (req, res) => {
  const { name, email, password, role } = matchedData(req);
  const passwordHash = await bcrypt.hash(password, 10);
  const user = await User.create({ name, email, passwordHash, role });
  res.status(201).json({ user: publicUser(user) });
});

function login(requiredRole) {
  return async (req, res) => {
    const { email, password, role } = matchedData(req);
    const user = await User.findOne({ email }).select('+passwordHash');
    if (!user || !await bcrypt.compare(password, user.passwordHash)) {
      throw new HttpError(401, 'Email or password is incorrect.');
    }
    if (requiredRole && user.role !== requiredRole) {
      throw new HttpError(403, 'Sign in with an Admin account to open the Admin portal.');
    }
    if (role && user.role !== role) {
      throw new HttpError(403, 'The selected role does not match this account.');
    }
    await promisify(req.session.regenerate.bind(req.session))();
    req.session.userId = String(user.id);
    await promisify(req.session.save.bind(req.session))();
    res.json({ user: publicUser(user) });
  };
}

router.post('/login', validation.login, validated, login());
router.post('/admin/login', validation.login, validated, login('admin'));

router.get('/me', requireRole(), (req, res) => res.json({ user: publicUser(req.user) }));

router.post('/logout', async (req, res) => {
  await promisify(req.session.destroy.bind(req.session))();
  res.clearCookie(COOKIE_NAME, { path: '/', httpOnly: true, sameSite: 'lax', secure: req.secure });
  res.sendStatus(204);
});

module.exports = { router, COOKIE_NAME };
