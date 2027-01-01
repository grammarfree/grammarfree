import { describe, expect, it } from 'vitest';
import { categoryForKind, charOffsets, isClearFix, mapLints, stripMarkdown, type RawLint } from '../src/core/local/map';
import { __setWasmUrl, lintLocal } from '../src/core/local';

const raw = (over: Partial<RawLint>): RawLint => ({ start: 0, end: 1, kind: 'Spelling', message: 'm', suggestions: [], ...over });

describe('offsets', () => {
  it('passes UTF-16 spans through unchanged (what harper.js returns)', () => {
    const text = '😀😀 eror here';
    const [s] = mapLints(text, [raw({ start: 5, end: 9 })]);
    expect([s!.start, s!.end, s!.original]).toEqual([5, 9, 'eror']);
  });
  it('converts scalar-value spans to UTF-16 after astral characters', () => {
    const text = '😀😀 eror here';
    // Harper counts chars: 😀 😀 ' ' e r o r -> eror is chars 3..7
    const [s] = mapLints(text, [raw({ start: 3, end: 7, suggestions: [{ kind: 'replace', text: 'error' }] })], 'scalar');
    expect(s!.start).toBe(5);
    expect(s!.end).toBe(9);
    expect(s!.original).toBe('eror');
    expect(text.slice(s!.start, s!.end)).toBe('eror');
  });
  it('maps the end-of-text boundary', () => {
    expect(charOffsets('a😀')).toEqual([0, 1, 3]);
  });
  it('drops out-of-range spans', () => {
    expect(mapLints('abc', [raw({ start: 2, end: 9 })])).toEqual([]);
  });
});

describe('categories', () => {
  it('maps kinds explicitly', () => {
    for (const k of ['Spelling', 'Capitalization', 'Punctuation', 'Agreement', 'Grammar', 'Typo', 'Miscellaneous']) expect(categoryForKind(k)).toBe('correctness');
    for (const k of ['Redundancy', 'Repetition', 'Readability', 'Style', 'WordChoice']) expect(categoryForKind(k)).toBe('clarity');
    expect(categoryForKind('Enhancement')).toBe('engagement');
    expect(categoryForKind('SomethingNew')).toBe('correctness');
  });
  it('derives titles', () => {
    const [a, b] = mapLints('the the', [raw({ kind: 'Repetition' }), raw({ kind: 'Capitalization' })]);
    expect(a!.title).toBe('Remove the repeated word');
    expect(b!.title).toBe('Fix capitalization');
  });
});

describe('suggestion mapping', () => {
  it('maps Replace, Remove and InsertAfter', () => {
    const [s] = mapLints('big dog', [
      raw({ start: 0, end: 3, suggestions: [{ kind: 'replace', text: 'large' }, { kind: 'remove' }, { kind: 'insertAfter', text: ',' }] }),
    ]);
    expect(s!.replacements).toEqual(['large', '', 'big,']);
  });
  it('drops duplicates and no-ops, keeps at most 3', () => {
    const [s] = mapLints('teh', [
      raw({
        start: 0,
        end: 3,
        suggestions: [
          { kind: 'replace', text: 'teh' },
          { kind: 'replace', text: 'the' },
          { kind: 'replace', text: 'the' },
          { kind: 'replace', text: 'tea' },
          { kind: 'replace', text: 'ten' },
          { kind: 'replace', text: 'tee' },
        ],
      }),
    ]);
    expect(s!.replacements).toEqual(['the', 'tea', 'ten']);
  });
  it('leaves replacements empty with no fix and strips markdown', () => {
    const [s] = mapLints('x', [raw({ message: 'Use **a** `b` [link](http://x).' })]);
    expect(s!.replacements).toEqual([]);
    expect(s!.explanation).toBe('Use a b link.');
    expect(stripMarkdown('_hi_')).toBe('hi');
  });
});

