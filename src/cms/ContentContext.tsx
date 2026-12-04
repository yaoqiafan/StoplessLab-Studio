import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { siteConfig, type ProjectItem, type TimelineItem } from '../data/site';
import { labNotes, type LabNoteItem } from '../data/notes';
import { cmsApi } from './api';
import type { SiteProfile } from './types';

const FALLBACK_PROFILE: SiteProfile = {
  brand: siteConfig.brand,
  brandCn: siteConfig.brandCn,
  brandSuffix: siteConfig.brandSuffix,
  heroEyebrow: siteConfig.heroEyebrow,
  heroEyebrowEn: siteConfig.heroEyebrowEn,
  heroWordmark: siteConfig.heroWordmark,
  heroSubtitle: siteConfig.heroSubtitle,
  heroSubtitleEn: siteConfig.heroSubtitleEn,
  heroDescription: siteConfig.heroDescription,
  heroDescriptionEn: siteConfig.heroDescriptionEn,
  ownerName: siteConfig.ownerName,
  ownerRole: siteConfig.ownerRole,
  ownerRoleEn: siteConfig.ownerRoleEn,
  availability: siteConfig.availability,
  city: siteConfig.city,
  timezone: siteConfig.timezone,
  utcLabel: siteConfig.utcLabel,
  bio: siteConfig.bio,
  bioEn: siteConfig.bioEn,
  email: siteConfig.email,
  githubUrl: siteConfig.githubUrl,
  icpNumber: siteConfig.icpNumber,
  icpUrl: siteConfig.icpUrl,
  ecosystemBanner: siteConfig.ecosystemBanner,
  ecosystemBannerEn: siteConfig.ecosystemBannerEn,
};

interface ContentContextValue {
  profile: SiteProfile;
  projects: ProjectItem[];
  notes: LabNoteItem[];
  timeline: TimelineItem[];
  cmsOnline: boolean;
  refreshContent: () => Promise<void>;
}

const ContentContext = createContext<ContentContextValue>({
  profile: FALLBACK_PROFILE,
  projects: siteConfig.projects,
  notes: labNotes,
  timeline: siteConfig.timeline,
  cmsOnline: false,
  refreshContent: async () => {},
});

export const ContentProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [profile, setProfile] = useState<SiteProfile>(FALLBACK_PROFILE);
  const [projects, setProjects] = useState<ProjectItem[]>(siteConfig.projects);
  const [notes, setNotes] = useState<LabNoteItem[]>(labNotes);
  const [timeline, setTimeline] = useState<TimelineItem[]>(siteConfig.timeline);
  const [cmsOnline, setCmsOnline] = useState(false);

  const refreshContent = useCallback(async () => {
    try {
      const data = await cmsApi.getPublicContent();
      if (data?.profile) setProfile({ ...FALLBACK_PROFILE, ...data.profile });
      if (Array.isArray(data?.projects)) setProjects(data.projects);
      if (Array.isArray(data?.notes)) setNotes(data.notes);
      if (Array.isArray(data?.timeline)) setTimeline(data.timeline);
      setCmsOnline(true);
    } catch {
      // 纯静态预览环境无后端时静默回退到内置默认内容
      setCmsOnline(false);
    }
  }, []);

  useEffect(() => {
    void refreshContent();
  }, [refreshContent]);

  const value = useMemo(
    () => ({ profile, projects, notes, timeline, cmsOnline, refreshContent }),
    [cmsOnline, notes, profile, projects, refreshContent, timeline],
  );

  return <ContentContext.Provider value={value}>{children}</ContentContext.Provider>;
};

export function useSiteContent() {
  return useContext(ContentContext);
}
