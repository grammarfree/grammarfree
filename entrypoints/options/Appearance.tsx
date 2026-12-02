import { useEffect, useState } from 'preact/hooks';
import type { SettingsPatch } from '../../src/core/storage';
import type { BuddyColor, BuddyPrefs, Settings } from '../../src/core/types';
import { Buddy, type Mood } from '../../src/ui/Buddy';
import { BUDDY_COLORS, isBuddyColor, PAPERS, paperVars } from '../../src/ui/buddy/palette';
import { setLiveliness } from '../../src/ui/buddy/runner';
import { Segmented, Switch } from '../../src/ui/components';

const MOODS: { value: Mood; label: string }[] = [
  { value: 'clear', label: 'All clear' },
  { value: 'checking', label: 'Checking' },
  { value: 'curious', label: 'Has ideas' },
  { value: 'surprised', label: 'Spotted a mistake' },
  { value: 'asleep', label: 'Paused' },
  { value: 'error', label: 'Something went wrong' },
  { value: 'done', label: 'Rewrite done' },
];

const MOTION: { value: BuddyPrefs['motion']; label: string }[] = [
  { value: 'lively', label: 'Lively' },
  { value: 'calm', label: 'Calm' },
  { value: 'still', label: 'Still' },
];

const MOTION_NOTE: Record<BuddyPrefs['motion'], string> = {
  lively: 'It looks around, fidgets, and flips through its pad and jots notes while it checks.',
  calm: 'It moves only to tell you something: a new suggestion, a fix, a finished check.',
  still: 'It never moves. Its face still changes to show how your writing is going.',
};

/** The buddy's paper and how much it moves, with a buddy to try them on. */
export function Appearance({ settings, update }: { settings: Settings; update: (p: SettingsPatch) => void }) {
  const prefs = settings.buddy;
  const color = isBuddyColor(prefs.color) ? prefs.color : 'lemon';
  const [mood, setMood] = useState<Mood>('clear');
  const [hops, setHops] = useState(0);
  const set = (patch: Partial<BuddyPrefs>) => update((s) => ({ buddy: { ...s.buddy, ...patch } }));

  // Applied here at once; the page's own copy follows when the change is stored.
  useEffect(() => setLiveliness(prefs.motion), [prefs.motion]);

  const pick = (color: BuddyColor) => {
    set({ color });
    setHops((h) => h + 1);
  };

  return (
    <>
      <div class="toggle-row first">
        <div class="toggle-text">
          <div class="label">Show the buddy in text fields</div>
          <p class="desc">Off hides it everywhere. Underlines and cards still work, and the assistant opens from the toolbar button or its shortcut.</p>
        </div>
        <Switch label="Show the buddy in text fields" checked={settings.showBuddy} onChange={(v) => update({ showBuddy: v })} />
      </div>
      <div class="stage" style={paperVars(color)}>
        <Buddy mood={mood} size={88} count={hops} react />
      </div>
      <div class="field">
        <div class="label">Try a mood</div>
        <Segmented label="Try a mood" value={mood} options={MOODS} onChange={setMood} />
      </div>

      <div class="field">
        <div class="label" id="buddy-paper">Paper</div>
        <div class="swatches" role="radiogroup" aria-labelledby="buddy-paper">
          {BUDDY_COLORS.map((c) => (
            <label class="swatch" title={PAPERS[c].label} style={{ '--p': PAPERS[c].paper, '--b': PAPERS[c].back }}>
              <input type="radio" name="buddy-paper" value={c} checked={color === c} onChange={() => pick(c)} />
              <span class="swatch-paper" aria-hidden="true" />
              <span class="gf-visually-hidden">{PAPERS[c].label}</span>
            </label>
          ))}
        </div>
      </div>

      <div class="field">
        <div class="label">Movement</div>
        <Segmented label="Movement" value={prefs.motion} options={MOTION} onChange={(motion) => set({ motion })} />
        <p class="desc">{MOTION_NOTE[prefs.motion]}</p>
      </div>
    </>
  );
}
