import { useEffect, useId, useRef, useState } from 'preact/hooks';
import { OTHER_WAYS, RECOMMENDED_TITLE } from '../../src/core/chatgpt/copy';
import { mayContact, PROVIDERS } from '../../src/core/providers';
import { send, type SettingsPatch } from '../../src/core/storage';
import type { ProviderConfig, ProviderKind, Settings, Suggestion } from '../../src/core/types';
import { clearLastTest, CONN_LABEL, connState, loadLastTest, saveLastTest, signature, type LastTest } from '../../src/pages/connection';
import { ChatGptSignIn } from '../../src/pages/ChatGptSignIn';
import { ensureOrigin } from '../../src/pages/permissions';
import { ConnectionResult } from '../../src/pages/ConnectionResult';
import { plural } from '../../src/pages/hooks';
import { ProviderOptions } from '../../src/pages/ProviderOptions';
import { Button } from '../../src/ui/components';

const SHOWS_BASE_URL: ProviderKind[] = ['ollama', 'lmstudio', 'openai-compatible'];

type TestState =
  | { status: 'idle' }
  | { status: 'pending' }
  | { status: 'ok'; suggestions: Suggestion[] }
  | { status: 'error'; message: string; hint?: string };

function hintFor(kind: ProviderKind, message: string): string | undefined {
  if (/\b(401|403)\b|api key|invalid|unauthori[sz]ed|permission_denied|forbidden/i.test(message)) {
    return kind === 'gemini' ? 'Check the key in Google AI Studio.' : 'Check the API key.';
  }
  if (kind === 'chatgpt') return 'Sign in with ChatGPT again if the sign-in has ended.';
  if (kind === 'ollama') return 'Start Ollama with OLLAMA_ORIGINS="chrome-extension://*", then test again.';
  if (kind === 'lmstudio') return 'Turn on the local server and CORS in LM Studio, then test again.';
  if (/fetch|network|cors|failed|couldn't reach/i.test(message)) return 'Check the base URL and your internet connection.';
  return undefined;
}

/** Plain http to another machine: the text, and any key, cross the network unencrypted. */
function insecure(baseUrl?: string) {
  try {
    const url = new URL(baseUrl ?? '');
    return url.protocol === 'http:' && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  } catch {
    return false;
  }
}

export function KeyField(props: { id: string; value: string; onChange: (v: string) => void; onBlur: () => void; keyUrl?: string }) {
  const [shown, setShown] = useState(false);
  return (
    <div>
      <div class="inline">
        <label class="gf-visually-hidden" for={props.id}>API key</label>
        <input id={props.id} class="input" type={(shown ? 'text' : 'password') as 'text'} value={props.value} placeholder="API key"
          autocomplete="off" spellcheck={false} onInput={(e) => props.onChange(e.currentTarget.value)} onBlur={props.onBlur} />
        <Button variant="ghost" onClick={() => setShown(!shown)}>{shown ? 'Hide' : 'Show'}</Button>
      </div>
      {props.keyUrl && (
        <p class="desc">
          Get a key from <a href={props.keyUrl} target="_blank" rel="noreferrer">{new URL(props.keyUrl).hostname}</a>.
        </p>
      )}
    </div>
  );
}

/** Field by field, since stored objects can come back with their keys in another order. */
const sameProvider = (a: ProviderConfig, b: ProviderConfig) =>
  a.kind === b.kind && (a.baseUrl ?? '') === (b.baseUrl ?? '') && (a.apiKey ?? '') === (b.apiKey ?? '') && (a.model ?? '') === (b.model ?? '') && (a.account ?? '') === (b.account ?? '');

export function Connection({ settings, update }: { settings: Settings; update: (p: SettingsPatch) => Promise<unknown> | void }) {
  const uid = useId();
  const [draft, setDraft] = useState<ProviderConfig>(settings.provider);
  const [test, setTest] = useState<TestState>({ status: 'idle' });
  const [models, setModels] = useState<string[]>([]);
  const [modelsNote, setModelsNote] = useState('');
  const [loadingModels, setLoadingModels] = useState(false);
  /** Bumped when Chrome grants a host, so the model list loads for it. */
  const [granted, setGranted] = useState(0);
  const timer = useRef<number | undefined>(undefined);
  /** A text edit waiting out the pause before it saves. */
  const unsaved = useRef<ProviderConfig | null>(null);
  /** Bumped on every change, so a test or model list started for an older setup is ignored. */
  const gen = useRef(0);
  const kind = draft.kind;
  const info = PROVIDERS[kind];
  /** The last Test connection result, kept across visits while the setup it ran with stays the same. */
  const [last, setLast] = useState<LastTest | null>(null);
  useEffect(() => void loadLastTest().then(setLast), []);
  const forget = () => {
    setLast(null);
    void clearLastTest();
  };

  const persist = (next: ProviderConfig) => {
    clearTimeout(timer.current);
    unsaved.current = null;
    return update((s) => ({ provider: next, savedProviders: { ...s.savedProviders, [next.kind]: next } }));
  };
  const flush = () => {
    if (unsaved.current) void persist(unsaved.current);
  };
  const flushRef = useRef(flush);
  flushRef.current = flush;

  /** Text edits save after a pause; everything else saves at once. */
  const change = (patch: Partial<ProviderConfig>, opts: { debounce?: boolean } = {}) => {
    const next = { ...draft, ...patch };
    gen.current++;
    setDraft(next);
    setTest({ status: 'idle' });
    if (signature(next) !== signature(draft)) forget();
    if (opts.debounce) {
      clearTimeout(timer.current);
      unsaved.current = next;
      timer.current = window.setTimeout(() => flushRef.current(), 400);
    } else void persist(next);
  };

  // A key pasted just before the page closes still saves.
  useEffect(() => {
    const onHide = () => flushRef.current();
    window.addEventListener('pagehide', onHide);
    document.addEventListener('visibilitychange', onHide);
    return () => {
      window.removeEventListener('pagehide', onHide);
      document.removeEventListener('visibilitychange', onHide);
      flushRef.current();
    };
  }, []);

  // Another settings tab or the popup changed the provider: show that, unless
  // this tab has typing still to save.
  useEffect(() => {
    if (unsaved.current || sameProvider(settings.provider, draft)) return;
    gen.current++;
    if (settings.provider.kind !== draft.kind) {
      setModels([]);
      setModelsNote('');
    }
    setTest({ status: 'idle' });
    setDraft(settings.provider);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.provider]);

  const choose = (k: ProviderKind) => {
    if (k === kind) return;
    const p = PROVIDERS[k];
    const next: ProviderConfig = settings.savedProviders[k] ?? { kind: k, baseUrl: p.baseUrl, model: p.model };
    const previous = draft;
    gen.current++;
    clearTimeout(timer.current);
    unsaved.current = null;
    setModels([]);
    setModelsNote('');
    setLoadingModels(false);
    setTest({ status: 'idle' });
    setDraft(next);
    forget();
    void update((s) => ({ provider: next, savedProviders: { ...s.savedProviders, [previous.kind]: previous, [k]: next } }));
  };

  const ready = kind === 'chatgpt' ? !!draft.account : kind !== 'chrome-ai' && (info.needsKey ? !!draft.apiKey : !!draft.baseUrl);
  useEffect(() => {
    if (!ready) return setModels([]);
    let stale = false;
    const t = setTimeout(async () => {
      if (!(await mayContact(draft)) || stale) return;
      const res = await send({ type: 'models', provider: draft });
      if (!stale && res.ok) setModels(res.data);
    }, 600);
    return () => { stale = true; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, draft.baseUrl, draft.apiKey, draft.account, ready, granted]);

  const refresh = async () => {
    const mine = gen.current;
    const note = (text: string) => mine === gen.current && setModelsNote(text);
    try {
      const access = await ensureOrigin(draft.baseUrl);
      if (!access.ok) return note(`Chrome didn't allow access to ${access.host}.`);
    } catch {
      return note('The base URL isn\'t a valid address.');
    }
    setLoadingModels(true);
    const res = await send({ type: 'models', provider: draft });
    setLoadingModels(false);
    if (mine !== gen.current) return;
    if (res.ok) {
      setModels(res.data);
      note(res.data.length === 0 ? 'No models found. Type a model name instead.' : '');
    } else {
      note("Couldn't load the model list. Type a model name instead.");
    }
  };

  const runTest = async () => {
    const mine = gen.current;
    const show = (t: TestState) => mine === gen.current && setTest(t);
    setTest({ status: 'pending' });
    try {
      const access = await ensureOrigin(draft.baseUrl);
      if (!access.ok) {
        return show({ status: 'error', message: `Chrome didn't allow access to ${access.host}.`, hint: 'Choose Allow when Chrome asks, then test again.' });
      }
      setGranted((n) => n + 1);
    } catch {
      return show({ status: 'error', message: "The base URL isn't a valid address.", hint: 'Include the scheme, for example https://api.example.com/v1.' });
    }
    try {
      await persist(draft);
      const res = await send({ type: 'test' });
      if (mine === gen.current) {
        const t: LastTest = { sig: signature(draft), ok: res.ok, message: res.ok ? undefined : res.error, at: Date.now() };
        setLast(t);
        void saveLastTest(t);
      }
      if (res.ok) show({ status: 'ok', suggestions: res.data });
      else show({ status: 'error', message: res.error, hint: hintFor(kind, res.error) });
    } catch (e) {
      show({ status: 'error', message: e instanceof Error ? e.message : String(e) });
    }
  };

  // After a sign-in the settings reach this page a moment later; test once they have.
  const [testAfterSignIn, setTestAfterSignIn] = useState(false);
  useEffect(() => {
    if (!testAfterSignIn || kind !== 'chatgpt' || !draft.account) return;
    setTestAfterSignIn(false);
    void runTest();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [testAfterSignIn, kind, draft.account]);

  const pending = test.status === 'pending';
  const testButton = (
    <Button variant="primary" disabled={pending} onClick={() => void runTest()}>
      {pending ? 'Testing…' : 'Test connection'}
    </Button>
  );
  const result = (
    <div class="test-result" aria-live="polite">
      {test.status === 'ok' && (
        <ConnectionResult
          outcome={{ ok: true, suggestions: test.suggestions }}
          lead={<p>Connected. It found {plural(test.suggestions.length, 'suggestion', 'suggestions')} in a sample sentence{test.suggestions.length ? ':' : '.'}</p>}
        />
      )}
      {test.status === 'error' && <ConnectionResult outcome={{ ok: false, message: test.message, hint: test.hint }} lead={null} />}
    </div>
  );

  const baseUrlField = (
    <div class="field">
      <label for={`${uid}-base`}>Base URL</label>
      <input id={`${uid}-base`} class="input" type="url" value={draft.baseUrl ?? ''} placeholder={info.baseUrl}
        autocomplete="off" spellcheck={false} onInput={(e) => change({ baseUrl: e.currentTarget.value }, { debounce: true })} onBlur={flush} />
      {insecure(draft.baseUrl) && (
        <p class="error">
          This address uses plain http, so your text{info.needsKey ? ' and API key' : ''} cross the network unencrypted. Use https unless the server is on this computer.
        </p>
      )}
    </div>
  );

  const modelField = kind !== 'chrome-ai' && (
    <div class="field">
      <label for={`${uid}-model`}>Model</label>
      <div class="inline">
        <input id={`${uid}-model`} class="input" list={`${uid}-models`} value={draft.model ?? ''} placeholder={info.model}
          autocomplete="off" spellcheck={false} onInput={(e) => change({ model: e.currentTarget.value }, { debounce: true })} onBlur={flush} />
        <datalist id={`${uid}-models`}>{models.map((m) => <option value={m} />)}</datalist>
        <Button variant="ghost" disabled={loadingModels || !ready} onClick={() => void refresh()}>
          {loadingModels ? 'Loading…' : 'Refresh models'}
        </Button>
      </div>
      {modelsNote && <p class="desc">{modelsNote}</p>}
    </div>
  );

  const usingChatGpt = kind === 'chatgpt';
  const advanced = kind === 'gemini' || kind === 'anthropic';
  const state = connState(draft, last, pending);

  const badge = (
    <span class="conn-badge" data-state={state} role="status" aria-label={`Status: ${CONN_LABEL[state]}`}>
      <span class="conn-dot" aria-hidden="true" />
      {CONN_LABEL[state]}
    </span>
  );

  return (
    <>
      <p class="intro">
        grammarfree sends the text you're writing straight from this browser to the provider you choose. Nothing passes through a grammarfree server, because there isn't one.
      </p>
      <section class="conn conn-chatgpt" aria-labelledby={`${uid}-chatgpt`}>
        <h3 id={`${uid}-chatgpt`} class="conn-heading">
          {RECOMMENDED_TITLE} <span class="tag">Recommended</span>
          {usingChatGpt && (
            <span class="conn-badge" data-state={state} role="status" aria-label={`Status: ${CONN_LABEL[state]}`}>
              <span class="conn-dot" aria-hidden="true" />
              {CONN_LABEL[state]}
            </span>
          )}
        </h3>
        <ChatGptSignIn settings={settings} update={update} onConnected={() => setTestAfterSignIn(true)} />
        {usingChatGpt && ready && (
          <>
            {modelField}
            <div class="test">
              {testButton}
              {result}
              {test.status === 'idle' && state === 'error' && last?.message && <p class="error">{last.message}</p>}
            </div>
          </>
        )}
      </section>
      <details class="more-ways" open={!usingChatGpt}>
        <summary>{OTHER_WAYS}</summary>
        <div class="conn conn-other">
          <div class="field conn-provider">
            <label for={`${uid}-provider`}>Provider</label>
            <div class="conn-row">
              <span class="select-wrap">
                <select id={`${uid}-provider`} class="select" value={usingChatGpt ? '' : kind} onChange={(e) => choose(e.currentTarget.value as ProviderKind)}>
                  {usingChatGpt && <option value="" disabled>Choose a provider</option>}
                  <ProviderOptions />
                </select>
              </span>
              {!usingChatGpt && badge}
            </div>
            {!usingChatGpt && <p class="desc">{info.blurb}</p>}
          </div>

          {!usingChatGpt && (
            <>
            {info.needsKey && (
              <div class="field">
                <div class="label">API key</div>
                {kind === 'gemini' ? (
                  <>
                    <KeyField id={`${uid}-key`} value={draft.apiKey ?? ''} onChange={(v) => change({ apiKey: v }, { debounce: true })} onBlur={flush} />
                    <p class="desc">
                      No key yet? <a href={info.keyUrl} target="_blank" rel="noreferrer">Create a free one in Google AI Studio</a>. It takes a minute and needs no card.
                    </p>
                  </>
                ) : (
                  <KeyField id={`${uid}-key`} value={draft.apiKey ?? ''} keyUrl={info.keyUrl}
                    onChange={(v) => change({ apiKey: v }, { debounce: true })} onBlur={flush} />
                )}
              </div>
            )}
            {SHOWS_BASE_URL.includes(kind) && baseUrlField}
            {modelField}
            {advanced && (
              <details class="advanced">
                <summary>Advanced</summary>
                {baseUrlField}
              </details>
            )}
            <div class="test">
              {testButton}
              {result}
              {test.status === 'idle' && state === 'error' && last?.message && <p class="error">{last.message}</p>}
            </div>
            </>
          )}
        </div>
      </details>
    </>
  );
}
