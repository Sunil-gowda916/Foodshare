const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const { connectDatabase, databaseUri } = require('../config');
const { User } = require('../models/user');
const Donation = require('../models/donation');

const accounts = [
  ['Maple Street Kitchen', 'donor@foodshare.example', 'donor'],
  ['Open Table Foundation', 'ngo@foodshare.example', 'ngo'],
  ['Neighborhood Meals', 'ngo2@foodshare.example', 'ngo'],
  ['FoodShare Lab Admin', 'admin@foodshare.example', 'admin']
];

async function seed() {
  const uri = databaseUri();
  if (process.env.NODE_ENV !== 'development'
    || !/^mongodb(?:\+srv)?:\/\/[^/]+\/food_donation_lab(?:\?|$)/.test(uri)) {
    throw new Error('Demo seeding requires NODE_ENV=development and the food_donation_lab database.');
  }
  await connectDatabase(uri);
  await Promise.all([User.init(), Donation.init()]);
  const passwordHash = await bcrypt.hash('FoodShareLab!25', 10);
  const [donor, ngo] = await Promise.all(accounts.map(([name, email, role]) =>
    User.findOneAndUpdate({ email, role }, { $set: { name, passwordHash }, $setOnInsert: { role, email } },
      { upsert: true, returnDocument: 'after', runValidators: true })
  ));
  const seedTime = Date.now();
  const at = (minutes) => new Date(seedTime + minutes * 60000);
  const fixtures = [
    { demoKey: 'rice', food: 'Vegetable rice', sourceType: 'restaurant', quantity: 25, unit: 'portions', preparedAt: at(-30), useBy: at(45),
      pickupLocation: 'Maple Street Kitchen, east entrance' },
    { demoKey: 'bread', food: 'Bakery bread', sourceType: 'restaurant', quantity: 18, unit: 'loaves', preparedAt: at(-60), useBy: at(240),
      pickupLocation: 'Maple Street Kitchen, bakery counter' },
    { demoKey: 'expired', food: 'Tomato soup (yesterday’s listing)', sourceType: 'organization', quantity: 10, unit: 'litres',
      preparedAt: at(-1440), useBy: at(-1320), pickupLocation: 'Maple Street Kitchen, loading entrance' },
    { demoKey: 'completed', food: 'Mixed fruit packs', sourceType: 'organization', quantity: 16, unit: 'packs',
      preparedAt: at(-240), useBy: at(-60), pickupLocation: 'Maple Street Kitchen, east entrance',
      status: 'distributed', pickedUpAt: at(-120), distributedAt: at(-90),
      requests: [{ ngo: ngo._id, decision: 'accepted', requestedAt: at(-175), decidedAt: at(-160) }] }
  ];
  for (const fixture of fixtures) {
    await Donation.findOneAndReplace({ demoKey: fixture.demoKey }, { donor: donor._id, ...fixture }, {
      upsert: true, runValidators: true
    });
  }
  console.log('Demo accounts and four sample listings are ready. See README.md for sign-in details.');
}

seed().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
}).finally(() => mongoose.disconnect());
