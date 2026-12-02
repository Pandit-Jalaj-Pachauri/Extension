const mongoose = require('mongoose');

const productivityScoreSchema = new mongoose.Schema(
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
    score: {
      type: Number,
      required: true,
      min: 0,
      max: 100
    },
    insufficientData: {
      type: Boolean,
      default: false
    },
    breakdown: {
      productiveRatioScore: { type: Number, default: 0 },
      distractionControlScore: { type: Number, default: 0 },
      focusCompletionScore: { type: Number, default: 0 },
      dailyGoalScore: { type: Number, default: 0 },
      consistencyScore: { type: Number, default: 0 },
      excessScreenPenalty: { type: Number, default: 0 }
    },
    metricsSnapshot: {
      productiveMinutes: { type: Number, default: 0 },
      distractingMinutes: { type: Number, default: 0 },
      neutralMinutes: { type: Number, default: 0 },
      totalMinutes: { type: Number, default: 0 },
      focusMinutes: { type: Number, default: 0 },
      completedSessions: { type: Number, default: 0 },
      startedSessions: { type: Number, default: 0 }
    },
    suggestions: {
      type: [String],
      default: []
    },
    calculatedAt: {
      type: Date,
      default: Date.now
    }
  },
  {
    timestamps: true
  }
);

productivityScoreSchema.index({ userId: 1, date: 1 }, { unique: true });
productivityScoreSchema.index({ userId: 1, createdAt: -1 });

module.exports = mongoose.model('ProductivityScore', productivityScoreSchema);
