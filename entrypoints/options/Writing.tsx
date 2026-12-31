import { useId } from 'preact/hooks';
import { inertIf } from '../../src/pages/hooks';
import { Select, type SelectOption } from '../../src/pages/Select';
import { CATEGORY_LABEL, CategoryName, Segmented, Switch } from '../../src/ui/components';
import type { SettingsPatch } from '../../src/core/storage';
import type { CardDetail, Category, CheckDelay, Dialect, Goals, Settings, Strictness } from '../../src/core/types';
import { RulesOff } from './RulesOff';
import { Field } from './Section';

type Tuning = Exclude<keyof Settings['categories'], never>;

const AUDIENCE: { value: Goals['audience']; label: string }[] = [
  { value: 'general', label: 'General' },
  { value: 'knowledgeable', label: 'Knowledgeable' },
  { value: 'expert', label: 'Expert' },
];
const FORMALITY: { value: Goals['formality']; label: string }[] = [
  { value: 'informal', label: 'Casual' },
  { value: 'neutral', label: 'Neutral' },
  { value: 'formal', label: 'Formal' },
];
const DOMAIN: SelectOption<Goals['domain']>[] = [
  { value: 'general', label: 'Everyday writing', hint: 'Balanced for notes, messages, and posts' },
  { value: 'email', label: 'Email', hint: 'Clear, polite, easy to scan' },
  { value: 'business', label: 'Work & business', hint: 'Direct and professional' },
  { value: 'academic', label: 'Academic', hint: 'Precise, formal, evidence-focused' },
  { value: 'technical', label: 'Technical', hint: 'Exact, concise, jargon-friendly' },
  { value: 'creative', label: 'Creative', hint: 'Preserves rhythm and voice' },
  { value: 'casual', label: 'Social & casual', hint: 'Natural and conversational' },
];
const INTENT: { value: Goals['intent']; label: string }[] = [
  { value: 'inform', label: 'Inform' },
  { value: 'describe', label: 'Describe' },
  { value: 'convince', label: 'Convince' },
  { value: 'tell-a-story', label: 'Tell a story' },
];
const DIALECTS: SelectOption<Dialect>[] = [
  { value: 'american', label: 'American English', badge: 'US' },
  { value: 'british', label: 'British English', badge: 'UK' },
  { value: 'canadian', label: 'Canadian English', badge: 'CA' },
  { value: 'australian', label: 'Australian English', badge: 'AU' },
  { value: 'indian', label: 'Indian English', badge: 'IN' },
];
const STRICTNESS: { value: Strictness; label: string; hint: string }[] = [
  { value: 'light', label: 'Light touch', hint: 'Mistakes and obvious clarity fixes only. Leaves your phrasing alone.' },
  { value: 'balanced', label: 'Balanced', hint: 'Catches errors and trims wordiness without over-editing.' },
  { value: 'thorough', label: 'Thorough', hint: 'Full editing pass for clarity, flow, word choice, and tone.' },
];
const CHECK_DELAY: { value: CheckDelay; label: string; hint: string }[] = [
  { value: 'fast', label: 'Fast (1s)', hint: 'Checks quickly after you pause typing.' },
  { value: 'normal', label: 'Normal (1.5s)', hint: 'Waits for a natural breath between sentences.' },
  { value: 'relaxed', label: 'Relaxed (3s)', hint: 'Lets you finish a thought before AI suggestions appear.' },
];
const CARD_DETAIL: { value: CardDetail; label: string; hint: string }[] = [
  { value: 'minimal', label: 'Minimal', hint: 'Just the fix in one compact pill. Click the chevron to expand.' },
  { value: 'compact', label: 'Compact', hint: 'Title and tight diff by default; expand anytime for full explanation.' },
  { value: 'detailed', label: 'Detailed', hint: 'Always shows full sentence context and explanation.' },
];

const TUNING: { key: Tuning; desc: string }[] = [
  { key: 'clarity', desc: 'Shorter sentences, less clutter, and plainer wording.' },
  { key: 'engagement', desc: 'Stronger verbs, livelier words, and less repetition.' },
  { key: 'delivery', desc: 'Tone and politeness that match your reader.' },
];

