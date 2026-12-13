const { Router } = require('express');
const { matchedData } = require('express-validator');
const { requireRole, validated } = require('../middleware/http');
const validation = require('../middleware/validation');
const donations = require('../services/donations');

function donationRoutes(clock) {
  const router = Router();
  const id = validation.id('id');
  router.get('/', requireRole(), validation.scope, validated, async (req, res) => {
    res.json({ donations: await donations.list(req.user, req.query.scope, clock()) });
  });
  router.post('/', requireRole('donor'), validation.editableFields, validation.donationInputs(false),
    validated, async (req, res) => {
      res.status(201).json({ donation: await donations.create(matchedData(req), req.user, clock()) });
    });
  router.get('/:id', requireRole(), id, validated, async (req, res) => {
    res.json({ donation: await donations.detail(req.params.id, req.user, clock()) });
  });
  router.patch('/:id', requireRole('donor', 'admin'), id, validation.editableFields,
    validation.donationInputs(true), validated, async (req, res) => {
      const input = matchedData(req, { locations: ['body'] });
      res.json({ donation: await donations.edit(req.params.id, input, req.user, clock) });
    });
  router.delete('/:id', requireRole('donor', 'admin'), id, validated, async (req, res) => {
    await donations.remove(req.params.id, req.user, clock);
    res.sendStatus(204);
  });
  router.post('/:id/requests', requireRole('ngo'), id, validated, async (req, res) => {
    const donation = await donations.requestDonation(req.params.id, req.user, clock());
    res.status(201).json({ donation, request: donation.requests[0] });
  });
  router.patch('/:id/requests/:requestId', requireRole('donor'), id, validation.id('requestId'),
    validation.decision, validated, async (req, res) => {
      const { id, requestId, decision } = matchedData(req);
      res.json({ donation: await donations.decide(id, requestId, decision, req.user, clock()) });
    });
  for (const action of ['pickup', 'distribution']) {
    router.patch(`/:id/${action}`, requireRole('ngo'), id, validated, async (req, res) => {
      res.json({ donation: await donations.fulfill(req.params.id, action, req.user, clock()) });
    });
  }
  return router;
}

module.exports = donationRoutes;
