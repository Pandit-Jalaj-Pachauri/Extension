const mongoose = require('mongoose');

const ANIMAL_TYPES = ['panda', 'fox', 'rabbit', 'bear', 'cat', 'penguin', 'owl', 'deer'];

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Name is required'],
      trim: true,
      minlength: [2, 'Name must be at least 2 characters'],
      maxlength: [80, 'Name cannot exceed 80 characters']
    },
    email: {
      type: String,
      required: [true, 'Email is required'],
      unique: true,
      lowercase: true,
      trim: true,
      match: [/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'Please provide a valid email address']
    },
    passwordHash: {
      type: String,
      required: true,
      select: false
    },
    avatarAnimal: {
      type: String,
      enum: ANIMAL_TYPES,
      default: 'panda'
    },
    gamification: {
      points: { type: Number, default: 0, min: 0 },
      stars: { type: Number, default: 0, min: 0 },
      level: { type: Number, default: 1, min: 1 },
      companionStage: {
        type: String,
        enum: ['Seedling', 'Sprout', 'Explorer', 'Scholar', 'Guardian', 'Master'],
        default: 'Seedling'
      },
      currentStreak: { type: Number, default: 0, min: 0 },
      longestStreak: { type: Number, default: 0, min: 0 },
      lastActiveDate: { type: String, default: null }
    },
    lastLoginAt: {
      type: Date,
      default: null
    }
  },
  {
    timestamps: true
  }
);

userSchema.index({ createdAt: -1 });

userSchema.methods.toSafeJSON = function toSafeJSON() {
  return {
    id: this._id,
    name: this.name,
    email: this.email,
    avatarAnimal: this.avatarAnimal,
    gamification: this.gamification,
    lastLoginAt: this.lastLoginAt,
    createdAt: this.createdAt
  };
};

module.exports = mongoose.model('User', userSchema);
module.exports.ANIMAL_TYPES = ANIMAL_TYPES;
