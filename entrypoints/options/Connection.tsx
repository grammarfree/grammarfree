import { useEffect, useId, useRef, useState } from 'preact/hooks';
import { OTHER_WAYS } from '../../src/core/chatgpt/copy';
import { mayContact, PROVIDERS } from '../../src/core/providers';
import { send, type SettingsPatch } from '../../src/core/storage';
import type { ProviderConfig, ProviderKind, Settings, Suggestion } from '../../src/core/types';
import { clearLastTest, CONN_LABEL, connState, loadLastTest, saveLastTest, signature, type LastTest } from '../../src/pages/connection';
import { ChatGptSignIn } from '../../src/pages/ChatGptSignIn';
import { ensureOrigin } from '../../src/pages/permissions';
import { ConnectionResult } from '../../src/pages/ConnectionResult';
import { plural } from '../../src/pages/hooks';
import { Button } from '../../src/ui/components';
import { ProviderIcon } from '../../src/ui/ProviderIcons';

const SHOWS_BASE_URL: ProviderKind[] = ['ollama', 'lmstudio', 'openai-compatible'];

interface ProviderCardInfo {
  kind: ProviderKind;
  name: string;
  tag?: string;
  short: string;
}

const PRIMARY_PROVIDERS: ProviderCardInfo[] = [
  { kind: 'chatgpt', name: 'ChatGPT', tag: 'Easiest', short: 'Sign in with your ChatGPT account — no API key.' },
  { kind: 'gemini', name: 'Google Gemini', tag: 'Free key', short: 'Quick free key from Google AI Studio.' },
  { kind: 'chrome-ai', name: 'Chrome built-in AI', tag: 'On device', short: 'Runs inside Chrome. Free & completely private.' },
  { kind: 'anthropic', name: 'Claude', tag: 'API key', short: 'Connect your Anthropic Claude API key.' },
];

const EXTRA_PROVIDERS: ProviderCardInfo[] = [
  { kind: 'ollama', name: 'Ollama', tag: 'Local', short: 'Run open models on your own computer.' },
  { kind: 'lmstudio', name: 'LM Studio', tag: 'Local', short: 'Connect to LM Studio running locally.' },
  { kind: 'openai-compatible', name: 'Other API', tag: 'Custom', short: 'OpenAI API key, OpenRouter, Groq, or Together.' },
];

type TestState =
  | { status: 'idle' }
  | { status: 'pending' }
  | { status: 'ok'; suggestions: Suggestion[] }
  | { status: 'error'; message: string; hint?: string };

