import { useId } from 'preact/hooks';
import { inertIf } from '../../src/pages/hooks';
import { Select } from '../../src/pages/Select';
import { CATEGORY_LABEL, CategoryName, Segmented, Switch } from '../../src/ui/components';
import type { SettingsPatch } from '../../src/core/storage';
import type { Category, Dialect, Goals, Settings } from '../../src/core/types';
import { Field } from './Section';

type Tuning = Exclude<keyof Settings['categories'], never>;

const AUDIENCE: { value: Goals['audience']; label: string }[] = [
  { value: 'general', label: 'General' },
  { value: 'knowledgeable', label: 'Knowledgeable' },
  { value: 'expert', label: 'Expert' },
];
const FORMALITY: { value: Goals['formality']; label: string }[] = [
  { value: 'informal', label: 'Informal' },
  { value: 'neutral', label: 'Neutral' },
  { value: 'formal', label: 'Formal' },
];
const DOMAIN: { value: Goals['domain']; label: string }[] = [
  { value: 'general', label: 'General' },
  { value: 'academic', label: 'Academic' },
  { value: 'business', label: 'Business' },
  { value: 'technical', label: 'Technical' },
  { value: 'casual', label: 'Casual' },
  { value: 'creative', label: 'Creative' },
  { value: 'email', label: 'Email' },
];
const INTENT: { value: Goals['intent']; label: string }[] = [
  { value: 'inform', label: 'Inform' },
  { value: 'describe', label: 'Describe' },
  { value: 'convince', label: 'Convince' },
  { value: 'tell-a-story', label: 'Tell a story' },
];
const DIALECTS: { value: Dialect; label: string }[] = [
  { value: 'american', label: 'American' },
  { value: 'british', label: 'British' },
  { value: 'canadian', label: 'Canadian' },
  { value: 'australian', label: 'Australian' },
  { value: 'indian', label: 'Indian' },
];

const TUNING: { key: Tuning; desc: string }[] = [
  { key: 'clarity', desc: 'Shorter sentences and plainer wording.' },
  { key: 'engagement', desc: 'Livelier word choice and less repetition.' },
  { key: 'delivery', desc: 'Tone and phrasing that suit the reader.' },
];

function ToggleRow(props: {
  label: string;
  desc: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  /** A kind of suggestion: its name is drawn with that kind's underline, as a legend. */
  kind?: Category;
  /** Unavailable for now: the whole row dims and leaves the tab order. */
  disabled?: boolean;
  /** Always on: the row stays readable and only the switch is out of reach. */
  locked?: boolean;
}) {
  return (
    <div class="toggle-row" data-kind={props.kind} data-disabled={props.disabled} {...inertIf(!!props.disabled)}>
      <div class="toggle-text">
        <div class="label">{props.kind ? <CategoryName category={props.kind}>{props.label}</CategoryName> : props.label}</div>
        <p class="desc">{props.desc}</p>
      </div>
      <span class="switch-slot" data-locked={props.locked} {...inertIf(!!props.locked)}>
        <Switch label={props.label} checked={props.checked} onChange={props.onChange} />
      </span>
    </div>
  );
}

export function Writing({ settings, update }: { settings: Settings; update: (p: SettingsPatch) => void }) {
  const uid = useId();
  const setGoal = <K extends keyof Goals>(k: K, v: Goals[K]) => update((s) => ({ goals: { ...s.goals, [k]: v } }));
  const g = settings.goals;

  return (
    <>
      <div class="group">
        <h3>Goals</h3>
        <p class="desc">These are defaults. You can change them per page in the assistant.</p>
        <Field label="Audience" hint="Who will read this?">
          <Segmented label="Audience" value={g.audience} options={AUDIENCE} onChange={(v) => setGoal('audience', v)} />
        </Field>
        <Field label="Formality" hint="How formal should it sound?">
          <Segmented label="Formality" value={g.formality} options={FORMALITY} onChange={(v) => setGoal('formality', v)} />
        </Field>
        <Field label="Domain" htmlFor={`${uid}-domain`} hint="What kind of writing is it?">
          <div class="narrow">
            <Select id={`${uid}-domain`} value={g.domain} options={DOMAIN} onChange={(v) => setGoal('domain', v)} />
          </div>
        </Field>
        <Field label="Intent" hint="What should the writing do?">
          <Segmented label="Intent" value={g.intent} options={INTENT} onChange={(v) => setGoal('intent', v)} />
        </Field>
      </div>

      <div class="group">
        <h3>English variety</h3>
        <Field label="Spelling and usage" htmlFor={`${uid}-dialect`}>
          <div class="narrow">
            <Select id={`${uid}-dialect`} value={settings.dialect} options={DIALECTS} onChange={(v) => update({ dialect: v })} />
          </div>
        </Field>
      </div>

      <div class="group">
        <h3>What to check</h3>
        <div class="rows">
          <ToggleRow
            label="Instant checks on this device"
            desc="Spelling and grammar from Harper. Works offline, costs nothing, runs as you type."
            checked={settings.localChecks}
            onChange={(v) => update({ localChecks: v })}
          />
          <ToggleRow
            label="AI suggestions"
            desc="Deeper fixes for clarity, tone and word choice from your connected AI."
            checked={settings.aiChecks}
            onChange={(v) => update({ aiChecks: v })}
          />
        </div>
      </div>

      <div class="group">
        <h3>Kinds of suggestion</h3>
        <p class="desc">
          Each kind is underlined in its own colour and line style, shown here under its name. These switches choose what your AI looks for
          {settings.aiChecks ? '.' : ', so they need AI suggestions turned on.'}
        </p>
        <div class="rows">
          <ToggleRow
            kind="correctness"
            label={CATEGORY_LABEL.correctness}
            desc="Spelling, grammar and punctuation. Always on."
            checked
            locked
            onChange={() => undefined}
          />
          {TUNING.map((t) => (
            <ToggleRow
              kind={t.key}
              label={CATEGORY_LABEL[t.key]}
              desc={t.desc}
              checked={settings.categories[t.key]}
              disabled={!settings.aiChecks}
              onChange={(v) => update((s) => ({ categories: { ...s.categories, [t.key]: v } }))}
            />
          ))}
        </div>
      </div>
    </>
  );
}
