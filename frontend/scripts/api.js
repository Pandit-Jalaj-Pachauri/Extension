import { STORAGE_KEYS, DEFAULT_API_BASE_URL, getStorage, setStorage, removeStorage } from './storage.js';

export class ApiError extends Error {
  constructor(message, { status = 0, code = 'UNKNOWN_ERROR', isNetworkError = false, isAuthError = false } = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.isNetworkError = isNetworkError;
    this.isAuthError = isAuthError;
  }
}

export async function getApiBaseUrl() {
  const { [STORAGE_KEYS.API_BASE_URL]: apiBaseUrl } = await getStorage(STORAGE_KEYS.API_BASE_URL);
  return (apiBaseUrl || DEFAULT_API_BASE_URL).replace(/\/+$/, '');
}

export async function setApiBaseUrl(url) {
  const clean = String(url || DEFAULT_API_BASE_URL).trim().replace(/\/+$/, '');
  await setStorage({ [STORAGE_KEYS.API_BASE_URL]: clean });
  return clean;
}

export async function apiRequest(path, { method = 'GET', body = null, auth = true, timeoutMs = 8000 } = {}) {
  const baseUrl = await getApiBaseUrl();
  const headers = { 'Content-Type': 'application/json' };

  if (auth) {
    const { [STORAGE_KEYS.AUTH_TOKEN]: token } = await getStorage(STORAGE_KEYS.AUTH_TOKEN);
    if (!token) {
      throw new ApiError('You are not signed in.', {
        status: 401,
        code: 'NO_TOKEN',
        isAuthError: true
      });
    }
    headers.Authorization = `Bearer ${token}`;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let response;
  try {
    response = await fetch(`${baseUrl}${path}`, {
      method,
      headers,
      body: body !== null ? JSON.stringify(body) : undefined,
      signal: controller.signal
    });
  } catch (err) {
    clearTimeout(timer);
    throw new ApiError(
      err.name === 'AbortError'
        ? 'Backend server timed out. Changes are saved locally and will sync later.'
        : 'Cannot reach SyncFocus backend server. Working in offline mode.',
      { status: 0, code: 'NETWORK_ERROR', isNetworkError: true }
    );
  } finally {
    clearTimeout(timer);
  }

  let json = null;
  try {
    json = await response.json();
  } catch {
    json = null;
  }

  if (!response.ok) {
    const errorCode = json?.error?.code || 'API_ERROR';
    const errorMsg = json?.error?.message || `Request failed with status ${response.status}`;

    if (response.status === 401) {
      await setStorage({ [STORAGE_KEYS.AUTH_EXPIRED]: true });
      if (errorCode === 'TOKEN_EXPIRED' || errorCode === 'INVALID_TOKEN' || errorCode === 'USER_NOT_FOUND') {
        await removeStorage(STORAGE_KEYS.AUTH_TOKEN);
      }
      throw new ApiError(errorMsg, { status: 401, code: errorCode, isAuthError: true });
    }

    throw new ApiError(errorMsg, { status: response.status, code: errorCode });
  }

  return json?.data !== undefined ? json.data : json;
}

export const api = {
  health: () => apiRequest('/health', { auth: false }),
  register: (payload) => apiRequest('/auth/register', { method: 'POST', body: payload, auth: false }),
  login: (payload) => apiRequest('/auth/login', { method: 'POST', body: payload, auth: false }),
  me: () => apiRequest('/auth/me'),
  logout: () => apiRequest('/auth/logout', { method: 'POST' }),
  exportData: () => apiRequest('/auth/export'),
  deleteAccount: () => apiRequest('/auth/account', { method: 'DELETE' }),

  recordActivity: (payload) => apiRequest('/activity', { method: 'POST', body: payload }),
  recordBulkActivities: (events) => apiRequest('/activity/bulk', { method: 'POST', body: { events } }),
  getDailyActivity: (date) => apiRequest(`/activity/daily?date=${encodeURIComponent(date)}`),

  getTodayAnalytics: (date) => apiRequest(`/analytics/today?date=${encodeURIComponent(date)}`),
  getOverviewAnalytics: (days, endDate) =>
    apiRequest(`/analytics/overview?days=${days}&endDate=${encodeURIComponent(endDate)}`),
  getWebsiteAnalytics: (days, endDate) =>
    apiRequest(`/analytics/websites?days=${days}&endDate=${encodeURIComponent(endDate)}`),
  getTrendsAnalytics: (days, endDate) =>
    apiRequest(`/analytics/trends?days=${days}&endDate=${encodeURIComponent(endDate)}`),

  getTodayScore: (date) => apiRequest(`/score/today?date=${encodeURIComponent(date)}`),
  getScoreHistory: (days, endDate) =>
    apiRequest(`/score/history?days=${days}&endDate=${encodeURIComponent(endDate)}`),
  getScoreBreakdown: (date) => apiRequest(`/score/breakdown?date=${encodeURIComponent(date)}`),

  getFocusRecommendations: (endDate) =>
    apiRequest(`/focus/recommendations?endDate=${encodeURIComponent(endDate)}`),
  applyFocusRecommendations: (payload) =>
    apiRequest('/focus/recommendations/apply', { method: 'POST', body: payload }),

  createSession: (payload) => apiRequest('/sessions', { method: 'POST', body: payload }),
  listSessions: (limit = 50) => apiRequest(`/sessions?limit=${limit}`),
  getTodaySessions: (date) => apiRequest(`/sessions/today?date=${encodeURIComponent(date)}`),

  getWeeklySummary: (weekOffset = 0, endDate) =>
    apiRequest(`/weekly/summary?weekOffset=${weekOffset}&endDate=${encodeURIComponent(endDate)}`),

  getCategories: () => apiRequest('/websites/categories'),
  upsertCategory: (payload) => apiRequest('/websites/categories', { method: 'POST', body: payload }),
  updateCategory: (id, payload) =>
    apiRequest(`/websites/categories/${encodeURIComponent(id)}`, { method: 'PUT', body: payload }),
  deleteCategory: (id, date) =>
    apiRequest(`/websites/categories/${encodeURIComponent(id)}?date=${encodeURIComponent(date || '')}`, {
      method: 'DELETE'
    }),

  getLimits: (date) => apiRequest(`/limits?date=${encodeURIComponent(date)}`),
  upsertLimit: (payload) => apiRequest('/limits', { method: 'POST', body: payload }),
  updateLimit: (id, payload) =>
    apiRequest(`/limits/${encodeURIComponent(id)}`, { method: 'PUT', body: payload }),
  deleteLimit: (id) =>
    apiRequest(`/limits/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  getAchievements: () => apiRequest('/achievements'),
  checkAchievements: (date) => apiRequest('/achievements/check', { method: 'POST', body: { date } }),

  getSettings: () => apiRequest('/settings'),
  updateSettings: (payload) => apiRequest('/settings', { method: 'PUT', body: payload })
};
