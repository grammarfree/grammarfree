import { render } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { PROVIDERS } from '../../src/core/providers';
import { lastNDays, summarizeHistory } from '../../src/core/stats';
import { isConfigured, loadStatsStore, send, type SettingsPatch } from '../../src/core/storage';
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

// Lucide `settings` and `power`.
function Gear() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M9.671 4.136a2.34 2.34 0 0 1 4.659 0 2.34 2.34 0 0 0 3.319 1.915 2.34 2.34 0 0 1 2.33 4.033 2.34 2.34 0 0 0 0 3.831 2.34 2.34 0 0 1-2.33 4.033 2.34 2.34 0 0 0-3.319 1.915 2.34 2.34 0 0 1-4.659 0 2.34 2.34 0 0 0-3.32-1.915 2.34 2.34 0 0 1-2.33-4.033 2.34 2.34 0 0 0 0-3.831A2.34 2.34 0 0 1 6.35 6.051a2.34 2.34 0 0 0 3.319-1.915" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

function Power() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M12 2v10" />
      <path d="M18.4 6.6a9 9 0 1 1-12.77.04" />
    </svg>
  );
}

const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

function MiniChart({ store }: { store: StatsStore }) {
  const days = lastNDays(store.history, 7);
  const sum = summarizeHistory(days);
  const max = Math.max(1, ...days.map((d) => d.checks));

  return (
    <button type="button" class="mini-stats" onClick={() => openSettings('stats')}>
      <span class="mini-stats-text">
        <b>{sum.checks}</b> checks, <b>{sum.accepted}</b> fixes this week
      </span>
      <span class="mini-bars" aria-hidden="true">
        {days.map((d) => (
          <span key={d.day} class="mini-bar" data-zero={d.checks === 0 || undefined} style={{ height: `${d.checks > 0 ? Math.max(18, Math.round((d.checks / max) * 100)) : 12}%` }} />
        ))}
      </span>
    </button>
  );
}

function App() {
  const { settings, update } = useSettings();
  const [site, setSite] = useState<Site | null>(null);
  const [statsStore, setStatsStore] = useState<StatsStore | null>(null);
  const [last, setLast] = useState<LastTest | null>(null);
  const now = useNow();

  useEffect(() => {
    void chrome.tabs.query({ active: true, currentWindow: true }).then(([t]) => {
      const here = siteOf(t?.url);
      setSite(here);
      if (here.kind === 'site' && t?.id !== undefined && t.url) void send({ type: 'paint-button', tabId: t.id, url: t.url });
    });
    void loadStatsStore().then(setStatsStore);
    void loadLastTest().then(setLast);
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
  // One power button, as in uBlock Origin: on a site it turns grammarfree off or on there;
  // elsewhere, or while paused everywhere, it turns grammarfree off or on everywhere.
  // Timed pauses live in Settings.
  const siteOn = !!host && onHere && !sitePause;
  const powerOn = paused ? false : host ? siteOn : true;
  const powerLabel = paused || !host ? 'grammarfree everywhere' : `grammarfree on ${host.replace(/^www\./, '')}`;
  const power = () => {
    if (paused) return change({ enabled: true, pausedUntil: null });
    if (!host) return change({ enabled: false });
    change((s) => {
      const rest = s.disabledSites.filter((x) => x !== host);
      const pauses = Object.fromEntries(Object.entries(s.sitePauses).filter(([k]) => k !== host));
      return siteOn ? { disabledSites: [...rest, host] } : { disabledSites: rest, sitePauses: pauses };
    });
  };

  let title = '';
  let note = '';
  if (paused) {
    title = 'Paused everywhere';
    note = pausedFor ? `Paused ${untilLabel(pausedFor, now)}.` : 'Press the power button to turn it back on.';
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
        {(host || paused || site?.kind === 'own') && (
          <button type="button" class="power" aria-pressed={powerOn} aria-label={powerLabel} title={powerOn ? 'Turn off' : 'Turn on'} onClick={power}>
            <Power />
          </button>
        )}
        <Button variant="ghost" size="sm" icon class="settings" aria-label="Settings" title="Settings" onClick={() => openSettings()}>
          <Gear />
        </Button>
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

      <UpdateBanner compact />
    </main>
  );
}

render(<App />, document.getElementById('app')!);