function ToggleRow(props: {
  label: string;
  desc: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  kind?: Category;
  disabled?: boolean;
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
  const helpers = settings.writingHelpers ?? { factCheck: true, aiTells: true };
  const strictness = settings.strictness ?? 'balanced';
  const delay = settings.checkDelay ?? 'normal';
  const cardDetail = settings.cardDetail ?? 'compact';

  return (
    <>
      <div class="group">
        <h3>Language &amp; editing style</h3>
        <p class="desc">Control how selective grammarfree is and which English spelling it follows.</p>
        <div class="writing-grid">
          <Field label="English variety" htmlFor={`${uid}-dialect`}>
            <Select id={`${uid}-dialect`} value={settings.dialect} options={DIALECTS} onChange={(v) => update({ dialect: v })} />
          </Field>
          <Field label="Default kind of writing" htmlFor={`${uid}-domain`}>
            <Select id={`${uid}-domain`} value={g.domain} options={DOMAIN} onChange={(v) => setGoal('domain', v)} />
          </Field>
        </div>
        <Field label="How selective should suggestions be?" hint={STRICTNESS.find((x) => x.value === strictness)?.hint}>
          <Segmented label="Suggestion strength" value={strictness} options={STRICTNESS} onChange={(v) => update({ strictness: v })} />
        </Field>
      </div>

      <div class="group">
        <h3>Default writing goals</h3>
        <p class="desc">Used everywhere by default. You can override these for any page in the assistant’s Rewrite tab.</p>
        <Field label="Audience" hint="Who is reading this?">
          <Segmented label="Audience" value={g.audience} options={AUDIENCE} onChange={(v) => setGoal('audience', v)} />
        </Field>
        <Field label="Formality" hint="How relaxed or formal should it sound?">
          <Segmented label="Formality" value={g.formality} options={FORMALITY} onChange={(v) => setGoal('formality', v)} />
        </Field>
        <Field label="Purpose" hint="What do you want this writing to accomplish?">
          <Segmented label="Purpose" value={g.intent} options={INTENT} onChange={(v) => setGoal('intent', v)} />
        </Field>
      </div>

      <div class="group">
        <h3>Kinds of suggestion</h3>
        <p class="desc">
          Each kind uses its own colour and stroke. Clarity, engagement, and delivery use your connected AI
          {settings.aiChecks ? '.' : ' (turn on AI suggestions below to enable them).'}
        </p>
        <div class="rows">
          <ToggleRow
            kind="correctness"
            label={CATEGORY_LABEL.correctness}
            desc="Spelling, grammar, and punctuation. Always on."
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

      <div class="group">
        <h3>Extra writing helpers</h3>
        <div class="rows">
          <ToggleRow
            label="Flag checkable claims (Fact check)"
            desc="Gently highlights dates, stats, or factual claims that look uncertain so you can double-check them."
            checked={helpers.factCheck}
            disabled={!settings.aiChecks}
            onChange={(v) => update((s) => ({ writingHelpers: { ...s.writingHelpers, factCheck: v } }))}
          />
          <ToggleRow
            label="Catch generic, robotic phrasing"
            desc="Spots stock filler phrases like “delve into” or “in today’s fast-paced landscape” and offers plain wording."
            checked={helpers.aiTells}
            onChange={(v) => update((s) => ({ writingHelpers: { ...s.writingHelpers, aiTells: v } }))}
          />
        </div>
      </div>

      <div class="group">
        <h3>How checking behaves</h3>
        <div class="rows">
          <ToggleRow
            label="Instant checks on this device"
            desc="Offline spelling and grammar from Harper as you type."
            checked={settings.localChecks}
            onChange={(v) => update({ localChecks: v })}
          />
          <ToggleRow
            label="AI suggestions"
            desc="Clarity, tone, and wording tips from your connected AI after you pause."
            checked={settings.aiChecks}
            onChange={(v) => update({ aiChecks: v })}
          />
          <ToggleRow
            label="Rewrite &amp; synonym bar on text selection"
            desc="Shows quick rewrite options when you highlight a sentence, or synonyms when you double-click a word."
            checked={settings.selectionToolbar ?? true}
            onChange={(v) => update({ selectionToolbar: v })}
          />
          <ToggleRow
            label="Hide browser’s duplicate red spellcheck lines"
            desc="Turns off Chrome’s built-in dotted red underline inside active boxes so only grammarfree’s line shows."
            checked={settings.suppressNativeSpellcheck ?? true}
            onChange={(v) => update({ suppressNativeSpellcheck: v })}
          />
        </div>
        <Field label="Suggestion popup detail" hint={CARD_DETAIL.find((x) => x.value === cardDetail)?.hint}>
          <Segmented label="Suggestion popup detail" value={cardDetail} options={CARD_DETAIL} onChange={(v) => update({ cardDetail: v })} />
        </Field>
        <Field label="Pause before AI checks" hint={CHECK_DELAY.find((x) => x.value === delay)?.hint}>
          <Segmented label="Pause before AI checks" value={delay} options={CHECK_DELAY} onChange={(v) => update({ checkDelay: v })} />
        </Field>
      </div>

      <RulesOff settings={settings} update={update} />
    </>
  );
}
