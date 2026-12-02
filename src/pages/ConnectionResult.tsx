import type { ComponentChildren } from 'preact';
import type { Suggestion } from '../core/types';
import { Proof } from '../ui/components';
import { SAMPLE } from './sample';

export type Outcome = { ok: true; suggestions: Suggestion[] } | { ok: false; message: string; hint?: string };

/**
 * What a connection test found, shared by the welcome guide and settings: on success a lead line and up to
 * two of the suggestions it made on the sample sentence, on failure the error and what to try. `children`
 * follow either, for the page's own next step.
 */
export function ConnectionResult(props: { outcome: Outcome; lead: ComponentChildren; children?: ComponentChildren }) {
  const { outcome } = props;
  if (!outcome.ok) {
    return (
      <>
        <p class="error">{outcome.message}</p>
        {outcome.hint && <p class="desc">{outcome.hint}</p>}
        {props.children}
      </>
    );
  }
  return (
    <>
      {props.lead}
      {outcome.suggestions.length > 0 && (
        <ul class="samples">
          {outcome.suggestions.slice(0, 2).map((s) => (
            <li key={s.id}>
              <Proof text={SAMPLE} start={s.start} end={s.end} replacement={s.replacements[0] ?? s.original} />
              <p class="desc">{s.title}</p>
            </li>
          ))}
        </ul>
      )}
      {props.children}
    </>
  );
}
