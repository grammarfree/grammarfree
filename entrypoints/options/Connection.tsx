import { useEffect, useId, useRef, useState } from 'preact/hooks';
import { OTHER_WAYS } from '../../src/core/chatgpt/copy';
import { mayContact, PROVIDERS } from '../../src/core/providers';
import { isProviderConfigured, locked, migrateProvider, sameProvider, send, SETUP_CHANGED, type SettingsPatch } from '../../src/core/storage';
import type { ProviderConfig, ProviderKind, Settings, Suggestion } from '../../src/core/types';
import { clearLastTest, CONN_LABEL, connState, isStored, loadLastTest, saveLastTest, signature, type LastTest } from '../../src/pages/connection';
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
  short: string;
}

const PRIMARY_PROVIDERS: ProviderCardInfo[] = [
  { kind: 'chatgpt', name: 'ChatGPT', short: 'Sign in with ChatGPT · no API key' },
  { kind: 'gemini', name: 'Google Gemini', short: 'Free key from Google AI Studio' },
  { kind: 'chrome-ai', name: 'Chrome built-in AI', short: '100% on-device inside Chrome' },
  { kind: 'anthropic', name: 'Claude', short: 'Anthropic API key' },
];

const EXTRA_PROVIDERS: ProviderCardInfo[] = [
  { kind: 'ollama', name: 'Ollama', short: 'Local open models on this computer' },
  { kind: 'lmstudio', name: 'LM Studio', short: 'Local LM Studio server' },
  { kind: 'openai-compatible', name: 'Other API', short: 'OpenAI, OpenRouter, Groq, Together' },
];

const ALL_PROVIDERS: ProviderCardInfo[] = [...PRIMARY_PROVIDERS, ...EXTRA_PROVIDERS];

type TestState =
  | { status: 'idle' }
  | { status: 'pending' }
  | { status: 'ok'; suggestions: Suggestion[] }
  | { status: 'error'; message: string; hint?: string };

/** A test ended because the setup it was for is no longer the stored one. */
const DROPPED: TestState = { status: 'error', message: SETUP_CHANGED };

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

