import { useEffect, useId, useRef, useState } from 'preact/hooks';
import { API_KEY_CREATE, API_KEY_DESC, API_KEY_TITLE, OTHER_WAYS, RECOMMENDED_TITLE } from '../../src/core/chatgpt/copy';
import { PROVIDERS } from '../../src/core/providers';
import { isConfigured, send, type SettingsPatch } from '../../src/core/storage';
import type { ProviderConfig, ProviderKind, Settings, Suggestion } from '../../src/core/types';
import { ChatGptSignIn } from '../../src/pages/ChatGptSignIn';
import { plural } from '../../src/pages/hooks';
import { ConnectionResult } from '../../src/pages/ConnectionResult';
import { Button } from '../../src/ui/components';
import { ProviderIcon } from '../../src/ui/ProviderIcons';
import { KeyField } from '../options/Connection';
import { Check } from './glyphs';
import { clearGeminiKey, detectChromeAi, downloadChromeAi, geminiKey, plainError, switchProvider, type ChromeAi } from './setup';

type TestState =
  | { status: 'idle' }
  | { status: 'pending'; kind: ProviderKind }
  | { status: 'downloading'; kind: 'chrome-ai'; progress: number }
  | { status: 'ok'; kind: ProviderKind; suggestions: Suggestion[] }
  | { status: 'error'; kind: ProviderKind; message: string; hint?: string };

const gemini = PROVIDERS.gemini;
const openai = PROVIDERS['openai-compatible'];
/** OpenAI API keys are created on the developer platform. */
const API_KEYS_URL = 'https://platform.openai.com/api-keys';
const isOpenAi = (p: ProviderConfig) => p.kind === 'openai-compatible' && (p.baseUrl ?? openai.baseUrl) === openai.baseUrl;

