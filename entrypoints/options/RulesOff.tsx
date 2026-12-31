import { useEffect, useRef, useState } from 'preact/hooks';
import { ruleName } from '../../src/core/local/map';
import { send, type SettingsPatch } from '../../src/core/storage';
import type { Settings } from '../../src/core/types';
import { Button } from '../../src/ui/components';

/** The Harper rules turned off from a suggestion card, each with a way back on. */
export function RulesOff({ settings, update }: { settings: Settings; update: (p: SettingsPatch) => void }) {
  const [about, setAbout] = useState<Record<string, string>>({});
  const rules = [...settings.rulesOff].sort((a, b) => ruleName(a).localeCompare(ruleName(b)));
  const listed = rules.join();
  useEffect(() => {
    if (listed) void send({ type: 'describe-rules', rules }).then((res) => res.ok && setAbout(res.data));
  }, [listed]);

  // The button pressed goes with its row: keep a keyboard user in the list.
  const list = useRef<HTMLUListElement>(null);
  const next = useRef<number | null>(null);
  useEffect(() => {
    if (next.current === null) return;
    const buttons = list.current?.querySelectorAll('button');
    buttons?.[Math.min(next.current, buttons.length - 1)]?.focus();
    next.current = null;
  }, [listed]);

  return (
    <div class="group">
      <h3>Rules you turned off</h3>
      {rules.length === 0 ? (
        <p class="desc">None. To stop a rule for good, open a suggestion’s menu on a page and choose “Turn off the … rule everywhere”.</p>
      ) : (
        <ul ref={list} class="site-list rule-list" aria-label="Rules you turned off">
          {rules.map((r, i) => (
            <li key={r}>
              <div>
                <div>{ruleName(r)}</div>
                {about[r] && <p class="desc">{about[r]}</p>}
              </div>
              <Button variant="ghost" aria-label={`Turn the ${ruleName(r)} rule back on`} onClick={() => {
                next.current = i;
                // The worker's write lands even if this page is closed at once; `update` only shows it here.
                void send({ type: 'rule-on', rule: r });
                update((s) => ({ rulesOff: s.rulesOff.filter((x) => x !== r) }));
              }}>
                Turn back on
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
