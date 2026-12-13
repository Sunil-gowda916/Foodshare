'use strict';

const authForm = document.querySelector('#auth-form');
const authSubmit = document.querySelector('#auth-submit');
const authMessage = document.querySelector('#auth-message');
const loginMode = document.querySelector('#login-mode');
const registerMode = document.querySelector('#register-mode');
const modeButtons = [loginMode, registerMode].filter(Boolean);
const loginPath = authForm.dataset.adminPortal === 'true' ? '/api/auth/admin/login' : '/api/auth/login';
const roleField = authForm.elements.namedItem('role');
const automaticRole = roleField?.options[0];
let signingUp = false;

function setMode(registering) {
  signingUp = registering;
  loginMode.setAttribute('aria-pressed', String(!signingUp));
  registerMode.setAttribute('aria-pressed', String(signingUp));
  document.querySelector('#signup-fields').hidden = !signingUp;
  automaticRole.hidden = signingUp;
  automaticRole.disabled = signingUp;
  roleField.value = signingUp ? 'donor' : '';
  document.querySelector('#auth-heading').textContent = signingUp ? 'Create an account' : 'Sign in';
  document.querySelector('#auth-summary').textContent = signingUp
    ? 'Register as a Food Donor or an NGO.' : 'Open your FoodShare dashboard.';
  authSubmit.textContent = signingUp ? 'Create account' : 'Sign in';
  authForm.password.autocomplete = signingUp ? 'new-password' : 'current-password';
  fieldErrors(authForm);
  message(authMessage, '');
}

loginMode?.addEventListener('click', () => setMode(false));
registerMode?.addEventListener('click', () => setMode(true));
roleField?.addEventListener('change', () => {
  if (roleField.value === 'admin') location.assign('/admin/sign-in');
});
authForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  authSubmit.disabled = true;
  for (const button of modeButtons) button.disabled = true;
  message(authMessage, '');
  fieldErrors(authForm);
  const { email, password, ...profile } = Object.fromEntries(new FormData(authForm));
  try {
    if (signingUp) {
      await api('/api/auth/register', 'POST', { ...profile, email, password });
      setMode(false);
      authForm.password.value = '';
      authForm.password.focus();
      message(authMessage, 'Account created. Sign in with your email and password.');
    } else {
      const credentials = { email, password };
      if (profile.role) credentials.role = profile.role;
      const { user } = await api(loginPath, 'POST', credentials);
      location.assign(user.role === 'admin' ? '/admin' : '/dashboard');
    }
  } catch (error) {
    fieldErrors(authForm, error.fields);
    message(authMessage, error.message, true);
  } finally {
    authSubmit.disabled = false;
    for (const button of modeButtons) button.disabled = false;
  }
});
