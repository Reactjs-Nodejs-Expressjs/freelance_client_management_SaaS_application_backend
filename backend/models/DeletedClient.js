const { createFirestoreModel } = require('../utils/firestoreModel');

const DeletedClient = createFirestoreModel('DeletedClient', 'deleted_clients', {
  defaults: {
    company: '',
    phone: '',
    plainPassword: '',
    photoUrl: '',
    deletedAt: () => new Date(),
  },
  refs: {
    deletedBy: 'User',
  },
});

module.exports = DeletedClient;
