import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { isConfigured } from '../../src/core/storage';
import type { Category, Settings } from '../../src/core/types';
import { useSettings } from '../../src/pages/hooks';
import { Buddy, type Mood } from '../../src/ui/Buddy';
import { Button, CATEGORY_HINT, CategoryName } from '../../src/ui/components';
import { AiStep } from './AiStep';
import { Confetti } from './Confetti';
import { Check, FixCard, HistoryGlyph, Keys, Puzzle } from './glyphs';
import { PRACTICE, practiceProgress, STEPS, type Step } from './setup';

const KINDS: Category[] = ['correctness', 'clarity', 'engagement', 'delivery'];
const TITLES: Record<Step, string> = {
  hello: 'Welcome to grammarfree',
  ai: 'Connect AI for clearer writing',
  anywhere: 'Use it on any website',
  done: "You're all set",
};

const stepFromHash = (): Step => {
  const id = location.hash.slice(1);
  // The practice note had a screen of its own before it joined the welcome.
  if (id === 'practice') return 'hello';
  return (STEPS as readonly string[]).includes(id) ? (id as Step) : 'hello';
};

/** Words for the slips still in the note: "four slips", "one slip". */
const SLIPS = ['No slips', 'one slip', 'two slips', 'three slips', 'four slips'];

function Tip(props: { glyph: ComponentChildren; title: string; children: ComponentChildren }) {
  return (
    <li class="tip">
      <span class="glyph" aria-hidden="true">{props.glyph}</span>
      <div>
        <h3>{props.title}</h3>
        {props.children}
      </div>
    </li>
  );
}

/** The buddy's line for each screen, in its own words. */
function line(step: Step, left: number, configured: boolean): string {
  switch (step) {
    case 'hello':
      return left === 0
        ? 'Spotless! That is all it takes: click, accept, keep writing.'
        : left === 4
          ? "Hi! I'm grammarfree. I sit in the corner of your text boxes. This note has four slips. Click one to fix it."
          : `${SLIPS[left]} to go. You're getting the hang of it.`;
    case 'ai': return configured ? 'Connected! Now I can help with wording and tone too.' : 'Connect an AI provider and I can help with wording and tone too. It is optional.';
    case 'anywhere': return 'Last bit: how to find me on any website.';
    case 'done': return 'That is everything. Happy writing!';
  }
}

/** The first screen: what grammarfree does, then a note to try it on straight away. */
function Hello(props: {
  settings: Settings;
  update: (p: Partial<Settings>) => void;
  note: string;
  setNote: (v: string) => void;
  field: { current: HTMLTextAreaElement | null };
}) {
  const { settings, update, note, setNote, field } = props;
  const fixes = practiceProgress(note);
  const left = fixes.filter((f) => !f.done).length;

  const restore = () => {
    const el = field.current;
    if (!el) return;
    el.value = PRACTICE;
    setNote(PRACTICE);
    el.focus();
    // The checker follows input events, as it would for typing.
    el.dispatchEvent(new InputEvent('input', { bubbles: true }));
  };

  return (
    <>
      <p class="lede">Spelling and grammar are checked as you type, on your device. Try it on the note below.</p>

      <ul class="chips" aria-label="Slips to fix">
        {fixes.map((f) => (
          <li key={f.id} class="chip" data-done={f.done ? 'true' : undefined}>
            <span class="chip-mark" aria-hidden="true">{f.done ? <Check size={10} /> : null}</span>
            {f.label}
          </li>
        ))}
      </ul>

      {!settings.enabled ? (
        <div class="notice">
          <p>grammarfree is paused on all sites, so this note isn't checked.</p>
          <Button onClick={() => update({ enabled: true })}>Resume checking</Button>
        </div>
      ) : !settings.localChecks && (
        <div class="notice">
          <p>Spelling and grammar checks are turned off.</p>
          <Button onClick={() => update({ localChecks: true })}>Turn them on</Button>
        </div>
      )}

      <div class="sheet-wrap" data-clean={left === 0 ? 'true' : undefined}>
        <label class="gf-visually-hidden" for="practice-note">Practice note</label>
        {/* Chrome's own spellcheck stays off so its marks don't cover ours; data-grammarfree keeps grammarfree on. */}
        <textarea id="practice-note" class="sheet" ref={field} defaultValue={note} rows={5}
          spellcheck={false} data-grammarfree="on"
          onInput={(e) => setNote(e.currentTarget.value)} />
        {left === 0 && <Confetti />}
      </div>
      <div class="under-sheet">
        {note !== PRACTICE && <Button variant="ghost" size="sm" onClick={restore}>Restore the practice note</Button>}
      </div>

      <ul class="tips how">
        <Tip glyph={<FixCard />} title="Click or select an underlined word">
          <p>Its fix opens right under the word. Accept it or dismiss it there, and keep writing.</p>
          <ul class="kinds" aria-label="What the underline colours mean">
            {KINDS.map((k) => (
              <li key={k} title={CATEGORY_HINT[k]}><CategoryName category={k} /></li>
            ))}
          </ul>
        </Tip>
        <Tip glyph={<Buddy mood="curious" size={28} />} title="Watch the note in the corner">
          <p>Click it to open the assistant, with every suggestion in one list.</p>
        </Tip>
        <Tip glyph={<HistoryGlyph />} title="Change your mind">
          <p>History in the assistant lists every change. Undo puts the old words back.</p>
        </Tip>
      </ul>
    </>
  );
}