export function AiStep(props: {
  settings: Settings;
  update: (p: SettingsPatch) => Promise<unknown>;
  onTry: () => void;
  onNext: () => void;
}) {
  const { settings, update } = props;
  const uid = useId();
  const stored = geminiKey(settings);
  const [key, setKey] = useState(stored);
  const savedOpenAi = isOpenAi(settings.provider) ? settings.provider.apiKey ?? '' : settings.savedProviders['openai-compatible']?.apiKey ?? '';
  const [gptKey, setGptKey] = useState(savedOpenAi);
  const [showOpenAiKey, setShowOpenAiKey] = useState(false);
  const [test, setTest] = useState<TestState>({ status: 'idle' });
  /** Whether this browser has Chrome built-in AI; null until Chrome answers. */
  const [ai, setAi] = useState<ChromeAi | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const gptTimer = useRef<number | undefined>(undefined);
  /** A key typed or pasted but not yet saved. */
  const unsaved = useRef<string | null>(null);
  /** The Gemini key the current result belongs to. */
  const tested = useRef('');
  /** Bumped on every change, so a test started for an older setup is ignored. */
  const gen = useRef(0);

  /** Whether "Other ways" has been opened, which is where Chrome built-in AI is offered. */
  const [othersOpened, setOthersOpened] = useState(false);

  // Asking Chrome logs two warnings on grammarfree's extensions card when On-device AI is
  // turned off in chrome://settings/ai, so only ask once someone looks at the option.
  useEffect(() => {
    if (othersOpened) void detectChromeAi().then(setAi);
  }, [othersOpened]);

  const connect = async (kind: ProviderKind, change: Partial<ProviderConfig> = {}) => {
    const mine = ++gen.current;
    const show = (t: TestState) => mine === gen.current && setTest(t);
    tested.current = change.apiKey ?? '';
    setTest({ status: 'pending', kind });
    try {
      // The last call of the patch is the one saved. None means that everything was erased since.
      const saved: { provider?: ProviderConfig } = {};
      await update((s) => {
        const next = switchProvider(s, kind, change);
        saved.provider = next.provider;
        return next;
      });
      if (!saved.provider) return;
      const res = await send({ type: 'test', provider: saved.provider });
      if (res.ok) show({ status: 'ok', kind, suggestions: res.data });
      else show({ status: 'error', kind, ...plainError(kind, res.error) });
    } catch (e) {
      show({ status: 'error', kind, ...plainError(kind, e instanceof Error ? e.message : String(e)) });
    }
  };

  const commit = () => {
    const value = unsaved.current;
    if (value === null) return;
    clearTimeout(timer.current);
    unsaved.current = null;
    const trimmed = value.trim();
    if (trimmed) void connect('gemini', { apiKey: trimmed });
    else void update(clearGeminiKey);
  };
  const commitRef = useRef(commit);
  commitRef.current = commit;

  // The key is tested once typing pauses, which is at once for a paste.
  const onKey = (value: string) => {
    setKey(value);
    gen.current++;
    setTest({ status: 'idle' });
    unsaved.current = value;
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => commitRef.current(), 600);
  };

  // A key pasted just before the page closes still saves.
  useEffect(() => {
    const onHide = () => commitRef.current();
    window.addEventListener('pagehide', onHide);
    document.addEventListener('visibilitychange', onHide);
    return () => {
      window.removeEventListener('pagehide', onHide);
      document.removeEventListener('visibilitychange', onHide);
      commitRef.current();
    };
  }, []);

  // Settings or another tab changed the key: show it, unless typing here is still to save.
  useEffect(() => {
    if (unsaved.current === null) setKey(stored);
  }, [stored]);

  // A result for a provider or key that is no longer in use would mislead.
  useEffect(() => {
    if (test.status === 'idle' || test.status === 'downloading') return;
    const p = settings.provider;
    if (p.kind !== test.kind || (p.kind === 'gemini' && (p.apiKey ?? '') !== tested.current)) {
      gen.current++;
      setTest({ status: 'idle' });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.provider]);

  const connectApiKey = (value: string) => {
    setGptKey(value);
    const trimmed = value.trim();
    clearTimeout(gptTimer.current);
    if (!trimmed) return;
    gptTimer.current = window.setTimeout(() => void connect('openai-compatible', { apiKey: trimmed, baseUrl: openai.baseUrl, model: openai.model }), 600);
  };
  const openOpenAi = () => {
    setShowOpenAiKey(true);
    window.open(API_KEYS_URL, '_blank', 'noreferrer');
  };

  const chooseChromeAi = async () => {
    // Chrome only starts the download from a click, so this comes before anything else.
    if (ai === 'downloadable' || ai === 'downloading') {
      const mine = ++gen.current;
      setTest({ status: 'downloading', kind: 'chrome-ai', progress: 0 });
      try {
        await downloadChromeAi((progress) => mine === gen.current && setTest({ status: 'downloading', kind: 'chrome-ai', progress }));
      } catch (e) {
        if (mine === gen.current) {
          setTest({ status: 'error', kind: 'chrome-ai', message: "Chrome couldn't download Gemini Nano.", hint: e instanceof Error ? e.message : String(e) });
        }
        return;
      }
      setAi('available');
      if (mine !== gen.current) return;
    }
    await connect('chrome-ai');
  };

  const busy = test.status === 'pending' || test.status === 'downloading';
  const configured = isConfigured(settings);
  const current = settings.provider.kind;
  const showChromeAi = (ai !== null && ai !== 'unavailable') || current === 'chrome-ai';
  const tryIt = settings.enabled && settings.aiChecks;

  const result = (kind: ProviderKind, retry: () => void) => (
    <div class="result" aria-live="polite">
      {test.status !== 'idle' && test.kind === kind && (
        <>
          {test.status === 'pending' && <p class="desc">Testing the connection…</p>}
          {test.status === 'downloading' && (
            <>
              <p class="desc">Chrome is downloading Gemini Nano.</p>
              <progress value={test.progress} max={1} aria-label="Download progress" />
            </>
          )}
          {test.status === 'ok' && (
            <ConnectionResult
              outcome={{ ok: true, suggestions: test.suggestions }}
              lead={
                <>
                  <p class="ok">
                    <span class="tick"><Check size={10} /></span>
                    Connected to {PROVIDERS[kind].label}.
                  </p>
                  {test.suggestions.length > 0 && (
                    <p class="desc">It found {plural(test.suggestions.length, 'suggestion', 'suggestions')} in a test sentence, including:</p>
                  )}
                </>
              }
            >
              {tryIt && (
                <Button variant="quiet" onClick={props.onTry}>Try it on the practice note</Button>
              )}
            </ConnectionResult>
          )}
          {test.status === 'error' && (
            <ConnectionResult outcome={{ ok: false, message: test.message, hint: test.hint }} lead={null}>
              <Button variant="quiet" size="sm" onClick={retry}>Test again</Button>
            </ConnectionResult>
          )}
        </>
      )}
    </div>
  );

  return (
    <>
      <p class="intro">
        An AI adds clearer wording, tone checks and rewrites. Your text goes straight from this browser to the account you connect, as there's no grammarfree server.
      </p>
      {configured && test.status === 'idle' && (
        <p class="ok">
          <span class="tick"><Check size={10} /></span>
          Using {PROVIDERS[current].label}.
        </p>
      )}

      {/* The checker stays out of these fields; a key is no place for spelling marks. */}
      <div class="options" data-grammarfree="off">
        <section class="option primary" aria-labelledby={`${uid}-chatgpt`}>
          <h3 id={`${uid}-chatgpt`} style="display:flex;align-items:center;gap:8px;">
            <ProviderIcon kind="chatgpt" size={20} />
            {RECOMMENDED_TITLE} <span class="tag">Recommended</span>
          </h3>
          <ChatGptSignIn settings={settings} update={update} onConnected={() => void connect('chatgpt')} />
          {result('chatgpt', () => void connect('chatgpt'))}
        </section>

        <details
          class="more"
          // Open when one of these is set up. A fresh install's default (Gemini, no key) counts as none.
          open={configured && (current === 'gemini' || current === 'chrome-ai' || current === 'openai-compatible')}
          onToggle={(e) => (e.currentTarget as HTMLDetailsElement).open && setOthersOpened(true)}
        >
          <summary>{OTHER_WAYS}</summary>
          <section class="option" aria-labelledby={`${uid}-gpt`}>
            <h3 id={`${uid}-gpt`} style="display:flex;align-items:center;gap:8px;">
              <ProviderIcon kind="openai-compatible" size={20} />
              {API_KEY_TITLE}
            </h3>
            <p class="desc">{API_KEY_DESC}</p>
            <Button variant="quiet" onClick={openOpenAi}>{API_KEY_CREATE}</Button>
            {(showOpenAiKey || savedOpenAi) && (
              <ol class="steps">
                <li>
                  <div class="step-title">Create a key, then copy it</div>
                  <p class="desc">In the OpenAI platform tab, create a secret API key and copy it.</p>
                </li>
                <li>
                  <div class="step-title">Paste it here</div>
                  <KeyField id={`${uid}-gptkey`} value={gptKey} onChange={connectApiKey} onBlur={() => connectApiKey(gptKey)} />
                  <p class="desc">It's saved in this browser and tested as soon as you paste it.</p>
                </li>
              </ol>
            )}
            {result('openai-compatible', () => void connect('openai-compatible', { apiKey: gptKey.trim(), baseUrl: openai.baseUrl, model: openai.model }))}
          </section>

          <section class="option" aria-labelledby={`${uid}-gemini`}>
            <h3 id={`${uid}-gemini`} style="display:flex;align-items:center;gap:8px;">
              <ProviderIcon kind="gemini" size={20} />
              {gemini.label} <span class="tag">Free</span>
            </h3>
            <p class="desc">{gemini.blurb} To keep your text on this computer, use a local model instead.</p>
            <ol class="steps">
              <li>
                <div class="step-title">Create a free key</div>
                <a class="gf-btn" data-variant="quiet" href={gemini.keyUrl} target="_blank" rel="noreferrer">Open Google AI Studio</a>
              </li>
              <li>
                <div class="step-title">Paste the key here</div>
                <KeyField id={`${uid}-key`} value={key} onChange={onKey} onBlur={() => commitRef.current()} />
              </li>
            </ol>
            {result('gemini', () => void connect('gemini', { apiKey: key.trim() }))}
          </section>

          {showChromeAi && (
            <section class="option" aria-labelledby={`${uid}-chrome`}>
              <h3 id={`${uid}-chrome`} style="display:flex;align-items:center;gap:8px;">
                <ProviderIcon kind="chrome-ai" size={20} />
                {PROVIDERS['chrome-ai'].label} <span class="tag">Private</span>
              </h3>
              <p class="desc">
                Gemini Nano, running inside Chrome on this computer. It's free and needs no key.
                {(ai === 'downloadable' || ai === 'downloading') && ' Chrome downloads the model the first time, which can take a while.'}
              </p>
              <Button variant="quiet" disabled={busy} onClick={() => void chooseChromeAi()}>
                {current === 'chrome-ai' ? 'Test again' : 'Use Chrome built-in AI'}
              </Button>
              {result('chrome-ai', () => void chooseChromeAi())}
            </section>
          )}
          <p class="desc others">
            For Ollama, LM Studio, Anthropic or another service, <a href="/options.html#connection" target="_blank">set it up in settings</a>.
          </p>
        </details>
      </div>

      <div class="next">
        {configured ? (
          <Button variant="quiet" onClick={props.onNext}>Continue</Button>
        ) : (
          <>
            <Button variant="ghost" onClick={props.onNext}>Skip for now</Button>
            <p class="desc">Spelling and grammar keep working without one.</p>
          </>
        )}
      </div>
    </>
  );
}
