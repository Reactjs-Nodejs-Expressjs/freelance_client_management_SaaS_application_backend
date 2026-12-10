const { createFirestoreModel } = require('../utils/firestoreModel');

const Schedule = createFirestoreModel('Schedule', 'schedules', {
  defaults: {
    description: '',
    projects: [],
    color: '#3b82f6',
    createdAt: () => new Date(),
  },
  refs: {
    projects: 'Project',
  },
});

module.exports = Schedule;
