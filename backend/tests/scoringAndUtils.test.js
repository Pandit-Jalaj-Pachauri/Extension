const test = require('node:test');
const assert = require('node:assert/strict');
const { computeProductivityScore } = require('../services/scoringService');
const { normalizeDomain, getDefaultCategoryForDomain } = require('../utils/defaultCategories');
const { isValidDateString, addDays, getDateRange } = require('../utils/dateUtils');

test('Domain normalization and default categorization', () => {
  assert.equal(normalizeDomain('https://WWW.GitHub.com/user/repo?tab=1'), 'github.com');
  assert.equal(normalizeDomain('http://leetcode.com:443/problems'), 'leetcode.com');
  assert.equal(getDefaultCategoryForDomain('github.com'), 'productive');
  assert.equal(getDefaultCategoryForDomain('gist.github.com'), 'productive');
  assert.equal(getDefaultCategoryForDomain('docs.python.org'), 'productive');
  assert.equal(getDefaultCategoryForDomain('mit.edu'), 'productive');
  assert.equal(getDefaultCategoryForDomain('instagram.com'), 'distracting');
  assert.equal(getDefaultCategoryForDomain('youtube.com'), 'neutral');
  assert.equal(getDefaultCategoryForDomain('unknown-random-site.xyz'), 'neutral');
});

test('Date helpers handle YYYY-MM-DD arithmetic cleanly', () => {
  assert.equal(isValidDateString('2026-11-29'), true);
  assert.equal(isValidDateString('2026-02-30'), false);
  assert.equal(isValidDateString('not-a-date'), false);
  assert.equal(addDays('2026-11-29', -6), '2026-11-23');
  assert.deepEqual(getDateRange('2026-11-29', 3), ['2026-11-27', '2026-11-28', '2026-11-29']);
});

test('Productivity score refuses to award high score on insufficient data', () => {
  const result = computeProductivityScore({
    productiveSeconds: 120,
    distractingSeconds: 0,
    neutralSeconds: 0,
    focusMinutes: 0,
    completedSessions: 0,
    startedSessions: 0
  });
  assert.equal(result.insufficientData, true);
  assert.equal(result.score, 0);
});

test('Productivity score rewards genuine productive work + focus sessions and penalizes distractions', () => {
  const strongDay = computeProductivityScore({
    productiveSeconds: 5400, // 90m
    distractingSeconds: 300, // 5m
    neutralSeconds: 600,     // 10m
    focusMinutes: 90,
    completedSessions: 3,
    startedSessions: 3,
    dailyFocusGoalMinutes: 90,
    recentProductiveDays: 5
  });

  const distractedDay = computeProductivityScore({
    productiveSeconds: 1200, // 20m
    distractingSeconds: 5400, // 90m
    neutralSeconds: 600,
    focusMinutes: 0,
    completedSessions: 0,
    startedSessions: 2,
    dailyFocusGoalMinutes: 90,
    recentProductiveDays: 1,
    topDistractingDomain: 'instagram.com'
  });

  assert.equal(strongDay.insufficientData, false);
  assert.ok(strongDay.score >= 85 && strongDay.score <= 100);
  assert.ok(distractedDay.score < 35);
  assert.ok(strongDay.score > distractedDay.score);
  assert.ok(distractedDay.suggestions.some((s) => s.includes('instagram.com')));
});

test('Productivity score applies excess screen time penalty after 8 hours', () => {
  const balanced = computeProductivityScore({
    productiveSeconds: 3600 * 4, // 4h
    distractingSeconds: 0,
    neutralSeconds: 0,
    focusMinutes: 90,
    completedSessions: 2,
    startedSessions: 2,
    dailyFocusGoalMinutes: 90,
    recentProductiveDays: 5
  });

  const marathon = computeProductivityScore({
    productiveSeconds: 3600 * 11, // 11h excessive browsing
    distractingSeconds: 0,
    neutralSeconds: 0,
    focusMinutes: 90,
    completedSessions: 2,
    startedSessions: 2,
    dailyFocusGoalMinutes: 90,
    recentProductiveDays: 5
  });

  assert.ok(marathon.breakdown.excessScreenPenalty > 0);
  assert.ok(marathon.score < balanced.score);
});
