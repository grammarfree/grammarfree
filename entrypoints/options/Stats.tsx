import { useEffect, useState } from 'preact/hooks';
import { lastNDays, suggestedDictionaryWords, summarizeHistory, tuningSuggestions } from '../../src/core/stats';
import { clearStatsStore, dismissLearnedWord, loadStatsStore, withWord, type SettingsPatch } from '../../src/core/storage';
import { CATEGORIES, type Settings, type StatsStore } from '../../src/core/types';
import { Button, CATEGORY_LABEL, CategoryName, Segmented } from '../../src/ui/components';

const RANGES: { value: '7' | '14'; label: string }[] = [
  { value: '7', label: '7 days' },
  { value: '14', label: '14 days' },
];

function shortDate(iso: string) {
  const d = new Date(`${iso}T12:00:00`);
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function Stats({ settings, update }: { settings: Settings; update: (p: SettingsPatch) => void }) {
  const [store, setStore] = useState<StatsStore | null>(null);
  const [range, setRange] = useState<'7' | '14'>('14');

  const refresh = () => void loadStatsStore().then(setStore);
  useEffect(() => {
    refresh();
    const onChange = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === 'local' && (changes.statsStore || changes.stats)) refresh();
    };
    chrome.storage.onChanged.addListener(onChange);
    return () => chrome.storage.onChanged.removeListener(onChange);
  }, []);

  if (!store) return null;

  const days = lastNDays(store.history, Number(range));
  const rangeSum = summarizeHistory(days);
  const allSum = summarizeHistory(store.history);
  const maxVal = Math.max(1, ...days.map((d) => Math.max(d.checks, d.accepted)));
  const wordIdeas = suggestedDictionaryWords(store, settings.dictionary);
  const tuningIdeas = tuningSuggestions(store.history, settings);

  const addWord = (word: string) => {
    update((s) => ({ dictionary: withWord(s.dictionary, word) }));
    void dismissLearnedWord(word).then(setStore);
  };
  const ignoreWord = (word: string) => {
    void dismissLearnedWord(word).then(setStore);
  };
  const resetAll = () => {
    void clearStatsStore().then(refresh);
  };

  return (
    <div class="stats-dash">
      <div class="stats-top">
        <p class="desc">Stored only in this browser: daily counts of checks, fixes and dismissals, and single words you dismiss. Nothing is added from incognito windows.</p>
        <div class="stats-controls">
          <Segmented label="Time range" value={range} options={RANGES} onChange={setRange} />
        </div>
      </div>

      <div class="kpi-grid">
        <div class="kpi">
          <span class="kpi-label">Checks ({range}d)</span>
          <strong class="kpi-value">{rangeSum.checks}</strong>
        </div>
        <div class="kpi">
          <span class="kpi-label">Fixes accepted</span>
          <strong class="kpi-value">{rangeSum.accepted}</strong>
        </div>
        <div class="kpi">
          <span class="kpi-label">Accept rate</span>
          <strong class="kpi-value">{rangeSum.acceptRate === null ? '—' : `${rangeSum.acceptRate}%`}</strong>
        </div>
        <div class="kpi">
          <span class="kpi-label">Active streak</span>
          <strong class="kpi-value">{allSum.streak} {allSum.streak === 1 ? 'day' : 'days'}</strong>
        </div>
      </div>

      <div class="chart-card">
        <div class="chart-head">
          <h3>Checks &amp; fixes over time</h3>
          <div class="chart-legend" aria-hidden="true">
            <span><i class="lg-checks" />Checks</span>
            <span><i class="lg-fixes" />Fixes</span>
          </div>
        </div>
        <div class="bar-chart" role="img" aria-label={`Checks and fixes over the last ${range} days`}>
          {days.map((d, i) => {
            const checkPct = d.checks > 0 ? Math.max(10, Math.round((d.checks / maxVal) * 100)) : 4;
            const fixPct = d.accepted > 0 ? Math.max(10, Math.round((d.accepted / maxVal) * 100)) : 4;
            const showTick = range === '7' || i % 2 === 1 || i === days.length - 1;
            const title = `${shortDate(d.day)}: ${d.checks} ${d.checks === 1 ? 'check' : 'checks'}, ${d.accepted} ${d.accepted === 1 ? 'fix' : 'fixes'}`;
            return (
              <div class="bar-col" key={d.day} title={title}>
                <div class="bar-pair">
                  <span class="bar bar-checks" data-zero={d.checks === 0 || undefined} style={{ height: `${checkPct}%` }} />
                  <span class="bar bar-fixes" data-zero={d.accepted === 0 || undefined} style={{ height: `${fixPct}%` }} />
                </div>
                <span class="bar-tick">{showTick ? shortDate(d.day).replace(/^[A-Za-z]+ /, '') : ''}</span>
              </div>
            );
          })}
        </div>
      </div>

      <div class="group">
        <h3>By suggestion kind</h3>
        <div class="kind-bars">
          {CATEGORIES.map((c) => {
            const row = allSum.byKind[c];
            const total = row.accepted + row.dismissed;
            const pct = total > 0 ? Math.round((row.accepted / total) * 100) : 0;
            return (
              <div class="kind-bar-row" key={c} data-kind={c}>
                <div class="kind-bar-meta">
                  <CategoryName category={c}>{CATEGORY_LABEL[c]}</CategoryName>
                  <span class="kind-bar-counts">
                    {total > 0 ? `${row.accepted} accepted · ${row.dismissed} dismissed (${pct}%)` : 'No decisions yet'}
                  </span>
                </div>
                <div class="kind-track" aria-hidden="true">
                  <span class="kind-fill" style={{ width: `${pct}%` }} />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div class="group">
        <h3>Learned from your writing</h3>
        <p class="desc">As you accept or dismiss tips, grammarfree spots your personal terms and preferred editing level — all locally.</p>

        {wordIdeas.length > 0 && (
          <div class="learn-block">
            <p class="learn-sub">Suggested for your personal dictionary</p>
            <ul class="learn-list">
              {wordIdeas.map(({ word, count }) => (
                <li key={word} class="learn-row">
                  <div class="learn-text">
                    <strong>{word}</strong>
                    <span class="desc">Dismissed {count} times</span>
                  </div>
                  <div class="learn-actions">
                    <Button variant="primary" size="sm" onClick={() => addWord(word)}>Add word</Button>
                    <Button variant="ghost" size="sm" onClick={() => ignoreWord(word)}>Ignore</Button>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}

        {tuningIdeas.length > 0 && (
          <div class="learn-block">
            <p class="learn-sub">Suggested preference adjustments</p>
            <ul class="learn-list">
              {tuningIdeas.map(({ category, dismissRate, total }) => (
                <li key={category} class="learn-row">
                  <div class="learn-text">
                    <strong>{CATEGORY_LABEL[category]} suggestions</strong>
                    <span class="desc">You dismissed {dismissRate}% of {total} suggestions.</span>
                  </div>
                  <div class="learn-actions">
                    <Button
                      variant="quiet"
                      size="sm"
                      onClick={() => update((s) => ({ categories: { ...s.categories, [category]: false } }))}
                    >
                      Turn off {CATEGORY_LABEL[category].toLowerCase()}
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}

        {wordIdeas.length === 0 && tuningIdeas.length === 0 && (
          <p class="learn-empty">Keep writing as usual — words you repeatedly dismiss will appear here for one-click addition to your dictionary.</p>
        )}
      </div>

      {(allSum.checks > 0 || allSum.accepted > 0 || allSum.dismissed > 0) && (
        <div class="stats-foot">
          <Button variant="ghost" size="sm" onClick={resetAll}>Reset local stats</Button>
        </div>
      )}
    </div>
  );
}
