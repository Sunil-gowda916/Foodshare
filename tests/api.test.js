const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const supertest = require('supertest');
const createApp = require('../app');
const { connectDatabase, databaseUri } = require('../config');
const { User } = require('../models/user');
const Donation = require('../models/donation');

const baseline = new Date('2032-06-01T12:00:00.000Z').getTime();
const at = (minutes = 0) => new Date(baseline + minutes * 60000).toISOString();
const password = 'TestPassword25!';
let now = new Date(baseline);
let app;
let config;
let donor, otherDonor, ngo, otherNgo, thirdNgo, admin;
const payload = (food, useBy = at(180)) => ({
  food, quantity: 25, unit: 'portions', preparedAt: at(-20),
  pickupLocation: 'Test kitchen east entrance', useBy
});

async function signIn(email, role, register = true) {
  const client = supertest.agent(app);
  if (register) await client.post('/api/auth/register').send({ email, role, name: email.split('@')[0], password }).expect(201);
  await client.post('/api/auth/login').send({ email, password }).expect(200);
  return client;
}

async function create(food, deadline) {
  const response = await donor.post('/api/donations').send(payload(food, deadline)).expect(201);
  return response.body.donation;
}

async function request(client, id) {
  return (await client.post(`/api/donations/${id}/requests`).expect(201)).body.request.id;
}

function decision(client, id, requestId, value) {
  return client.patch(`/api/donations/${id}/requests/${requestId}`).send({ decision: value });
}

before(async () => {
  const base = process.env.TEST_MONGODB_URI ? databaseUri('TEST_MONGODB_URI')
    : 'mongodb://127.0.0.1:27017/food_donation_test';
  if (!/\/food_donation_test(?:\?|$)/.test(base)) throw new Error('TEST_MONGODB_URI must name food_donation_test.');
  const dbName = `food_donation_test_${randomBytes(6).toString('hex')}`;
  const uri = base.replace('/food_donation_test', `/${dbName}`);
  const connection = await connectDatabase(uri);
  assert.equal(connection.name, dbName);
  await Promise.all([User.init(), Donation.init()]);
  config = { connection, secret: 'test-only-session-secret-that-is-long-enough', clock: () => now, log: () => {} };
  app = await createApp(config);
  [donor, otherDonor, ngo, otherNgo, thirdNgo] = await Promise.all([
    signIn('donor@example.test', 'donor'), signIn('otherdonor@example.test', 'donor'),
    signIn('ngo@example.test', 'ngo'), signIn('otherngo@example.test', 'ngo'),
    signIn('thirdngo@example.test', 'ngo')
  ]);
  await User.create({ email: 'admin@example.test', name: 'Administrator', role: 'admin', passwordHash: await bcrypt.hash(password, 10) });
  admin = await signIn('admin@example.test', 'admin', false);
});

after(async () => {
  if (mongoose.connection.readyState === 1 && /^food_donation_test_[a-f0-9]{12}$/.test(mongoose.connection.name)) {
    await mongoose.connection.dropDatabase();
  }
  await mongoose.disconnect();
});

test('public roles, duplicate email, regenerated session, protected reload and logout', async () => {
  const client = supertest.agent(app);
  const registration = { email: '  Browser.Donor@Example.Test ', name: 'Browser Donor', password, role: 'donor' };
  await client.post('/api/auth/register').send({ ...registration, role: 'admin' }).expect(400);
  await client.post('/api/auth/register').send(registration).expect(201);
  await client.post('/api/auth/register').send(registration).expect(409);
  await client.post('/api/auth/login').send({ ...registration, role: 'ngo' }).expect(403);
  await client.get('/api/auth/me').expect(401);
  const { body, headers } = await client.post('/api/auth/login').send(registration).expect(200);
  assert.equal(body.user.email, 'browser.donor@example.test');
  const cookie = headers['set-cookie'][0];
  assert.match(cookie, /HttpOnly/i);
  assert.match(cookie, /SameSite=Lax/i);
  await client.get('/dashboard').expect(200).expect(/Browser Donor/);
  await client.get('/dashboard').expect(200).expect(/Browser Donor/);
  await client.get('/api/auth/me').expect(200).expect(({ body: me }) => assert.equal(me.user.id, body.user.id));
  const second = await client.post('/api/auth/login').send(registration).expect(200);
  assert.notEqual(second.headers['set-cookie'][0].split(';')[0], cookie.split(';')[0]);
  await supertest(app).get('/api/auth/me').set('Cookie', cookie.split(';')[0]).expect(401);
  await client.post('/api/auth/logout').expect(204);
  await client.get('/api/donations').expect(401);
  await supertest(app).get('/api/auth/me').set('Cookie', second.headers['set-cookie'][0].split(';')[0]).expect(401);
  await client.get('/dashboard').expect(302).expect('Location', '/');
});

