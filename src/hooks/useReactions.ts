import { useCallback, useEffect, useState } from 'react';

const CACHE_KEY = 'stopless_reactions_cache_v1';
const MINE_KEY = 'stopless_reactions_mine_v1';
export const MAX_PULSES_PER_ITEM = 15;

function readMap(storageKey: string): Record<string, number> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, number>) : {};
  } catch {
    return {};
  }
}

function writeMap(storageKey: string, map: Record<string, number>) {
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(map));
  } catch {
    // ignore quota errors
  }
}

/**
 * 轻量访客能量脉冲计数 Hook（对接 /api/reactions + 纯静态 localStorage 平滑降级）
 */
export function useReactions() {
  const [counts, setCounts] = useState<Record<string, number>>(() => readMap(CACHE_KEY));
  const [mine, setMine] = useState<Record<string, number>>(() => readMap(MINE_KEY));

  useEffect(() => {
    let active = true;
    fetch('/api/reactions', { headers: { Accept: 'application/json' } })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { reactions?: Record<string, number> } | null) => {
        if (!active || !data?.reactions) return;
        setCounts((prev) => {
          const merged = { ...prev, ...data.reactions };
          writeMap(CACHE_KEY, merged);
          return merged;
        });
      })
      .catch(() => {
        // pure static deploy fallback: keep local cache
      });
    return () => {
      active = false;
    };
  }, []);

  const sendPulse = useCallback(
    async (targetKey: string): Promise<{ count: number; reachedCap: boolean }> => {
      const currentMine = mine[targetKey] ?? 0;
      if (currentMine >= MAX_PULSES_PER_ITEM) {
        return { count: counts[targetKey] ?? 0, reachedCap: true };
      }

      const nextMine = currentMine + 1;
      setMine((prev) => {
        const updated = { ...prev, [targetKey]: nextMine };
        writeMap(MINE_KEY, updated);
        return updated;
      });

      let optimisticCount = (counts[targetKey] ?? 0) + 1;
      setCounts((prev) => {
        optimisticCount = (prev[targetKey] ?? 0) + 1;
        const updated = { ...prev, [targetKey]: optimisticCount };
        writeMap(CACHE_KEY, updated);
        return updated;
      });

      try {
        const res = await fetch(`/api/reactions/${encodeURIComponent(targetKey)}/pulse`, {
          method: 'POST',
          headers: { Accept: 'application/json' },
        });
        if (res.ok) {
          const data = (await res.json()) as { count?: number };
          if (typeof data.count === 'number') {
            setCounts((prev) => {
              const updated = { ...prev, [targetKey]: data.count! };
              writeMap(CACHE_KEY, updated);
              return updated;
            });
            return { count: data.count, reachedCap: false };
          }
        }
      } catch {
        // keep optimistic local count when offline/static
      }

      return { count: optimisticCount, reachedCap: false };
    },
    [counts, mine],
  );

  return { counts, mine, sendPulse };
}
