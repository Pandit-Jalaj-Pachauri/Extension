const mongoose = require('mongoose');
const { ANIMAL_TYPES } = require('./User');

const userSettingsSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      unique: true
    },
    dailyFocusGoalMinutes: {
      type: Number,
      default: 90,
      min: 15,
      max: 720
    },
    preferredFocusMinutes: {
      type: Number,
      default: 25,
      min: 5,
      max: 180
    },
    preferredBreakMinutes: {
      type: Number,
      default: 5,
      min: 1,
      max: 60
    },
    idleThresholdSeconds: {
      type: Number,
      default: 60,
      min: 15,
      max: 600
    },
    theme: {
      type: String,
      enum: ['cream-pastel', 'lavender-dream', 'mint-breeze'],
      default: 'cream-pastel'
    },
    favoriteAnimal: {
      type: String,
      enum: ANIMAL_TYPES,
      default: 'panda'
    },
    gamificationEnabled: {
      type: Boolean,
      default: true
    },
    blockerEnabled: {
      type: Boolean,
      default: true
    },
    autoBlockDuringFocus: {
      type: Boolean,
      default: true
    },
    notifications: {
      focusComplete: { type: Boolean, default: true },
      limitWarning: { type: Boolean, default: true },
      limitReached: { type: Boolean, default: true },
      dailySummary: { type: Boolean, default: false }
    },
    timezoneOffsetMinutes: {
      type: Number,
      default: 0
    }
  },
  {
    timestamps: true
  }
);

module.exports = mongoose.model('UserSettings', userSettingsSchema);
