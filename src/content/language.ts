import { isUnknownWord } from '../core/local/map';
import type { Suggestion } from '../core/types';

type Detect = (text: string) => Promise<{ isReliable: boolean; languages: { language: string }[] }>;

/** Unsure paragraphs follow the rest of the field. */
type Verdict = 'english' | 'foreign' | 'unsure';

/** Share of a paragraph's words Harper must not know before it can count as another language. */
const UNKNOWN_SHARE = 0.4;
/** Fewer words than this say too little by themselves. */
const MIN_WORDS = 3;

const WORD = /[\p{L}\p{M}'’]+/gu;
const ACCENTED = /[\u00c0-\u024f\u1e00-\u1eff]/;
const base = (tag: string) => tag.toLowerCase().split('-')[0]!;

/** Languages this reader or page is known to use, so a guess at one of them is believable. */
export const expectedLanguages = () => [...navigator.languages, document.documentElement.lang].filter(Boolean);

/**
 * The paragraphs written in another language, where on-device checks (English only)
 * would flag nearly every word. Chrome's detector often misreads short or misspelled
 * English, so its guess counts only when Harper is lost too, and an unsure guess needs
 * a further sign: a language already in use here, or accented letters in the unknown words.
 */
export async function foreignParagraphs(
  text: string,
  flags: Suggestion[],
  expected: string[] = expectedLanguages(),
  // async, so that Chrome throwing once grammarfree has been updated counts as a failed guess too.
  detect: Detect = async (t) => chrome.i18n.detectLanguage(t),
): Promise<{ spans: { start: number; end: number }[]; most: boolean }> {
  const known = new Set(expected.map(base));
  const unknown = flags.filter(isUnknownWord);
  const judge = async (para: string, words: number, own: Suggestion[]): Promise<Verdict> => {
    const letters = para.match(/\p{L}/gu)?.length ?? 0;
    const latin = para.match(/\p{Script=Latin}/gu)?.length ?? 0;
    if (latin * 2 < letters) return 'foreign';
    if (!words || own.length / words < UNKNOWN_SHARE) return 'english';
    if (words < MIN_WORDS) return 'unsure';
    const guess = await detect(para).catch(() => null);
    const top = base(guess?.languages[0]?.language ?? 'en');
    if (top === 'en') return 'english';
    return guess!.isReliable || known.has(top) || own.some((s) => ACCENTED.test(s.original)) ? 'foreign' : 'unsure';
  };

  let at = 0;
  const paras = await Promise.all(text.split('\n').map(async (para) => {
    const start = at;
    const end = (at += para.length + 1) - 1;
    const words = para.match(WORD)?.length ?? 0;
    const own = unknown.filter((s) => s.start >= start && s.end <= end);
    return { start, end, words, verdict: await judge(para, words, own) };
  }));
  const count = (list: typeof paras) => list.reduce((n, p) => n + p.words, 0);
  const most = count(paras.filter((p) => p.verdict === 'foreign')) * 2 > count(paras);
  const spans = paras.filter((p) => p.verdict === 'foreign' || (most && p.verdict === 'unsure'));
  return { spans: spans.map(({ start, end }) => ({ start, end })), most };
}
