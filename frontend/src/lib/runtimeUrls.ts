const DEFAULT_API_FALLBACK = 'https://hrms.pydah.edu.in/api';

/**
 * Resolve the API base URL at runtime so a single Next.js build can serve
 * multiple domains (e.g. production and demo) when NEXT_PUBLIC_API_URL="/api".
 */
export function getApiBaseUrl(): string {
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

  if (typeof window !== 'undefined') {
    const host = window.location.hostname;
    if (host && host !== 'localhost' && host !== '127.0.0.1') {
      return `${window.location.origin}/api`;
    }
  }

  return DEFAULT_API_FALLBACK;
}

/**
 * Resolve the Socket.io base URL at runtime.
 */
export function getSocketBaseUrl(): string {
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

  if (typeof window !== 'undefined') {
    const host = window.location.hostname;
    if (host && host !== 'localhost' && host !== '127.0.0.1') {
      return window.location.origin;
    }
  }

  return 'http://localhost:5000';
}
