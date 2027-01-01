// The pages that are their own demo: home and /start. Both read correctly without this file.

const calm = matchMedia('(prefers-reduced-motion: reduce)');
const behavior = () => (calm.matches ? 'auto' : 'smooth');

// The buddy in the margin. buddy.js swaps the still picture for a live one that watches these two attributes.
const dock = document.querySelector('.dock');
const tag = dock?.querySelector('[data-tag]');
const say = dock?.querySelector('[data-status]');
const nextLabel = dock?.querySelector('[data-next-label]');
function buddy(mood, count, kind) {
  const svg = dock?.querySelector('[data-demo-buddy]');
  if (!svg) return;
  svg.dataset.count = count;
  svg.dataset.mood = mood;
  tag.hidden = count === 0;
  tag.textContent = count;
  if (kind) tag.dataset.kind = kind;
}

// proof.css draws the mistakes only where it can tell that scripts run. An older browser keeps the corrected page.
const drawn = matchMedia('(scripting: enabled)').matches;
if (!drawn) for (const el of document.querySelectorAll('.when-live')) el.hidden = true;

const slips = [...document.querySelectorAll('.slip')];
if (slips.length && dock && drawn) setUpSlips();

function setUpSlips() {
  const KINDS = ['correctness', 'clarity', 'engagement', 'delivery'];
  const main = document.getElementById('main');
  const noteFor = (slip) => document.querySelector(`[data-for="${slip.id}"]`);
  const left = () => slips.filter((s) => !s.dataset.done);
  let open = null;

  const card = document.createElement('div');
  card.className = 'gf-card slip-card';
  card.hidden = true;
  card.setAttribute('role', 'dialog');
  card.innerHTML = `
    <div class="card-top"><span class="gf-mark" aria-hidden="true"></span><span class="card-kind"></span></div>
    <div class="card-proof"><p class="gf-proof"><del></del> <ins></ins></p></div>
    <div class="card-actions">
      <button type="button" class="fake-btn primary"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>Accept</button>
      <button type="button" class="fake-btn ghost">Dismiss</button>
    </div>
    <p class="card-reason"></p>
    <p class="card-keys" aria-hidden="true"><kbd>Enter</kbd> accept <kbd>Delete</kbd> dismiss <kbd>Esc</kbd> close</p>`;
  const part = (selector) => card.querySelector(selector);

  const wrong = (slip) => slip.querySelector('.was').dataset.was;
  const right = (slip) => slip.dataset.fix ?? slip.querySelector('.now').textContent;

  // Under the last line of the words, as in the extension, and above their first when there is no room below.
  function place(below = false) {
    if (!open) return;
    const rects = [...open.querySelector('.was').getClientRects()];
    const last = rects.at(-1), box = main.getBoundingClientRect();
    const under = last.bottom + 10;
    const fits = below || under + card.offsetHeight <= innerHeight - (innerWidth < 1024 ? dock.offsetHeight : 0) || rects[0].top < card.offsetHeight + 10;
    const edge = fits ? last : rects[0];
    card.style.left = `${Math.max(0, Math.min(edge.left - box.left, box.width - card.offsetWidth))}px`;
    card.style.top = `${(fits ? under : rects[0].top - card.offsetHeight - 10) - box.top}px`;
  }

  function show(slip, focus, below) {
    hide();
    open = slip;
    slip.setAttribute('data-active', '');
    slip.setAttribute('aria-expanded', 'true');
    card.dataset.kind = slip.dataset.kind;
    card.setAttribute('aria-label', `${slip.dataset.title}: ${wrong(slip)}`);
    part('.card-kind').textContent = slip.dataset.title;
    part('del').textContent = wrong(slip);
    part('ins').textContent = right(slip);
    part('.card-reason').textContent = slip.dataset.reason;
    part('.primary').setAttribute('aria-label', `Accept: replace with ${right(slip)}`);
    // In the page's order the card comes right after the writing it is about.
    slip.closest('.said').after(card);
    card.hidden = false;
    // Focus first: it brings in the line of keys, and the card's height decides where it goes.
    if (focus) part('.primary').focus({ preventScroll: true });
    place(below);
  }

  function hide(back) {
    if (!open) return;
    const slip = open;
    open = null;
    slip.removeAttribute('data-active');
    slip.setAttribute('aria-expanded', 'false');
    card.hidden = true;
    if (back) slip.focus({ preventScroll: true });
  }

  function goTo(slip, focus) {
    const r = slip.getBoundingClientRect();
    const away = r.top < 40 || r.bottom > innerHeight - 300;
    if (away) scrollTo({ top: Math.max(0, scrollY + r.top - innerHeight * 0.3), behavior: behavior() });
    show(slip, focus, away);
  }

  /** What is left, told by the buddy. Fixing the last one is its own cheer: the face goes to clear from worried. */
  function tell(lead = '') {
    const rest = left();
    const kind = KINDS.find((k) => rest.some((s) => s.dataset.kind === k));
    buddy(!rest.length ? 'clear' : kind === 'correctness' ? 'surprised' : 'curious', rest.length, kind);
    say.textContent = rest.length ? `${lead}${rest.length} left on this page` : 'All clear. Nicely done.';
    nextLabel.textContent = rest.length ? 'Open the next one' : 'Put them all back';
    dock.querySelector('.dock-buddy').setAttribute('aria-label', nextLabel.textContent);
  }

  function settle(slip, how, byKey) {
    const note = noteFor(slip);
    hide();
    if (how === 'fixed') slip.querySelector('.now').textContent = right(slip);
    slip.dataset.done = how;
    slip.removeAttribute('role');
    slip.removeAttribute('tabindex');
    slip.removeAttribute('aria-expanded');
    slip.removeAttribute('aria-description');
    const state = document.createElement('p');
    state.className = 'note-state';
    const undo = document.createElement('button');
    undo.type = 'button';
    undo.className = 'text-btn';
    undo.textContent = 'Undo';
    undo.setAttribute('aria-label', `Undo: bring back “${wrong(slip)}”`);
    undo.addEventListener('click', () => { restore(slip); tell(); slip.focus({ preventScroll: true }); });
    state.append(how === 'fixed' ? 'Fixed. ' : 'Dismissed. Your words stay. ', undo);
    note.dataset.done = how;
    note.append(state);
    tell(how === 'fixed' ? 'Fixed. ' : 'Dismissed. ');
    // From the keyboard the next card opens with focus, as in the extension: Enter, Enter, Enter.
    if (!byKey) return;
    const after = slips.slice(slips.indexOf(slip)).find((s) => !s.dataset.done) ?? left()[0];
    if (after) goTo(after, true);
    else nextLabel.focus({ preventScroll: true });
  }

  function restore(slip) {
    const note = noteFor(slip);
    slip.querySelector('.now').textContent = slip.dataset.now;
    delete slip.dataset.done;
    delete note.dataset.done;
    note.querySelector('.note-state')?.remove();
    arm(slip);
  }

  function arm(slip) {
    slip.dataset.now ??= slip.querySelector('.now').textContent;
    slip.setAttribute('role', 'button');
    slip.tabIndex = 0;
    slip.setAttribute('aria-expanded', 'false');
    slip.setAttribute('aria-description', `Suggestion. Written here as “${wrong(slip)}”.`);
  }

  for (const slip of slips) {
    arm(slip);
    slip.addEventListener('click', () => { if (!slip.dataset.done) open === slip ? hide() : show(slip); });
    slip.addEventListener('keydown', (e) => {
      if (slip.dataset.done || (e.key !== 'Enter' && e.key !== ' ')) return;
      e.preventDefault();
      show(slip, true);
    });
    // Pointing at a note shows which words it is about.
    const note = noteFor(slip);
    note.addEventListener('pointerenter', () => slip.classList.add('is-near'));
    note.addEventListener('pointerleave', () => slip.classList.remove('is-near'));
  }

  // A click made with the keyboard has no click count.
  part('.primary').addEventListener('click', (e) => settle(open, 'fixed', e.detail === 0));
  part('.ghost').addEventListener('click', (e) => settle(open, 'kept', e.detail === 0));
  card.addEventListener('keydown', (e) => {
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); settle(open, 'kept', true); }
  });
  addEventListener('keydown', (e) => { if (e.key === 'Escape') hide(card.contains(document.activeElement)); });
  document.addEventListener('click', (e) => {
    if (open && !card.contains(e.target) && !open.contains(e.target) && !e.target.closest('[data-next]')) hide();
  });
  addEventListener('resize', () => place());

  for (const button of dock.querySelectorAll('[data-next]')) {
    button.addEventListener('click', (e) => {
      const rest = left();
      if (!rest.length) {
        slips.forEach(restore);
        tell();
        scrollTo({ top: 0, behavior: behavior() });
        return;
      }
      // The next one down the page from what is open or on screen, then round again from the top.
      const from = open ? slips.indexOf(open) + 1 : slips.findIndex((s) => s.getBoundingClientRect().top > 0);
      goTo(slips.slice(Math.max(0, from)).find((s) => !s.dataset.done) ?? rest[0], e.detail === 0);
    });
  }
  tell();
}

