const mongoose = require('mongoose');

const activitySchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true
    },
    eventId: {
      type: String,
      trim: true
    },
    domain: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
      maxlength: 253
    },
    category: {
      type: String,
      enum: ['productive', 'distracting', 'neutral'],
      default: 'neutral'
    },
    durationSeconds: {
      type: Number,
      required: true,
      min: 1,
      max: 86400
    },
    visitCount: {
      type: Number,
      default: 1,
      min: 0,
      max: 10000
    },
    date: {
      type: String,
      required: true,
      match: /^\d{4}-\d{2}-\d{2}$/
    },
    hour: {
      type: Number,
      required: true,
      min: 0,
      max: 23
    },
    startedAt: {
      type: Date,
      default: null
    },
    endedAt: {
      type: Date,
      default: null
    },
    source: {
      type: String,
      enum: ['extension', 'manual', 'sync'],
      default: 'extension'
    }
  },
  {
    timestamps: true
  }
);

activitySchema.index(
  { userId: 1, eventId: 1 },
  {
    unique: true,
    partialFilterExpression: { eventId: { $type: 'string' } }
  }
);
activitySchema.index({ userId: 1, date: 1, domain: 1 });
activitySchema.index({ userId: 1, date: 1, hour: 1 });
activitySchema.index({ userId: 1, createdAt: -1 });

module.exports = mongoose.model('Activity', activitySchema);
