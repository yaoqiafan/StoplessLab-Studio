import type { ProjectItem, TimelineItem } from '../data/site';
import type { LabNoteItem } from '../data/notes';
import type { AdminOverview, AdminUser, AuthStatus, CmsContentPayload, MediaItem, SiteProfile } from './types';

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: 'include',
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok) {
    const errMsg =
      data && typeof data === 'object' && 'error' in data && typeof (data as { error: unknown }).error === 'string'
        ? (data as { error: string }).error
        : `HTTP ${res.status}`;
    throw new Error(errMsg);
  }
  return data as T;
}

export const cmsApi = {
  getPublicContent: () => requestJson<CmsContentPayload>('/api/content'),

  getAuthStatus: () => requestJson<AuthStatus>('/api/auth/status'),

  setupAdmin: (username: string, password: string) =>
    requestJson<{ ok: boolean; user: AdminUser }>('/api/auth/setup', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    }),

  login: (username: string, password: string) =>
    requestJson<{ ok: boolean; user: AdminUser }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    }),

  logout: () =>
    requestJson<{ ok: boolean }>('/api/auth/logout', {
      method: 'POST',
      body: JSON.stringify({}),
    }),

  changePassword: (currentPassword: string, username: string, newPassword: string) =>
    requestJson<{ ok: boolean; user: AdminUser }>('/api/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, username, newPassword }),
    }),

  getOverview: () => requestJson<AdminOverview>('/api/admin/overview'),

  saveProfile: (profile: SiteProfile) =>
    requestJson<{ ok: boolean; profile: SiteProfile }>('/api/admin/profile', {
      method: 'PUT',
      body: JSON.stringify(profile),
    }),

  saveTimeline: (timeline: TimelineItem[]) =>
    requestJson<{ ok: boolean; timeline: TimelineItem[] }>('/api/admin/timeline', {
      method: 'PUT',
      body: JSON.stringify({ timeline }),
    }),

  saveProject: (project: ProjectItem) =>
    requestJson<{ ok: boolean; project: ProjectItem; projects: ProjectItem[] }>(
      '/api/admin/projects',
      {
        method: 'POST',
        body: JSON.stringify(project),
      },
    ),

  reorderProjects: (orderedIds: string[]) =>
    requestJson<{ ok: boolean; projects: ProjectItem[] }>('/api/admin/projects/reorder', {
      method: 'PUT',
      body: JSON.stringify({ orderedIds }),
    }),

  deleteProject: (id: string) =>
    requestJson<{ ok: boolean; projects: ProjectItem[] }>(
      `/api/admin/projects/${encodeURIComponent(id)}`,
      { method: 'DELETE' },
    ),

  saveNote: (note: LabNoteItem) =>
    requestJson<{ ok: boolean; note: LabNoteItem; notes: LabNoteItem[] }>('/api/admin/notes', {
      method: 'POST',
      body: JSON.stringify(note),
    }),

  deleteNote: (id: string) =>
    requestJson<{ ok: boolean; notes: LabNoteItem[] }>(
      `/api/admin/notes/${encodeURIComponent(id)}`,
      { method: 'DELETE' },
    ),

  uploadImage: (payload: {
    originalName: string;
    dataUrl: string;
    width?: number;
    height?: number;
  }) =>
    requestJson<{ ok: boolean; item: MediaItem; media: MediaItem[] }>('/api/admin/uploads', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteMedia: (id: string) =>
    requestJson<{ ok: boolean; media: MediaItem[] }>(
      `/api/admin/uploads/${encodeURIComponent(id)}`,
      { method: 'DELETE' },
    ),
};
