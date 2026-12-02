const mongoose = require('mongoose');

const websiteLimitSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true
    },
    domain: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
      maxlength: 253
    },
    dailyLimitMinutes: {
      type: Number,
      required: true,
      min: 1,
      max: 1440
    },
    blockOnExceed: {
      type: Boolean,
      default: true
    },
    warnAtPercent: {
      type: Number,
      default: 80,
      min: 10,
      max: 99
    },
    isActive: {
      type: Boolean,
      default: true
    }
  },
  {
    timestamps: true
  }
);

websiteLimitSchema.index({ userId: 1, domain: 1 }, { unique: true });

module.exports = mongoose.model('WebsiteLimit', websiteLimitSchema);
