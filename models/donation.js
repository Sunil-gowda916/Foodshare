const mongoose = require('mongoose');
const donationSources = require('./donation-sources');

const requestSchema = new mongoose.Schema({
  ngo: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  decision: { type: String, enum: ['pending', 'accepted', 'rejected'], default: 'pending' },
  requestedAt: { type: Date, required: true },
  decidedAt: { type: Date, default: null }
});

const donationSchema = new mongoose.Schema({
  donor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  sourceType: { type: String, enum: Object.keys(donationSources), default: 'unspecified' },
  food: { type: String, required: true },
  quantity: { type: Number, min: 0, required: true },
  unit: { type: String, required: true },
  preparedAt: { type: Date, required: true },
  pickupLocation: { type: String, required: true },
  useBy: { type: Date, required: true },
  status: { type: String, enum: ['available', 'reserved', 'picked_up', 'distributed'], default: 'available' },
  requests: { type: [requestSchema], default: [] },
  pickedUpAt: { type: Date, default: null },
  distributedAt: { type: Date, default: null },
  demoKey: { type: String, unique: true, sparse: true, select: false }
}, { timestamps: true });

donationSchema.index({ status: 1, useBy: 1 });
donationSchema.index({ 'requests.ngo': 1 });

module.exports = mongoose.model('Donation', donationSchema);
