const { Types } = require('mongoose');
const Donation = require('../models/donation');
const donationSources = require('../models/donation-sources');
const { HttpError } = require('../middleware/http');
const { validateDates } = require('../middleware/validation');

const TWO_HOURS = 2 * 60 * 60 * 1000;
const sameId = (first, second) => String(first?._id ?? first) === String(second?._id ?? second);
const openAt = (now) => ({ status: 'available', useBy: { $gt: now } });
const unrequestedAt = (now) => ({ ...openAt(now), 'requests.0': { $exists: false } });
const afterUpdate = { returnDocument: 'after' };

function serialize(donation, viewer, now) {
  const remainingMs = donation.useBy.getTime() - now.getTime();
  const expired = ['available', 'reserved'].includes(donation.status) && remainingMs <= 0;
  const status = expired ? 'expired' : donation.status;
  const priority = status === 'available' && remainingMs <= TWO_HOURS ? 'Urgent' : null;
  const requests = viewer.role === 'ngo'
    ? donation.requests.filter((request) => sameId(request.ngo, viewer._id))
    : donation.requests;

  return {
    id: String(donation._id),
    donorName: donation.donor?.name ?? 'Food Donor',
    food: donation.food,
    sourceType: donation.sourceType ?? 'unspecified',
    sourceLabel: donationSources[donation.sourceType] ?? donationSources.unspecified,
    quantity: donation.quantity,
    unit: donation.unit,
    preparedAt: donation.preparedAt,
    pickupLocation: donation.pickupLocation,
    useBy: donation.useBy,
    status,
    priority,
    remainingMs: Math.max(0, remainingMs),
    pickedUpAt: donation.pickedUpAt,
    distributedAt: donation.distributedAt,
    createdAt: donation.createdAt,
    updatedAt: donation.updatedAt,
    canEdit: viewer.role !== 'ngo' && status === 'available' && donation.requests.length === 0,
    requests: requests.map((request) => ({
      id: String(request._id),
      donationId: String(donation._id),
      ngoName: request.ngo?.name ?? 'NGO',
      decision: request.decision,
      requestedAt: request.requestedAt,
      decidedAt: request.decidedAt
    }))
  };
}

function withNames(query) {
  return query.populate('donor', 'name').populate('requests.ngo', 'name');
}

async function renderResult(donation, viewer, now) {
  await donation.populate([{ path: 'donor', select: 'name' }, { path: 'requests.ngo', select: 'name' }]);
  return serialize(donation, viewer, now);
}

async function list(viewer, scope, now) {
  let filter = {};
  let sort = { createdAt: -1, _id: -1 };
  if (viewer.role === 'donor') filter = { donor: viewer._id };
  if (viewer.role === 'ngo') {
    filter = scope === 'history' ? { 'requests.ngo': viewer._id } : openAt(now);
    if (scope !== 'history') sort = { useBy: 1, _id: 1 };
  }
  const donations = await withNames(Donation.find(filter).sort(sort));
  return donations.map((donation) => serialize(donation, viewer, now));
}

async function find(id) {
  const donation = await Donation.findById(id);
  if (!donation) throw new HttpError(404, 'Donation not found.');
  return donation;
}

function ownedBy(donation, viewer) {
  if (!sameId(donation.donor, viewer._id)) throw new HttpError(403, 'Only the owning donor can do that.');
}

async function detail(id, viewer, now) {
  const donation = await find(id);
  if (viewer.role === 'donor') ownedBy(donation, viewer);
  if (viewer.role === 'ngo') {
    const isOpen = donation.status === 'available' && donation.useBy > now;
    if (!isOpen && !donation.requests.some((request) => sameId(request.ngo, viewer._id))) {
      throw new HttpError(403, 'This listing is outside your request history.');
    }
  }
  return renderResult(donation, viewer, now);
}

async function create(input, viewer, now) {
  validateDates(input, now);
  const donation = await Donation.create({ ...input, donor: viewer._id });
  return renderResult(donation, viewer, now);
}

async function eligibleEdit(id, viewer, now) {
  const donation = await find(id);
  if (viewer.role === 'donor') ownedBy(donation, viewer);
  if (donation.status !== 'available' || donation.useBy <= now || donation.requests.length) {
    throw new HttpError(409, 'Only available, unexpired listings without requests can be edited or deleted.');
  }
  return donation;
}

