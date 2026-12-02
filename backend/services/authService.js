const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { ANIMAL_TYPES } = require('../models/User');
const UserSettings = require('../models/UserSettings');
const Activity = require('../models/Activity');
const DailyProductivity = require('../models/DailyProductivity');
const FocusSession = require('../models/FocusSession');
const WebsiteCategory = require('../models/WebsiteCategory');
const WebsiteLimit = require('../models/WebsiteLimit');
const ProductivityScore = require('../models/ProductivityScore');
const Achievement = require('../models/Achievement');
const AppError = require('../utils/AppError');
const { getJwtSecret } = require('../middleware/authMiddleware');

function signToken(user) {
  return jwt.sign(
    {
      sub: user._id.toString(),
      email: user.email
    },
    getJwtSecret(),
    { expiresIn: process.env.JWT_EXPIRES_IN || '7d' }
  );
}

async function registerUser({ name, email, password, avatarAnimal }) {
  const normalizedEmail = String(email || '').trim().toLowerCase();
  if (!name || String(name).trim().length < 2) {
    throw new AppError('Name must be at least 2 characters long.', 400, 'VALIDATION_ERROR');
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
    throw new AppError('Please provide a valid email address.', 400, 'VALIDATION_ERROR');
  }
  if (!password || String(password).length < 6) {
    throw new AppError('Password must be at least 6 characters long.', 400, 'VALIDATION_ERROR');
  }

  const existing = await User.findOne({ email: normalizedEmail });
  if (existing) {
    throw new AppError('An account with this email already exists.', 409, 'EMAIL_EXISTS');
  }

  const chosenAnimal = ANIMAL_TYPES.includes(avatarAnimal) ? avatarAnimal : 'panda';
  const passwordHash = await bcrypt.hash(String(password), 10);

  const user = await User.create({
    name: String(name).trim(),
    email: normalizedEmail,
    passwordHash,
    avatarAnimal: chosenAnimal,
    lastLoginAt: new Date()
  });

  await UserSettings.create({
    userId: user._id,
    favoriteAnimal: chosenAnimal
  });

  const token = signToken(user);
  return {
    token,
    user: user.toSafeJSON()
  };
}

async function loginUser({ email, password }) {
  const normalizedEmail = String(email || '').trim().toLowerCase();
  if (!normalizedEmail || !password) {
    throw new AppError('Email and password are required.', 400, 'VALIDATION_ERROR');
  }

  const user = await User.findOne({ email: normalizedEmail }).select('+passwordHash');
  if (!user) {
    throw new AppError('Invalid email or password.', 401, 'INVALID_CREDENTIALS');
  }

  const isMatch = await bcrypt.compare(String(password), user.passwordHash);
  if (!isMatch) {
    throw new AppError('Invalid email or password.', 401, 'INVALID_CREDENTIALS');
  }

  user.lastLoginAt = new Date();
  await user.save();

  const token = signToken(user);
  return {
    token,
    user: user.toSafeJSON()
  };
}

async function getCurrentUser(userId) {
  const user = await User.findById(userId);
  if (!user) {
    throw new AppError('User not found', 404, 'USER_NOT_FOUND');
  }
  return user.toSafeJSON();
}

async function exportAllUserData(userId) {
  const [
    user,
    settings,
    categories,
    limits,
    activities,
    focusSessions,
    dailyProductivity,
    productivityScores,
    achievements
  ] = await Promise.all([
    User.findById(userId).lean(),
    UserSettings.findOne({ userId }).lean(),
    WebsiteCategory.find({ userId }).lean(),
    WebsiteLimit.find({ userId }).lean(),
    Activity.find({ userId }).sort({ date: -1, hour: -1 }).lean(),
    FocusSession.find({ userId }).sort({ startedAt: -1 }).lean(),
    DailyProductivity.find({ userId }).sort({ date: -1 }).lean(),
    ProductivityScore.find({ userId }).sort({ date: -1 }).lean(),
    Achievement.find({ userId }).sort({ unlockedAt: -1 }).lean()
  ]);

  if (!user) {
    throw new AppError('User not found', 404, 'USER_NOT_FOUND');
  }

  delete user.passwordHash;

  return {
    exportedAt: new Date().toISOString(),
    app: 'SyncFocus',
    user,
    settings,
    websiteCategories: categories,
    websiteLimits: limits,
    activities,
    focusSessions,
    dailyProductivity,
    productivityScores,
    achievements
  };
}

async function deleteUserAccountAndData(userId) {
  const user = await User.findById(userId);
  if (!user) {
    throw new AppError('User not found', 404, 'USER_NOT_FOUND');
  }

  await Promise.all([
    Activity.deleteMany({ userId }),
    DailyProductivity.deleteMany({ userId }),
    FocusSession.deleteMany({ userId }),
    WebsiteCategory.deleteMany({ userId }),
    WebsiteLimit.deleteMany({ userId }),
    ProductivityScore.deleteMany({ userId }),
    Achievement.deleteMany({ userId }),
    UserSettings.deleteMany({ userId })
  ]);

  await User.deleteOne({ _id: userId });

  return { deleted: true, email: user.email };
}

module.exports = {
  registerUser,
  loginUser,
  getCurrentUser,
  exportAllUserData,
  deleteUserAccountAndData
};
