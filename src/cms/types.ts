import type { ProjectItem, TimelineItem } from '../data/site';
import type { LabNoteItem } from '../data/notes';

export interface SiteProfile {
  brand: string;
  brandCn: string;
  brandSuffix: string;
  heroEyebrow: string;
  heroEyebrowEn: string;
  heroWordmark: string;
  heroSubtitle: string;
  heroSubtitleEn: string;
  heroDescription: string;
  heroDescriptionEn: string;
  ownerName: string;
  ownerRole: string;
  ownerRoleEn: string;
  availability: string;
  city: string;
  timezone: string;
  utcLabel: string;
  bio: string;
  bioEn: string;
  email: string;
  githubUrl: string;
  icpNumber: string;
  icpUrl: string;
  ecosystemBanner: string;
  ecosystemBannerEn: string;
}

export interface MediaItem {
  id: string;
  filename: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  width: number | null;
  height: number | null;
  url: string;
  createdAt: string;
}

export type UserRole = 'admin' | 'member';
export type UserStatus = 'active' | 'disabled';

export interface AdminUser {
  id: number;
  username: string;
  displayName: string;
  role: UserRole;
}

export interface ManagedUser extends AdminUser {
  status: UserStatus;
  invitedBy: number | null;
  inviteCodeUsed: string | null;
  createdAt: string | null;
  lastLoginAt: string | null;
}

export type InviteEffectiveStatus = 'active' | 'exhausted' | 'expired' | 'revoked';

export interface InviteCodeItem {
  id: number;
  code: string;
  note: string;
  maxUses: number;
  usedCount: number;
  expiresAt: string | null;
  revoked: boolean;
  effectiveStatus: InviteEffectiveStatus;
  createdBy: number;
  createdByUsername: string;
  createdAt: string;
}

export interface AuthStatus {
  initialized: boolean;
  authenticated: boolean;
  user: AdminUser | null;
  engine?: string;
}

export interface CmsContentPayload {
  profile: SiteProfile;
  projects: ProjectItem[];
  notes: LabNoteItem[];
  timeline: TimelineItem[];
}

export interface AdminOverview extends CmsContentPayload {
  user: AdminUser;
  engine: string;
  media: MediaItem[];
  users: ManagedUser[];
  invites: InviteCodeItem[];
}

export interface AdminCosConfigView {
  configured: boolean;
  fromEnv: boolean;
  bucket: string;
  region: string;
  basePrefix: string;
  secretIdMasked: string;
  hasSecretKey: boolean;
}

export interface VaultStsInfo {
  configured: boolean;
  bucket: string;
  region: string;
  userPrefix: string;
}

export interface VaultStsCredentials {
  ok: boolean;
  tmpSecretId: string;
  tmpSecretKey: string;
  sessionToken: string;
  startTime: number;
  expiredTime: number;
  bucket: string;
  region: string;
  prefix: string;
}