test('admin portal requires an admin session and preserves the existing login on denial', async () => {
  const guest = supertest.agent(app);
  await guest.get('/').expect(200).expect(/href="\/admin">Admin portal/);
  await guest.get('/admin').expect(302).expect('Location', '/admin/sign-in');
  await guest.get('/admin/sign-in').expect(200).expect(/Admin portal/);
  await guest.get('/api/admin/donations').expect(401);
  await guest.get('/api/admin/ngos').expect(401);

  for (const [client, role] of [[donor, 'donor'], [ngo, 'ngo']]) {
    await client.get('/admin').expect(302).expect('Location', '/admin/sign-in');
    await client.post('/api/auth/admin/login').send({ email: `${role}@example.test`, password }).expect(403);
    await client.get('/api/auth/me').expect(200).expect(({ body }) => assert.equal(body.user.role, role));
    await client.get('/api/admin/donations').expect(403);
    await client.get('/api/admin/ngos').expect(403);
  }

  await guest.post('/api/auth/admin/login').send({ email: 'admin@example.test', password }).expect(200);
  await guest.get('/admin').expect(200).expect(/Donation oversight/);
  await guest.get('/api/admin/ngos').expect(200).expect(({ body }) => {
    assert.equal(body.ngos.length, 3);
    assert.ok(body.ngos.every((row) => row.requests === 0 && !('passwordHash' in row)));
  });
  await guest.get('/dashboard').expect(302).expect('Location', '/admin');
  await guest.get('/admin/sign-in').expect(302).expect('Location', '/admin');
  await guest.post('/api/auth/logout').expect(204);
  await guest.get('/admin').expect(302).expect('Location', '/admin/sign-in');
});

test('donor and admin CRUD, ownership, persistence across app instances', async () => {
  const item = await create('Spare API lot');
  assert.equal(item.sourceType, 'unspecified');
  await donor.get(`/api/donations/${item.id}`).expect(200);
  await otherDonor.get(`/api/donations/${item.id}`).expect(403);
  await otherDonor.patch(`/api/donations/${item.id}`).send({ quantity: 40 }).expect(403);
  await ngo.patch(`/api/donations/${item.id}`).send({ quantity: 40 }).expect(403);
  await donor.patch(`/api/donations/${item.id}`).send({ quantity: 26 }).expect(200);
  await admin.patch(`/api/donations/${item.id}`).send({ unit: 'packs', sourceType: 'restaurant' }).expect(200);
  await donor.get(`/api/donations/${item.id}`).expect(200).expect(({ body }) => {
    assert.equal(body.donation.quantity, 26);
    assert.equal(body.donation.unit, 'packs');
    assert.equal(body.donation.sourceType, 'restaurant');
    assert.equal(body.donation.sourceLabel, 'Restaurant');
  });
  const reopened = await createApp(config);
  const client = supertest.agent(reopened);
  await client.post('/api/auth/login').send({ email: 'donor@example.test', password }).expect(200);
  await client.get(`/api/donations/${item.id}`).expect(200);
  await donor.delete(`/api/donations/${item.id}`).expect(204);
  await donor.get(`/api/donations/${item.id}`).expect(404);
  const adminSpare = await create('Admin spare API lot');
  await admin.delete(`/api/donations/${adminSpare.id}`).expect(204);
  await donor.get(`/api/donations/${adminSpare.id}`).expect(404);
});

test('invalid fields, date relationships, IDs and editable-field whitelist', async () => {
  const beforeCount = await Donation.countDocuments();
  for (const [fields, key] of [
    [{ quantity: 0 }, 'quantity'], [{ quantity: true }, 'quantity'], [{ quantity: 'Infinity' }, 'quantity'],
    [{ sourceType: 'unknown' }, 'sourceType'],
    [{ preparedAt: at(1) }, 'preparedAt'], [{ useBy: at() }, 'useBy'],
    [{ useBy: '2032-02-30T10:00:00.000Z' }, 'useBy'], [{ useBy: '2032-06-01T14:00:00' }, 'useBy']
  ]) {
    await donor.post('/api/donations').send({ ...payload('Invalid lot'), ...fields }).expect(400)
      .expect(({ body }) => assert.ok(body.fields[key]));
  }
  await admin.post('/api/donations').send(payload('Admin lot')).expect(403);
  assert.equal(await Donation.countDocuments(), beforeCount);
  await donor.get('/api/donations/malformed').expect(400);
  const item = await create('Whitelist lot');
  await donor.patch(`/api/donations/${item.id}`).send({ status: 'distributed' }).expect(400);
  await donor.get(`/api/donations/${item.id}`).expect(({ body }) => assert.equal(body.donation.status, 'available'));
});

