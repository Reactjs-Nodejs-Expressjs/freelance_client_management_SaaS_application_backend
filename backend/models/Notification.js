const { createFirestoreModel } = require('../utils/firestoreModel');

const Notification = createFirestoreModel('Notification', 'notifications', {
  defaults: {
    isRead: false,
    category: 'general',
    createdAt: () => new Date(),
  },
  refs: {
    user: 'User',
  },
});

module.exports = Notification;
