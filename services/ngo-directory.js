const { User } = require('../models/user');
const Donation = require('../models/donation');

async function listNgos() {
  const countDecision = (decision) => ({
    $sum: { $cond: [{ $eq: ['$requests.decision', decision] }, 1, 0] }
  });
  const countFulfillment = (status) => ({
    $sum: { $cond: [{ $and: [
      { $eq: ['$requests.decision', 'accepted'] },
      { $eq: ['$status', status] }
    ] }, 1, 0] }
  });

  const [users, requestTotals] = await Promise.all([
    User.find({ role: 'ngo' }).select('name email').sort({ name: 1, email: 1 }).lean(),
    Donation.aggregate([
      { $unwind: '$requests' },
      { $group: {
        _id: '$requests.ngo',
        requests: { $sum: 1 },
        pending: countDecision('pending'),
        accepted: countDecision('accepted'),
        rejected: countDecision('rejected'),
        pickedUp: countFulfillment('picked_up'),
        distributed: countFulfillment('distributed')
      } }
    ])
  ]);

  const byNgo = new Map(requestTotals.map(({ _id, ...counts }) => [String(_id), counts]));
  return users.map(({ _id, name, email }) => ({
    id: String(_id), name, email,
    requests: 0, pending: 0, accepted: 0, rejected: 0, pickedUp: 0, distributed: 0,
    ...byNgo.get(String(_id))
  }));
}

module.exports = { listNgos };
