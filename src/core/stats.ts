import { CATEGORIES, type Category, type DayStats, type LearningData, type Settings, type StatsStore } from './types';

export const HISTORY_DAYS = 30;
const MAX_LEARNED_WORDS = 120;
const WORD_RE = /^[\p{L}][\p{L}'’-]{1,31}$/u;

export function localDayKey(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function emptyByKind(): DayStats['byKind'] {
  return {
    correctness: { accepted: 0, dismissed: 0 },
    clarity: { accepted: 0, dismissed: 0 },
    engagement: { accepted: 0, dismissed: 0 },
    delivery: { accepted: 0, dismissed: 0 },
  };
}

export function emptyDay(day: string): DayStats {
  return { day, checks: 0, accepted: 0, dismissed: 0, byKind: emptyByKind() };
}

export function emptyStatsStore(): StatsStore {
  return { history: [], learning: { dismissedWords: {}, ignoredWords: [] } };
}

export function cleanStatsStore(raw: unknown): StatsStore {
  if (!raw || typeof raw !== 'object') return emptyStatsStore();
  const r = raw as Partial<StatsStore>;
  const history: DayStats[] = Array.isArray(r.history)
    ? r.history
        .filter((d): d is DayStats => !!d && typeof d === 'object' && typeof d.day === 'string')
        .map((d) => {
          const byKind = emptyByKind();
          if (d.byKind && typeof d.byKind === 'object') {
            for (const c of CATEGORIES) {
              const row = d.byKind[c];
              if (row && typeof row === 'object') {
                byKind[c] = {
                  accepted: typeof row.accepted === 'number' && row.accepted > 0 ? row.accepted : 0,
                  dismissed: typeof row.dismissed === 'number' && row.dismissed > 0 ? row.dismissed : 0,
                };
              }
            }
          }
          return {
            day: d.day,
            checks: typeof d.checks === 'number' && d.checks > 0 ? d.checks : 0,
            accepted: typeof d.accepted === 'number' && d.accepted > 0 ? d.accepted : 0,
            dismissed: typeof d.dismissed === 'number' && d.dismissed > 0 ? d.dismissed : 0,
            byKind,
          };
        })
        .sort((a, b) => a.day.localeCompare(b.day))
        .slice(-HISTORY_DAYS)
    : [];

  const lr = (r.learning && typeof r.learning === 'object' ? r.learning : {}) as Partial<LearningData>;
  const dismissedWords: Record<string, number> = {};
  if (lr.dismissedWords && typeof lr.dismissedWords === 'object') {
    for (const [w, n] of Object.entries(lr.dismissedWords)) {
      if (typeof n === 'number' && n > 0 && WORD_RE.test(w)) dismissedWords[w] = n;
    }
  }
  const ignoredWords = Array.isArray(lr.ignoredWords)
    ? [...new Set(lr.ignoredWords.filter((w): w is string => typeof w === 'string' && w.trim().length > 0))]
    : [];

  return { history, learning: { dismissedWords, ignoredWords } };
}

export type StatsEvent = {
  kind: 'check' | 'accepted' | 'dismissed';
  category?: Category;
  word?: string;
  day?: string;
};

export function recordEvent(store: StatsStore, event: StatsEvent): StatsStore {
  const dayKey = event.day ?? localDayKey();
  const history = store.history.map((d) => ({
    ...d,
    byKind: {
      correctness: { ...d.byKind.correctness },
      clarity: { ...d.byKind.clarity },
      engagement: { ...d.byKind.engagement },
      delivery: { ...d.byKind.delivery },
    },
  }));

  let row = history.find((d) => d.day === dayKey);
  if (!row) {
    row = emptyDay(dayKey);
    history.push(row);
    history.sort((a, b) => a.day.localeCompare(b.day));
  }

  if (event.kind === 'check') row.checks += 1;
  else if (event.kind === 'accepted') {
    row.accepted += 1;
    if (event.category && row.byKind[event.category]) row.byKind[event.category].accepted += 1;
  } else if (event.kind === 'dismissed') {
    row.dismissed += 1;
    if (event.category && row.byKind[event.category]) row.byKind[event.category].dismissed += 1;
  }

  const trimmed = history.slice(-HISTORY_DAYS);
  const dismissedWords = { ...store.learning.dismissedWords };

  if (event.kind === 'dismissed' && event.word) {
    const clean = event.word.trim();
    if (WORD_RE.test(clean)) {
      const existingKey = Object.keys(dismissedWords).find((k) => k.toLowerCase() === clean.toLowerCase());
      const key = existingKey ?? clean;
      dismissedWords[key] = (dismissedWords[key] ?? 0) + 1;
      // Over the limit, the least-dismissed of the other words go; the one just dismissed always stays.
      const over = Object.keys(dismissedWords).length - MAX_LEARNED_WORDS;
      if (over > 0) {
        const others = Object.entries(dismissedWords).filter(([w]) => w !== key).sort((a, b) => a[1] - b[1]);
        for (const [w] of others.slice(0, over)) delete dismissedWords[w];
      }
    }
  }

  return { history: trimmed, learning: { dismissedWords, ignoredWords: [...store.learning.ignoredWords] } };
}

export function ignoreLearnedWord(store: StatsStore, word: string): StatsStore {
  const lower = word.trim().toLowerCase();
  if (!lower) return store;
  const dismissedWords = Object.fromEntries(
    Object.entries(store.learning.dismissedWords).filter(([k]) => k.toLowerCase() !== lower),
  );
  const ignoredWords = store.learning.ignoredWords.some((w) => w.toLowerCase() === lower)
    ? [...store.learning.ignoredWords]
    : [...store.learning.ignoredWords, word.trim()];
  return { history: store.history, learning: { dismissedWords, ignoredWords } };
}

/** Gap-free series of the last N local calendar days (oldest -> newest). */
export function lastNDays(history: DayStats[], count: number, now = new Date()): DayStats[] {
  const byDay = new Map(history.map((d) => [d.day, d]));
  const out: DayStats[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    const key = localDayKey(d);
    out.push(byDay.get(key) ?? emptyDay(key));
  }
  return out;
}

export function summarizeHistory(history: DayStats[], now = new Date()) {
  let checks = 0;
  let accepted = 0;
  let dismissed = 0;
  const byKind = emptyByKind();
  for (const d of history) {
    checks += d.checks;
    accepted += d.accepted;
    dismissed += d.dismissed;
    for (const c of CATEGORIES) {
      byKind[c].accepted += d.byKind[c].accepted;
      byKind[c].dismissed += d.byKind[c].dismissed;
    }
  }
  const decisions = accepted + dismissed;
  const acceptRate = decisions > 0 ? Math.round((accepted / decisions) * 100) : null;

  // Active streak: consecutive days with >= 1 check or fix ending today or yesterday.
  const active = new Set(history.filter((d) => d.checks + d.accepted > 0).map((d) => d.day));
  let streak = 0;
  const startOffset = active.has(localDayKey(now)) ? 0 : 1;
  for (let i = startOffset; i < HISTORY_DAYS + 1; i++) {
    const key = localDayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - i));
    if (active.has(key)) streak += 1;
    else break;
  }

  return { checks, accepted, dismissed, acceptRate, streak, byKind };
}

