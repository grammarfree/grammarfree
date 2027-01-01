import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { useSettings } from '../../src/pages/hooks';
import { UpdateBanner, VersionStatus } from '../../src/pages/UpdateBanner';
import { Wordmark } from '../../src/pages/Wordmark';
import type { SettingsPatch } from '../../src/core/storage';
import { Appearance } from './Appearance';
import { Connection } from './Connection';
import { Dictionary } from './Dictionary';
import { Privacy } from './Privacy';
import { Section } from './Section';
import { Sites } from './Sites';
import { Stats } from './Stats';
import { Styles } from './Styles';
import { Writing } from './Writing';

/** Each section's one name, used for both its sidebar link and its heading so the two always read the same. */
const NAV = [
  { id: 'connection', title: 'Connect an AI' },
  { id: 'writing', title: 'How you write' },
  { id: 'styles', title: 'Writing styles' },
  { id: 'stats', title: 'Stats & learning' },
  { id: 'dictionary', title: 'Your dictionary' },
  { id: 'sites', title: 'Where it runs' },
  { id: 'buddy', title: 'Your buddy' },
  { id: 'privacy', title: 'Your data' },
] as const;

function useScrollSpy(ids: readonly string[], ready: boolean) {
  const [active, setActive] = useState<string>(ids[0] ?? '');
  useEffect(() => {
    if (!ready) return;
    const visible = new Set<string>();
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) (e.isIntersecting ? visible.add(e.target.id) : visible.delete(e.target.id));
        const first = ids.find((id) => visible.has(id));
        if (first) setActive(first);
      },
      { rootMargin: '-15% 0px -70% 0px' },
    );
    ids.forEach((id) => { const el = document.getElementById(id); if (el) io.observe(el); });
    const onScroll = () => {
      if (window.innerHeight + window.scrollY >= document.body.scrollHeight - 4) setActive(ids[ids.length - 1] ?? '');
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => { io.disconnect(); window.removeEventListener('scroll', onScroll); };
  }, [ready]);
  return [active, setActive] as const;
}

export function App() {
  const { settings, update } = useSettings();
  const [savedId, setSavedId] = useState<string | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const [active, setActive] = useScrollSpy(NAV.map((n) => n.id), !!settings);

  /** Wraps an update so the owning section shows "Saved" for a moment. */
  const saver = useCallback(
    (section: string) => (patch: SettingsPatch) => {
      const done = update(patch);
      return done.then((saved) => {
        if (saved === false) return;
        setSavedId(section);
        clearTimeout(timer.current);
        timer.current = window.setTimeout(() => setSavedId(null), 1500);
      });
    },
    [update],
  );

  if (!settings) return null;
  const on = (id: string) => savedId === id;
  const title = (id: (typeof NAV)[number]['id']) => NAV.find((n) => n.id === id)!.title;

  return (
    <div class="page">
      <header class="side">
        <Wordmark />
        <nav aria-label="Settings sections">
          <ul>
            {NAV.map((n) => (
              <li>
                <a href={`#${n.id}`} aria-current={active === n.id ? 'location' : undefined} onClick={() => setActive(n.id)}>
                  {n.title}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <VersionStatus />
      </header>

      <main class="content">
        <div class="page-head">
          <h1>Settings</h1>
          <p class="lede">Changes save as you make them.</p>
        </div>
        <UpdateBanner />
        <Section id="connection" title={title('connection')} saved={on('connection')}>
          <Connection key={settings.erased} settings={settings} update={saver('connection')} />
          <p class="desc guide">
            <a href="/welcome.html">Open the setup guide</a> to try grammarfree on a practice note.
          </p>
        </Section>
        <Section id="writing" title={title('writing')} saved={on('writing')}>
          <Writing settings={settings} update={saver('writing')} />
        </Section>
        <Section id="styles" title={title('styles')} saved={on('styles')}>
          <Styles key={settings.erased} settings={settings} update={saver('styles')} />
        </Section>
        <Section id="stats" title={title('stats')} saved={on('stats')}>
          <Stats settings={settings} update={saver('stats')} />
        </Section>
        <Section id="dictionary" title={title('dictionary')} saved={on('dictionary')}>
          <Dictionary settings={settings} update={saver('dictionary')} />
        </Section>
        <Section id="sites" title={title('sites')} saved={on('sites')}>
          <Sites settings={settings} update={saver('sites')} />
        </Section>
        <Section id="buddy" title={title('buddy')} saved={on('buddy')}>
          <Appearance settings={settings} update={saver('buddy')} />
        </Section>
        <Section id="privacy" title={title('privacy')} saved={false}>
          <Privacy />
        </Section>
      </main>
    </div>
  );
}
