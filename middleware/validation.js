const { body, param, query } = require('express-validator');
const { HttpError } = require('./http');
const donationSources = require('../models/donation-sources');

const textField = (name, label, min, max) => body(name).isString()
  .withMessage(`Enter ${label}.`).bail().trim().isLength({ min, max })
  .withMessage(`Enter ${label} (${min}–${max} characters).`);

const email = () => body('email').isString().withMessage('Enter an email address.').bail().trim()
  .isEmail().withMessage('Enter a valid email address.').bail().customSanitizer((value) => value.toLowerCase());

const password = (min) => body('password').isString().withMessage('Enter a password.').bail()
  .custom((value) => value.length >= min && Buffer.byteLength(value, 'utf8') <= 72)
  .withMessage(`Use at least ${min} character(s) and at most 72 bytes.`);

const register = [
  textField('name', 'your name or organization', 2, 100), email(), password(8),
  body('role').isString().withMessage('Choose Food Donor or NGO.').bail()
    .isIn(['donor', 'ngo']).withMessage('Choose Food Donor or NGO.')
];
const login = [email(), password(1), body('role').optional().isString()
  .withMessage('Choose a valid role.').bail()
  .isIn(['donor', 'ngo', 'admin']).withMessage('Choose Food Donor, NGO, or Admin.')];
const id = (name) => param(name).isMongoId().withMessage('Use a valid record ID.');
const decision = body('decision').isString().bail().isIn(['accepted', 'rejected'])
  .withMessage('Choose accepted or rejected.');
const scope = query('scope').optional().isString().bail().isIn(['available', 'history'])
  .withMessage('Choose available or history.');

const fields = ['food', 'sourceType', 'quantity', 'unit', 'preparedAt', 'pickupLocation', 'useBy'];

function donationInputs(partial) {
  const dateMessage = 'Enter a valid date and time with a timezone.';
  const dates = (key) => body(key).isString().withMessage(dateMessage).bail()
    .isISO8601({ strict: true, strictSeparator: true }).withMessage(dateMessage).bail()
    .custom((value) => /T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/.test(value)
      && Number.isFinite(Date.parse(value)))
    .withMessage(dateMessage);

  const validators = [
    textField('food', 'a food name', 2, 100),
    body('sourceType').optional().isString().withMessage('Choose a valid food source.').bail()
      .isIn(Object.keys(donationSources)).withMessage('Choose a valid food source.'),
    body('quantity').custom((value) => {
      const decimal = typeof value === 'number' || (typeof value === 'string'
        && /^\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(value.trim()));
      return decimal && Number.isFinite(Number(value)) && Number(value) > 0;
    }).withMessage('Enter a finite quantity greater than zero.').bail().toFloat(),
    textField('unit', 'a unit', 1, 30),
    dates('preparedAt'),
    textField('pickupLocation', 'a pickup location', 3, 200),
    dates('useBy')
  ];
  return partial ? validators.map((validator) => validator.optional()) : validators;
}

function editableFields(req, res, next) {
  const keys = Object.keys(req.body || {});
  if (!keys.length || keys.some((key) => !fields.includes(key))) {
    return next(new HttpError(400, 'Send only editable donation fields and include at least one field.'));
  }
  next();
}

function validateDates(donation, now) {
  const preparedAt = new Date(donation.preparedAt);
  const useBy = new Date(donation.useBy);
  const problems = {};
  if (preparedAt > now) problems.preparedAt = 'Preparation time cannot be in the future.';
  if (useBy <= preparedAt) problems.useBy = 'Use-by time must be later than preparation.';
  else if (useBy <= now) problems.useBy = 'Use-by time must be in the future.';
  if (Object.keys(problems).length) throw new HttpError(400, 'Check the highlighted fields.', problems);
}

module.exports = { register, login, id, decision, scope, donationInputs, editableFields, validateDates };
