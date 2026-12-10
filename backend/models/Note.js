const { createFirestoreModel } = require('../utils/firestoreModel');

const Note = createFirestoreModel('Note', 'notes', {
  defaults: {
    author: 'Admin',
    date: () => new Date(),
    isImportant: false,
    popupTarget: 'none',
    attachments: [],
    category: 'works',
    createdAt: () => new Date(),
  },
});

module.exports = Note;
