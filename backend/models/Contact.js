const { createFirestoreModel } = require('../utils/firestoreModel');

const Contact = createFirestoreModel('Contact', 'contacts', {
  defaults: {
    phone: '',
    projectType: '',
    otherProjectType: '',
    description: '',
    createdAt: () => new Date(),
  },
  lowercase: ['email'],
  trim: ['email'],
});

module.exports = Contact;
