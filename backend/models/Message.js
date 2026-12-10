const { createFirestoreModel } = require('../utils/firestoreModel');

const Message = createFirestoreModel('Message', 'messages', {
  defaults: {
    recipient: null,
    text: '',
    imageUrl: null,
    isRead: false,
    edited: false,
    isDeleted: false,
    createdAt: () => new Date(),
  },
  refs: {
    sender: 'User',
    recipient: 'User',
  },
});

module.exports = Message;
