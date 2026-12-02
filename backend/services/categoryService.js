const WebsiteCategory = require('../models/WebsiteCategory');
const {
  DEFAULT_DOMAIN_CATEGORIES,
  normalizeDomain,
  getDefaultCategoryForDomain
} = require('../utils/defaultCategories');
const AppError = require('../utils/AppError');

const VALID_CATEGORIES = ['productive', 'distracting', 'neutral'];

async function getUserCategoryMap(userId) {
  const userRules = await WebsiteCategory.find({ userId }).lean();
  const map = new Map();
  for (const rule of userRules) {
    map.set(rule.domain, rule);
  }
  return map;
}

function resolveCategoryWithMap(rawDomain, userMap) {
  const domain = normalizeDomain(rawDomain);
  if (!domain) return 'neutral';

  if (userMap && userMap.has(domain)) {
    return userMap.get(domain).category;
  }

  // Check parent domain overrides if user set e.g. youtube.com
  const parts = domain.split('.');
  for (let i = 1; i < parts.length - 1; i += 1) {
    const parent = parts.slice(i).join('.');
    if (userMap && userMap.has(parent)) {
      return userMap.get(parent).category;
    }
  }

  return getDefaultCategoryForDomain(domain);
}

async function resolveDomainCategory(userId, rawDomain) {
  const userMap = await getUserCategoryMap(userId);
  return resolveCategoryWithMap(rawDomain, userMap);
}

async function listCategories(userId) {
  const userRules = await WebsiteCategory.find({ userId }).sort({ domain: 1 }).lean();
  const userDomains = new Set(userRules.map((r) => r.domain));

  const defaults = Object.entries(DEFAULT_DOMAIN_CATEGORIES)
    .filter(([domain]) => !userDomains.has(domain))
    .map(([domain, category]) => ({
      id: null,
      domain,
      category,
      isBlocked: false,
      blockDuringFocus: category === 'distracting',
      source: 'default',
      isOverride: false
    }));

  const overrides = userRules.map((rule) => ({
    id: rule._id,
    domain: rule.domain,
    category: rule.category,
    isBlocked: Boolean(rule.isBlocked),
    blockDuringFocus: Boolean(rule.blockDuringFocus),
    source: 'user',
    isOverride: true,
    updatedAt: rule.updatedAt
  }));

  return {
    overrides,
    defaults,
    all: [...overrides, ...defaults]
  };
}

async function upsertCategory(userId, payload) {
  const domain = normalizeDomain(payload.domain);
  if (!domain || !domain.includes('.')) {
    throw new AppError('Please provide a valid domain name (e.g. github.com)', 400, 'INVALID_DOMAIN');
  }

  const category = payload.category || getDefaultCategoryForDomain(domain);
  if (!VALID_CATEGORIES.includes(category)) {
    throw new AppError(
      `Category must be one of: ${VALID_CATEGORIES.join(', ')}`,
      400,
      'INVALID_CATEGORY'
    );
  }

  const update = {
    category,
    source: 'user'
  };

  if (typeof payload.isBlocked === 'boolean') {
    update.isBlocked = payload.isBlocked;
  }
  if (typeof payload.blockDuringFocus === 'boolean') {
    update.blockDuringFocus = payload.blockDuringFocus;
  }

  const record = await WebsiteCategory.findOneAndUpdate(
    { userId, domain },
    {
      $set: update,
      $setOnInsert: { userId, domain }
    },
    { upsert: true, new: true, runValidators: true }
  );

  return record;
}

async function updateCategoryById(userId, id, payload) {
  const record = await WebsiteCategory.findOne({ _id: id, userId });
  if (!record) {
    throw new AppError('Website category rule not found', 404, 'NOT_FOUND');
  }

  if (payload.category !== undefined) {
    if (!VALID_CATEGORIES.includes(payload.category)) {
      throw new AppError(
        `Category must be one of: ${VALID_CATEGORIES.join(', ')}`,
        400,
        'INVALID_CATEGORY'
      );
    }
    record.category = payload.category;
  }
  if (typeof payload.isBlocked === 'boolean') {
    record.isBlocked = payload.isBlocked;
  }
  if (typeof payload.blockDuringFocus === 'boolean') {
    record.blockDuringFocus = payload.blockDuringFocus;
  }
  if (payload.domain) {
    const normalized = normalizeDomain(payload.domain);
    if (!normalized || !normalized.includes('.')) {
      throw new AppError('Invalid domain name', 400, 'INVALID_DOMAIN');
    }
    record.domain = normalized;
  }

  await record.save();
  return record;
}

async function deleteCategoryById(userId, id) {
  const deleted = await WebsiteCategory.findOneAndDelete({ _id: id, userId });
  if (!deleted) {
    throw new AppError('Website category rule not found', 404, 'NOT_FOUND');
  }
  return deleted;
}

async function getBlockedDomains(userId) {
  const rules = await WebsiteCategory.find({
    userId,
    $or: [{ isBlocked: true }, { blockDuringFocus: true }]
  }).lean();
  return rules;
}

module.exports = {
  VALID_CATEGORIES,
  getUserCategoryMap,
  resolveCategoryWithMap,
  resolveDomainCategory,
  listCategories,
  upsertCategory,
  updateCategoryById,
  deleteCategoryById,
  getBlockedDomains
};
