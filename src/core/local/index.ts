import { Dialect as HarperDialect, LocalLinter, SuggestionKind, createBinaryModuleFromUrl } from 'harper.js';
import type { Lint } from 'harper.js';
import type { Dialect, Suggestion } from '../types';
import { mapLints, plainDescription, type RawLint } from './map';

export interface LocalLintOptions {
  dialect: Dialect;
  /** Words the user added to their dictionary; never flagged as misspelled. */
  dictionary: string[];
}

const DIALECTS: Record<Dialect, HarperDialect> = {
  american: HarperDialect.American,
  british: HarperDialect.British,
  canadian: HarperDialect.Canadian,
  australian: HarperDialect.Australian,
  indian: HarperDialect.Indian,
};

interface Engine {
  linter: LocalLinter;
  dialect: Dialect;
  words: Set<string>;
}

/** Extracts plain data from a wasm-backed Lint and frees everything it touched. */
function toRaw(lint: Lint): RawLint {
  const span = lint.span();
  const suggestions: RawLint['suggestions'] = [];
  for (const s of lint.suggestions()) {
    const kind = s.kind();
    if (kind === SuggestionKind.Remove) suggestions.push({ kind: 'remove' });
    else if (kind === SuggestionKind.InsertAfter) suggestions.push({ kind: 'insertAfter', text: s.get_replacement_text() });
    else suggestions.push({ kind: 'replace', text: s.get_replacement_text() });
    s.free();
  }
  const raw = { start: span.start, end: span.end, kind: lint.lint_kind(), message: lint.message(), suggestions };
  span.free();
  lint.free();
  return raw;
}

/** Copied into the extension root by the `build:publicAssets` hook in wxt.config.ts. */
const WASM_FILE = 'harper_wasm_slim_bg.wasm';

let engine: Promise<Engine> | undefined;
let wasmUrlOverride: string | undefined;

/** Test hook: node has no chrome.runtime, so tests pass a file:// URL. */
export function __setWasmUrl(url: string | undefined): void {
  wasmUrlOverride = url;
  engine = undefined;
}

async function createEngine(dialect: Dialect): Promise<Engine> {
  const binary = createBinaryModuleFromUrl(wasmUrlOverride ?? chrome.runtime.getURL(`/${WASM_FILE}`), 'slim');
  const linter = new LocalLinter({ binary, dialect: DIALECTS[dialect] });
  await linter.setup();
  return { linter, dialect, words: new Set() };
}

function getEngine(dialect: Dialect): Promise<Engine> {
  engine ??= createEngine(dialect).catch((e) => {
    engine = undefined;
    throw e;
  });
  return engine;
}

async function sync(e: Engine, opts: LocalLintOptions): Promise<Engine> {
  if (e.dialect !== opts.dialect) {
    await e.linter.setDialect(DIALECTS[opts.dialect]);
    e.dialect = opts.dialect;
    // setDialect builds a fresh linter without the words imported into the old one.
    e.words.clear();
  }
  const want = new Set(opts.dictionary.map((w) => w.trim()).filter(Boolean));
  const removed = [...e.words].some((w) => !want.has(w));
  if (removed) {
    // Harper only adds words; recreate to drop any.
    await e.linter.clearWords();
    e.words.clear();
  }
  const added = [...want].filter((w) => !e.words.has(w));
  if (added.length) {
    await e.linter.importWords(added);
    for (const w of added) e.words.add(w);
  }
  return e;
}

let queue: Promise<unknown> = Promise.resolve();

/**
 * One linter is shared by every tab, and setDialect frees the instance other
 * calls may still be using, so calls take turns.
 */
function serial<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(fn);
  queue = run.catch(() => undefined);
  return run;
}

/**
 * Instant on-device checks (Harper). Runs in the background worker.
 * Offsets are UTF-16 code units into `text`, like every other Suggestion.
 */
interface PendingLint {
  revision: number;
  run: () => Promise<void>;
  supersede: () => void;
}

const pending = new Map<string, PendingLint>();

async function lint(text: string, opts: LocalLintOptions) {
  if (!text.trim()) return [];
  const e = await sync(await getEngine(opts.dialect), opts);
  // Grouped by the rule that raised each, so the user can turn that rule off.
  const rules = await e.linter.organizedLints(text);
  const lints = Object.entries(rules).flatMap(([rule, list]) => list.map((l) => ({ ...toRaw(l), rule })));
  return mapLints(text, lints.sort((a, b) => a.start - b.start || a.end - b.end));
}

export function lintLocal(text: string, opts: LocalLintOptions, field?: string, revision = 0): Promise<Suggestion[]> {
  if (field === undefined) return serial(() => lint(text, opts));
  const previous = pending.get(field);
  if (previous && revision < previous.revision) return Promise.resolve([]);
  previous?.supersede();
  const result = new Promise<Suggestion[]>((resolve, reject) => {
    pending.set(field, {
      revision,
      supersede: () => resolve([]),
      run: () => lint(text, opts).then(resolve, reject),
    });
  });
  if (!previous) void serial(() => {
    const latest = pending.get(field)!;
    pending.delete(field);
    return latest.run();
  });
  return result;
}

/** What each of `rules` does, in Harper's words. Rules Harper says nothing useful about are left out. */
export function describeRules(rules: string[], dialect: Dialect): Promise<Record<string, string>> {
  return serial(async () => {
    const all = await (await getEngine(dialect)).linter.getLintDescriptions();
    return Object.fromEntries(rules.flatMap((r) => {
      const about = plainDescription(all[r] ?? '');
      return about ? [[r, about]] : [];
    }));
  });
}
