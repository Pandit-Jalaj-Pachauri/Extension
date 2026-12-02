const UserSettings = require('../models/UserSettings');
const User = require('../models/User');
const { ANIMAL_TYPES } = require('../models/User');

async function getSettings(userId) {
  let settings = await UserSettings.findOne({ userId }).lean();
  if (!settings) {
    settings = (await UserSettings.create({ userId })).toObject();
  }
  return settings;
}

async function updateSettings(userId, payload) {
  const updates = {};

  if (payload.dailyFocusGoalMinutes !== undefined) {
    const val = Number(payload.dailyFocusGoalMinutes);
    if (Number.isFinite(val)) updates.dailyFocusGoalMinutes = Math.min(720, Math.max(15, Math.round(val)));
  }
  if (payload.preferredFocusMinutes !== undefined) {
    const val = Number(payload.preferredFocusMinutes);
    if (Number.isFinite(val)) updates.preferredFocusMinutes = Math.min(180, Math.max(5, Math.round(val)));
  }
  if (payload.preferredBreakMinutes !== undefined) {
    const val = Number(payload.preferredBreakMinutes);
    if (Number.isFinite(val)) updates.preferredBreakMinutes = Math.min(60, Math.max(1, Math.round(val)));
  }
  if (payload.idleThresholdSeconds !== undefined) {
    const val = Number(payload.idleThresholdSeconds);
    if (Number.isFinite(val)) updates.idleThresholdSeconds = Math.min(600, Math.max(15, Math.round(val)));
  }
  if (['cream-pastel', 'lavender-dream', 'mint-breeze'].includes(payload.theme)) {
    updates.theme = payload.theme;
  }
  if (ANIMAL_TYPES.includes(payload.favoriteAnimal)) {
    updates.favoriteAnimal = payload.favoriteAnimal;
    await User.updateOne({ _id: userId }, { $set: { avatarAnimal: payload.favoriteAnimal } });
  }
  if (typeof payload.gamificationEnabled === 'boolean') {
    updates.gamificationEnabled = payload.gamificationEnabled;
  }
  if (typeof payload.blockerEnabled === 'boolean') {
    updates.blockerEnabled = payload.blockerEnabled;
  }
  if (typeof payload.autoBlockDuringFocus === 'boolean') {
    updates.autoBlockDuringFocus = payload.autoBlockDuringFocus;
  }
  if (payload.notifications && typeof payload.notifications === 'object') {
    if (typeof payload.notifications.focusComplete === 'boolean') {
      updates['notifications.focusComplete'] = payload.notifications.focusComplete;
    }
    if (typeof payload.notifications.limitWarning === 'boolean') {
      updates['notifications.limitWarning'] = payload.notifications.limitWarning;
    }
    if (typeof payload.notifications.limitReached === 'boolean') {
      updates['notifications.limitReached'] = payload.notifications.limitReached;
    }
    if (typeof payload.notifications.dailySummary === 'boolean') {
      updates['notifications.dailySummary'] = payload.notifications.dailySummary;
    }
  }
  if (payload.timezoneOffsetMinutes !== undefined && Number.isFinite(Number(payload.timezoneOffsetMinutes))) {
    updates.timezoneOffsetMinutes = Number(payload.timezoneOffsetMinutes);
  }

  const settings = await UserSettings.findOneAndUpdate(
    { userId },
    { $set: updates, $setOnInsert: { userId } },
    { upsert: true, new: true, runValidators: true }
  ).lean();

  return settings;
}

module.exports = {
  getSettings,
  updateSettings
};
