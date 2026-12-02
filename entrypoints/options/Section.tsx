import type { ComponentChildren } from 'preact';

function Tick() {
  return (
    <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M1.8 5.3l2.1 2.1 4.3-4.6" />
    </svg>
  );
}

/** A settings section on its own bordered card. */
export function Section(props: { id: string; title: string; saved: boolean; children: ComponentChildren }) {
  return (
    <section id={props.id} class="card" aria-labelledby={`${props.id}-h`}>
      <div class="sec-head">
        <h2 id={`${props.id}-h`}>{props.title}</h2>
        <span class="saved" data-on={props.saved} aria-hidden="true">
          <Tick />
          Saved
        </span>
        <span class="gf-visually-hidden" role="status">{props.saved ? 'Saved' : ''}</span>
      </div>
      {props.children}
    </section>
  );
}

export function Field(props: { label: string; htmlFor?: string; hint?: string; children: ComponentChildren }) {
  return (
    <div class="field">
      {props.htmlFor ? <label for={props.htmlFor}>{props.label}</label> : <div class="label">{props.label}</div>}
      {props.hint && <p class="desc">{props.hint}</p>}
      {props.children}
    </div>
  );
}
