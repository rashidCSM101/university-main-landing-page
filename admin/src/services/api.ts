// Use VITE_API_BASE_URL from .env / .env.production — fallback to localhost for dev
const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000/api/v1';

// In-memory access token (never persisted to localStorage)
let accessToken: string | null = null;
let refreshInFlight: Promise<string | null> | null = null;

export function setAccessToken(token: string | null): void {
  accessToken = token;
}

export function getAccessToken(): string | null {
  return accessToken;
}

export interface ApiError extends Error {
  status?: number;
  requires_2fa?: boolean;
  details?: unknown;
}

function createApiError(message: string, status: number, data?: any): ApiError {
  const err = new Error(message) as ApiError;
  err.status = status;
  if (data?.requires_2fa) {
    err.requires_2fa = true;
  }
  if (data?.details !== undefined) {
    err.details = data.details;
  }
  return err;
}

async function parseResponseBody(response: Response): Promise<any> {
  if (response.status === 204) {
    return {};
  }
  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  const rawText = await response.text();
  if (!rawText || !rawText.trim()) {
    return {};
  }
  if (contentType.includes('application/json') || rawText.trim().startsWith('{') || rawText.trim().startsWith('[')) {
    try {
      return JSON.parse(rawText);
    } catch {
      return {
        error: response.ok ? undefined : `Unexpected response from server (HTTP ${response.status}).`,
      };
    }
  }
  return {
    error: response.ok ? undefined : `Server returned non-JSON response (HTTP ${response.status}).`,
  };
}

function dispatchSessionExpired(): void {
  window.dispatchEvent(
    new CustomEvent('sessionExpired', {
      detail: { message: 'Your admin session has expired. Please log in again.' },
    })
  );
}

const AUTH_EXCLUDED_ENDPOINTS = new Set(['/auth/login', '/auth/refresh', '/auth/logout']);

