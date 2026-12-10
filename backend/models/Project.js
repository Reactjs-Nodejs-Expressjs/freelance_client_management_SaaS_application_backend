const { createFirestoreModel } = require('../utils/firestoreModel');

const Project = createFirestoreModel('Project', 'projects', {
  defaults: {
    description: '',
    status: 'planning',
    progress: 0,
    paidAmount: 0,
    currency: 'INR',
    startDate: () => new Date(),
    color: '#3b82f6',
    liveUrl: '',
    showcase: false,
    milestones: [],
    updates: [],
    messages: [],
    createdAt: () => new Date(),
  },
  subdocArrays: ['milestones', 'updates', 'messages'],
  refs: {
    client: 'User',
    'messages.sender': 'User',
  },
});

module.exports = Project;
