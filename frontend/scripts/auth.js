import { api } from './api.js';
import { STORAGE_KEYS, getStorage, setStorage, removeStorage } from './storage.js';

export async function getAuthState() {
  const data = await getStorage([
    STORAGE_KEYS.AUTH_TOKEN,
    STORAGE_KEYS.AUTH_USER,
    STORAGE_KEYS.AUTH_EXPIRED
  ]);
  return {
    isAuthenticated: Boolean(data[STORAGE_KEYS.AUTH_TOKEN]),
    token: data[STORAGE_KEYS.AUTH_TOKEN] || null,
    user: data[STORAGE_KEYS.AUTH_USER] || null,
    expired: Boolean(data[STORAGE_KEYS.AUTH_EXPIRED])
  };
}

export async function saveSession({ token, user }) {
  await setStorage({
    [STORAGE_KEYS.AUTH_TOKEN]: token,
    [STORAGE_KEYS.AUTH_USER]: user,
    [STORAGE_KEYS.AUTH_EXPIRED]: false
  });
}

export async function registerUser({ name, email, password, avatarAnimal }) {
  const data = await api.register({ name, email, password, avatarAnimal });
  await saveSession(data);
  try {
    await chrome.runtime.sendMessage({ type: 'AUTH_CHANGED', authenticated: true });
  } catch {
    // Service worker may not need immediate wakeup if called outside extension
  }
  return data.user;
}

export async function loginUser({ email, password }) {
  const data = await api.login({ email, password });
  await saveSession(data);
  try {
    await chrome.runtime.sendMessage({ type: 'AUTH_CHANGED', authenticated: true });
  } catch {
    // Ignore if SW unavailable
  }
  return data.user;
}

export async function logoutUser() {
  try {
    await api.logout();
  } catch {
    // Always clear local auth even if offline
  }
  await removeStorage([STORAGE_KEYS.AUTH_TOKEN, STORAGE_KEYS.AUTH_USER, STORAGE_KEYS.AUTH_EXPIRED]);
  try {
    await chrome.runtime.sendMessage({ type: 'AUTH_CHANGED', authenticated: false });
  } catch {
    // Ignore
  }
}

export async function refreshCurrentUser() {
  const data = await api.me();
  if (data?.user) {
    await setStorage({
      [STORAGE_KEYS.AUTH_USER]: data.user,
      [STORAGE_KEYS.AUTH_EXPIRED]: false
    });
  }
  return data?.user || null;
}
