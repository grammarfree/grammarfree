import { render } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { PROVIDERS } from '../../src/core/providers';
import { isConfigured, loadStats, pauseEnd, send, type SettingsPatch } from '../../src/core/storage';
import { allStyles, findStyle } from '../../src/core/styles';
import type { Dialect, Stats } from '../../src/core/types';
import { bootPage } from '../../src/pages/boot';
import { CONN_LABEL, connState, loadLastTest, type LastTest } from '../../src/pages/connection';
import { untilLabel, useNow } from '../../src/pages/pause';
import { useSettings } from '../../src/pages/hooks';
import { Select, type SelectOption } from '../../src/pages/Select';
import { UpdateBanner } from '../../src/pages/UpdateBanner';
import { Buddy } from '../../src/ui/Buddy';
import { Button, Switch } from '../../src/ui/components';
import { ProviderIcon } from '../../src/ui/ProviderIcons';
import './popup.css';

bootPage();

const DIALECTS: SelectOption<Dialect>[] = [
  { value: 'american', label: 'American', badge: 'US' },
  { value: 'british', label: 'British', badge: 'UK' },
  { value: 'canadian', label: 'Canadian', badge: 'CA' },
  { value: 'australian', label: 'Australian', badge: 'AU' },
  { value: 'indian', label: 'Indian', badge: 'IN' },
];

type Site = { kind: 'site'; host: string } | { kind: 'own' } | { kind: 'unsupported' };

function siteOf(url?: string): Site {
  if (!url) return { kind: 'unsupported' };
  // The welcome and settings pages check their own fields; no site switch applies.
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

const openSettings = () => {
  void chrome.runtime.openOptionsPage();
  window.close();
};

function Gear() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
    </svg>
  );
}