/** Words dismissed repeatedly that are likely personal terms or names worth adding to the dictionary. */
export function suggestedDictionaryWords(
  store: StatsStore,
  dictionary: string[],
  minCount = 2,
): { word: string; count: number }[] {
  const known = new Set([...dictionary, ...store.learning.ignoredWords].map((w) => w.toLowerCase()));
  return Object.entries(store.learning.dismissedWords)
    .filter(([w, count]) => count >= minCount && !known.has(w.toLowerCase()))
    .map(([word, count]) => ({ word, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 8);
}

/** Tuning tips inferred from high dismissal rates on optional AI categories. */
export function tuningSuggestions(
  history: DayStats[],
  settings: Pick<Settings, 'categories' | 'strictness'>,
): { category: Exclude<Category, 'correctness'>; dismissRate: number; total: number }[] {
  const { byKind } = summarizeHistory(history);
  const optional: Exclude<Category, 'correctness'>[] = ['clarity', 'engagement', 'delivery'];
  const out: { category: Exclude<Category, 'correctness'>; dismissRate: number; total: number }[] = [];
  for (const c of optional) {
    if (!settings.categories[c]) continue;
    const total = byKind[c].accepted + byKind[c].dismissed;
    if (total < 5) continue;
    const dismissRate = Math.round((byKind[c].dismissed / total) * 100);
    if (dismissRate >= 70) out.push({ category: c, dismissRate, total });
  }
  return out;
}
