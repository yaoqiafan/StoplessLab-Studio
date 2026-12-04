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

export interface AdminUser {
  id: number;
  username: string;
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
}
