import type { ButtonHTMLAttributes, ComponentChildren } from 'preact';
import { contextAround, diffWords } from '../core/diff';
import type { Category } from '../core/types';

export const CATEGORY_LABEL: Record<Category, string> = {
  correctness: 'Correctness',
  clarity: 'Clarity',
  engagement: 'Engagement',
  delivery: 'Delivery',
};

/** What each kind looks for, in a few words, for legends and settings. */
export const CATEGORY_HINT: Record<Category, string> = {
  correctness: 'Spelling, grammar and punctuation',
  clarity: 'Wordy or hard-to-follow sentences',
  engagement: 'Flat or repeated words',
  delivery: 'Tone that suits your reader',
};

export const categoryColor = (c: Category) => `var(--gf-${c})`;

type ButtonProps = Omit<ButtonHTMLAttributes, 'size' | 'icon'> & {
  variant?: 'primary' | 'quiet' | 'ghost';
  size?: 'sm' | 'md' | 'lg';
  /** A square button holding only an icon; give it an aria-label. */
  icon?: boolean;
};

export function Button({ variant = 'quiet', size = 'md', icon, type = 'button', class: cls, ...rest }: ButtonProps) {
  // Buttons inside in-page UI must not steal focus from the field being edited.
  return (
    <button
      type={type}
      class={`gf-btn ${cls ?? ''}`}
      data-variant={variant}
      data-size={size}
      data-icon={icon ? '' : undefined}
      onMouseDown={(e) => e.preventDefault()}
      {...rest}
    />
  );
}

export function Segmented<T extends string>(props: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div class="gf-seg" role="group" aria-label={props.label}>
      {props.options.map((o) => (
        <button
          type="button"
          aria-pressed={o.value === props.value}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => props.onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Switch(props: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      class="gf-switch"
      aria-checked={props.checked}
      aria-label={props.label}
      onClick={() => props.onChange(!props.checked)}
    />
  );
}

export function CategoryMark({ category }: { category: Category }) {
  return <span class="gf-mark" data-kind={category} aria-hidden="true" />;
}

/** A kind's name underlined with its own colour and stroke, the way it marks words on the page. */
export function CategoryName({ category, children }: { category: Category; children?: ComponentChildren }) {
  return (
    <span class="gf-kind" data-kind={category}>
      {children ?? CATEGORY_LABEL[category]}
      <CategoryMark category={category} />
    </span>
  );
}

/**
 * Text that is only whitespace has nothing to read or see in a proof, so its
 * spaces, tabs and line breaks are drawn as visible tokens: a double space shows
 * as a struck "␣␣" going to "␣".
 */
export const visibleSpace = (t: string) =>
  t && !t.trim() ? t.replace(/\r?\n/g, '↵').replace(/\t/g, '⇥').replace(/[^\S↵⇥]/g, '␣') : t;

/**
 * The suggestion shown as a marked-up proof: a little context, then only the
 * words that change. What goes is struck through; what comes in is highlighted.
 * Without a replacement the passage is only underlined, in its kind's colour and
 * line when `category` is given.
 */
export function Proof(props: {
  text: string;
  start: number;
  end: number;
  replacement?: string;
  context?: boolean;
  /** Render as a span, for use inside buttons and other inline content. */
  inline?: boolean;
  /** Raise for long passages such as whole-text rewrites. */
  maxCells?: number;
  /** The kind of suggestion: colours what comes in, and underlines a passage with no replacement. */
  category?: Category;
}) {
  const original = props.text.slice(props.start, props.end);
  const ctx = props.context === false ? { before: '', after: '' } : contextAround(props.text, props.start, props.end);
  const Tag = props.inline ? 'span' : 'p';
  return (
    <Tag class="gf-proof" data-kind={props.category}>
      {ctx.before && <span class="ctx">{ctx.before}</span>}
      {props.replacement === undefined ? (
        <mark class="flag">{visibleSpace(original)}</mark>
      ) : (
        diffWords(original, props.replacement, props.maxCells).map((p) =>
          p.kind === 'same' ? p.text : p.kind === 'del' ? <del>{visibleSpace(p.text)}</del> : <ins>{visibleSpace(p.text)}</ins>,
        )
      )}
      {props.replacement === '' && !original.trim() && <span class="gone">(remove)</span>}
      {ctx.after && <span class="ctx">{ctx.after}</span>}
    </Tag>
  );
}

export function VisuallyHidden({ children }: { children: ComponentChildren }) {
  return <span class="gf-visually-hidden">{children}</span>;
}
