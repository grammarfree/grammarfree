import type { Goals } from '../../core/types';
import { Button, Segmented } from '../../ui/components';
import { openSettings, quickSet } from '../actions';
import { store } from '../store';

type Choice<K extends keyof Goals> = { value: Goals[K]; label: string; hint: string }[];

const AUDIENCE: Choice<'audience'> = [
  { value: 'general', label: 'General', hint: 'Easy for anyone to follow without effort.' },
  { value: 'knowledgeable', label: 'Knowledgeable', hint: 'Readers who know the subject; some detail is fine.' },
  { value: 'expert', label: 'Expert', hint: 'Specialists; dense, technical writing is welcome.' },
];
const FORMALITY: Choice<'formality'> = [
  { value: 'informal', label: 'Informal', hint: 'Relaxed, like a message to a friend.' },
  { value: 'neutral', label: 'Neutral', hint: 'Plain and polite; suits most writing.' },
  { value: 'formal', label: 'Formal', hint: 'No slang or contractions; careful and correct.' },
];
const INTENT: Choice<'intent'> = [
  { value: 'inform', label: 'Inform', hint: 'Get facts across clearly.' },
  { value: 'describe', label: 'Describe', hint: 'Paint a picture of something.' },
  { value: 'convince', label: 'Convince', hint: 'Move the reader to agree or act.' },
  { value: 'tell-a-story', label: 'Tell a story', hint: 'Keep the reader with you to the end.' },
];
const DOMAIN: { value: Goals['domain']; label: string }[] = [
  { value: 'general', label: 'General' },
  { value: 'email', label: 'Email' },
  { value: 'business', label: 'Business' },
  { value: 'academic', label: 'Academic' },
  { value: 'technical', label: 'Technical' },
  { value: 'creative', label: 'Creative' },
  { value: 'casual', label: 'Casual' },
];

function setGoal<K extends keyof Goals>(key: K, value: Goals[K]) {
  store.pageGoals = { ...store.goals(), [key]: value };
  store.session?.recheck();
  store.update();
}

function Group<K extends keyof Goals>({ name, label, options }: { name: K; label: string; options: Choice<K> }) {
  const value = store.goals()[name];
  return (
    <div class="goal">
      <h3>{label}</h3>
      <Segmented label={label} value={value} options={options} onChange={(v) => setGoal(name, v)} />
      <p class="hint">{options.find((o) => o.value === value)?.hint}</p>
    </div>
  );
}

const labelOf = <T,>(list: { value: T; label: string }[], v: T) => list.find((o) => o.value === v)?.label ?? '';

/**
 * Who this page is written for: reader, formality, purpose and kind of writing.
 * Lives under Rewrite, folded away; it opens by itself when the panel is asked for goals.
 * Settings that hold on every page (English variety, which kinds to show) stay in settings.
 */
export function PageGoals({ open }: { open: boolean }) {
  const custom = store.pageGoals !== null;
  const g = store.goals();
  const summary = `${labelOf(AUDIENCE, g.audience)} reader, ${labelOf(FORMALITY, g.formality).toLowerCase()}, ${labelOf(INTENT, g.intent).toLowerCase()}`;
  return (
    <details class="fold goals" open={open}>
      <summary>
        <span class="goals-title">Who you're writing for</span>
        <span class="goals-sum">{summary}</span>
      </summary>
      <p class="lede">I tune clarity and tone tips, and rewrites, to this reader. It applies to this page until you leave it, or save it as your default.</p>
      <Group name="audience" label="Audience" options={AUDIENCE} />
      <Group name="formality" label="Formality" options={FORMALITY} />
      <Group name="intent" label="Purpose" options={INTENT} />
      <div class="goal">
        <h3>
          <label for="gf-domain">Kind of writing</label>
        </h3>
        <span class="select-wrap">
          <select id="gf-domain" class="select" value={g.domain} onChange={(e) => setGoal('domain', e.currentTarget.value as Goals['domain'])}>
            {DOMAIN.map((d) => (
              <option value={d.value}>{d.label}</option>
            ))}
          </select>
        </span>
      </div>
      <div class="row-actions">
        {custom && (
          <>
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                // Saved as the defaults for every page; this page then follows them.
                quickSet({ goals: store.goals() });
                store.pageGoals = null;
                store.update();
              }}
            >
              Save as my defaults
            </Button>
            <Button
              variant="quiet"
              size="sm"
              onClick={() => {
                store.pageGoals = null;
                store.session?.recheck();
                store.update();
              }}
            >
              Use my defaults
            </Button>
          </>
        )}
      </div>
      <p class="hint goals-more">
        English variety and the kinds of suggestion you see apply on every page.{' '}
        <button type="button" class="more" onClick={openSettings}>Change them in settings</button>
      </p>
    </details>
  );
}
