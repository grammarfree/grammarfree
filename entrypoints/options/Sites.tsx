import { useId, useState } from 'preact/hooks';
import { useNow, untilLabel } from '../../src/pages/pause';
import { findStyle } from '../../src/core/styles';
import { Button, Switch } from '../../src/ui/components';
import { pauseEnd, type SettingsPatch } from '../../src/core/storage';
import type { Settings } from '../../src/core/types';

/** Accepts a hostname or a full URL and keeps only the hostname. */
function toHostname(input: string): string | null {
  const raw = input.trim();
  if (!raw) return null;
  try {
    const host = new URL(raw.includes('://') ? raw : `https://${raw}`).hostname.toLowerCase();
    return host.includes('.') || host === 'localhost' ? host : null;
  } catch {
    return null;
  }
}

const without = <T,>(rec: Record<string, T>, key: string) => Object.fromEntries(Object.entries(rec).filter(([k]) => k !== key));

export function Sites({ settings, update }: { settings: Settings; update: (p: SettingsPatch) => void }) {
  const id = useId();
  const now = useNow();
  const [value, setValue] = useState('');
  const [error, setError] = useState('');
  const sites = [...settings.disabledSites].sort();
  const paused = Object.entries(settings.sitePauses).filter(([, t]) => t > now).sort(([a], [b]) => a.localeCompare(b));
  const styled = Object.entries(settings.siteStyles).sort(([a], [b]) => a.localeCompare(b));
  const everywhere = settings.pausedUntil && settings.pausedUntil > now ? settings.pausedUntil : null;

  const add = () => {
    if (!value.trim()) return;
    const host = toHostname(value);
    if (!host) {
      setError('That isn\'t a site address. Enter a hostname such as example.com, or paste a page URL.');
      return;
    }
    update((s) => ({ disabledSites: s.disabledSites.includes(host) ? s.disabledSites : [...s.disabledSites, host] }));
    setValue('');
    setError('');
  };

  return (
    <>
      <div class="toggle-row first">
        <div class="toggle-text">
          <div class="label">Check writing on all sites</div>
          <p class="desc">Turn this off to stop grammarfree everywhere until you turn it back on.</p>
        </div>
        <Switch label="Check writing on all sites" checked={settings.enabled} onChange={(v) => update({ enabled: v })} />
      </div>

      {settings.enabled && (
        <div class="pause-row" role="group" aria-label="Pause everywhere">
          {everywhere ? (
            <>
              <span class="desc">Paused everywhere {untilLabel(everywhere, now)}.</span>
              <Button variant="quiet" size="sm" onClick={() => update({ pausedUntil: null })}>Resume now</Button>
            </>
          ) : (
            <>
              <span class="desc">Pause everywhere:</span>
              <Button variant="ghost" size="sm" onClick={() => update({ pausedUntil: pauseEnd('hour') })}>For 1 hour</Button>
              <Button variant="ghost" size="sm" onClick={() => update({ pausedUntil: pauseEnd('tomorrow') })}>Until tomorrow</Button>
            </>
          )}
        </div>
      )}

      <div class="group">
        <h3>Off on these sites</h3>
        {sites.length === 0 && paused.length === 0 ? (
          <p class="desc">grammarfree checks every site. To turn it off or pause it on one, use the toolbar button while you're on it.</p>
        ) : (
          <ul class="site-list" aria-label="Sites where grammarfree is off or paused">
            {paused.map(([h, t]) => (
              <li>
                <span>{h} <span class="desc">paused {untilLabel(t, now)}</span></span>
                <Button variant="ghost" aria-label={`Resume on ${h}`} onClick={() => update((s) => ({ sitePauses: without(s.sitePauses, h) }))}>
                  Resume
                </Button>
              </li>
            ))}
            {sites.map((h) => (
              <li>
                <span>{h}</span>
                <Button variant="ghost" aria-label={`Turn back on for ${h}`}
                  onClick={() => update((s) => ({ disabledSites: s.disabledSites.filter((d) => d !== h) }))}>
                  Turn back on
                </Button>
              </li>
            ))}
          </ul>
        )}

        <form class="add" onSubmit={(e) => { e.preventDefault(); add(); }}>
          <label class="gf-visually-hidden" for={id}>Site to turn off</label>
          <input id={id} class="input" value={value} placeholder="example.com" autocomplete="off" spellcheck={false}
            aria-describedby={error ? `${id}-err` : undefined} aria-invalid={error ? true : undefined}
            onInput={(e) => { setValue(e.currentTarget.value); setError(''); }} />
          <Button type="submit" variant="quiet" disabled={!value.trim()}>Turn off for site</Button>
        </form>
        {error && <p id={`${id}-err`} class="error" role="alert">{error}</p>}
      </div>

      <div class="group">
        <h3>Styles for sites</h3>
        {styled.length === 0 ? (
          <p class="desc">To give a site its own writing style, pick one in the assistant's Rewrite tab and choose “Use on this site”.</p>
        ) : (
          <ul class="site-list" aria-label="Sites with their own writing style">
            {styled.map(([h, sid]) => (
              <li>
                <span>{h} <span class="desc">{findStyle(settings, sid)?.name ?? 'A deleted style'}</span></span>
                <Button variant="ghost" aria-label={`Clear the style for ${h}`} onClick={() => update((s) => ({ siteStyles: without(s.siteStyles, h) }))}>
                  Clear
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}
