import { render } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { PROVIDERS } from '../../src/core/providers';
import { lastNDays, summarizeHistory } from '../../src/core/stats';
import { isConfigured, loadStatsStore, pauseEnd, send, type SettingsPatch } from '../../src/core/storage';
import { allStyles, findStyle } from '../../src/core/styles';
import type { StatsStore } from '../../src/core/types';
import { bootPage } from '../../src/pages/boot';
import { CONN_LABEL, connState, loadLastTest, type LastTest } from '../../src/pages/connection';
import { untilLabel, useNow } from '../../src/pages/pause';
import { useSettings } from '../../src/pages/hooks';
import { UpdateBanner } from '../../src/pages/UpdateBanner';
import { Buddy } from '../../src/ui/Buddy';
import { Button, Switch } from '../../src/ui/components';
import { ProviderIcon } from '../../src/ui/ProviderIcons';
import './popup.css';

bootPage();

type Site = { kind: 'site'; host: string } | { kind: 'own' } | { kind: 'unsupported' };

function siteOf(url?: string): Site {
  if (!url) return { kind: 'unsupported' };
  if (url.startsWith(chrome.runtime.getURL(''))) return { kind: 'own' };
  try {
    const u = new URL(url);
    const webStore = u.hostname === 'chromewebstore.google.com' || (u.hostname === 'chrome.google.com' && u.pathname.startsWith('/webstore'));
    if (!/^https?:$/.test(u.protocol) || webStore || !u.hostname) return { kind: 'unsupported' };
    return { kind: 'site', host: u.hostname };
  } catch {
    return { kind: 'unsupported' };
  }
}

const openTab = (url: string) => {
  void chrome.tabs.create({ url });
  window.close();
};

const openSettings = (section?: string) => {
  if (section) openTab(chrome.runtime.getURL(`/options.html#${section}`));
  else {
    void chrome.runtime.openOptionsPage();
    window.close();
  }
};

function Gear() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
    </svg>
  );
}

const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

function MiniChart({ store }: { store: StatsStore }) {
  const days = lastNDays(store.history, 7);
  const sum = summarizeHistory(days);
  const max = Math.max(1, ...days.map((d) => Math.max(d.checks, d.accepted)));

  return (
    <button
      type="button"
      class="mini-stats"
      onClick={() => openSettings('stats')}
      title="Open Stats & learning dashboard"
    >
      <div class="mini-stats-head">
        <span class="mini-stats-title">Last 7 days</span>
        <span class="mini-stats-nums">
          <span class="mini-key"><i class="dot-checks" /><b>{sum.checks}</b> checks</span>
          <span class="mini-key"><i class="dot-fixes" /><b>{sum.accepted}</b> fixes</span>
        </span>
      </div>
      <div class="mini-bars" aria-hidden="true">
        {days.map((d) => {
          const dt = new Date(`${d.day}T12:00:00`);
          const label = WEEKDAYS[dt.getDay()] ?? '';
          const checkPct = d.checks > 0 ? Math.max(14, Math.round((d.checks / max) * 100)) : 6;
          const fixPct = d.accepted > 0 ? Math.max(14, Math.round((d.accepted / max) * 100)) : 6;
          return (
            <div class="mini-col" key={d.day}>
              <div class="mini-pair">
                <span class="mini-bar bar-checks" data-zero={d.checks === 0 || undefined} style={{ height: `${checkPct}%` }} />
                <span class="mini-bar bar-fixes" data-zero={d.accepted === 0 || undefined} style={{ height: `${fixPct}%` }} />
              </div>
              <span class="mini-day">{label}</span>
            </div>
          );
        })}
      </div>
    </button>
  );
}

