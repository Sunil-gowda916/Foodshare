const mongoose = require('mongoose');

const userSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  email: { type: String, required: true, trim: true, lowercase: true, unique: true },
  passwordHash: { type: String, required: true, select: false },
  role: { type: String, required: true, enum: ['donor', 'ngo', 'admin'] }
}, { timestamps: true });

function publicUser(user) {
  return { id: String(user._id), name: user.name, email: user.email, role: user.role };
}

module.exports = { User: mongoose.model('User', userSchema), publicUser };
