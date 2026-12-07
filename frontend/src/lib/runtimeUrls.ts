const DEFAULT_API_FALLBACK = 'https://hrms.pydah.edu.in/api';

function isNonLocalBrowser(): boolean {
  if (typeof window === 'undefined') return false;
  const { hostname, port } = window.location;
  if (port === '3000') return false;
  return Boolean(hostname && hostname !== 'localhost' && hostname !== '127.0.0.1');
}

/**
 * Resolve the API base URL at runtime so a single Next.js build can serve
 * multiple domains (e.g. production and demo) regardless of baked .env values.
 */
export function getApiBaseUrl(): string {
  // On any deployed domain (prod or demo), always route /api through the current origin's Nginx proxy
  if (isNonLocalBrowser()) {
    return `${window.location.origin}/api`;
  }

  const configured = (process.env.NEXT_PUBLIC_API_URL || '').trim();
  if (configured) {
    if (configured.startsWith('/')) {
      if (typeof window !== 'undefined') {
        return `${window.location.origin}${configured}`.replace(/\/+$/, '');
      }
      return configured;
    }
    return configured.replace(/\/+$/, '');
  }

  return DEFAULT_API_FALLBACK;
}

/**
 * Resolve the Socket.io base URL at runtime.
 */
export function getSocketBaseUrl(): string {
  if (isNonLocalBrowser()) {
    return window.location.origin;
  }

  const configuredSocket = (process.env.NEXT_PUBLIC_SOCKET_URL || '').trim();
  if (configuredSocket) {
    if (configuredSocket === '/' && typeof window !== 'undefined') {
      return window.location.origin;
    }
    return configuredSocket.replace(/\/+$/, '');
  }

  const configuredApi = (process.env.NEXT_PUBLIC_API_URL || '').trim();
  if (configuredApi.startsWith('/') && typeof window !== 'undefined') {
    return window.location.origin;
  }

  if (configuredApi) {
    return configuredApi.replace(/\/api\/?$/, '');
  }

  return 'http://localhost:5000';
}