/** Has what its provider needs before it can list its models. */
const listable = (p: ProviderConfig) =>
  p.kind === 'chatgpt' ? !!p.account : p.kind !== 'chrome-ai' && !!(PROVIDERS[p.kind].needsKey ? p.apiKey : p.baseUrl);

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

  const persist = (typed: ProviderConfig) => {
    clearTimeout(timer.current);
    unsaved.current = null;
    // Shown as it is saved, or the page would take its own change for another window's.
    const next = migrateProvider(typed);
    if (next !== typed) setDraft(next);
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
    // The worker may have refused the test before this page heard why.
    setTest((t) => (t.status === 'pending' || t === DROPPED ? DROPPED : { status: 'idle' }));
    setDraft(settings.provider);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.provider]);

  const choose = (k: ProviderKind) => {
    if (k === kind) return;
    const typed = unsaved.current;
    gen.current++;
    clearTimeout(timer.current);
    unsaved.current = null;
    setModels([]);
    setModelsNote('');
    setLoadingModels(false);
    setTest({ status: 'idle' });
    setDraft(configFor(k));
    forget();
    // Another tab may have saved newer setups than this one shows, so only what was typed here and not yet saved goes over them.
    void update((s) => {
      const saved = { ...s.savedProviders, [s.provider.kind]: s.provider, ...(typed && { [typed.kind]: typed }) };
      const next = saved[k] ?? { kind: k, baseUrl: PROVIDERS[k].baseUrl, model: PROVIDERS[k].model };
      return { provider: next, savedProviders: { ...saved, [k]: next }, fallbackProviders: s.fallbackProviders.filter((f) => f !== k) };
    });
  };

  const fallbacks = (settings.fallbackProviders ?? []).filter((f) => f !== kind);
  const configFor = (k: ProviderKind): ProviderConfig =>
    k === kind ? draft : settings.savedProviders[k] ?? { kind: k, baseUrl: PROVIDERS[k].baseUrl, model: PROVIDERS[k].model };
  const configured = (k: ProviderKind) => isProviderConfigured(configFor(k));

  // Each edit is made to the stored list, which another tab may have changed since this one looked.
  const editFallbacks = (edit: (list: ProviderKind[]) => ProviderKind[]) => {
    void update((s) => ({ fallbackProviders: edit(s.fallbackProviders).filter((f, i, a) => f !== s.provider.kind && a.indexOf(f) === i) }));
  };
  const addFallback = (k: ProviderKind) => editFallbacks((list) => [...list, k]);
  const removeFallback = (k: ProviderKind) => editFallbacks((list) => list.filter((f) => f !== k));
  const moveFallback = (k: ProviderKind, dir: -1 | 1) => editFallbacks((list) => {
    const from = list.indexOf(k);
    const to = from + dir;
    if (from < 0 || to < 0 || to >= list.length) return list;
    const copy = [...list];
    [copy[from], copy[to]] = [copy[to]!, copy[from]!];
    return copy;
  });

  const ready = listable(draft);
  // The list is for the stored setup, which the worker checks: a draft may still be unsaved, or change as it is saved.
  const saved = settings.provider;
  const savedRef = useRef(saved);
  savedRef.current = saved;
  const savedReady = listable(saved);
  useEffect(() => {
    if (!savedReady) return setModels([]);
    let stale = false;
    const t = setTimeout(async () => {
      if (!(await mayContact(saved)) || stale) return;
      // Another model doesn't change the list, so it isn't asked for again, but the worker refuses an old one.
      const res = await send({ type: 'models', provider: savedRef.current });
      if (!stale && res.ok) setModels(res.data);
    }, 600);
    return () => { stale = true; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saved.kind, saved.baseUrl, saved.apiKey, saved.account, savedReady, granted]);

  const refresh = async () => {
    const mine = gen.current;
    const setup = migrateProvider(draft);
    const note = (text: string) => mine === gen.current && setModelsNote(text);
    // Saved before Chrome asks for access, as in runTest.
    flush();
    try {
      const access = await ensureOrigin(setup.baseUrl);
      if (!access.ok) return note(`Chrome didn't allow access to ${access.host}.`);
    } catch {
      return note("That server address doesn't look right.");
    }
    // Erased or changed elsewhere while Chrome asked: this setup's key goes nowhere. The lock lets earlier saves land first.
    if (!(await locked(() => isStored(setup)))) return note(SETUP_CHANGED);
    if (mine !== gen.current) return;
    setLoadingModels(true);
    const res = await send({ type: 'models', provider: setup });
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
    const setup = migrateProvider(draft);
    const show = (t: TestState) => mine === gen.current && setTest(t);
    setTest({ status: 'pending' });
    // Saved before Chrome asks for access, and never after: everything may be erased while it asks. Not awaited
    // here, as asking needs the click. With nothing typed there is nothing to save, and another tab may have saved
    // a newer key, so an empty change only waits for the saves before it.
    const saved = Promise.resolve(unsaved.current ? persist(unsaved.current) : update({}));
    saved.catch(() => {});
    try {
      const access = await ensureOrigin(setup.baseUrl);
      if (!access.ok) {
        return show({ status: 'error', message: `Chrome didn't allow access to ${access.host}.`, hint: 'Choose Allow when Chrome asks, then test again.' });
      }
      setGranted((n) => n + 1);
    } catch {
      return show({ status: 'error', message: "That server address doesn't look right.", hint: 'Include https:// or http://, e.g. https://api.openai.com/v1.' });
    }
    try {
      await saved;
      // The worker tests the provider in use. Once that changed here, this test is no longer wanted, and if another
      // window changed it, the worker refuses.
      if (mine !== gen.current) return;
      const res = await send({ type: 'test', provider: setup });
      if (!res.ok && res.error === SETUP_CHANGED) return show(DROPPED);
      // A test the worker never answered says nothing about the connection.
      const answered = res.ok || res.code !== 'no-answer';
      if (mine === gen.current && answered) {
        const t: LastTest = { sig: signature(setup), ok: res.ok, message: res.ok ? undefined : res.error, at: Date.now() };
        // Erased or changed elsewhere meanwhile: the result says nothing about what is set up now.
        if (!(await saveLastTest(t, setup))) return show({ status: 'idle' });
        if (mine === gen.current) setLast(t);
      }
      if (res.ok) show({ status: 'ok', suggestions: res.data });
      else show({ status: 'error', message: res.error, hint: answered ? hintFor(kind, res.error) : undefined });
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

  const renderCard = (p: ProviderCardInfo) => {
    const active = kind === p.kind;
    const backupIdx = fallbacks.indexOf(p.kind);
    const isReady = configured(p.kind);
    return (
      <button
        key={p.kind}
        type="button"
        class="provider-card"
        aria-pressed={active}
        onClick={() => choose(p.kind)}
      >
        <span class="provider-card-icon"><ProviderIcon kind={p.kind} size={24} /></span>
        <span class="provider-card-body">
          <span class="provider-card-head">
            <span class="provider-card-name">{p.name}</span>
            {active && state.startsWith('needs-') ? (
              <span class="p-badge">{CONN_LABEL[state]}</span>
            ) : active ? (
              <span class="p-badge p-badge-active">Active</span>
            ) : backupIdx >= 0 ? (
              <span class="p-badge p-badge-backup">Backup #{backupIdx + 1}</span>
            ) : isReady ? (
              <span class="p-badge p-badge-ready">Ready</span>
            ) : null}
          </span>
          <span class="provider-card-desc">{p.short}</span>
        </span>
      </button>
    );
  };

  const backupCandidates = ALL_PROVIDERS
    .filter((p) => p.kind !== kind && !fallbacks.includes(p.kind))
    .sort((a, b) => Number(configured(b.kind)) - Number(configured(a.kind)));

  return (
    <>
      <p class="intro">
        Spelling and grammar already work offline. Pick an AI provider below for clearer wording, tone tips, and rewrites — your text goes straight to your chosen provider.
      </p>

      <div class="provider-step-bar">
        <span class="provider-step-label">1. Select your primary AI</span>
        <span class="provider-step-hint">Click any provider to configure or switch</span>
      </div>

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

      <section class="failover-card" aria-label="Automatic failover">
        <div class="failover-head">
          <div>
            <h3>Automatic failover</h3>
            <p class="desc">If a request to {info.label} fails, grammarfree sends the same text to your backups in order.</p>
          </div>
          <span class="p-badge" data-on={fallbacks.length > 0}>
            {fallbacks.length ? `${fallbacks.length} backup${fallbacks.length === 1 ? '' : 's'}` : 'Off'}
          </span>
        </div>

        {fallbacks.length > 0 && (
          <ol class="failover-list">
            {fallbacks.map((fk, idx) => {
              const meta = ALL_PROVIDERS.find((p) => p.kind === fk);
              const isReady = configured(fk);
              return (
                <li key={fk} class="failover-row">
                  <span class="failover-rank">{idx + 1}</span>
                  <ProviderIcon kind={fk} size={18} />
                  <span class="failover-name">{meta?.name ?? PROVIDERS[fk].label}</span>
                  {isReady ? (
                    <span class="p-badge p-badge-ready">Ready</span>
                  ) : (
                    <button type="button" class="failover-setup-link" onClick={() => choose(fk)}>
                      Needs setup →
                    </button>
                  )}
                  <span class="failover-actions">
                    {fallbacks.length > 1 && (
                      <>
                        <Button variant="ghost" size="sm" disabled={idx === 0} aria-label={`Move ${meta?.name ?? fk} up`} onClick={() => moveFallback(fk, -1)}>↑</Button>
                        <Button variant="ghost" size="sm" disabled={idx === fallbacks.length - 1} aria-label={`Move ${meta?.name ?? fk} down`} onClick={() => moveFallback(fk, 1)}>↓</Button>
                      </>
                    )}
                    <Button variant="ghost" size="sm" onClick={() => removeFallback(fk)}>Remove</Button>
                  </span>
                </li>
              );
            })}
          </ol>
        )}

        <div class="failover-add">
          <span class="failover-add-label">Add backup:</span>
          <div class="failover-chips">
            {backupCandidates.map((p) => (
              <button
                key={p.kind}
                type="button"
                class="failover-chip"
                data-ready={configured(p.kind)}
                onClick={() => addFallback(p.kind)}
              >
                <ProviderIcon kind={p.kind} size={14} />
                <span>{p.name}</span>
                {configured(p.kind) && <span class="failover-chip-dot" title="Already configured" aria-hidden="true" />}
              </button>
            ))}
          </div>
        </div>
      </section>

      <section class="supported" aria-labelledby={`${uid}-supported`}>
        <h3 id={`${uid}-supported`}>Supported providers</h3>
        <ul>
          {ALL_PROVIDERS.map((p) => (
            <li key={p.kind}><strong>{p.name}</strong>: {p.short}</li>
          ))}
        </ul>
        <p class="desc">
          Setup steps for each: <a href="https://grammarfree.co/docs/providers" target="_blank" rel="noreferrer">grammarfree.co/docs/providers</a>
        </p>
      </section>
    </>
  );
}
