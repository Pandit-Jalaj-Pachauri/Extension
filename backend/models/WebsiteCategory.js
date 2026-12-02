const mongoose = require('mongoose');

const websiteCategorySchema = new mongoose.Schema(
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
    category: {
      type: String,
      enum: ['productive', 'distracting', 'neutral'],
      default: 'neutral'
    },
    isBlocked: {
      type: Boolean,
      default: false
    },
    blockDuringFocus: {
      type: Boolean,
      default: false
    },
    source: {
      type: String,
      enum: ['user', 'system'],
      default: 'user'
    }
  },
  {
    timestamps: true
  }
);

websiteCategorySchema.index({ userId: 1, domain: 1 }, { unique: true });
websiteCategorySchema.index({ userId: 1, category: 1 });

module.exports = mongoose.model('WebsiteCategory', websiteCategorySchema);
