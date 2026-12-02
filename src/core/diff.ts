export type DiffPart = { kind: 'same' | 'del' | 'ins'; text: string };

/** Words and the whitespace/punctuation between them, so joins are lossless. */
const tokenize = (s: string) => s.match(/\s+|[\p{L}\p{N}'’-]+|[^\s\p{L}\p{N}]/gu) ?? [];

/**
 * Token-level diff (LCS) between two short strings, merged into runs.
 * Used to show only what a suggestion changes, the way an editor marks a proof.
 */
export function diffWords(a: string, b: string, maxCells = 40_000): DiffPart[] {
  const x = tokenize(a);
  const y = tokenize(b);
  const n = x.length;
  const m = y.length;
  // Guard against pathological inputs; fall back to a whole replacement.
  if (n * m > maxCells) return [{ kind: 'del', text: a }, { kind: 'ins', text: b }].filter((p) => p.text) as DiffPart[];
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      dp[i]![j] = x[i] === y[j] ? dp[i + 1]![j + 1]! + 1 : Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!);

  const parts: DiffPart[] = [];
  const push = (kind: DiffPart['kind'], text: string) => {
    const last = parts[parts.length - 1];
    if (last?.kind === kind) last.text += text;
    else parts.push({ kind, text });
  };
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (x[i] === y[j]) { push('same', x[i]!); i++; j++; }
    else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) push('del', x[i++]!);
    else push('ins', y[j++]!);
  }
  while (i < n) push('del', x[i++]!);
  while (j < m) push('ins', y[j++]!);
  return parts;
}

/** A few words either side of [start,end) for showing a suggestion in context. */
export function contextAround(text: string, start: number, end: number, words = 4): { before: string; after: string } {
  const beforeAll = text.slice(0, start);
  const afterAll = text.slice(end);
  const lineStart = beforeAll.lastIndexOf('\n') + 1;
  const lineEndRel = afterAll.indexOf('\n');
  const before = beforeAll.slice(lineStart).split(/(?<=\s)/);
  const after = (lineEndRel === -1 ? afterAll : afterAll.slice(0, lineEndRel)).split(/(?=\s)/);
  const b = before.slice(-words).join('');
  const a = after.slice(0, words).join('');
  return {
    before: (before.length > words ? '…' : '') + b,
    after: a + (after.length > words ? '…' : ''),
  };
}
