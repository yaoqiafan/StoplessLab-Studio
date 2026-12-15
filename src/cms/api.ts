import type { ProjectItem, TimelineItem } from '../data/site';
import type { LabNoteItem } from '../data/notes';
import type {
  AdminCosConfigView,
  AdminOverview,
  AdminUser,
  AuthStatus,
  CmsContentPayload,
  InviteCodeItem,
  ManagedUser,
  MediaItem,
  SiteProfile,
  UserStatus,
  VaultStsCredentials,
  VaultStsInfo,
} from './types';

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
      data &&
      typeof data === 'object' &&
      'error' in data &&
      typeof (data as { error: unknown }).error === 'string'
        ? (data as { error: string }).error
        : `HTTP ${res.status}`;
    throw new Error(errMsg);
  }
  return data as T;
}

export const cmsApi = {
  getPublicContent: () => requestJson<CmsContentPayload>('/api/content'),

  getAuthStatus: () => requestJson<AuthStatus>('/api/auth/status'),

  setupAdmin: (username: string, password: string, setupToken: string, displayName?: string) =>
    requestJson<{ ok: boolean; user: AdminUser }>('/api/auth/setup', {
      method: 'POST',
      body: JSON.stringify({ username, password, displayName, setupToken }),
    }),

  registerWithInvite: (payload: {
    username: string;
    displayName?: string;
    password: string;
    inviteCode: string;
  }) =>
    requestJson<{ ok: boolean; user: AdminUser }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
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

  changePassword: (
    currentPassword: string,
    username: string,
    newPassword: string,
    displayName?: string,
  ) =>
    requestJson<{ ok: boolean; user: AdminUser }>('/api/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, username, newPassword, displayName }),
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

  // ---- 邀请码与成员管理（主理人专用） ----
  createInvites: (payload: {
    count?: number;
    note?: string;
    maxUses?: number;
    expiresInDays?: number | null;
  }) =>
    requestJson<{ ok: boolean; created: InviteCodeItem[]; invites: InviteCodeItem[] }>(
      '/api/admin/invites',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),

  revokeInvite: (id: number) =>
    requestJson<{ ok: boolean; invites: InviteCodeItem[] }>(`/api/admin/invites/${id}/revoke`, {
      method: 'POST',
      body: JSON.stringify({}),
    }),

  deleteInvite: (id: number) =>
    requestJson<{ ok: boolean; invites: InviteCodeItem[] }>(`/api/admin/invites/${id}`, {
      method: 'DELETE',
    }),

  updateUser: (
    id: number,
    payload: { status?: UserStatus; newPassword?: string; displayName?: string },
  ) =>
    requestJson<{ ok: boolean; users: ManagedUser[] }>(`/api/admin/users/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  deleteUser: (id: number) =>
    requestJson<{ ok: boolean; users: ManagedUser[] }>(`/api/admin/users/${id}`, {
      method: 'DELETE',
    }),

  // ---- 本地笔记本腾讯云 COS STS 同步凭证 & 管理员配置 ----
  getVaultStsInfo: () => requestJson<VaultStsInfo>('/api/vault/sts-info'),

  issueVaultSts: () =>
    requestJson<VaultStsCredentials>('/api/vault/sts', {
      method: 'POST',
      body: JSON.stringify({}),
    }),

  getAdminCosConfig: () => requestJson<AdminCosConfigView>('/api/admin/cos-config'),

  saveAdminCosConfig: (payload: {
    bucket?: string;
    region?: string;
    basePrefix?: string;
    secretId?: string;
    secretKey?: string;
    clear?: boolean;
  }) =>
    requestJson<{ ok: boolean } & AdminCosConfigView>('/api/admin/cos-config', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
};
