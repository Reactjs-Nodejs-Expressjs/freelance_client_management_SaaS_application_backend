const { createFirestoreModel } = require('../utils/firestoreModel');

const Payment = createFirestoreModel('Payment', 'payments', {
  defaults: {
    projectName: 'Direct Payment',
    clientName: 'Client',
    currency: 'INR',
    status: 'pending',
    rejectReason: '',
    isUsed: false,
    screenshotUrl: '',
    note: '',
    paymentType: '',
    paymentEmail: '',
    scannerUrl: '',
    verificationStep: 0,
    invoiceSent: false,
    createdAt: () => new Date(),
  },
  trim: ['paymentEmail'],
  refs: {
    project: 'Project',
  },
});

module.exports = Payment;