async function performSingleFlightRefresh(): Promise<string | null> {
  if (refreshInFlight) {
    return refreshInFlight;
  }

  refreshInFlight = (async () => {
    try {
      const response = await fetch(`${API_BASE_URL}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
      });
      const data = await parseResponseBody(response);
      if (!response.ok) {
        setAccessToken(null);
        return null;
      }
      const nextToken = typeof data?.token === 'string' ? data.token : null;
      setAccessToken(nextToken);
      return nextToken;
    } catch {
      setAccessToken(null);
      return null;
    } finally {
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
}

/**
 * Custom Fetch API Client with Cookie + In-Memory Bearer Auth, Safe JSON Parsing, & Single-Flight Refresh
 */
async function apiFetch<T>(endpoint: string, options: RequestInit = {}, isRetry = false): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string>),
  };

  if (accessToken) {
    headers['Authorization'] = `Bearer ${accessToken}`;
  }

  const response = await fetch(`${API_BASE_URL}${endpoint}`, {
    ...options,
    headers,
    credentials: 'include',
  });

  const data = await parseResponseBody(response);

  if (!response.ok) {
    const isExcludedAuthEndpoint = AUTH_EXCLUDED_ENDPOINTS.has(endpoint);
    const isTokenExpired403 =
      response.status === 403 &&
      typeof data?.error === 'string' &&
      data.error.toLowerCase().includes('token');

    if (!isExcludedAuthEndpoint && (response.status === 401 || isTokenExpired403)) {
      if (!isRetry) {
        const refreshedToken = await performSingleFlightRefresh();
        if (refreshedToken !== null) {
          return apiFetch<T>(endpoint, options, true);
        }
      }

      // Refresh failed or retried request still failed with 401/token-403
      setAccessToken(null);
      dispatchSessionExpired();
    }

    throw createApiError(data?.error || `API request failed (HTTP ${response.status})`, response.status, data);
  }

  return data as T;
}

// =============================================================================
// API Service Methods
// =============================================================================

export const api = {
  // Auth
  login: async (credentials: { email: string; password: string; totp?: string }) => {
    const res = await apiFetch<{ token: string; user: any; must_change_password?: boolean; message?: string }>(
      '/auth/login',
      {
        method: 'POST',
        body: JSON.stringify(credentials),
      }
    );
    if (res?.token) {
      setAccessToken(res.token);
    }
    return res;
  },

  refresh: async () => {
    const res = await apiFetch<{ token: string; user: any }>('/auth/refresh', {
      method: 'POST',
    });
    if (res?.token) {
      setAccessToken(res.token);
    }
    return res;
  },

  logout: async () => {
    try {
      return await apiFetch<{ message: string }>('/auth/logout', { method: 'POST' });
    } finally {
      setAccessToken(null);
    }
  },

  getMe: () => apiFetch<{ user: any }>('/auth/me'),

  // Media / Blogs
  getAdminMedia: (params?: { type?: string; status?: string }) => {
    const cleanParams: Record<string, string> = {};
    if (params?.type) cleanParams.type = params.type;
    if (params?.status) cleanParams.status = params.status;
    const query = new URLSearchParams(cleanParams).toString();
    return apiFetch<any[]>(`/admin/media${query ? `?${query}` : ''}`);
  },
  createMedia: (item: any) =>
    apiFetch<any>('/admin/media', { method: 'POST', body: JSON.stringify(item) }),
  updateMedia: (id: string, item: any) =>
    apiFetch<any>(`/admin/media/${id}`, { method: 'PUT', body: JSON.stringify(item) }),
  deleteMedia: (id: string) =>
    apiFetch<{ message: string }>(`/admin/media/${id}`, { method: 'DELETE' }),
  approveMedia: (id: string) =>
    apiFetch<any>(`/admin/media/${id}/approve`, { method: 'PUT' }),

  // Publications
  getAdminPublications: () => apiFetch<any[]>('/admin/publications'),
  createPublication: (pub: any) =>
    apiFetch<any>('/admin/publications', { method: 'POST', body: JSON.stringify(pub) }),
  updatePublication: (id: string, pub: any) =>
    apiFetch<any>(`/admin/publications/${id}`, { method: 'PUT', body: JSON.stringify(pub) }),
  approvePublication: (id: string) =>
    apiFetch<any>(`/admin/publications/${id}/approve`, { method: 'PUT' }),
  deletePublication: (id: string) =>
    apiFetch<{ message: string }>(`/admin/publications/${id}`, { method: 'DELETE' }),

  // Projects
  getAdminProjects: () => apiFetch<any[]>('/admin/projects'),
  createProject: (proj: any) =>
    apiFetch<any>('/admin/projects', { method: 'POST', body: JSON.stringify(proj) }),
  updateProject: (id: string, proj: any) =>
    apiFetch<any>(`/admin/projects/${id}`, { method: 'PUT', body: JSON.stringify(proj) }),
  deleteProject: (id: string) =>
    apiFetch<{ message: string }>(`/admin/projects/${id}`, { method: 'DELETE' }),

  // Team
  getAdminTeam: () => apiFetch<any[]>('/admin/team'),
  getOwnTeamProfile: () => apiFetch<any>('/admin/team/me'),
  createTeamMember: (member: any) =>
    apiFetch<any>('/admin/team', { method: 'POST', body: JSON.stringify(member) }),
  updateTeamMember: (id: string, member: any) =>
    apiFetch<any>(`/admin/team/${id}`, { method: 'PUT', body: JSON.stringify(member) }),
  deleteTeamMember: (id: string) =>
    apiFetch<{ message: string }>(`/admin/team/${id}`, { method: 'DELETE' }),

  // Tools
  getAdminTools: () => apiFetch<any[]>('/admin/tools'),
  createTool: (tool: any) =>
    apiFetch<any>('/admin/tools', { method: 'POST', body: JSON.stringify(tool) }),
  updateTool: (id: string, tool: any) =>
    apiFetch<any>(`/admin/tools/${id}`, { method: 'PUT', body: JSON.stringify(tool) }),
  deleteTool: (id: string) =>
    apiFetch<{ message: string }>(`/admin/tools/${id}`, { method: 'DELETE' }),

  // Users
  getAdminUsers: () => apiFetch<any[]>('/admin/users'),
  createUser: (user: any) =>
    apiFetch<any>('/admin/users', { method: 'POST', body: JSON.stringify(user) }),
  updateUserRole: (id: string, role: string) =>
    apiFetch<any>(`/admin/users/${id}/role`, { method: 'PUT', body: JSON.stringify({ role }) }),
  toggleUserStatus: (id: string) =>
    apiFetch<any>(`/admin/users/${id}/toggle-status`, { method: 'PUT' }),
  deleteUser: (id: string) =>
    apiFetch<{ message: string }>(`/admin/users/${id}`, { method: 'DELETE' }),
  resetUserPassword: (id: string) =>
    apiFetch<{ temp_password: string; email: string; name: string }>(`/admin/users/${id}/reset-password`, {
      method: 'PUT',
    }),
  changeOwnPassword: (current_password: string, new_password: string) =>
    apiFetch<{ message: string }>('/admin/users/me/change-password', {
      method: 'PUT',
      body: JSON.stringify({ current_password, new_password }),
    }),

  // Audit Logs (Super Admin Only)
  getAuditLogs: (params?: { action?: string }) => {
    const cleanParams: Record<string, string> = {};
    if (params?.action) cleanParams.action = params.action;
    const query = new URLSearchParams(cleanParams).toString();
    return apiFetch<any[]>(`/admin/audit-logs${query ? `?${query}` : ''}`);
  },

  // System Health & DB Backup (Super Admin Only)
  getSystemHealth: () => apiFetch<any>('/admin/system/health'),
  getEmergencyBanner: () => apiFetch<any>('/system/banner'),
  updateEmergencyBanner: (banner: any) =>
    apiFetch<any>('/admin/system/banner', { method: 'PUT', body: JSON.stringify(banner) }),
  downloadDbBackupUrl: () => `${API_BASE_URL}/admin/system/backup`,
  getSiteSettings: () => apiFetch<any>('/admin/system/settings'),
  updateSiteSettings: (data: any) =>
    apiFetch<any>('/admin/system/settings', { method: 'PUT', body: JSON.stringify(data) }),
};
