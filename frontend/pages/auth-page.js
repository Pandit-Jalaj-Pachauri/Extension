import { loginUser, registerUser } from '../scripts/auth.js';
import { getApiBaseUrl, setApiBaseUrl } from '../scripts/api.js';
import { getAnimalAssetPath } from '../scripts/storage.js';

document.addEventListener('DOMContentLoaded', async () => {
  const alertEl = document.getElementById('authAlert');
  const apiUrlInput = document.getElementById('apiUrl');
  const loginForm = document.getElementById('loginForm');
  const registerForm = document.getElementById('registerForm');
  const animalSelect = document.getElementById('avatarAnimal');
  const previewImg = document.getElementById('previewAnimalImg');

  if (apiUrlInput) {
    apiUrlInput.value = await getApiBaseUrl();
  }

  if (animalSelect && previewImg) {
    animalSelect.addEventListener('change', () => {
      previewImg.src = getAnimalAssetPath(animalSelect.value);
    });
  }

  function showError(msg) {
    alertEl.textContent = msg;
    alertEl.classList.remove('hidden');
  }

  if (loginForm) {
    loginForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      alertEl.classList.add('hidden');
      const btn = document.getElementById('submitBtn');
      btn.disabled = true;
      btn.textContent = 'Signing in...';

      try {
        if (apiUrlInput?.value) await setApiBaseUrl(apiUrlInput.value);
        await loginUser({
          email: document.getElementById('email').value.trim(),
          password: document.getElementById('password').value
        });
        window.location.href = chrome.runtime.getURL('dashboard/dashboard.html');
      } catch (err) {
        showError(err.message || 'Unable to sign in.');
      } finally {
        btn.disabled = false;
        btn.textContent = 'Sign In';
      }
    });
  }

  if (registerForm) {
    registerForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      alertEl.classList.add('hidden');
      const btn = document.getElementById('submitBtn');
      btn.disabled = true;
      btn.textContent = 'Creating account...';

      try {
        if (apiUrlInput?.value) await setApiBaseUrl(apiUrlInput.value);
        await registerUser({
          name: document.getElementById('name').value.trim(),
          email: document.getElementById('email').value.trim(),
          password: document.getElementById('password').value,
          avatarAnimal: animalSelect?.value || 'panda'
        });
        window.location.href = chrome.runtime.getURL('dashboard/dashboard.html');
      } catch (err) {
        showError(err.message || 'Unable to create account.');
      } finally {
        btn.disabled = false;
        btn.textContent = 'Create Account';
      }
    });
  }
});