function App() {
  const { settings, update } = useSettings();
  const [site, setSite] = useState<Site | null>(null);
  const [statsStore, setStatsStore] = useState<StatsStore | null>(null);
  const [keys, setKeys] = useState<{ open: string; check: string } | null>(null);
  const [last, setLast] = useState<LastTest | null>(null);
  const [pausing, setPausing] = useState(false);
  const now = useNow();

  useEffect(() => {
    void chrome.tabs.query({ active: true, currentWindow: true }).then(([t]) => {
      const here = siteOf(t?.url);
      setSite(here);
      if (here.kind === 'site' && t?.id !== undefined && t.url) void send({ type: 'paint-button', tabId: t.id, url: t.url });
    });
    void loadStatsStore().then(setStatsStore);
    void loadLastTest().then(setLast);
    void chrome.commands.getAll().then((cmds) => {
      const key = (name: string) => cmds.find((c) => c.name === name)?.shortcut ?? '';
      setKeys({ open: key('open-assistant'), check: key('check-page') });
    });
  }, []);

  if (!settings) return null;

  const pausedFor = settings.pausedUntil && settings.pausedUntil > now ? settings.pausedUntil : null;
  const paused = !settings.enabled || !!pausedFor;
  const host = site?.kind === 'site' ? site.host : null;
  const onHere = !!host && !settings.disabledSites.includes(host);
  const sitePause = host && settings.sitePauses[host] && settings.sitePauses[host]! > now ? settings.sitePauses[host]! : null;
  const off = paused || (!!host && (!onHere || !!sitePause));
  const configured = isConfigured(settings);
  const checking = settings.localChecks || (configured && settings.aiChecks);
  const info = PROVIDERS[settings.provider.kind];

  const change = (patch: SettingsPatch) => void update(patch);
  const resume = () => change({ enabled: true, pausedUntil: null });
  const pauseAll = (span: 'hour' | 'tomorrow' | 'resume') => {
    setPausing(false);
    change(span === 'resume' ? { enabled: false } : { pausedUntil: pauseEnd(span) });
  };
  const pauseHere = (h: string, span: 'hour' | 'tomorrow') => {
    setPausing(false);
    change((s) => ({ sitePauses: { ...s.sitePauses, [h]: pauseEnd(span) } }));
  };
  const resumeHere = (h: string) =>
    change((s) => ({ sitePauses: Object.fromEntries(Object.entries(s.sitePauses).filter(([k]) => k !== h)) }));
  const conn = configured ? connState(settings.provider, last) : null;
  const fallback = findStyle(settings, settings.activeStyle);
  const styleStops = [
    { value: '', label: host ? (fallback ? `Default (${fallback.name})` : 'Default') : 'Off' },
    ...allStyles(settings).map((x) => ({ value: x.id, label: x.name })),
  ];
  const styleValue = host ? (findStyle(settings, settings.siteStyles[host]) ? settings.siteStyles[host]! : '') : (settings.activeStyle ?? '');
  const styleIdx = Math.max(0, styleStops.findIndex((s) => s.value === styleValue));
  const currentStyle = styleStops[styleIdx] ?? styleStops[0]!;
  const pickStyle = (id: string) =>
    host
      ? change((s) => {
          const { [host]: _old, ...rest } = s.siteStyles;
          return { siteStyles: id ? { ...rest, [host]: id } : rest };
        })
      : change({ activeStyle: id || null });
  const toggleSite = (h: string, on: boolean) =>
    change((s) => {
      const rest = s.disabledSites.filter((x) => x !== h);
      return { disabledSites: on ? rest : [...rest, h] };
    });

  let title = '';
  let note = '';
  if (paused) {
    title = 'Paused everywhere';
    note = pausedFor ? `Paused ${untilLabel(pausedFor, now)}.` : 'Paused until you resume.';
  } else if (host) {
    title = host.replace(/^www\./, '');
    note = !onHere
      ? 'Off on this site.'
      : sitePause
        ? `Paused here ${untilLabel(sitePause, now)}.`
        : checking
          ? 'Checking as you type.'
          : 'All checks are off.';
  } else if (site?.kind === 'own') {
    title = 'grammarfree';
    note = 'Ready on every site you write on.';
  } else if (site) {
    title = 'Not on this page';
    note = 'Chrome restricts extensions here.';
  }

  return (
    <main class="popup">
      <section class="here" data-off={off ? '' : undefined} aria-label="This page">
        <Buddy mood={off ? 'asleep' : 'clear'} size={42} react />
        <div class="here-text" aria-live="polite">
          <h1 class="where" title={host ?? undefined}>
            {title}
          </h1>
          <p class="note">{note}</p>
        </div>
        {paused ? (
          <Button variant="primary" size="sm" onClick={resume}>
            Resume
          </Button>
        ) : host && sitePause && onHere ? (
          <Button variant="primary" size="sm" onClick={() => resumeHere(host)}>
            Resume
          </Button>
        ) : host ? (
          <Switch label={`Check writing on ${host}`} checked={onHere} onChange={(on) => toggleSite(host, on)} />
        ) : null}
      </section>

      <div class="rows">
        <div class="row">
          <div class="grow">
            <p>Offline spelling &amp; grammar</p>
            <p class="note">On-device with Harper.</p>
          </div>
          <Switch label="Offline spelling and grammar" checked={settings.localChecks} onChange={(on) => change({ localChecks: on })} />
        </div>

        <div class="row">
          <div class="grow">
            <p>AI suggestions</p>
            {configured ? (
              <p class="note provider-line">
                <ProviderIcon kind={settings.provider.kind} size={14} />
                <span>{info.label}</span>
                {conn && (
                  <span class="conn-badge" data-state={conn} title={CONN_LABEL[conn]}>
                    <span class="conn-dot" aria-hidden="true" />
                    <span class="gf-visually-hidden">{CONN_LABEL[conn]}</span>
                  </span>
                )}
                {conn === 'error' && (
                  <button type="button" class="link" onClick={() => openSettings('connection')}>Fix</button>
                )}
              </p>
            ) : (
              <p class="note">Optional clarity, tone &amp; rewrites.</p>
            )}
          </div>
          {configured ? (
            <Switch label="AI suggestions" checked={settings.aiChecks} onChange={(on) => change({ aiChecks: on })} />
          ) : (
            <Button size="sm" onClick={() => openTab(chrome.runtime.getURL('/welcome.html#ai'))}>
              Connect
            </Button>
          )}
        </div>

        <div class="row row-slider">
          <div class="slider-head">
            <label for="popup-style-slider">{host ? 'Writing style here' : 'Writing style'}</label>
            <span class="slider-val">{currentStyle.label}</span>
          </div>
          <input
            id="popup-style-slider"
            class="style-slider"
            type="range"
            min={0}
            max={styleStops.length - 1}
            step={1}
            value={styleIdx}
            aria-valuetext={currentStyle.label}
            onInput={(e) => {
              const i = Number((e.currentTarget as HTMLInputElement).value);
              const stop = styleStops[i];
              if (stop) pickStyle(stop.value);
            }}
          />
          <div class="slider-ticks" aria-hidden="true">
            {styleStops.map((s, i) => (
              <button
                key={s.value || 'none'}
                type="button"
                tabIndex={-1}
                class="slider-dot"
                data-active={i === styleIdx || undefined}
                title={s.label}
                onClick={() => pickStyle(s.value)}
              />
            ))}
          </div>
        </div>

        <div class="row row-compact">
          <p class="grow">Buddy in text fields</p>
          <Switch label="Buddy in text fields" checked={settings.showBuddy} onChange={(on) => change({ showBuddy: on })} />
        </div>
      </div>

      {statsStore && <MiniChart store={statsStore} />}

      {keys?.open && (
        <p class="note shortcut-line">
          <span><kbd>{keys.open}</kbd> assistant · right-click any field to check</span>
        </p>
      )}

      {pausing && !paused && (
        <div class="pause-menu" id="pause-menu" role="group" aria-label="Pause">
          {host && onHere && !sitePause && (
            <div class="pause-group">
              <p class="note">On {host.replace(/^www\./, '')}</p>
              <Button variant="quiet" size="sm" onClick={() => pauseHere(host, 'hour')}>1 hour</Button>
              <Button variant="quiet" size="sm" onClick={() => pauseHere(host, 'tomorrow')}>Until tomorrow</Button>
            </div>
          )}
          <div class="pause-group">
            <p class="note">Everywhere</p>
            <Button variant="quiet" size="sm" onClick={() => pauseAll('hour')}>1 hour</Button>
            <Button variant="quiet" size="sm" onClick={() => pauseAll('tomorrow')}>Until tomorrow</Button>
            <Button variant="quiet" size="sm" onClick={() => pauseAll('resume')}>Until resumed</Button>
          </div>
        </div>
      )}

      <UpdateBanner compact />

      <footer class="actions">
        {!paused && (
          <Button variant="ghost" size="sm" aria-expanded={pausing} aria-controls="pause-menu" onClick={() => setPausing(!pausing)}>
            {pausing ? 'Cancel' : 'Pause…'}
          </Button>
        )}
        <Button variant="ghost" size="sm" onClick={() => openSettings('stats')}>
          Stats
        </Button>
        <Button variant="ghost" size="sm" class="settings" onClick={() => openSettings()}>
          <Gear />
          Settings
        </Button>
      </footer>
    </main>
  );
}

render(<App />, document.getElementById('app')!);
