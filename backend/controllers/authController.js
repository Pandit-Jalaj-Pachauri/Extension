const asyncHandler = require('../utils/asyncHandler');
const authService = require('../services/authService');

const register = asyncHandler(async (req, res) => {
  const { name, email, password, avatarAnimal } = req.body;
  const result = await authService.registerUser({ name, email, password, avatarAnimal });
  res.status(201).json({ success: true, data: result });
});

const login = asyncHandler(async (req, res) => {
  const { email, password } = req.body;
  const result = await authService.loginUser({ email, password });
  res.status(200).json({ success: true, data: result });
});

const getMe = asyncHandler(async (req, res) => {
  const user = await authService.getCurrentUser(req.user.id);
  res.status(200).json({ success: true, data: { user } });
});

const logout = asyncHandler(async (req, res) => {
  res.status(200).json({
    success: true,
    data: { message: 'Logged out successfully. Discard token on client.' }
  });
});

const exportData = asyncHandler(async (req, res) => {
  const data = await authService.exportAllUserData(req.user.id);
  res.status(200).json({ success: true, data });
});

const deleteAccount = asyncHandler(async (req, res) => {
  const result = await authService.deleteUserAccountAndData(req.user.id);
  res.status(200).json({ success: true, data: result });
});

module.exports = {
  register,
  login,
  getMe,
  logout,
  exportData,
  deleteAccount
};
