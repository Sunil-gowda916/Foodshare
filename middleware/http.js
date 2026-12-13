const { validationResult } = require('express-validator');
const { User } = require('../models/user');

class HttpError extends Error {
  constructor(status, message, fields) {
    super(message);
    this.status = status;
    this.fields = fields;
  }
}

function validated(req, res, next) {
  const result = validationResult(req);
  if (result.isEmpty()) return next();
  const fields = Object.fromEntries(
    result.array({ onlyFirstError: true }).map(({ path, msg }) => [path, msg])
  );
  next(new HttpError(400, 'Check the highlighted fields.', fields));
}

async function loadUser(req, res, next) {
  if (req.session.userId) req.user = await User.findById(req.session.userId);
  next();
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return next(new HttpError(401, 'Sign in to continue.'));
    if (roles.length && !roles.includes(req.user.role)) {
      return next(new HttpError(403, 'Your role cannot perform this action.'));
    }
    next();
  };
}

function sameSiteWrites(req, res, next) {
  if (!['POST', 'PATCH', 'DELETE'].includes(req.method)) return next();
  const origin = req.get('Origin');
  if (req.get('Sec-Fetch-Site') === 'cross-site'
    || (origin && origin !== `${req.protocol}://${req.get('Host')}`)) {
    return next(new HttpError(403, 'Send this request from the application origin.'));
  }
  next();
}

function errorHandler(error, req, res, next) {
  if (res.headersSent) return next(error);
  if (error instanceof HttpError) {
    return res.status(error.status).json({ error: error.message, fields: error.fields });
  }
  if (error.type === 'entity.parse.failed') return res.status(400).json({ error: 'Send valid JSON.' });
  if (error.type === 'entity.too.large') return res.status(413).json({ error: 'The request body is too large.' });
  if (error.code === 11000) return res.status(409).json({ error: 'That record already exists.' });
  if (error.name === 'ValidationError') return res.status(400).json({ error: 'The record is invalid.' });
  console.error('Request failed:', error.name);
  res.status(500).json({ error: 'The server could not complete the request.' });
}

module.exports = { HttpError, validated, loadUser, requireRole, sameSiteWrites, errorHandler };
