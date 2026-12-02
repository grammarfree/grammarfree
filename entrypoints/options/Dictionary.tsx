import { useId, useState } from 'preact/hooks';
import { Button } from '../../src/ui/components';
import { exportWords, importWords } from '../../src/core/dictionary';
import { withWord, type SettingsPatch } from '../../src/core/storage';
import { datedName, download, pickFile } from '../../src/pages/files';
import type { Settings } from '../../src/core/types';

export function Dictionary({ settings, update }: { settings: Settings; update: (p: SettingsPatch) => void }) {
  const id = useId();
  const [word, setWord] = useState('');
  const [note, setNote] = useState<{ error: boolean; text: string } | null>(null);
  const words = [...settings.dictionary].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));

  const add = () => {
    const w = word.trim();
    if (!w) return;
    update((s) => ({ dictionary: withWord(s.dictionary, w) }));
    setWord('');
  };
  const remove = (w: string) => update((s) => ({ dictionary: s.dictionary.filter((d) => d !== w) }));

  const importFile = async () => {
    const file = await pickFile('.txt,.json,text/plain,application/json');
    if (!file) return;
    if ('error' in file) return setNote({ error: true, text: file.error });
    const res = importWords(file.text, settings.dictionary);
    if (!res.ok) return setNote({ error: true, text: res.error });
    update((s) => {
      // Merged again against the stored words, in case they changed meanwhile.
      const again = importWords(file.text, s.dictionary);
      return again.ok ? { dictionary: again.words } : {};
    });
    const plural = (n: number) => (n === 1 ? 'word' : 'words');
    setNote({
      error: false,
      text: `Added ${res.added} ${plural(res.added)} from ${file.name}.${res.skipped ? ` Skipped ${res.skipped} that ${res.skipped === 1 ? "wasn't a word" : "weren't words"}.` : ''}`,
    });
  };

  return (
    <>
      <form class="add" onSubmit={(e) => { e.preventDefault(); add(); }}>
        <label class="gf-visually-hidden" for={id}>Word to add</label>
        <input id={id} class="input" value={word} placeholder="Add a word" autocomplete="off" spellcheck={false}
          onInput={(e) => setWord(e.currentTarget.value)} />
        <Button type="submit" variant="quiet" disabled={!word.trim()}>Add word</Button>
      </form>
      <div class="file-actions">
        <Button variant="ghost" size="sm" onClick={() => void importFile()}>Import words</Button>
        <Button variant="ghost" size="sm" disabled={!words.length} onClick={() => download(datedName('grammarfree-dictionary', 'txt'), exportWords(words), 'text/plain')}>
          Export words
        </Button>
        <span class="desc">{words.length} {words.length === 1 ? 'word' : 'words'}</span>
      </div>
      {note && <p class={note.error ? 'error' : 'desc'} role={note.error ? 'alert' : 'status'}>{note.text}</p>}
      {words.length === 0 ? (
        <p class="desc empty">Words you add here are never flagged as misspelled. You can also add one from any spelling suggestion.</p>
      ) : (
        <ul class="chips" aria-label="Your words">
          {words.map((w) => (
            <li class="chip">
              <span>{w}</span>
              <button type="button" aria-label={`Remove ${w}`} onClick={() => remove(w)}>
                <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true">
                  <path d="M2 2l6 6M8 2l-6 6" />
                </svg>
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
