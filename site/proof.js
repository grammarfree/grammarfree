// The home page as its own demo: the visitor corrects it, and the buddy made of its paper reacts.
// One card, one set of marks and one count, for the mistakes we planted and for the visitor's own
// sentence. The page reads correctly without this file.

const calm = matchMedia('(prefers-reduced-motion: reduce)');
const behavior = () => (calm.matches ? 'auto' : 'smooth');
const $ = (selector, root = document) => root.querySelector(selector);

// paper.css draws the mistakes only where it can tell that scripts run. An older browser keeps the corrected page.
const drawn = matchMedia('(scripting: enabled)').matches;
if (drawn) setUp();
else for (const el of document.querySelectorAll('.when-live')) el.hidden = true;

function setUp() {
  const KINDS = ['correctness', 'clarity', 'engagement', 'delivery'];
  const slips = [...document.querySelectorAll('.slip')];
  const corner = $('.corner');
  const next = $('[data-next]', corner);
  const tag = $('[data-tag]', corner);
  const status = $('[data-status]');
  const face = $('[data-page-face]');
  const pauseButton = $('[data-pause]');
  const blanket = $('[data-paper-pose="tucked"]');
  const left = () => slips.filter((s) => !s.dataset.done);
  let paused = false;
  let lastFixed = null;

  // ---- The card ----------------------------------------------------------------------------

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
  const accept = $('.primary', card);
  /** What the card is about: the marked element, the words drawn in it, and what accepting or dismissing does. */
  let open = null;

  const barHeight = () => (getComputedStyle(corner).left === '0px' ? corner.offsetHeight : 0);

  /** Puts `el` under the last line of the words, or above their first when there is no room below. */
  function place(el, words, below = false) {
    const rects = [...words.getClientRects()];
    const last = rects.at(-1);
    if (!last) return;
    const box = el.offsetParent.getBoundingClientRect();
    const edge = parseFloat(getComputedStyle($('main > section > .wrap')).paddingLeft);
    const under = last.bottom + 12;
    const over = rects[0].top - el.offsetHeight - 12;
    const fits = below || under + el.offsetHeight <= innerHeight - barHeight() || over < 0;
    const from = fits ? last.left : rects[0].left;
    el.style.left = `${Math.max(edge, Math.min(from, document.documentElement.clientWidth - edge - el.offsetWidth)) - box.left}px`;
    // Never past the foot of the page, which would grow to fit it.
    const foot = document.documentElement.getBoundingClientRect().bottom - el.offsetHeight - 16;
    el.style.top = `${Math.min(fits ? under : over, Math.max(foot, rects[0].bottom)) - box.top}px`;
  }

  /** The giant face watches the middle of these words, and the page again when there are none. */
  function watch(words) {
    const r = words?.getBoundingClientRect();
    face.dataset.look = r ? `${Math.round(r.left + r.width / 2)} ${Math.round(r.top + r.height / 2)}` : '';
  }

  function show(item, focus, below) {
    hide();
    closeAllClear();
    open = item;
    item.mark.setAttribute('data-active', '');
    item.mark.setAttribute('aria-expanded', 'true');
    card.dataset.kind = item.kind;
    card.setAttribute('aria-label', `${item.title}: ${item.was}`);
    $('.card-kind', card).textContent = item.title;
    $('del', card).textContent = item.was;
    $('ins', card).textContent = item.fix || 'remove this';
    $('.card-reason', card).textContent = item.reason;
    accept.setAttribute('aria-label', `Accept: ${item.fix ? `replace with ${item.fix}` : 'remove this'}`);
    // In the page's order the card comes right after the writing it is about.
    item.block.after(card);
    card.hidden = false;
    // Focus first: it brings in the line of keys, and the card's height decides where it goes.
    if (focus) accept.focus({ preventScroll: true });
    place(card, item.words, below);
    watch(item.words);
  }

  function hide(back) {
    if (!open) return;
    const { mark } = open;
    open = null;
    mark.removeAttribute('data-active');
    mark.setAttribute('aria-expanded', 'false');
    card.hidden = true;
    watch(null);
    if (back) mark.focus({ preventScroll: true });
  }

  // A click made with the keyboard has no click count.
  accept.addEventListener('click', (e) => open?.accept(e.detail === 0));
  $('.ghost', card).addEventListener('click', (e) => open?.dismiss(e.detail === 0));
  card.addEventListener('keydown', (e) => {
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); open?.dismiss(true); }
  });
  addEventListener('resize', () => { if (open) place(card, open.words); });
  document.addEventListener('click', (e) => {
    if (open && !card.contains(e.target) && !open.mark.contains(e.target) && !e.target.closest('[data-next]')) hide();
  });
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      hide(card.contains(document.activeElement));
      closeAllClear(true);
    } else if (e.key === 'z' && (e.metaKey || e.ctrlKey) && !e.shiftKey && lastFixed && !document.activeElement?.isContentEditable) {
      // Undo takes a fix back here as it does in a text box.
      e.preventDefault();
      const slip = lastFixed;
      closeAllClear();
      restore(slip);
      tell('Undone. ');
      slip.focus({ preventScroll: true });
    }
  });

  // ---- The mistakes we planted ---------------------------------------------------------------

  const wrong = (slip) => $('.was', slip).dataset.was;
  const right = (slip) => slip.dataset.fix ?? $('.now', slip).textContent;
  const itemOf = (slip) => ({
    mark: slip,
    words: $('.was', slip),
    block: slip.closest('h1, h2, h3, p'),
    kind: slip.dataset.kind,
    title: slip.dataset.title,
    reason: slip.dataset.reason,
    was: wrong(slip),
    fix: right(slip),
    accept: (byKey) => settle(slip, 'fixed', byKey),
    dismiss: (byKey) => settle(slip, 'kept', byKey),
  });

  function goTo(slip, focus) {
    const r = slip.getBoundingClientRect();
    const away = r.top < 40 || r.bottom > innerHeight - 320;
    if (away) scrollTo({ top: Math.max(0, scrollY + r.top - innerHeight * 0.25), behavior: behavior() });
    show(itemOf(slip), focus, away);
  }

  /** What is left, told by the face, the corner note and, in one line, the screen reader. */
  function tell(lead = '') {
    const rest = left();
    const kind = KINDS.find((k) => rest.some((s) => s.dataset.kind === k));
    const invite = $('[data-invite]');
    invite.dataset.asked ??= invite.textContent;
    invite.style.minHeight = `${invite.offsetHeight}px`;
    invite.textContent = rest.length ? invite.dataset.asked : 'That was all eleven. It works the same way on your own writing.';
    const svg = $('[data-demo-buddy]', corner);
    svg.dataset.count = paused ? 0 : rest.length;
    svg.dataset.mood = paused ? 'asleep' : !rest.length ? 'clear' : kind === 'correctness' ? 'surprised' : 'curious';
    face.dataset.score = `${rest.length} ${slips.length}`;
    face.toggleAttribute('data-asleep', paused);
    tag.hidden = paused || !rest.length;
    tag.textContent = rest.length;
    if (kind) tag.dataset.kind = kind;
    const said = paused ? 'Paused on this page' : rest.length ? `${rest.length} left on this page` : 'All clear';
    $('[data-left]', corner).textContent = said;
    $('[data-next-label]', corner).textContent = paused ? 'Wake up' : rest.length ? 'Next' : 'Put back';
    next.setAttribute('aria-label', paused ? 'Paused on this page. Wake the buddy up' : rest.length ? `${said}. Open the next one` : 'All clear. Put the mistakes back');
    if (lead) status.textContent = `${lead}${rest.length || paused ? `${said}.` : ''}`;
  }

  /** A fix is often shorter than the mistake. The paper shrinks to fit, and keeps its place so that nothing under it moves. */
  function settle(slip, how, byKey) {
    hide();
    const hold = slip.closest('.hold, h1');
    hold.style.minHeight = `${hold.offsetHeight}px`;
    if (how === 'fixed') $('.now', slip).textContent = right(slip);
    slip.dataset.done = how;
    for (const name of ['role', 'aria-expanded', 'aria-description']) slip.removeAttribute(name);
    slip.tabIndex = -1;
    lastFixed = slip;
    tell(how === 'fixed' ? 'Fixed. ' : 'Dismissed. ');
    const after = slips.slice(slips.indexOf(slip)).find((s) => !s.dataset.done) ?? left()[0];
    if (!after) allClear(slip);
    // From the keyboard the next card opens with focus, as in the extension: Enter, Enter, Enter.
    else if (byKey) goTo(after, true);
    else slip.focus({ preventScroll: true });
  }

  function restore(slip) {
    if (!slip.dataset.done) return;
    $('.now', slip).textContent = slip.dataset.now;
    delete slip.dataset.done;
    if (lastFixed === slip) lastFixed = null;
    arm(slip);
  }

  function letGo() {
    for (const el of document.querySelectorAll('.hold, h1, [data-invite]')) el.style.minHeight = '';
  }
  let width = innerWidth;
  addEventListener('resize', () => { if (width !== innerWidth) { width = innerWidth; letGo(); } });

  function arm(slip) {
    slip.dataset.now ??= $('.now', slip).textContent;
    slip.setAttribute('role', 'button');
    slip.tabIndex = 0;
    slip.setAttribute('aria-expanded', 'false');
    slip.setAttribute('aria-description', `Suggestion. Written here as “${wrong(slip)}”.`);
  }

  for (const slip of slips) {
    arm(slip);
    const words = $('.was', slip);
    const idle = () => !slip.dataset.done && !paused;
    slip.addEventListener('click', () => { if (idle()) open?.mark === slip ? hide() : show(itemOf(slip)); });
    slip.addEventListener('keydown', (e) => {
      if (!idle() || (e.key !== 'Enter' && e.key !== ' ')) return;
      e.preventDefault();
      show(itemOf(slip), true);
    });
    // The face glances at a mistake the visitor is about to open.
    for (const near of ['pointerenter', 'focus']) slip.addEventListener(near, () => { if (idle() && !open) watch(words); });
    for (const gone of ['pointerleave', 'blur']) slip.addEventListener(gone, () => { if (!open) watch(null); });
  }

  next.addEventListener('click', (e) => {
    if (paused) return setPaused(false);
    const rest = left();
    if (!rest.length) return again();
    // The next one down the page from what is open or on screen, then round again from the top.
    const from = open ? slips.indexOf(open.mark) + 1 : slips.findIndex((s) => s.getBoundingClientRect().top > 0);
    goTo(slips.slice(Math.max(0, from)).find((s) => !s.dataset.done) ?? rest[0], e.detail === 0);
  });

  // The corner note comes in when the giant face has gone, as there is only one buddy.
  new IntersectionObserver(([entry]) => corner.toggleAttribute('data-here', !entry.isIntersecting), { threshold: 0.25 }).observe(face);

  // ---- Nothing left to fix --------------------------------------------------------------------

  let clear = null;
  /** The card's last act: where the last mistake was, the buddy folds itself into a fan. */
  function allClear(slip) {
    clear = $('#all-clear').content.firstElementChild.cloneNode(true);
    const wrap = slip.closest('h1, h2, h3, p');
    wrap.after(clear);
    place(clear, $(slip.dataset.done === 'fixed' ? '.now' : '.was', slip), true);
    clear.focus({ preventScroll: true });
    const r = clear.getBoundingClientRect();
    const over = r.bottom + 16 - innerHeight;
    if (over > 0) scrollBy({ top: Math.min(over, r.top - 16), behavior: behavior() });
    $('[data-again]', clear).addEventListener('click', again);
    $('[data-close]', clear).addEventListener('click', () => closeAllClear(true));
    corner.setAttribute('data-away', '');
    $('[data-fan]', clear).dispatchEvent(new Event('gf:fan', { bubbles: true }));
  }
  function closeAllClear(back) {
    if (!clear) return;
    clear.remove();
    clear = null;
    corner.removeAttribute('data-away');
    if (back) lastFixed?.focus({ preventScroll: true });
  }
  function again() {
    closeAllClear();
    slips.forEach(restore);
    letGo();
    tell('The mistakes are back. ');
    scrollTo({ top: 0, behavior: behavior() });
    slips[0].focus({ preventScroll: true });
  }

  // ---- Pausing, and the rewrite ---------------------------------------------------------------

  function setPaused(on) {
    if (on === paused) return;
    paused = on;
    hide();
    document.body.toggleAttribute('data-paused', on);
    for (const slip of left()) slip.tabIndex = on ? -1 : 0;
    pauseButton.textContent = on ? 'Wake it up' : 'Pause this page';
    pauseButton.setAttribute('aria-pressed', String(on));
    blanket.dispatchEvent(new CustomEvent('gf:fold', { detail: { to: on ? 1 : 0 } }));
    tell(on ? ' ' : 'Checking again. ');
  }
  pauseButton.addEventListener('click', () => setPaused(!paused));
  // The blanket can be pulled up by hand too.
  blanket.addEventListener('gf:folded', (e) => setPaused(e.detail.at === 1));

  const rewrite = $('[data-rewrite]');
  const crane = $('[data-paper-pose="crane"]');
  const rewriteIt = $('[data-rewrite-it]');
  function setRewritten(on) {
    rewrite.toggleAttribute('data-applied', on);
    rewriteIt.textContent = on ? 'Undo' : 'Rewrite it';
  }
  rewriteIt.addEventListener('click', () => {
    const on = !rewrite.hasAttribute('data-applied');
    setRewritten(on);
    crane.dispatchEvent(new CustomEvent('gf:fold', { detail: on ? { from: 0, to: 1 } : { to: 0 } }));
  });
  crane.addEventListener('gf:folded', (e) => setRewritten(e.detail.at === 1));

  tell();
  setUpOwnWords();

  // ---- The visitor's own sentence ---------------------------------------------------------------

  function setUpOwnWords() {
    const own = $('[data-own]');
    const text = $('.own-text', own);
    const said = $('[data-own-status]', own);
    let timer, checker, revision = 0;
    const marks = () => [...text.querySelectorAll('mark')];
    const live = () => own.hasAttribute('data-live');

    function count() {
      const n = marks().length;
      said.textContent = !text.textContent.trim() ? '' : n ? `${n} ${n === 1 ? 'suggestion' : 'suggestions'}. Click an underline.` : 'Nothing to fix.';
    }

    const ownItem = (mark) => {
      const swap = (words) => (byKey) => {
        const following = marks()[marks().indexOf(mark) + 1] ?? marks().find((m) => m !== mark);
        hide();
        mark.replaceWith(words);
        text.normalize();
        count();
        if (byKey && following) show(ownItem(following), true);
        else text.focus({ preventScroll: true });
      };
      return { mark, words: mark, block: text.parentElement, ...mark.dataset, was: mark.textContent, accept: swap(mark.dataset.fix), dismiss: swap(mark.textContent) };
    };

    /** Redraws the text with its marks, keeping the caret at the same letter. */
    function draw(value, found) {
      const selection = getSelection();
      let caret = null;
      if (text.contains(selection.focusNode)) {
        const range = document.createRange();
        range.selectNodeContents(text);
        range.setEnd(selection.focusNode, selection.focusOffset);
        caret = range.toString().length;
      }
      const parts = [];
      let end = 0;
      for (const item of found) {
        if (item.start < end || item.start === item.end) continue;
        const mark = document.createElement('mark');
        Object.assign(mark.dataset, { kind: item.kind, fix: item.fix, title: item.title, reason: item.reason });
        mark.tabIndex = 0;
        mark.setAttribute('role', 'button');
        mark.setAttribute('aria-expanded', 'false');
        mark.textContent = value.slice(item.start, item.end);
        parts.push(value.slice(end, item.start), mark);
        end = item.end;
      }
      text.replaceChildren(...parts, value.slice(end));
      if (caret !== null) {
        const walker = document.createTreeWalker(text, NodeFilter.SHOW_TEXT);
        let node = walker.nextNode();
        while (node && caret > node.length) { caret -= node.length; node = walker.nextNode(); }
        if (node) selection.collapse(node, caret);
      }
      count();
    }

    // Harper is a big download, so it comes with the first letter and not before.
    function check() {
      clearTimeout(timer);
      const mine = ++revision;
      if (open?.block === text.parentElement) hide();
      const value = text.textContent;
      if (!value.trim()) { text.replaceChildren(); return count(); }
      if (value.length > 800) { said.textContent = 'Try a shorter sample, up to 800 characters.'; return; }
      said.textContent = 'Checking…';
      timer = setTimeout(async () => {
        try {
          const found = await (await (checker ??= import('/home-check.js'))).check(value);
          if (mine === revision && !live()) draw(value, found);
        } catch {
          checker = undefined;
          if (mine === revision) said.textContent = 'The checker didn’t load. Type again to retry.';
        }
      }, 240);
    }

    const openMark = (e, byKey) => {
      const mark = e.target.closest('mark');
      if (!mark || live()) return false;
      e.preventDefault();
      open?.mark === mark ? hide() : show(ownItem(mark), byKey);
      return true;
    };
    text.addEventListener('click', (e) => openMark(e, false));
    text.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !openMark(e, true)) e.preventDefault();
    });
    text.addEventListener('input', (e) => { if (!live() && !e.isComposing) check(); });
    text.addEventListener('compositionend', () => { if (!live()) check(); });
    $('[data-own-sample]', own).addEventListener('click', () => {
      text.textContent = 'Their going to recieve the reciept tommorow.';
      text.focus({ preventScroll: true });
      if (live()) text.dispatchEvent(new InputEvent('input', { bubbles: true }));
      else check();
    });

    // With grammarfree itself on the page, the box is its to check.
    const watcher = new MutationObserver(look);
    function look() {
      if (!document.querySelector('grammarfree-ui')) return;
      watcher.disconnect();
      revision++;
      own.setAttribute('data-live', '');
      if (open?.block === text.parentElement) hide();
      for (const mark of marks()) mark.replaceWith(mark.textContent);
      said.textContent = 'grammarfree is checking this box.';
    }
    watcher.observe(document.documentElement, { childList: true });
    look();
  }
}