function hintFor(kind: ProviderKind, message: string): string | undefined {
  if (/\b(401|403)\b|api key|invalid|unauthori[sz]ed|permission_denied|forbidden/i.test(message)) {
    return kind === 'gemini' ? 'Check your key in Google AI Studio.' : 'Double-check your API key.';
  }
  if (kind === 'chatgpt') return 'Try signing in with ChatGPT again if your session expired.';
  if (kind === 'ollama') return 'Start Ollama with OLLAMA_ORIGINS="chrome-extension://*", then test again.';
  if (kind === 'lmstudio') return 'Turn on the local server and CORS in LM Studio, then test again.';
  if (/fetch|network|cors|failed|couldn't reach/i.test(message)) return 'Check the address and your internet connection.';
  return undefined;
}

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
        <input id={props.id} class="input" type={(shown ? 'text' : 'password') as 'text'} value={props.value} placeholder="Paste your key here"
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

const sameProvider = (a: ProviderConfig, b: ProviderConfig) =>
  a.kind === b.kind && (a.baseUrl ?? '') === (b.baseUrl ?? '') && (a.apiKey ?? '') === (b.apiKey ?? '') && (a.model ?? '') === (b.model ?? '') && (a.account ?? '') === (b.account ?? '');

export function Connection({ settings, update }: { settings: Settings; update: (p: SettingsPatch) => Promise<unknown> | void }) {
  const uid = useId();
  const [draft, setDraft] = useState<ProviderConfig>(settings.provider);
  const [test, setTest] = useState<TestState>({ status: 'idle' });
  const [models, setModels] = useState<string[]>([]);
  const [modelsNote, setModelsNote] = useState('');
  const [loadingModels, setLoadingModels] = useState(false);
  const [granted, setGranted] = useState(0);
  const timer = useRef<number | undefined>(undefined);
  const unsaved = useRef<ProviderConfig | null>(null);
  const gen = useRef(0);
  const kind = draft.kind;
  const info = PROVIDERS[kind];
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
      return note("That server address doesn't look right.");
    }
    setLoadingModels(true);
    const res = await send({ type: 'models', provider: draft });
    setLoadingModels(false);
    if (mine !== gen.current) return;
    if (res.ok) {
      setModels(res.data);
      note(res.data.length === 0 ? 'No models listed — you can type one manually.' : '');
    } else {
      note("Couldn't load the model list. You can type a model name instead.");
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
      return show({ status: 'error', message: "That server address doesn't look right.", hint: 'Include https:// or http://, e.g. https://api.openai.com/v1.' });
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

  const [testAfterSignIn, setTestAfterSignIn] = useState(false);
  useEffect(() => {
    if (!testAfterSignIn || kind !== 'chatgpt' || !draft.account) return;
    setTestAfterSignIn(false);
    void runTest();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [testAfterSignIn, kind, draft.account]);

  const pending = test.status === 'pending';
  const state = connState(draft, last, pending);
  const usingExtra = EXTRA_PROVIDERS.some((p) => p.kind === kind);
  const simpleProvider = kind === 'chatgpt' || kind === 'gemini' || kind === 'anthropic';

  const baseUrlField = (
    <div class="field">
      <label for={`${uid}-base`}>Server address</label>
      <input id={`${uid}-base`} class="input" type="url" value={draft.baseUrl ?? ''} placeholder={info.baseUrl}
        autocomplete="off" spellcheck={false} onInput={(e) => change({ baseUrl: e.currentTarget.value }, { debounce: true })} onBlur={flush} />
      {insecure(draft.baseUrl) && (
        <p class="error">
          This address uses plain http, so your text{info.needsKey ? ' and API key' : ''} cross the network unencrypted. Use https unless it runs on this computer.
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
          {loadingModels ? 'Loading…' : 'Refresh'}
        </Button>
      </div>
      {modelsNote && <p class="desc">{modelsNote}</p>}
    </div>
  );

  const renderCard = (p: ProviderCardInfo) => (
    <button
      key={p.kind}
      type="button"
      class="provider-card"
      aria-pressed={kind === p.kind}
      onClick={() => choose(p.kind)}
    >
      <span class="provider-card-icon"><ProviderIcon kind={p.kind} size={24} /></span>
      <span class="provider-card-body">
        <span class="provider-card-head">
          <span class="provider-card-name">{p.name}</span>
          {p.tag && <span class="tag">{p.tag}</span>}
        </span>
        <span class="provider-card-desc">{p.short}</span>
      </span>
    </button>
  );

  return (
    <>
      <p class="intro">
        Spelling and grammar already work offline. Pick an AI below if you also want clearer wording, tone tips, and one-click rewrites — your text goes straight to your chosen provider, never a grammarfree server.
      </p>

      <div class="provider-grid" role="group" aria-label="Popular AI providers">
        {PRIMARY_PROVIDERS.map(renderCard)}
      </div>

      <details class="more-ways" open={usingExtra}>
        <summary>{OTHER_WAYS}</summary>
        <div class="provider-grid" role="group" aria-label="Local and custom AI providers">
          {EXTRA_PROVIDERS.map(renderCard)}
        </div>
      </details>

      <section class="provider-setup" aria-label={`${info.label} setup`}>
        <div class="provider-setup-head">
          <ProviderIcon kind={kind} size={24} />
          <h3>{info.label}</h3>
          <span class="conn-badge" data-state={state} role="status" aria-label={`Status: ${CONN_LABEL[state]}`}>
            <span class="conn-dot" aria-hidden="true" />
            {CONN_LABEL[state]}
          </span>
        </div>

        {kind === 'chatgpt' ? (
          <ChatGptSignIn settings={settings} update={update} onConnected={() => setTestAfterSignIn(true)} />
        ) : (
          <p class="desc">{info.blurb}</p>
        )}

        {info.needsKey && (
          <div class="field">
            <div class="label">API key</div>
            {kind === 'gemini' ? (
              <>
                <KeyField id={`${uid}-key`} value={draft.apiKey ?? ''} onChange={(v) => change({ apiKey: v }, { debounce: true })} onBlur={flush} />
                <p class="desc">
                  Need a key? <a href={info.keyUrl} target="_blank" rel="noreferrer">Create a free one in Google AI Studio</a> — takes a minute, no card required.
                </p>
              </>
            ) : (
              <KeyField id={`${uid}-key`} value={draft.apiKey ?? ''} keyUrl={info.keyUrl}
                onChange={(v) => change({ apiKey: v }, { debounce: true })} onBlur={flush} />
            )}
          </div>
        )}

        {SHOWS_BASE_URL.includes(kind) && baseUrlField}
        {!simpleProvider && modelField}

        {simpleProvider && (kind !== 'chatgpt' || ready) && (
          <details class="advanced">
            <summary>Advanced (model &amp; server)</summary>
            {modelField}
            {(kind === 'gemini' || kind === 'anthropic') && baseUrlField}
          </details>
        )}

        {(kind !== 'chatgpt' || ready) && (
          <div class="test">
            <Button variant="primary" disabled={pending} onClick={() => void runTest()}>
              {pending ? 'Testing…' : 'Test connection'}
            </Button>
            <div class="test-result" aria-live="polite">
              {test.status === 'ok' && (
                <ConnectionResult
                  outcome={{ ok: true, suggestions: test.suggestions }}
                  lead={<p>Connected! Found {plural(test.suggestions.length, 'suggestion', 'suggestions')} in a quick test sentence{test.suggestions.length ? ':' : '.'}</p>}
                />
              )}
              {test.status === 'error' && <ConnectionResult outcome={{ ok: false, message: test.message, hint: test.hint }} lead={null} />}
              {test.status === 'idle' && state === 'error' && last?.message && <p class="error">{last.message}</p>}
            </div>
          </div>
        )}
      </section>
    </>
  );
}