/*
  The popup answers "is grammarfree on here?" first: a well holding the buddy,
  the site and its switch. The buddy falls asleep and fades where grammarfree is
  off, as the toolbar button does. Below it sit the checks, the English variety,
  the assistant's shortcut, and the way out to pausing or settings.
*/
function App() {
  const { settings, update } = useSettings();
  const [site, setSite] = useState<Site | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);
  const [keys, setKeys] = useState<{ open: string; check: string } | null>(null);
  const [last, setLast] = useState<LastTest | null>(null);
  const [pausing, setPausing] = useState(false);
  const now = useNow();

  useEffect(() => {
    void chrome.tabs.query({ active: true, currentWindow: true }).then(([t]) => {
      const here = siteOf(t?.url);
      setSite(here);
      // A page open since before an update can't report in; bring its button up to date,
      // and have the worker keep it so while the popup changes settings.
      if (here.kind === 'site' && t?.id !== undefined && t.url) void send({ type: 'paint-button', tabId: t.id, url: t.url });
    });
    void loadStats().then(setStats);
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

  // The worker repaints the toolbar button for this tab when settings change.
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
  const styleOptions = [
    ...(host ? [{ value: '', label: fallback ? `Default (${fallback.name})` : 'Default (none)' }] : [{ value: '', label: 'None' }]),
    ...allStyles(settings).map((x) => ({ value: x.id, label: x.name })),
  ];
  const styleValue = host ? (findStyle(settings, settings.siteStyles[host]) ? settings.siteStyles[host]! : '') : (settings.activeStyle ?? '');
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
    note = pausedFor ? `Nothing is checked ${untilLabel(pausedFor, now)}.` : 'Nothing is checked until you resume.';
  } else if (host) {
    title = host.replace(/^www\./, '');
    note = !onHere
      ? 'Off on this site. Still on everywhere else.'
      : sitePause
        ? `Paused here ${untilLabel(sitePause, now)}.`
        : checking
          ? 'Checking as you type.'
          : 'Every check is off. Turn one on below.';
  } else if (site?.kind === 'own') {
    title = 'grammarfree';
    note = 'Ready on every site you write on.';
  } else if (site) {
    title = 'Not on this page';
    note = "Chrome doesn't let extensions check this page.";
  }

  return (
    <main class="popup">
      <section class="here" data-off={off ? '' : undefined} aria-label="This page">
        <Buddy mood={off ? 'asleep' : 'clear'} size={44} react />
        <div class="here-text" aria-live="polite">
          <h1 class="where" title={host ?? undefined}>
            {title}
          </h1>
          <p class="note">{note}</p>
        </div>
        {paused ? (
          <Button variant="primary" onClick={resume}>
            Resume
          </Button>
        ) : host && sitePause && onHere ? (
          <Button variant="primary" onClick={() => resumeHere(host)}>
            Resume
          </Button>
        ) : host ? (
          <Switch label={`Check writing on ${host}`} checked={onHere} onChange={(on) => toggleSite(host, on)} />
        ) : null}
      </section>

      <div class="rows">
        <div class="row">
          <div class="grow">
            <p>Spelling and grammar</p>
            <p class="note">On your device, free and offline.</p>
          </div>
          <Switch label="Spelling and grammar" checked={settings.localChecks} onChange={(on) => change({ localChecks: on })} />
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
                  <button type="button" class="link" onClick={openSettings}>Fix</button>
                )}
              </p>
            ) : (
              <p class="note">Connect an AI for clarity, tone and rewrites.</p>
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

        <div class="row">
          <label class="grow" for="popup-dialect">
            English variety
          </label>
          <Select id="popup-dialect" compact align="right" value={settings.dialect} options={DIALECTS} onChange={(dialect) => change({ dialect })} />
        </div>

        <div class="row">
          <label class="grow" for="popup-style">
            {host ? 'Writing style here' : 'Writing style'}
            <span class="note block">For rewrites and drafts.</span>
          </label>
          <Select id="popup-style" compact align="right" value={styleValue} options={styleOptions} onChange={pickStyle} />
        </div>

        <div class="row">
          <div class="grow">
            <p>Buddy in text fields</p>
          </div>
          <Switch label="Buddy in text fields" checked={settings.showBuddy} onChange={(on) => change({ showBuddy: on })} />
        </div>
      </div>

      <div class="notes">
        {stats && stats.checks + stats.accepted > 0 && (
          <p class="note">
            <b>{stats.checks}</b> {stats.checks === 1 ? 'check' : 'checks'} and <b>{stats.accepted}</b> {stats.accepted === 1 ? 'fix' : 'fixes'} today.
          </p>
        )}
        {keys && (
          <p class="note keys">
            {keys.open ? (
              <span>
                <kbd>{keys.open}</kbd> open the assistant
              </span>
            ) : null}
            {keys.check ? (
              <span>
                <kbd>{keys.check}</kbd> check the field
              </span>
            ) : null}
            {!keys.open && !keys.check && 'No keyboard shortcuts are set. '}
            <button type="button" class="link" onClick={() => openTab('chrome://extensions/shortcuts')}>
              {keys.open || keys.check ? 'Change shortcuts' : 'Set them'}
            </button>
          </p>
        )}
      </div>

      {pausing && !paused && (
        <div class="pause-menu" id="pause-menu" role="group" aria-label="Pause">
          {host && onHere && !sitePause && (
            <div class="pause-group">
              <p class="note">On {host.replace(/^www\./, '')}</p>
              <Button variant="quiet" size="sm" onClick={() => pauseHere(host, 'hour')}>For 1 hour</Button>
              <Button variant="quiet" size="sm" onClick={() => pauseHere(host, 'tomorrow')}>Until tomorrow</Button>
            </div>
          )}
          <div class="pause-group">
            <p class="note">Everywhere</p>
            <Button variant="quiet" size="sm" onClick={() => pauseAll('hour')}>For 1 hour</Button>
            <Button variant="quiet" size="sm" onClick={() => pauseAll('tomorrow')}>Until tomorrow</Button>
            <Button variant="quiet" size="sm" onClick={() => pauseAll('resume')}>Until I resume</Button>
          </div>
        </div>
      )}

      <UpdateBanner compact />

      <footer class="actions">
        {!paused && (
          <Button variant="ghost" aria-expanded={pausing} aria-controls="pause-menu" onClick={() => setPausing(!pausing)}>
            {pausing ? 'Not now' : 'Pause…'}
          </Button>
        )}
        <Button variant="ghost" class="settings" onClick={openSettings}>
          <Gear />
          Settings
        </Button>
      </footer>
    </main>
  );
}

render(<App />, document.getElementById('app')!);