describe('Harper integration', () => {
  const rel = '../node_modules/harper.js/dist/harper_wasm_slim_bg.wasm';
  __setWasmUrl(new URL(rel, import.meta.url).href);
  const opts = { dialect: 'american' as const, dictionary: [] };

  it('flags a misspelling', async () => {
    const out = await lintLocal('This is an test with a eror.', opts);
    const eror = out.find((s) => s.original === 'eror');
    expect(eror?.category).toBe('correctness');
    expect(eror?.source).toBe('local');
    expect(eror?.replacements).toContain('error');
  }, 60000);

  it('keeps offsets right after emoji and honours the dictionary', async () => {
    const text = '😀 This has a eror and zorblax.';
    const out = await lintLocal(text, { ...opts, dictionary: ['zorblax'] });
    const eror = out.find((s) => s.original === 'eror')!;
    expect(text.slice(eror.start, eror.end)).toBe('eror');
    expect(out.find((s) => s.original === 'zorblax')).toBeUndefined();
    const again = await lintLocal(text, opts);
    expect(again.find((s) => s.original === 'zorblax')).toBeDefined();
  }, 60000);

  it('survives concurrent checks that switch dialect', async () => {
    const text = 'The colour of the eror.';
    const runs = (['british', 'american', 'british', 'american'] as const).map((dialect) => lintLocal(text, { ...opts, dialect }));
    const results = await Promise.all(runs);
    for (const out of results) expect(out.find((s) => s.original === 'eror')).toBeDefined();
  }, 60000);

  it('keeps dictionary words after the dialect changes', async () => {
    const text = 'Meet zorblax today.';
    const dictionary = ['zorblax'];
    expect(await lintLocal(text, { dialect: 'american', dictionary })).toEqual([]);
    const out = await lintLocal(text, { dialect: 'british', dictionary });
    expect(out.find((s) => s.original === 'zorblax')).toBeUndefined();
  }, 60000);
});

import { isUnknownWord, labelForKind, looksLikeName, lookForKind, lookOf } from '../src/core/local/map';

describe('harper kinds and names', () => {
  const sp = (text: string, word: string, at = text.indexOf(word)) =>
    ({ start: at, end: at + word.length, kind: 'Spelling', message: '', suggestions: [] }) as RawLint;

  it('keeps Harper kind on the suggestion and groups looks', () => {
    const [s] = mapLints('teh cat', [sp('teh cat', 'teh')]);
    expect(s!.lint).toBe('Spelling');
    expect(lookForKind('Repetition')).toBe('repetition');
    expect(lookForKind('Capitalization')).toBe('capitalization');
    expect(labelForKind('WordChoice')).toBe('Word Choice');
  });
  it('drops names, camelCase and ALLCAPS but keeps sentence-start words', () => {
    expect(looksLikeName('I met Sarahh today', 6, 'Sarahh')).toBe(true);
    expect(looksLikeName('Sarahh left.', 0, 'Sarahh')).toBe(false);
    expect(looksLikeName('We use GraphQL', 7, 'GraphQL')).toBe(true);
    expect(looksLikeName('We use teh', 7, 'teh')).toBe(false);
    expect(mapLints('I met Sarahh today', [sp('I met Sarahh today', 'Sarahh')])).toEqual([]);
  });
  it('counts repeated unknown words', () => {
    const t = 'the kubectl and kubectl again';
    const out = mapLints(t, [sp(t, 'kubectl', 4), sp(t, 'kubectl', 16)]);
    expect(out.map((s) => s.repeats)).toEqual([2, 2]);
  });
  it('offers a name used more than once, with no replacement, instead of dropping it', () => {
    const t = 'I met Sarahh and then Sarahh left';
    const out = mapLints(t, [sp(t, 'Sarahh', 6), sp(t, 'Sarahh', 22)]);
    expect(out).toHaveLength(2);
    for (const s of out) {
      expect(s.name).toBe(true);
      expect(s.replacements).toEqual([]);
      expect(s.repeats).toBe(2);
      expect(s.title).toBe('Is this a name?');
      expect(lookOf(s)).toBe('name');
    }
    expect(new Set(out.map((s) => s.id)).size).toBe(2);
  });
  it('picks each suggestion its own underline look', () => {
    const [sp1] = mapLints('teh cat', [sp('teh cat', 'teh')]);
    expect(lookOf(sp1!)).toBe('spelling');
    expect(lookOf({ lint: 'Punctuation' })).toBe('punctuation');
    expect(lookOf({ kind: 'fact' })).toBe('fact');
    expect(lookOf({ kind: 'ai-tell', lint: undefined })).toBe('ai-tell');
    expect(lookOf({})).toBeUndefined();
  });
  it('knows which local flags are unknown words, for the dictionary offer', () => {
    expect(isUnknownWord({ source: 'local', lint: 'Spelling' })).toBe(true);
    expect(isUnknownWord({ source: 'local', lint: 'Grammar' })).toBe(false);
    expect(isUnknownWord({ source: 'ai' })).toBe(false);
  });
});

