import { useEffect, useState } from 'react';

export interface GitHubRepoStats {
  stars: number;
  forks: number;
  language?: string;
}

type StatsMap = Record<string, GitHubRepoStats>;

const CACHE_KEY = 'stoplesslab_gh_stats_v1';
const CACHE_TTL_MS = 15 * 60 * 1000;

interface CachedPayload {
  ts: number;
  data: StatsMap;
}

/**
 * 极轻量前端 GitHub 实时数据 Hook：
 * - 带 15 分钟 sessionStorage 缓存，避免触发 GitHub 匿名速率限制
 * - 离线或国内偶发访问失败时静默回退到 site.ts 的静态基线值，绝不影响首屏渲染
 */
export function useGitHubStats(repoSlugs: string[], initial: StatsMap): StatsMap {
  const [stats, setStats] = useState<StatsMap>(initial);
  const slugKey = repoSlugs.join(',');

  useEffect(() => {
    if (!slugKey) return;
    const slugs = slugKey.split(',').filter(Boolean);

    try {
      const raw = window.sessionStorage.getItem(CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as CachedPayload;
        if (Date.now() - parsed.ts < CACHE_TTL_MS && parsed.data) {
          setStats((prev) => ({ ...prev, ...parsed.data }));
          return;
        }
      }
    } catch {
      // ignore storage errors
    }

    const controller = new AbortController();
    let cancelled = false;

    Promise.allSettled(
      slugs.map(async (slug) => {
        const res = await fetch(`https://api.github.com/repos/${slug}`, {
          signal: controller.signal,
          headers: { Accept: 'application/vnd.github+json' },
        });
        if (!res.ok) return null;
        const json = (await res.json()) as {
          stargazers_count?: number;
          forks_count?: number;
          language?: string | null;
        };
        return {
          slug,
          stats: {
            stars: typeof json.stargazers_count === 'number' ? json.stargazers_count : 0,
            forks: typeof json.forks_count === 'number' ? json.forks_count : 0,
            language: json.language ?? undefined,
          },
        };
      }),
    ).then((results) => {
      if (cancelled) return;
      const fetched: StatsMap = {};
      for (const r of results) {
        if (r.status === 'fulfilled' && r.value) {
          fetched[r.value.slug] = r.value.stats;
        }
      }
      if (Object.keys(fetched).length > 0) {
        setStats((prev) => ({ ...prev, ...fetched }));
        try {
          const payload: CachedPayload = { ts: Date.now(), data: fetched };
          window.sessionStorage.setItem(CACHE_KEY, JSON.stringify(payload));
        } catch {
          // ignore quota errors
        }
      }
    });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [slugKey]);

  return stats;
}