test('explicit rejection, request privacy, authorization, pickup and distribution', async () => {
  const { id } = await create('Workflow API lot');
  const first = await request(ngo, id);
  const second = await request(otherNgo, id);
  const third = await request(thirdNgo, id);
  await ngo.post(`/api/donations/${id}/requests`).expect(409);
  await ngo.get(`/api/donations/${id}`).expect(200)
    .expect(({ body }) => assert.deepEqual(body.donation.requests.map((row) => row.id), [first]));
  await ngo.get('/api/admin/donations').expect(403);
  await ngo.patch(`/api/donations/${id}/requests/${first}`).send({ decision: 'accepted' }).expect(403);
  await decision(otherDonor, id, first, 'accepted').expect(403);
  await admin.delete(`/api/donations/${id}`).expect(409);
  await donor.patch(`/api/donations/${id}`).send({ quantity: 50 }).expect(409);
  const rejected = await decision(donor, id, second, 'rejected').expect(200);
  assert.deepEqual(rejected.body.donation.requests.map((row) => row.decision), ['pending', 'rejected', 'pending']);
  const accepted = await decision(donor, id, first, 'accepted').expect(200);
  assert.equal(accepted.body.donation.status, 'reserved');
  assert.deepEqual(Object.fromEntries(accepted.body.donation.requests.map((row) => [row.id, row.decision])),
    { [first]: 'accepted', [second]: 'rejected', [third]: 'rejected' });
  await otherNgo.patch(`/api/donations/${id}/pickup`).expect(403);
  await ngo.patch(`/api/donations/${id}/distribution`).expect(409);
  await ngo.patch(`/api/donations/${id}/pickup`).expect(200)
    .expect(({ body }) => assert.equal(body.donation.pickedUpAt, at()));
  await admin.get('/api/admin/ngos').expect(200).expect(({ body }) => {
    const pickedUp = body.ngos.find((row) => row.email === 'ngo@example.test');
    assert.equal(pickedUp.pickedUp, 1);
    assert.equal(pickedUp.distributed, 0);
  });
  now = new Date(at(200));
  try {
    await ngo.patch(`/api/donations/${id}/distribution`).expect(200)
      .expect(({ body }) => assert.equal(body.donation.distributedAt, at(200)));
    await ngo.patch(`/api/donations/${id}/distribution`).expect(409);
    await admin.get('/api/admin/ngos').expect(200).expect(({ body }) => {
      const winner = body.ngos.find((row) => row.email === 'ngo@example.test');
      const runnerUp = body.ngos.find((row) => row.email === 'otherngo@example.test');
      assert.equal(winner.accepted, 1);
      assert.equal(winner.pickedUp, 0);
      assert.equal(winner.distributed, 1);
      assert.equal(runnerUp.rejected, 1);
    });
    for (const client of [donor, admin]) {
      await client.get(`/api/donations/${id}`).expect(200).expect(({ body }) => {
        assert.equal(body.donation.status, 'distributed');
        assert.equal(body.donation.pickedUpAt, at());
        assert.equal(body.donation.distributedAt, at(200));
      });
    }
    await admin.delete(`/api/donations/${id}`).expect(409);
  } finally {
    now = new Date(at());
  }
});

test('concurrent acceptance stores exactly one winner', async () => {
  const { id } = await create('Concurrent lot');
  const [first, second] = await Promise.all([request(ngo, id), request(otherNgo, id)]);
  const responses = await Promise.all([first, second].map((requestId) => decision(donor, id, requestId, 'accepted')));
  assert.deepEqual(responses.map((result) => result.status).sort(), [200, 409]);
  const { body } = await donor.get(`/api/donations/${id}`).expect(200);
  assert.deepEqual(body.donation.requests.map((row) => row.decision).sort(), ['accepted', 'rejected']);
});

test('earliest deadline first, exactly two hours, zero and expired reservations', async () => {
  const bread = await create('Priority bread', at(240));
  const rice = await create('Priority rice', at(45));
  const boundary = await create('Exactly two hours', at(120));
  const aboveBoundary = await create('More than two hours', new Date(baseline + 7200001).toISOString());
  const expiring = await create('Expiring with a pending request', at(1));
  const pending = await request(ngo, expiring.id);
  const reserved = await create('Expiring reservation', at(1));
  const accepted = await request(ngo, reserved.id);
  await decision(donor, reserved.id, accepted, 'accepted').expect(200);
  const { body } = await ngo.get('/api/donations?scope=available').expect(200);
  assert.deepEqual(body.donations.filter((row) => [rice.id, boundary.id, aboveBoundary.id, bread.id].includes(row.id))
    .map((row) => [row.id, row.priority]), [[rice.id, 'Urgent'], [boundary.id, 'Urgent'], [aboveBoundary.id, null], [bread.id, null]]);
  now = new Date(at(1));
  try {
    await ngo.get('/api/donations?scope=available').expect(200)
      .expect(({ body }) => assert.ok(!body.donations.some((row) => row.id === expiring.id)));
    await donor.get(`/api/donations/${expiring.id}`).expect(200)
      .expect(({ body }) => assert.equal(body.donation.status, 'expired'));
    await otherNgo.post(`/api/donations/${expiring.id}/requests`).expect(409);
    await decision(donor, expiring.id, pending, 'accepted').expect(409);
    await ngo.patch(`/api/donations/${reserved.id}/pickup`).expect(409);
    await ngo.get('/api/donations?scope=history').expect(200).expect(({ body }) => {
      const row = body.donations.find((item) => item.id === reserved.id);
      assert.equal(row.status, 'expired');
      assert.equal(row.requests[0].decision, 'accepted');
    });
  } finally {
    now = new Date(at());
  }
});