async function edit(id, input, viewer, clock) {
  const donation = await eligibleEdit(id, viewer, clock());
  const now = clock();
  validateDates({ preparedAt: donation.preparedAt, useBy: donation.useBy, ...input }, now);
  const updated = await Donation.findOneAndUpdate({
    _id: id, donor: donation.donor, preparedAt: donation.preparedAt,
    ...unrequestedAt(now), useBy: { $eq: donation.useBy, $gt: now }
  }, { $set: input }, { ...afterUpdate, runValidators: true });
  if (!updated) throw new HttpError(409, 'The listing changed. Refresh and try again.');
  return renderResult(updated, viewer, now);
}

async function remove(id, viewer, clock) {
  const donation = await eligibleEdit(id, viewer, clock());
  const removed = await Donation.deleteOne({ _id: id, donor: donation.donor, ...unrequestedAt(clock()) });
  if (!removed.deletedCount) throw new HttpError(409, 'The listing changed. Refresh and try again.');
}

async function requestDonation(id, viewer, now) {
  const donation = await Donation.findOneAndUpdate({
    _id: id, ...openAt(now), 'requests.ngo': { $ne: viewer._id }
  }, {
    $push: { requests: { ngo: viewer._id, decision: 'pending', requestedAt: now } }
  }, { ...afterUpdate, runValidators: true });
  if (!donation) {
    const current = await find(id);
    if (current.requests.some((request) => sameId(request.ngo, viewer._id))) {
      throw new HttpError(409, 'Your NGO already requested this listing.');
    }
    throw new HttpError(409, 'This listing is reserved, collected or expired.');
  }
  return renderResult(donation, viewer, now);
}

async function decide(id, requestId, decision, viewer, now) {
  const chosen = new Types.ObjectId(requestId);
  const filter = {
    _id: id, donor: viewer._id, status: 'available',
    requests: { $elemMatch: { _id: chosen, decision: 'pending' } }
  };

  let updated;
  if (decision === 'accepted') {
    filter.useBy = { $gt: now };
    // One document write assigns the lot and closes all competing pending requests.
    updated = await Donation.findOneAndUpdate(filter, [{
      $set: {
        status: 'reserved',
        requests: {
          $map: {
            input: '$requests',
            as: 'request',
            in: {
              $cond: [
                { $eq: ['$$request.decision', 'pending'] },
                { $mergeObjects: ['$$request', {
                  decision: { $cond: [{ $eq: ['$$request._id', chosen] }, 'accepted', 'rejected'] },
                  decidedAt: now
                }] },
                '$$request'
              ]
            }
          }
        }
      }
    }], { ...afterUpdate, updatePipeline: true });
  } else {
    updated = await Donation.findOneAndUpdate(filter, { $set: {
      'requests.$.decision': 'rejected', 'requests.$.decidedAt': now
    } }, afterUpdate);
  }
  if (!updated) {
    const current = await find(id);
    ownedBy(current, viewer);
    if (!current.requests.id(requestId)) throw new HttpError(404, 'Request not found.');
    throw new HttpError(409, 'That request cannot be decided in the current listing state.');
  }
  return renderResult(updated, viewer, now);
}

async function fulfill(id, action, viewer, now) {
  const pickup = action === 'pickup';
  const filter = {
    _id: id,
    status: pickup ? 'reserved' : 'picked_up',
    requests: { $elemMatch: { ngo: viewer._id, decision: 'accepted' } }
  };
  if (pickup) filter.useBy = { $gt: now };
  const changes = pickup ? { status: 'picked_up', pickedUpAt: now }
    : { status: 'distributed', distributedAt: now };
  const updated = await Donation.findOneAndUpdate(filter, { $set: changes }, afterUpdate);
  if (!updated) {
    const current = await find(id);
    if (!current.requests.some((request) => sameId(request.ngo, viewer._id) && request.decision === 'accepted')) {
      throw new HttpError(403, 'Only the selected NGO can record fulfillment.');
    }
    if (pickup && current.status === 'reserved' && current.useBy <= now) {
      throw new HttpError(409, 'This reservation expired before pickup.');
    }
    throw new HttpError(409, pickup ? 'The donation must be reserved for pickup.' : 'Record pickup before distribution.');
  }
  return renderResult(updated, viewer, now);
}

module.exports = { list, detail, create, edit, remove, requestDonation, decide, fulfill };
