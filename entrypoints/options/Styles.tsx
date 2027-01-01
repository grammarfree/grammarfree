import type { ComponentChildren } from 'preact';
import { useEffect, useId, useRef, useState } from 'preact/hooks';
import { Select } from '../../src/pages/Select';
import { datedName, download, pickFile } from '../../src/pages/files';
import {
  BUILTIN_STYLES, blankStyle, duplicateStyle, exportStyles, FORMALITY_LABEL, freeName, importStyles, LENGTH_LABEL,
  STYLE_FORMALITY, STYLE_LENGTHS, STYLE_LIMITS, STYLE_TONES, styleFragment, TONE_LABEL, validateStyle,
} from '../../src/core/styles';
import { Button, Segmented } from '../../src/ui/components';
import type { SettingsPatch } from '../../src/core/storage';
import type { Settings, WritingStyle } from '../../src/core/types';
import { Field } from './Section';

type Note = { error: boolean; text: string; undo?: () => void };

const TONES = STYLE_TONES.map((v) => ({ value: v, label: TONE_LABEL[v] }));
const FORMALITY = STYLE_FORMALITY.map((v) => ({ value: v, label: FORMALITY_LABEL[v] }));
const LENGTHS = STYLE_LENGTHS.map((v) => ({ value: v, label: LENGTH_LABEL[v] }));

/** Settings without any pointer at a style that no longer exists. */
function forget(s: Settings, id: string): Partial<Settings> {
  const siteStyles = Object.fromEntries(Object.entries(s.siteStyles).filter(([, v]) => v !== id));
  return { activeStyle: s.activeStyle === id ? null : s.activeStyle, siteStyles };
}

/**
 * Writing styles: the built-ins to copy, the user's own to edit, reorder and
 * delete, files in and out, and the default rewrites follow.
 */
