const mongoose = require('mongoose');

const focusSessionSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true
    },
    clientSessionId: {
      type: String,
      trim: true
    },
    date: {
      type: String,
      required: true,
      match: /^\d{4}-\d{2}-\d{2}$/
    },
    plannedMinutes: {
      type: Number,
      required: true,
      min: 1,
      max: 240
    },
    actualMinutes: {
      type: Number,
      default: 0,
      min: 0,
      max: 240
    },
    actualSeconds: {
      type: Number,
      default: 0,
      min: 0,
      max: 14400
    },
    status: {
      type: String,
      enum: ['completed', 'interrupted', 'cancelled'],
      default: 'completed'
    },
    mode: {
      type: String,
      enum: ['focus', 'recommended', 'custom'],
      default: 'focus'
    },
    blockedDomains: {
      type: [String],
      default: []
    },
    startedAt: {
      type: Date,
      required: true
    },
    endedAt: {
      type: Date,
      required: true
    },
    notes: {
      type: String,
      maxlength: 300,
      default: ''
    }
  },
  {
    timestamps: true
  }
);

focusSessionSchema.index({ userId: 1, date: -1 });
focusSessionSchema.index({ userId: 1, status: 1, date: -1 });
focusSessionSchema.index(
  { userId: 1, clientSessionId: 1 },
  {
    unique: true,
    partialFilterExpression: { clientSessionId: { $type: 'string' } }
  }
);

module.exports = mongoose.model('FocusSession', focusSessionSchema);