it('coalesces pending revisions of one field independently of other fields', async () => {
  const opts = { dialect: 'american' as const, dictionary: [] };
  const revisions = await Promise.all([
    lintLocal('I saw teh dog.', opts, 'a', 1),
    lintLocal('I saw teh cat.', opts, 'b', 1),
    lintLocal('I saw teh pig.', opts, 'a', 3),
    lintLocal('I saw teh owl.', opts, 'a', 2),
  ]);
  expect(revisions.map(x => x.length > 0)).toEqual([false, true, true, false]);
});

// Harper's real candidates, so a new Harper release that reorders them shows up here.
describe('clear fixes for Fix all', () => {
  __setWasmUrl(new URL('../node_modules/harper.js/dist/harper_wasm_slim_bg.wasm', import.meta.url).href);
  const fixFor = async (word: string, text = `Please look at the ${word} today.`) => {
    const s = (await lintLocal(text, { dialect: 'american', dictionary: [] })).find((x) => x.original === word);
    return s && isClearFix(s) ? s.replacements[0] : null;
  };

  it.each(Object.entries({
    recieve: 'receive', teh: 'the', definately: 'definitely', beleive: 'believe', seperate: 'separate',
    occured: 'occurred', freind: 'friend', enviroment: 'environment', libary: 'library', posible: 'possible',
    calender: 'calendar', harrass: 'harass', becuase: 'because', accomodate: 'accommodate',
  }))('takes %s as %s', async (word, fix) => {
    expect(await fixFor(word)).toBe(fix);
  });

  it.each([
    // Two candidates as likely as each other, or a first candidate that is the wrong word.
    'comming', 'gaurd', 'bord', 'fourty', 'writen', 'suprise', 'tounge', 'refered', 'firts',
    // Too short to tell, or a split that is not the word meant.
    'thr', 'ot', 'mor', 'liek', 'adress', 'publically', 'wether',
    // Not in the dictionary.
    'kubectl', 'blorf', 'zxqv', 'yeet',
  ])('leaves %s to the writer', async (word) => {
    expect(await fixFor(word)).toBeNull();
  });

  it('still takes swapped letters at the start of a sentence', async () => {
    expect(await fixFor('Teh', 'Teh end is near.')).toBe('The');
    expect(await fixFor('Recieve', 'Recieve it today.')).toBe('Receive');
  });

  it('leaves any other misspelling that starts with a capital, unless an AI that read the sentence corrected it', async () => {
    expect(await fixFor('definately')).toBe('definitely');
    expect(await fixFor('Definately', 'Definately the end.')).toBeNull();
    const fix = { original: 'Definately', replacements: ['Definitely'] };
    expect(isClearFix({ ...fix, source: 'local', lint: 'Spelling' })).toBe(false);
    expect(isClearFix({ ...fix, source: 'ai' })).toBe(true);
  });

  // Harper's only candidate for the last five is another word: "Usu", "Tribal", "Annelids", "Kissoff", "Koran".
  it.each(['Priyanka', 'Siobhan', 'Lian', 'Hana', 'Aiden', 'Zoltan', 'Supabase', 'Yusuf', 'Thibault', 'Anneliese', 'Kristoff', 'Kiran'])('leaves the name %s alone', async (name) => {
    expect(await fixFor(name, `${name} will look at it today.`)).toBeNull();
  });
});
