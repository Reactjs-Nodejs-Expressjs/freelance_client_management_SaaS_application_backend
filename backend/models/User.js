const bcrypt = require('bcryptjs');
const { createFirestoreModel } = require('../utils/firestoreModel');

const User = createFirestoreModel('User', 'users', {
  defaults: {
    plainPassword: '',
    role: 'client',
    company: '',
    phone: '',
    photoUrl: '',
    isLiveWorking: false,
    chatDisabled: false,
    rejectedPaymentsExpiryHours: 24,
    logoUrl: '',
    logoText: 'Strategic Brand',
    address: '',
    upiId: 'akhilthadaka1@ybl',
    razorpayEmail: '',
    razorpayKeyId: '',
    paypalEmail: '',
    registrationType: 'admin_created',
    createdAt: () => new Date(),
  },
  lowercase: ['email'],
  trim: ['email', 'upiId', 'razorpayEmail', 'razorpayKeyId', 'paypalEmail'],
  preSave: async function () {
    if (!this.isModified('password')) return;
    if (this.password && !String(this.password).startsWith('$2')) {
      const salt = await bcrypt.genSalt(10);
      this.password = await bcrypt.hash(this.password, salt);
    }
  },
  methods: {
    comparePassword: async function (enteredPassword) {
      return await bcrypt.compare(enteredPassword, this.password);
    },
  },
});

module.exports = User;