export function Styles({ settings, update }: { settings: Settings; update: (p: SettingsPatch) => Promise<unknown> | void }) {
  const uid = useId();
  const [editing, setEditing] = useState<string | null>(null);
  const [note, setNote] = useState<Note | null>(null);
  /** How many times everything was erased while this page was open, here or in another tab. */
  const erased = useRef(0);
  useEffect(() => {
    // Only an erase removes the settings. What a notice offers to undo went with them.
    const onChange = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area !== 'local' || !changes.settings || changes.settings.newValue) return;
      erased.current++;
      setNote(null);
    };
    chrome.storage.onChanged.addListener(onChange);
    return () => chrome.storage.onChanged.removeListener(onChange);
  }, []);
  const own = settings.styles;
  const full = own.length >= STYLE_LIMITS.count;
  const noRoom: Note = { error: true, text: `You can keep up to ${STYLE_LIMITS.count} styles. Delete one to add another.` };

  // Room is judged on the stored styles, as another tab may have taken the last place. The last call of the patch is the one saved.
  const add = async (style: WritingStyle) => {
    let room = true;
    setEditing(style.id);
    setNote(null);
    await update((s) => {
      room = s.styles.length < STYLE_LIMITS.count;
      return room ? { styles: [...s.styles, style] } : {};
    });
    if (!room) setNote(noRoom);
  };

  const remove = (style: WritingStyle) => {
    const index = own.findIndex((x) => x.id === style.id);
    const erasedThen = erased.current;
    const before = { activeStyle: settings.activeStyle, siteStyles: settings.siteStyles };
    update((s) => ({ styles: s.styles.filter((x) => x.id !== style.id), ...forget(s, style.id) }));
    if (editing === style.id) setEditing(null);
    const undo = async () => {
      let room = true;
      await update((s) => {
        if (erased.current !== erasedThen) return {};
        const there = s.styles.some((x) => x.id === style.id);
        room = there || s.styles.length < STYLE_LIMITS.count;
        if (there || !room) return {};
        const styles = [...s.styles];
        styles.splice(Math.min(index, styles.length), 0, style);
        return { styles, activeStyle: s.activeStyle ?? before.activeStyle, siteStyles: { ...before.siteStyles, ...s.siteStyles } };
      });
      // A newer notice stays, as it may hold the only Undo of another delete.
      setNote((now) => {
        const newer = now && now.undo !== undo;
        if (room) return newer ? now : null;
        return newer ? { ...now, error: true, text: `“${style.name}” couldn't be restored. ${noRoom.text} ${now.text}` } : { ...noRoom, undo };
      });
    };
    setNote({ error: false, text: `Deleted “${style.name}”.`, undo });
  };

  const move = (id: string, by: -1 | 1) =>
    update((s) => {
      const i = s.styles.findIndex((x) => x.id === id);
      const j = i + by;
      if (i < 0 || j < 0 || j >= s.styles.length) return {};
      const styles = [...s.styles];
      [styles[i], styles[j]] = [styles[j]!, styles[i]!];
      return { styles };
    });

  const importFile = async () => {
    const file = await pickFile('.json,application/json');
    if (!file) return;
    if ('error' in file) return setNote({ error: true, text: file.error });
    const res = importStyles(file.text, own);
    if (!res.ok) return setNote({ error: true, text: res.error });
    let refused = '';
    await update((s) => {
      const again = importStyles(file.text, s.styles);
      refused = again.ok ? '' : again.error;
      return again.ok ? { styles: [...s.styles, ...again.value] } : {};
    });
    if (refused) return setNote({ error: true, text: refused });
    const n = res.value.length;
    setNote({ error: false, text: `Imported ${n} ${n === 1 ? 'style' : 'styles'} from ${file.name}.` });
  };

  const defaults = [{ value: '', label: 'None: rewrites follow your goals' }, ...[...BUILTIN_STYLES, ...own].map((s) => ({ value: s.id, label: s.name }))];

  return (
    <>
      <p class="desc">
        A style tells the AI how rewrites and drafts should sound. Pick one for a page in the assistant or the selection toolbar, or set a default here.
      </p>
      <Field label="Default style" htmlFor={`${uid}-default`} hint="Used on every site that doesn't have its own.">
        <div class="narrow wide">
          <Select id={`${uid}-default`} value={settings.activeStyle ?? ''} options={defaults}
            onChange={(v) => update({ activeStyle: v || null })} />
        </div>
      </Field>

      <div class="group">
        <h3>Built in</h3>
        <p class="desc">These can't be changed. Duplicate one to make it yours.</p>
        <ul class="style-list" aria-label="Built-in styles">
          {BUILTIN_STYLES.map((s) => (
            <StyleRow style={s} active={settings.activeStyle === s.id}>
              <Button variant="ghost" size="sm" aria-label={`Duplicate ${s.name}`} disabled={full}
                onClick={() => void add(duplicateStyle(s, own))}>Duplicate</Button>
            </StyleRow>
          ))}
        </ul>
      </div>

      <div class="group">
        <h3>Yours</h3>
        <div class="file-actions">
          <Button variant="quiet" size="sm" disabled={full}
            onClick={() => void add({ ...blankStyle(), name: freeName('New style', [...BUILTIN_STYLES, ...own].map((s) => s.name)) })}>
            New style
          </Button>
          <Button variant="ghost" size="sm" onClick={() => void importFile()}>Import styles</Button>
          <Button variant="ghost" size="sm" disabled={!own.length}
            onClick={() => download(datedName('grammarfree-styles', 'json'), exportStyles(own))}>Export styles</Button>
        </div>
        {note && (
          <p class={note.error ? 'error' : 'desc note'} role={note.error ? 'alert' : 'status'}>
            {note.text}
            {note.undo && (
              <>
                {' '}
                <button type="button" class="link" onClick={note.undo}>Undo</button>
              </>
            )}
          </p>
        )}
        {own.length === 0 ? (
          <p class="desc empty">Styles you make, copy or import show here.</p>
        ) : (
          <ul class="style-list" aria-label="Your styles">
            {own.map((s, i) => (
              <>
                <StyleRow style={s} active={settings.activeStyle === s.id}>
                  <Button variant="ghost" size="sm" aria-expanded={editing === s.id} aria-label={`${editing === s.id ? 'Close' : 'Edit'} ${s.name}`}
                    onClick={() => setEditing(editing === s.id ? null : s.id)}>{editing === s.id ? 'Done' : 'Edit'}</Button>
                  <Button variant="ghost" size="sm" aria-label={`Duplicate ${s.name}`} disabled={full}
                    onClick={() => void add(duplicateStyle(s, [...BUILTIN_STYLES, ...own]))}>Duplicate</Button>
                  <Button variant="ghost" size="sm" icon aria-label={`Move ${s.name} up`} disabled={i === 0} onClick={() => move(s.id, -1)}>
                    <Arrow up />
                  </Button>
                  <Button variant="ghost" size="sm" icon aria-label={`Move ${s.name} down`} disabled={i === own.length - 1} onClick={() => move(s.id, 1)}>
                    <Arrow />
                  </Button>
                  <Button variant="ghost" size="sm" class="danger" aria-label={`Delete ${s.name}`} onClick={() => remove(s)}>Delete</Button>
                </StyleRow>
                {editing === s.id && (
                  <li class="style-editor-slot">
                    <Editor key={s.id} style={s} names={[...BUILTIN_STYLES, ...own].filter((x) => x.id !== s.id).map((x) => x.name)}
                      onSave={(changes) => update((st) => ({ styles: st.styles.map((x) => (x.id === s.id ? { ...x, ...changes } : x)) }))} />
                  </li>
                )}
              </>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}

function Arrow({ up }: { up?: boolean }) {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d={up ? 'M6 10V2M2.5 5.5L6 2l3.5 3.5' : 'M6 2v8M2.5 6.5L6 10l3.5-3.5'} />
    </svg>
  );
}

function StyleRow(props: { style: WritingStyle; active: boolean; children: ComponentChildren }) {
  const s = props.style;
  return (
    <li class="style-row">
      <div class="style-text">
        <div class="style-name">
          {s.name}
          {props.active && <span class="tag">Default</span>}
        </div>
        <p class="desc">
          {s.description || `${TONE_LABEL[s.tone]}, ${FORMALITY_LABEL[s.formality].toLowerCase()}, ${LENGTH_LABEL[s.length].toLowerCase()}.`}
        </p>
      </div>
      <div class="style-actions">{props.children}</div>
    </li>
  );
}

/**
 * The fields of one of the user's styles. Each change saves once the style is
 * valid; until then the error shows and the stored copy stays as it was.
 */
function Editor(props: { style: WritingStyle; names: string[]; onSave: (changes: Partial<WritingStyle>) => void }) {
  const uid = useId();
  const [draft, setDraft] = useState(props.style);
  const [error, setError] = useState('');
  // What was last saved from here: only fields changed since then are written, so an
  // edit to another field from a second settings tab is kept.
  const saved = useRef(props.style);

  useEffect(() => {
    if (draft === props.style) return;
    const t = window.setTimeout(() => {
      const c = validateStyle(draft, 'This style');
      if (!c.ok) return setError(c.error);
      if (props.names.some((n) => n.toLowerCase() === c.value.name.toLowerCase())) return setError('Another style already has that name.');
      setError('');
      const value = { ...c.value, id: props.style.id };
      const changes = Object.fromEntries(
        Object.entries(value).filter(([k, v]) => v !== saved.current[k as keyof WritingStyle]),
      ) as Partial<WritingStyle>;
      saved.current = value;
      if (Object.keys(changes).length) props.onSave(changes);
    }, 300);
    return () => clearTimeout(t);
  }, [draft]);

  const set = <K extends keyof WritingStyle>(k: K, v: WritingStyle[K]) => setDraft((d) => ({ ...d, [k]: v }));
  const text = (k: 'name' | 'description' | 'audience' | 'goal', placeholder: string) => (
    <input id={`${uid}-${k}`} class="input" value={draft[k]} maxLength={STYLE_LIMITS[k]} placeholder={placeholder} autocomplete="off"
      aria-invalid={k === 'name' && !!error ? true : undefined}
      onInput={(e) => set(k, e.currentTarget.value)} />
  );
  const area = (k: 'example' | 'instructions', placeholder: string, rows: number) => (
    <textarea id={`${uid}-${k}`} class="input area" rows={rows} value={draft[k]} maxLength={STYLE_LIMITS[k]} placeholder={placeholder}
      onInput={(e) => set(k, e.currentTarget.value)} />
  );

  return (
    <div class="style-editor" role="group" aria-label={`Edit ${props.style.name}`}>
      <div class="style-grid">
        <Field label="Name" htmlFor={`${uid}-name`}>{text('name', 'Team updates')}</Field>
        <Field label="Short description" htmlFor={`${uid}-description`}>{text('description', 'What it is for, in a few words')}</Field>
      </div>
      {error && <p class="error" role="alert">{error}</p>}
      <Field label="Tone" htmlFor={`${uid}-tone`}>
        <div class="narrow">
          <Select id={`${uid}-tone`} value={draft.tone} options={TONES} onChange={(v) => set('tone', v)} />
        </div>
      </Field>
      <Field label="Formality">
        <Segmented label="Formality" value={draft.formality} options={FORMALITY} onChange={(v) => set('formality', v)} />
      </Field>
      <Field label="Length">
        <Segmented label="Length" value={draft.length} options={LENGTHS} onChange={(v) => set('length', v)} />
      </Field>
      <div class="style-grid">
        <Field label="Audience" htmlFor={`${uid}-audience`}>{text('audience', 'Who reads it')}</Field>
        <Field label="Goal" htmlFor={`${uid}-goal`}>{text('goal', 'What it should achieve')}</Field>
      </div>
      <Field label="Example text" htmlFor={`${uid}-example`} hint="A sample written the way you want. The AI copies its voice, not its content.">
        {area('example', 'Paste a paragraph you like', 4)}
      </Field>
      <Field label="Custom instructions" htmlFor={`${uid}-instructions`}>
        {area('instructions', 'For example: no exclamation marks, use British spelling', 3)}
      </Field>
      <Field label="What the AI is told" hint="Added to every rewrite and draft in this style. Updates as you type.">
        <pre class="style-preview" aria-live="off">{styleFragment(draft)}</pre>
      </Field>
    </div>
  );
}
