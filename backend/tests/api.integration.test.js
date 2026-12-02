const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const app = require('../app');
const { connectDB, disconnectDB } = require('../config/db');
const { addDays, getTodayDateString } = require('../utils/dateUtils');

const TEST_MONGO_URI = process.env.TEST_MONGODB_URI || 'mongodb://127.0.0.1:27017/syncfocus_test';

let dbAvailable = false;

test.before(async () => {
  process.env.NODE_ENV = 'test';
  try {
    await connectDB(TEST_MONGO_URI);
    await require('mongoose').connection.db.dropDatabase();
    dbAvailable = true;
  } catch (err) {
    console.warn('Skipping DB integration tests (MongoDB not reachable):', err.message);
  }
});

test.after(async () => {
  if (dbAvailable) {
    await require('mongoose').connection.db.dropDatabase();
    await disconnectDB();
  }
});

test('Full end-to-end SyncFocus API workflow', async (t) => {
  if (!dbAvailable) {
    t.skip('MongoDB instance not available');
    return;
  }

  const today = getTodayDateString();
  const yesterday = addDays(today, -1);
  const twoDaysAgo = addDays(today, -2);

  // 1. Health endpoint
  const healthRes = await request(app).get('/api/health');
  assert.equal(healthRes.status, 200);
  assert.equal(healthRes.body.database.connected, true);

  // 2. Register & Login
  const regRes = await request(app)
    .post('/api/auth/register')
    .send({
      name: 'Test Panda',
      email: 'panda@syncfocus.test',
      password: 'password123',
      avatarAnimal: 'panda'
    });
  assert.equal(regRes.status, 201);
  assert.ok(regRes.body.data.token);
  const token = regRes.body.data.token;
  const auth = { Authorization: `Bearer ${token}` };

  // Protected route rejects unauthenticated
  const unauthRes = await request(app).get('/api/auth/me');
  assert.equal(unauthRes.status, 401);

  const meRes = await request(app).get('/api/auth/me').set(auth);
  assert.equal(meRes.status, 200);
  assert.equal(meRes.body.data.user.email, 'panda@syncfocus.test');

  // 3. Insufficient data onboarding check for Adaptive Focus & Score
  const emptyScore = await request(app).get(`/api/score/today?date=${today}`).set(auth);
  assert.equal(emptyScore.status, 200);
  assert.equal(emptyScore.body.data.insufficientData, true);
  assert.equal(emptyScore.body.data.score, 0);

  const emptyFocus = await request(app).get(`/api/focus/recommendations?endDate=${today}`).set(auth);
  assert.equal(emptyFocus.status, 200);
  assert.equal(emptyFocus.body.data.isOnboarding, true);

  // 4. Bulk activity sync + idempotency (duplicate eventId prevention)
  const events = [
    {
      eventId: 'evt-1',
      domain: 'github.com',
      durationSeconds: 1800,
      visitCount: 4,
      date: today,
      hour: 10
    },
    {
      eventId: 'evt-2',
      domain: 'instagram.com',
      durationSeconds: 600,
      visitCount: 3,
      date: today,
      hour: 21
    },
    {
      eventId: 'evt-3',
      domain: 'youtube.com',
      durationSeconds: 900,
      visitCount: 2,
      date: yesterday,
      hour: 11
    },
    {
      eventId: 'evt-4',
      domain: 'leetcode.com',
      durationSeconds: 2400,
      visitCount: 5,
      date: twoDaysAgo,
      hour: 9
    }
  ];

  const bulk1 = await request(app).post('/api/activity/bulk').set(auth).send({ events });
  assert.equal(bulk1.status, 201);
  assert.equal(bulk1.body.data.insertedCount, 4);

  // Re-sending same events must NOT duplicate
  const bulk2 = await request(app).post('/api/activity/bulk').set(auth).send({ events });
  assert.equal(bulk2.status, 201);
  assert.equal(bulk2.body.data.insertedCount, 0);
  assert.equal(bulk2.body.data.duplicateCount, 4);

  // 5. Focus Sessions + Achievements
  const sessRes = await request(app).post('/api/sessions').set(auth).send({
    clientSessionId: 'sess-1',
    date: today,
    plannedMinutes: 25,
    actualMinutes: 25,
    actualSeconds: 1500,
    status: 'completed',
    startedAt: new Date(Date.now() - 1500 * 1000).toISOString(),
    endedAt: new Date().toISOString()
  });
  assert.equal(sessRes.status, 201);
  assert.ok(sessRes.body.data.newlyUnlockedAchievements.some((a) => a.code === 'first_focus'));

  // 6. Category change updates analytics dynamically
  const todayAnalytics1 = await request(app).get(`/api/analytics/today?date=${today}`).set(auth);
  assert.equal(todayAnalytics1.status, 200);
  assert.equal(todayAnalytics1.body.data.totals.productiveSeconds, 1800);

  // Override youtube.com to distracting and verify yesterday/overview reflects it
  const catRes = await request(app).post('/api/websites/categories').set(auth).send({
    domain: 'youtube.com',
    category: 'distracting',
    blockDuringFocus: true,
    date: today
  });
  assert.equal(catRes.status, 201);

  const overview = await request(app).get(`/api/analytics/overview?days=7&endDate=${today}`).set(auth);
  assert.equal(overview.status, 200);
  assert.equal(overview.body.data.totals.distractingSeconds, 1500); // 600 instagram + 900 youtube

  // 7. Productivity Score Breakdown & Comparison
  const scoreRes = await request(app).get(`/api/score/breakdown?date=${today}`).set(auth);
  assert.equal(scoreRes.status, 200);
  assert.equal(scoreRes.body.data.insufficientData, false);
  assert.ok(scoreRes.body.data.score > 0);
  assert.ok(scoreRes.body.data.breakdown.focusCompletionScore > 0);

  // 8. Adaptive Focus Recommendations (now has enough data)
  const recRes = await request(app).get(`/api/focus/recommendations?endDate=${today}`).set(auth);
  assert.equal(recRes.status, 200);
  assert.equal(recRes.body.data.isOnboarding, false);
  assert.ok(recRes.body.data.recommendedBlockDomains.includes('instagram.com'));

  const applyRes = await request(app).post('/api/focus/recommendations/apply').set(auth).send({});
  assert.equal(applyRes.status, 200);
  assert.equal(applyRes.body.data.applied, true);

  // 9. Weekly Report with < 7 days of data
  const weeklyRes = await request(app).get(`/api/weekly/summary?endDate=${today}`).set(auth);
  assert.equal(weeklyRes.status, 200);
  assert.equal(weeklyRes.body.data.period.isPartialWeek, true);
  assert.equal(weeklyRes.body.data.period.availableDaysCount, 3);
  assert.equal(weeklyRes.body.data.comparison.hasPreviousWeekData, false);

  // 10. Website Limits + usage tracking
  const limitRes = await request(app).post('/api/limits').set(auth).send({
    domain: 'instagram.com',
    dailyLimitMinutes: 15,
    blockOnExceed: true
  });
  assert.equal(limitRes.status, 201);

  const limitsList = await request(app).get(`/api/limits?date=${today}`).set(auth);
  assert.equal(limitsList.status, 200);
  const igLimit = limitsList.body.data.limits.find((l) => l.domain === 'instagram.com');
  assert.equal(igLimit.consumedMinutes, 10);
  assert.equal(igLimit.remainingMinutes, 5);

  // 11. Settings update
  const settingsRes = await request(app).put('/api/settings').set(auth).send({
    dailyFocusGoalMinutes: 120,
    theme: 'lavender-dream',
    favoriteAnimal: 'owl'
  });
  assert.equal(settingsRes.status, 200);
  assert.equal(settingsRes.body.data.settings.theme, 'lavender-dream');

  // 12. Data Export & Account Deletion
  const exportRes = await request(app).get('/api/auth/export').set(auth);
  assert.equal(exportRes.status, 200);
  assert.equal(exportRes.body.data.activities.length, 4);
  assert.equal(exportRes.body.data.user.passwordHash, undefined);

  const deleteRes = await request(app).delete('/api/auth/account').set(auth);
  assert.equal(deleteRes.status, 200);
  assert.equal(deleteRes.body.data.deleted, true);

  const postDeleteMe = await request(app).get('/api/auth/me').set(auth);
  assert.equal(postDeleteMe.status, 401);
});