/** A toy toolbar: pinning is the one thing the extension can't do for the user, so they rehearse it here. */
function PinDemo() {
  const [state, setState] = useState<'idle' | 'menu' | 'pinned'>('idle');
  return (
    <div class="toolbar" data-state={state}>
      <div class="toolbar-url" aria-hidden="true">example.com</div>
      {state === 'pinned' && (
        <span class="toolbar-pin" aria-label="grammarfree, pinned"><Buddy mood="clear" size={20} react /></span>
      )}
      <button type="button" class="toolbar-btn" aria-label="Extensions" aria-expanded={state === 'menu'}
        onClick={() => setState(state === 'menu' ? 'idle' : 'menu')}>
        <Puzzle />
      </button>
      {state === 'menu' && (
        <div class="toolbar-menu" role="menu">
          <span class="toolbar-row"><Buddy mood="clear" size={18} /> grammarfree</span>
          <button type="button" role="menuitem" class="toolbar-pinbtn" aria-label="Pin grammarfree" onClick={() => setState('pinned')}>
            <PinGlyph />
          </button>
        </div>
      )}
      <p class="toolbar-hint">
        {state === 'idle' && 'Try it: click the puzzle piece.'}
        {state === 'menu' && 'Now click the pin next to grammarfree.'}
        {state === 'pinned' && (
          <>Pinned. <button type="button" class="linkish" onClick={() => setState('idle')}>Do it again</button></>
        )}
      </p>
    </div>
  );
}

function PinGlyph() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M9.5 2.5l4 4-2 .5-2.5 2.5v2L5 7.5h2L9.5 5z" /><path d="M5.5 10.5L2.5 13.5" />
    </svg>
  );
}

const DEMO_TEXT = 'Select any sentence or just one word in this line.';

/** Selecting text shows the options the real extension offers on a page. */
function SelectDemo({ configured }: { configured: boolean }) {
  const text = useRef<HTMLParagraphElement>(null);
  const [picked, setPicked] = useState<'word' | 'sentence' | null>(null);

  useEffect(() => {
    const read = () => {
      const sel = window.getSelection();
      const inside = !!sel && !sel.isCollapsed && !!text.current && text.current.contains(sel.anchorNode) && text.current.contains(sel.focusNode);
      setPicked(inside ? (/\s/.test(sel.toString().trim()) ? 'sentence' : 'word') : null);
    };
    document.addEventListener('selectionchange', read);
    return () => document.removeEventListener('selectionchange', read);
  }, []);

  return (
    <div class="select-demo" data-grammarfree="off">
      <p ref={text} class="select-text">{DEMO_TEXT}</p>
      <div class="select-menu" data-shown={picked ? 'true' : undefined} aria-live="polite">
        {picked === 'sentence' && <><span class="pill">Rewrite</span><span class="pill">Shorter</span><span class="pill">Friendlier</span></>}
        {picked === 'word' && <><span class="pill">Synonyms</span><span class="pill">Define</span></>}
        {picked && !configured && <span class="desc">Needs an AI.</span>}
      </div>
    </div>
  );
}

function Anywhere(props: { configured: boolean; shortcut: string | null }) {
  const { configured, shortcut } = props;
  const [off, setOff] = useState(false);
  const openShortcuts = () => void chrome.tabs.create({ url: 'chrome://extensions/shortcuts' });

  return (
    <>
      <ul class="tips">
        <Tip glyph={<Puzzle />} title="Pin grammarfree to the toolbar">
          <p>Click the puzzle piece to the right of the address bar, then the pin next to grammarfree.</p>
          <PinDemo />
        </Tip>
        <Tip glyph={<span class="sel">Aa</span>} title="Select text to rewrite it">
          <p>Select a sentence for rewrites, or a single word for synonyms. Try it:</p>
          <SelectDemo configured={configured} />
        </Tip>
        <Tip glyph={<Keys />} title="Open the assistant from the keyboard">
          {shortcut === null ? null : shortcut ? (
            <p>In a text box on a website, press <kbd>{shortcut}</kbd>.</p>
          ) : (
            <p>Chrome hasn't given grammarfree a shortcut, usually because another extension uses the same keys. You can choose one.</p>
          )}
          <Button variant="ghost" size="sm" class="tip-action" onClick={openShortcuts}>
            {shortcut === '' ? 'Choose a shortcut' : 'Change the shortcut'}
          </Button>
        </Tip>
        <Tip glyph={<span class="mini-switch" data-off={off ? 'true' : undefined} />} title="Turn it off for a site">
          <p>Click the grammarfree icon in the toolbar, then the switch. Settings can pause it on every site.</p>
          <button type="button" class="linkish" role="switch" aria-checked={!off} onClick={() => setOff(!off)}>
            {off ? 'Off on example.com. Turn it back on' : 'On for example.com. Try the switch'}
          </button>
        </Tip>
      </ul>
    </>
  );
}

