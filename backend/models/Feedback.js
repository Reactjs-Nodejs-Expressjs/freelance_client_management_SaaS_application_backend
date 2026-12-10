const { createFirestoreModel } = require('../utils/firestoreModel');

const Feedback = createFirestoreModel('Feedback', 'feedbacks', {
  defaults: {
    clientCompany: '',
    recommendRating: 10,
    createdAt: () => new Date(),
  },
  refs: {
    project: 'Project',
    client: 'User',
  },
});

module.exports = Feedback;
