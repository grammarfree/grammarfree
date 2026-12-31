import { useEffect, useState } from 'preact/hooks';
import { isConfigured, send } from '../../core/storage';
import type { Result, RewriteMode } from '../../core/types';
import { allStyles } from '../../core/styles';
import { Button, Proof } from '../../ui/components';
import { Select } from '../../ui/Select';
import { change, MODE_LABEL, openSettings, setPageStyle } from '../actions';
import { after, editPending } from '../geometry';
import { store } from '../store';
import { adapterFor } from '../sites';
import { Scribble } from './icons';
import { MODES } from './modes';

/** The writing style for rewrites and drafts on this page, and whether it is this site's default. */
export function StylePicker() {
  const host = location.hostname;
  const style = store.style();
  const siteDefault = store.settings.siteStyles[host] ?? null;
  const id = style?.id ?? null;
  return (
    <div class="style-pick">
      <label for="gf-style">Writing style</label>
      <div class="style-pick-row">
        <div class="select-wrap">
          <Select
            id="gf-style"
            value={id ?? ''}
            options={[{ value: '', label: 'None' }, ...allStyles(store.settings).map((x) => ({ value: x.id, label: x.name, hint: x.description }))]}
            onChange={(v) => setPageStyle(v || null)}
          />
        </div>
        {host && (
          id === siteDefault ? (
            <span class="hint">Default on {host}</span>
          ) : (
            <Button variant="ghost" size="sm" onClick={() => setPageStyle(id, true)}>
              {id ? 'Use on this site' : 'Clear site default'}
            </Button>
          )
        )}
      </div>
      {style?.description && <p class="hint">{style.description}</p>}
    </div>
  );
}

type State =
  | { phase: 'idle' }
  | { phase: 'loading'; label: string }
  | { phase: 'result'; source: string; draft: boolean; result: string; again: () => void; notice?: string }
  | { phase: 'error'; message: string; again: () => void };