// /start: the buddy counts the steps still to do, and cheers again when grammarfree itself turns up in the box.
// Once it is in the Web Store there are no steps, only the box.
const list = document.querySelector('.do');
if (list && dock && drawn) setUpSteps();

function setUpSteps() {
  const steps = list.hidden ? [] : [...list.children];
  const field = document.getElementById('practice');
  const found = document.querySelector('[data-found]');
  let installed = false;

  function tell() {
    const rest = steps.filter((li) => !li.querySelector('.tick input').checked);
    for (const li of steps) li.toggleAttribute('data-ticked', !rest.includes(li));
    buddy(installed ? 'done' : rest.length ? 'curious' : 'clear', installed ? 0 : rest.length);
    say.textContent = installed ? 'I’m in. Happy writing.' : rest.length ? `${rest.length} ${rest.length === 1 ? 'step' : 'steps'} to go` : steps.length ? 'That’s all of them.' : 'Install it, then try the box.';
    nextLabel.textContent = installed || !rest.length ? 'Go to the practice box' : 'Go to the next step';
  }
  for (const li of steps) li.querySelector('.tick input').addEventListener('change', tell);
  for (const button of dock.querySelectorAll('[data-next]')) {
    button.addEventListener('click', () => {
      const next = steps.find((li) => !li.querySelector('.tick input').checked);
      (next && !installed ? next : field).scrollIntoView({ block: 'center', behavior: behavior() });
      (next && !installed ? next.querySelector('.tick input') : field).focus({ preventScroll: true });
    });
  }

  // The extension adds this element to a page once it starts checking a field there.
  const watch = new MutationObserver(look);
  function look() {
    if (!document.querySelector('grammarfree-ui')) return;
    installed = true;
    watch.disconnect();
    found.textContent = 'grammarfree is running on this page. Click an underlined word.';
    tell();
  }
  watch.observe(document.documentElement, { childList: true });
  look();
  tell();
}

// A page can't link to chrome:// addresses, so it copies them.
for (const button of document.querySelectorAll('[data-copy]')) {
  if (!navigator.clipboard) continue;
  const label = button.textContent;
  button.hidden = false;
  button.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(button.dataset.copy);
      button.textContent = 'Copied';
    } catch {
      button.textContent = 'Copy it by hand';
    }
    setTimeout(() => (button.textContent = label), 2000);
  });
}
