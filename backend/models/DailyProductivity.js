const mongoose = require('mongoose');

const dailyProductivitySchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true
    },
    date: {
      type: String,
      required: true,
      match: /^\d{4}-\d{2}-\d{2}$/
    },
    productiveSeconds: { type: Number, default: 0, min: 0 },
    distractingSeconds: { type: Number, default: 0, min: 0 },
    neutralSeconds: { type: Number, default: 0, min: 0 },
    totalSeconds: { type: Number, default: 0, min: 0 },
    totalVisits: { type: Number, default: 0, min: 0 },
    focusMinutes: { type: Number, default: 0, min: 0 },
    completedFocusSessions: { type: Number, default: 0, min: 0 },
    startedFocusSessions: { type: Number, default: 0, min: 0 },
    topDomains: [
      {
        domain: { type: String, required: true },
        category: { type: String, enum: ['productive', 'distracting', 'neutral'] },
        seconds: { type: Number, default: 0 },
        visits: { type: Number, default: 0 }
      }
    ],
    hourlyBreakdown: [
      {
        hour: { type: Number, min: 0, max: 23 },
        productiveSeconds: { type: Number, default: 0 },
        distractingSeconds: { type: Number, default: 0 },
        neutralSeconds: { type: Number, default: 0 }
      }
    ],
    lastCalculatedAt: {
      type: Date,
      default: Date.now
    }
  },
  {
    timestamps: true
  }
);

dailyProductivitySchema.index({ userId: 1, date: 1 }, { unique: true });
dailyProductivitySchema.index({ userId: 1, createdAt: -1 });

module.exports = mongoose.model('DailyProductivity', dailyProductivitySchema);
