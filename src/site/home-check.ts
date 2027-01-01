import { LocalLinter, SuggestionKind } from 'harper.js';
import { slimBinary } from 'harper.js/slimBinary';
import { mapLints, type RawSuggestion } from '../core/local/map';

const linter = new LocalLinter({ binary: slimBinary });

export async function check(text: string) {
  const lints = await linter.lint(text);
  const raw = lints.map((lint) => {
    using item = lint;
    using span = item.span();
    const suggestions = item.suggestions().map((suggestion): RawSuggestion => {
      using fix = suggestion;
      if (fix.kind() === SuggestionKind.Remove) return { kind: 'remove' };
      const replacement = fix.get_replacement_text();
      if (fix.kind() === SuggestionKind.InsertAfter) return { kind: 'insertAfter', text: replacement };
      return { kind: 'replace', text: replacement };
    });
    return { start: span.start, end: span.end, kind: item.lint_kind(), message: item.message(), suggestions };
  });
  return mapLints(text, raw)
    .filter((item) => item.replacements.length > 0)
    .sort((a, b) => a.start - b.start || b.end - a.end)
    .map(({ start, end, category: kind, replacements: [fix], title, explanation: reason }) => ({ start, end, kind, fix, title, reason }));
}