/** Rewrites the whole field, or drafts text for an empty one. Keyed by session, so state never crosses fields. */
export function RewriteTab() {
  const session = store.session!;
  const [state, setState] = useState<State>({ phase: 'idle' });
  const [ask, setAsk] = useState('');

  // The buddy shows its error mood while this tab shows an error, and stops when the tab closes.
  const failed = state.phase === 'error';
  useEffect(() => {
    if (store.rewriteFailed === failed) return;
    store.rewriteFailed = failed;
    store.update();
  }, [failed]);
  useEffect(() => () => {
    if (!store.rewriteFailed) return;
    store.rewriteFailed = false;
    store.update();
  }, []);

  if (adapterFor()?.id === 'docs') {
    return <div class="note"><p>I can't change text inside Google Docs yet, so rewrites aren't available here. Review still shows what I'd tweak, and you can make those edits in your document.</p></div>;
  }

  if (!isConfigured(store.settings)) {
    return (
      <div class="note">
        <p>Rewrites and drafts come from an AI you connect, such as your ChatGPT account.</p>
        <Button variant="primary" size="sm" onClick={openSettings}>Connect an AI</Button>
      </div>
    );
  }

  // `source` is the field's exact text when asked, whitespace included, so apply() can tell if it changed.
  // `again` asks afresh from the field's text at that moment, so a retry after an edit uses the new text.
  const run = async (label: string, req: Promise<Result<string>>, source: string, draft: boolean, again: () => void) => {
    setState({ phase: 'loading', label });
    const res = await req;
    setState(res.ok ? { phase: 'result', source, draft, result: res.data, again } : { phase: 'error', message: res.error, again });
  };

  const empty = !session.text.trim();
  const style = store.style();
  const rewrite = (mode: RewriteMode, instruction?: string) => {
    session.sync();
    const text = session.text;
    void run(
      MODE_LABEL[mode],
      send({ type: 'rewrite', text, mode, instruction, goals: store.goals(), styleId: store.styleId() }),
      text,
      false,
      () => rewrite(mode, instruction),
    );
  };
  const compose = (prompt: string) => {
    session.sync();
    void run('Writing a draft', send({ type: 'compose', prompt, goals: store.goals(), styleId: store.styleId() }), session.text, true, () => compose(prompt));
  };

  const apply = (s: Extract<State, { phase: 'result' }>) => {
    if (editPending(session.el)) return;
    session.sync();
    if (session.text !== s.source) {
      setState({ phase: 'error', message: "The text changed while I was writing. Try again and I'll rewrite what's there now.", again: s.again });
      return;
    }
    const draft = s.result.trim();
    const changed = change(session, 'rewrite', 0, session.text.length, draft, { before: s.source.trim(), after: draft });
    void after(changed, (entry) => {
      setState(entry ? { phase: 'idle' } : { ...s, notice: "This text box wouldn't take the change. You can select the result below and copy it." });
    });
  };

  if (state.phase === 'loading') {
    return (
      <div class="working">
        <Scribble />
        <p>{state.label}</p>
      </div>
    );
  }

  if (state.phase === 'error') {
    return (
      <div class="note" role="alert">
        <p>{state.message}</p>
        <div class="row-actions">
          <Button variant="primary" size="sm" onClick={state.again}>Try again</Button>
          <Button variant="ghost" size="sm" onClick={() => setState({ phase: 'idle' })}>Back</Button>
        </div>
      </div>
    );
  }

  if (state.phase === 'result') {
    return (
      <div class="result">
        <h2>{state.draft ? 'Here’s a draft' : 'Here’s the rewrite'}</h2>
        <p class="hint">{state.draft ? 'Insert it, or try again for another take.' : 'Replace your text with it, or try again for another take.'}</p>
        {state.notice && <p role="alert">{state.notice}</p>}
        {state.draft ? (
          <p class="gf-proof draft">{state.result}</p>
        ) : (
          <Proof text={state.source} start={0} end={state.source.length} replacement={state.result} context={false} maxCells={1_500_000} />
        )}
        <div class="row-actions">
          <Button variant="primary" size="sm" onClick={() => apply(state)}>
            {state.draft ? 'Insert draft' : 'Replace text'}
          </Button>
          <Button variant="quiet" size="sm" onClick={state.again}>Try again</Button>
          <Button variant="ghost" size="sm" onClick={() => setState({ phase: 'idle' })}>Discard</Button>
        </div>
      </div>
    );
  }

  if (empty) {
    return (
      <form
        class="compose"
        onSubmit={(e) => {
          e.preventDefault();
          if (ask.trim()) compose(ask.trim());
        }}
      >
        <h2>Not sure how to start?</h2>
        <p class="hint">Tell me what you want to say and I'll write a first draft into this empty box.</p>
        <StylePicker />
        <label for="gf-compose">What should it say?</label>
        <textarea
          id="gf-compose"
          class="textarea"
          rows={4}
          value={ask}
          placeholder="A short reply thanking Sam for the review and asking for a call on Thursday"
          onInput={(e) => setAsk(e.currentTarget.value)}
        />
        <Button type="submit" variant="primary" size="sm" disabled={!ask.trim()}>Write draft</Button>
      </form>
    );
  }

  return (
    <div class="rewrite">
      <h2>How should it sound?</h2>
      <p class="hint">I'll rewrite everything in the box. To change just a few words, select them first.</p>
      <StylePicker />
      {style && (
        <Button variant="primary" class="restyle" onClick={() => rewrite('restyle')}>
          Rewrite in “{style.name}”
        </Button>
      )}
      <h3 class="rw-label">Quick rewrites</h3>
      <div class="modes">
        {MODES.map((m) => (
          <Button variant="quiet" onClick={() => rewrite(m.mode)}>{m.label}</Button>
        ))}
      </div>
      <form
        class="custom"
        onSubmit={(e) => {
          e.preventDefault();
          if (ask.trim()) rewrite('custom', ask.trim());
        }}
      >
        <label for="gf-custom">Or tell me what to change</label>
        <textarea id="gf-custom" class="textarea" rows={2} value={ask} placeholder="Make it sound less like a sales pitch" onInput={(e) => setAsk(e.currentTarget.value)} />
        <Button type="submit" variant="primary" size="sm" disabled={!ask.trim()}>Rewrite</Button>
      </form>
    </div>
  );
}
