const mongoose = require('mongoose');

const achievementSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true
    },
    code: {
      type: String,
      required: true,
      trim: true
    },
    title: {
      type: String,
      required: true
    },
    description: {
      type: String,
      required: true
    },
    animal: {
      type: String,
      default: 'cat'
    },
    badgeIcon: {
      type: String,
      default: 'star'
    },
    starsAwarded: {
      type: Number,
      default: 1,
      min: 0
    },
    pointsAwarded: {
      type: Number,
      default: 50,
      min: 0
    },
    unlockedAt: {
      type: Date,
      default: Date.now
    },
    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: {}
    }
  },
  {
    timestamps: true
  }
);

achievementSchema.index({ userId: 1, code: 1 }, { unique: true });
achievementSchema.index({ userId: 1, unlockedAt: -1 });

module.exports = mongoose.model('Achievement', achievementSchema);
