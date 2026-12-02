const asyncHandler = require('../utils/asyncHandler');
const sessionService = require('../services/sessionService');

const createSession = asyncHandler(async (req, res) => {
  const result = await sessionService.createSession(req.user.id, req.body);
  res.status(result.duplicate ? 200 : 201).json({ success: true, data: result });
});

const listSessions = asyncHandler(async (req, res) => {
  const sessions = await sessionService.listSessions(req.user.id, req.query);
  res.status(200).json({ success: true, data: { sessions } });
});

const getTodaySessions = asyncHandler(async (req, res) => {
  const data = await sessionService.getTodaySessions(req.user.id, req.query.date);
  res.status(200).json({ success: true, data });
});

module.exports = {
  createSession,
  listSessions,
  getTodaySessions
};
