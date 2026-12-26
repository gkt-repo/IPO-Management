const TOKEN_STORAGE_KEY = 'ipo_jwt_token';

const RAW_BASE_URL = (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '';
export const API_BASE_URL = RAW_BASE_URL.replace(/\/+$/, '');

let sessionRevision = 0;
let unauthorizedHandler: (() => void) | null = null;

export class ApiError extends Error {
  status: number;
  code?: string;
  data?: unknown;

  constructor(message: string, status: number, code?: string, data?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.data = data;
  }
}

export class StaleSessionError extends Error {
  constructor() {
    super('Session changed during request');
    this.name = 'StaleSessionError';
  }
}

export function setUnauthorizedHandler(handler: (() => void) | null) {
  unauthorizedHandler = handler;
}

export function getToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function saveToken(token: string) {
  sessionRevision++;
  try {
    localStorage.setItem(TOKEN_STORAGE_KEY, token);
  } catch {
    // Ignore storage quota errors
  }
}

export function clearToken() {
  sessionRevision++;
  try {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function getSessionRevision(): number {
  return sessionRevision;
}

function parseErrorMessage(payload: unknown, fallback: string): { message: string; code?: string } {
  if (payload && typeof payload === 'object') {
    const obj = payload as Record<string, unknown>;
    const rawMsg = obj.message;
    const code = typeof obj.code === 'string' ? obj.code : undefined;
    if (Array.isArray(rawMsg)) {
      return { message: rawMsg.map(String).join(', '), code };
    }
    if (typeof rawMsg === 'string' && rawMsg.trim().length > 0) {
      return { message: rawMsg, code };
    }
  }
  return { message: fallback };
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  skipAuth?: boolean;
  skipUnauthorizedRedirect?: boolean;
  signal?: AbortSignal;
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const {
    method = 'GET',
    body,
    skipAuth = false,
    skipUnauthorizedRedirect = false,
    signal,
  } = options;
  const revision = sessionRevision;
  const token = skipAuth ? null : getToken();

  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal,
  });

  if (revision !== sessionRevision) {
    throw new StaleSessionError();
  }

  let payload: unknown = null;
  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    payload = await response.json().catch(() => null);
  } else {
    const text = await response.text().catch(() => '');
    if (text) payload = { message: text };
  }

  if (revision !== sessionRevision) {
    throw new StaleSessionError();
  }

  if (!response.ok) {
    if (response.status === 401 && !skipAuth && !skipUnauthorizedRedirect && unauthorizedHandler) {
      unauthorizedHandler();
    }
    const fallback =
      response.status >= 500
        ? 'Server error. Please try again in a moment.'
        : `Request failed (${response.status})`;
    const { message, code } = parseErrorMessage(payload, fallback);
    throw new ApiError(message, response.status, code, payload);
  }

  return payload as T;
}

export async function downloadAuthenticatedFile(
  path: string,
  fallbackFilename: string,
): Promise<string> {
  const token = getToken();
  const response = await fetch(`${API_BASE_URL}${path}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
  });
  if (!response.ok) {
    let message = `Download failed (${response.status})`;
    try {
      const json = await response.json();
      message = parseErrorMessage(json, message).message;
    } catch {
      // keep fallback
    }
    throw new ApiError(message, response.status);
  }
  const blob = await response.blob();
  const disposition = response.headers.get('content-disposition') || '';
  const match = disposition.match(/filename="?([^"]+)"?/i);
  const filename = match?.[1] || fallbackFilename;

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  return filename;
}

export const API_PATHS = {
  login: '/api/auth/login',
  register: '/api/auth/register',
  forgotPasswordHint: '/api/auth/forgot-password-hint',
  forgotPassword: '/api/auth/forgot-password',
  resetPassword: '/api/auth/reset-password',
  me: '/api/auth/me',
  pan: '/api/pan',
  ipoList: '/api/ipo',
  dashboard: '/api/ipo/dashboard',
  refresh: '/api/ipo/refresh',
  catalogueStatus: '/api/ipo/catalogue-status',
  gmpStatus: '/api/ipo/gmp-status',
  syncListingPrices: '/api/ipo/sync-listing-prices',
  datasetSummary: '/api/ipo/dataset/summary',
  datasetExport: '/api/ipo/dataset/export',
  notifications: '/api/notifications',
  notificationsUnreadCount: '/api/notifications/unread-count',
  notificationsReadAll: '/api/notifications/read-all',
  notificationPreferences: '/api/notifications/preferences',
} as const;
