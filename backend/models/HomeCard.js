const { createFirestoreModel } = require('../utils/firestoreModel');

const HomeCard = createFirestoreModel('HomeCard', 'home_cards', {
  defaults: {
    subtitle: '',
    content: '',
    bullets: [],
    icon: 'Globe',
    author: '',
    company: '',
    rating: 5,
    avatarUrl: '',
    createdAt: () => new Date(),
  },
});

module.exports = HomeCard;