function Done({ configured }: { configured: boolean }) {
  const close = async () => {
    const tab = await chrome.tabs.getCurrent();
    if (tab?.id !== undefined) void chrome.tabs.remove(tab.id);
    else window.close();
  };
  return (
    <>
      <div class="finale"><Confetti /></div>
      <ul class="recap">
        <li data-done="true"><span class="chip-mark"><Check size={10} /></span>Spelling and grammar are on</li>
        <li data-done={configured ? 'true' : undefined}>
          <span class="chip-mark">{configured && <Check size={10} />}</span>
          {configured ? 'An AI is connected' : 'No AI yet. Connect a provider any time in settings'}
        </li>
      </ul>
      <div class="finish">
        <Button variant="primary" size="lg" onClick={() => void close()}>Start writing</Button>
        <Button variant="quiet" size="lg" onClick={() => void chrome.runtime.openOptionsPage()}>Open settings</Button>
      </div>
    </>
  );
}

export function App() {
  const { settings, update } = useSettings();
  const [shortcut, setShortcut] = useState<string | null>(null);
  const [step, setStep] = useState<Step>(stepFromHash);
  const [dir, setDir] = useState<'next' | 'back'>('next');
  const [note, setNote] = useState(PRACTICE);
  const field = useRef<HTMLTextAreaElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const first = useRef(true);
  const ready = !!settings;

  const go = (to: Step) => {
    if (to === step) return;
    setDir(STEPS.indexOf(to) > STEPS.indexOf(step) ? 'next' : 'back');
    setStep(to);
    history.replaceState(null, '', `#${to}`);
  };

  // The shortcut can change in Chrome's settings while this page is open.
  useEffect(() => {
    const read = () => {
      if (document.visibilityState === 'visible') {
        void chrome.commands.getAll().then((cmds) => setShortcut(cmds.find((c) => c.name === 'open-assistant')?.shortcut ?? ''));
      }
    };
    read();
    document.addEventListener('visibilitychange', read);
    return () => document.removeEventListener('visibilitychange', read);
  }, []);

  // A link to #ai opens that screen; the back button follows suit.
  useEffect(() => {
    const follow = () => setStep(stepFromHash());
    window.addEventListener('hashchange', follow);
    return () => window.removeEventListener('hashchange', follow);
  }, []);

  // A new screen takes focus at its heading; the practice note takes it for typing.
  useEffect(() => {
    if (!ready) return;
    if (first.current) { first.current = false; return; }
    window.scrollTo({ top: 0 });
    if (step === 'hello') field.current?.focus({ preventScroll: true });
    else heading.current?.focus({ preventScroll: true });
  }, [step, ready]);

  if (!settings) return null;

  const configured = isConfigured(settings);
  const left = practiceProgress(note).filter((f) => !f.done).length;
  const index = STEPS.indexOf(step);
  const mood: Mood = step === 'hello' ? (left === 0 ? 'clear' : 'curious') : step === 'ai' && !configured ? 'curious' : 'clear';

  return (
    <main class="welcome" data-step={step} data-dir={dir}>
      <nav class="dots" aria-label="Setup progress">
        {STEPS.map((s, i) => (
          <button key={s} type="button" class="dot" data-state={i < index ? 'past' : i === index ? 'now' : undefined}
            aria-current={s === step ? 'step' : undefined} aria-label={`${i + 1}. ${TITLES[s]}`} onClick={() => go(s)} />
        ))}
      </nav>

      <header class="guide">
        <Buddy mood={mood} count={step === 'hello' ? left : 0} size={step === 'hello' ? 88 : step === 'done' ? 112 : 72} react />
        <p class="bubble" key={`${step}-${left}`}>{line(step, left, configured)}</p>
      </header>

      <section class="screen" key={step} aria-labelledby="screen-h">
        <h1 id="screen-h" ref={heading} tabIndex={-1}>{TITLES[step]}</h1>
        {step === 'hello' && <Hello settings={settings} update={(p) => void update(p)} note={note} setNote={setNote} field={field} />}
        {step === 'ai' && (
          <AiStep key={settings.erased} settings={settings} update={update} onTry={() => go('hello')} onNext={() => go('anywhere')} />
        )}
        {step === 'anywhere' && <Anywhere configured={configured} shortcut={shortcut} />}
        {step === 'done' && <Done configured={configured} />}
      </section>

      {step !== 'done' && (
        <footer class="foot">
          {index > 0 ? <Button variant="ghost" onClick={() => go(STEPS[index - 1]!)}>Back</Button> : <span />}
          {step !== 'ai' && (
            <Button variant="primary" size="lg" onClick={() => go(STEPS[index + 1]!)}>
              {step === 'hello' && left > 0 ? 'Skip for now' : 'Next'}
            </Button>
          )}
        </footer>
      )}
    </main>
  );
}
