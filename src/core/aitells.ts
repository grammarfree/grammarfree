import type { Suggestion } from './types';
import { hashId } from './prompt';

/**
 * Stock phrasing that reads as machine-made filler. This list is the offline
 * fallback: with an AI provider connected, the check itself finds these and
 * offers rewrites that fit the sentence. Kept short and to clear cases only.
 */
const TELLS: { re: RegExp; title: string; why: string }[] = [
  { re: /\bin (?:today's|the) (?:ever[- ]evolving|ever[- ]changing|fast[- ]paced|rapidly (?:evolving|changing))[\w -]{0,24}?(?:landscape|world|era|environment)\b/gi, title: 'Cut the stock opener', why: 'This scene-setting phrase fits almost any topic, so it says nothing about yours. Start with the point instead.' },
  { re: /\bit(?:'s| is) (?:important|worth|crucial|essential) to (?:note|remember|mention|recognize)(?: that)?\b/gi, title: 'Drop the throat-clearing', why: 'The sentence usually works without this lead-in. Say the thing directly.' },
  { re: /\b(?:delve|delves|delving|delved)(?: into)?\b/gi, title: 'Use a plainer verb', why: '"Delve" is a stock word in generic prose. "Look at", "dig into" or "explore" sounds more like speech.' },
  { re: /\b(?:rich |vibrant |intricate )?tapestry of\b/gi, title: 'Say it literally', why: 'The tapestry metaphor is a common filler. Name the actual things instead.' },
  { re: /\bnavigat(?:e|es|ing) the (?:complexities|intricacies|nuances|challenges) of\b/gi, title: 'Be specific', why: 'This phrase gestures at difficulty without naming it. Say what is hard.' },
  { re: /\b(?:game[- ]changer|game[- ]changing|testament to|plays? a (?:crucial|pivotal|vital) role in)\b/gi, title: 'Swap the big claim for a concrete one', why: 'Large, vague praise reads as filler. Say what actually changes and for whom.' },
  { re: /(?:^|(?<=[.!?]\s))(?:Moreover|Furthermore|Additionally|In conclusion|In summary|Overall),\s/g, title: 'Trim the stock transition', why: 'Stacked formal transitions make the rhythm feel mechanical. Often the sentence stands on its own.' },
  { re: /\b(?:truly|incredibly|remarkably|undeniably|undoubtedly) (?=[a-z])/gi, title: 'Cut the hollow intensifier', why: 'Intensifiers like this rarely add meaning. A stronger noun or verb does the job.' },
];

/** Offline detection of AI-isms: underline only, with no rewrite, since writing one needs a model. */
export function detectAiTells(text: string, connected: boolean): Suggestion[] {
  const out: Suggestion[] = [];
  for (const t of TELLS) {
    for (const m of text.matchAll(t.re)) {
      const original = m[0].replace(/\s+$/, '');
      const start = m.index!;
      out.push({
        id: hashId('tell', start, original),
        start,
        end: start + original.length,
        original,
        replacements: [],
        title: t.title,
        explanation: connected
          ? `${t.why} The AI check will offer a rewrite once it finishes.`
          : `${t.why} Connect an AI provider in settings and grammarfree will suggest rewrites too.`,
        category: 'engagement',
        source: 'local',
        kind: 'ai-tell',
      });
    }
  }
  return out;
}
