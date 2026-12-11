'use strict';

const ALLOWED_AUTH_POPUP_HOSTS = new Set([
  'project-bb532c5d-caa8-4900-a11.firebaseapp.com',
  'accounts.google.com',
  'accounts.youtube.com',
  'apis.google.com',
  'ssl.gstatic.com',
  'gds.google.com',
]);

const ALLOWED_EXTERNAL_HOSTS = new Set([
  'wa.me',
  'api.whatsapp.com',
  'web.whatsapp.com',
]);

/**
 * Classifies window.open URLs inside Electron so Firebase Google Sign-In popups
 * work securely while WhatsApp / mailto handoffs open in Windows default apps
 * and all unknown origins are blocked.
 */
function classifyWindowUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') {
    return 'deny';
  }

  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return 'deny';
  }

  if (parsed.protocol === 'mailto:') {
    return 'external';
  }

  if (parsed.protocol === 'https:') {
    const host = parsed.hostname.toLowerCase();
    if (ALLOWED_AUTH_POPUP_HOSTS.has(host)) {
      return 'auth_popup';
    }
    if (ALLOWED_EXTERNAL_HOSTS.has(host)) {
      return 'external';
    }
  }

  return 'deny';
}

/**
 * Strips the Electron/<version> token from Chromium's User-Agent string so
 * Google Accounts OAuth sign-in does not reject the desktop popup window.
 */
function sanitizeUserAgentForGoogleAuth(userAgent) {
  return String(userAgent || '')
    .replace(/\s*Electron\/[^\s]+/gi, '')
    .replace(/\s*bapasitaram[^\s]*/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

module.exports = {
  ALLOWED_AUTH_POPUP_HOSTS,
  ALLOWED_EXTERNAL_HOSTS,
  classifyWindowUrl,
  sanitizeUserAgentForGoogleAuth,
};
