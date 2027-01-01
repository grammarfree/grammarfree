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

  /**
   * Puts the card under the last line of the words, or above their first when there is no room below. On a
   * phone it keeps off the whole strip, which the card would otherwise hide most of.
   */
  function place() {
    const { words, block } = open;
    const rects = [...words.getClientRects()];
    const last = rects.at(-1);
    if (!last) return;
    const narrow = barHeight() > 0;
    const strip = block.getBoundingClientRect();
    const box = card.offsetParent.getBoundingClientRect();
    const edge = parseFloat(getComputedStyle($('main > section > .wrap')).paddingLeft);
    const under = (narrow ? strip.bottom : last.bottom) + 12;
    const over = (narrow ? strip.top : rects[0].top) - card.offsetHeight - 12;
    // Which side it is on is decided once, so that it doesn't change sides while the paper under it shrinks.
    open.below ??= under + card.offsetHeight <= innerHeight - barHeight() || over < 0;
    const from = open.below ? last.left : rects[0].left;
    card.style.left = `${Math.max(edge, Math.min(from, document.documentElement.clientWidth - edge - card.offsetWidth)) - box.left}px`;
    // Never past the foot of the page, which would grow to fit it.
    const foot = document.documentElement.getBoundingClientRect().bottom - card.offsetHeight - 16;
    card.style.top = `${Math.min(open.below ? under : over, Math.max(foot, rects[0].bottom)) - box.top}px`;
  }

  /** The giant face watches the middle of these words, and the page again when there are none. */
  function watch(words) {
    const r = words?.getBoundingClientRect();
    face.dataset.look = r ? `${Math.round(r.left + r.width / 2)} ${Math.round(r.top + r.height / 2)}` : '';
  }

  function show(item, focus, below) {
    hide();
    open = item;
    if (below) open.below = true;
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
    place();
    watch(item.words);
    // A small screen may have no room for the strip and the whole card. The words stay in sight.
    const r = card.getBoundingClientRect();
    const hidden = r.bottom + 12 - (innerHeight - barHeight());
    if (!below && hidden > 0) scrollBy({ top: Math.min(hidden, item.words.getBoundingClientRect().top - 12), behavior: behavior() });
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
  addEventListener('resize', () => { if (open) place(); });
  document.addEventListener('click', (e) => {
    if (open && !card.contains(e.target) && !open.mark.contains(e.target) && !e.target.closest('[data-next]')) hide();
  });
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (open) hide(card.contains(document.activeElement));
      else if (ending?.contains(document.activeElement)) closeEnding();
    } else if (e.key === 'z' && (e.metaKey || e.ctrlKey) && !e.shiftKey && lastFixed && !document.activeElement?.isContentEditable) {
      // Undo takes a fix back here as it does in a text box.
      e.preventDefault();
      const slip = lastFixed;
      settling(slip, () => restore(slip))();
      tell('Undone. ');
      closeEnding(slip);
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

  /** Makes a change to the words on a strip, then lets its paper grow or shrink to fit while what is under it follows. */
  function settling(slip, change) {
    const strip = slip.closest('.strip, h1');
    const { width, height } = strip.getBoundingClientRect();
    change();
    // Everything that reads the page before the next frame sees it as it will end up.
    return () => {
      const now = strip.getBoundingClientRect();
      if (calm.matches || (Math.abs(now.height - height) < 1 && Math.abs(now.width - width) < 1)) return;
      const from = height > now.height ? { minHeight: `${height}px` } : { marginBottom: `${height - now.height}px` };
      const to = height > now.height ? { minHeight: `${now.height}px` } : { marginBottom: '0px' };
      if (width > now.width) { from.minWidth = `${width}px`; to.minWidth = `${now.width}px`; }
      const shrink = strip.animate([from, to], { duration: 520, delay: 120, fill: 'backwards', easing: 'cubic-bezier(.3, .7, .2, 1)' });
      // A card open further down the same sheet stays with its words.
      const follow = () => {
        if (open) place();
        if (shrink.playState === 'running') requestAnimationFrame(follow);
      };
      follow();
      shrink.onfinish = () => open && place();
    };
  }

  function settle(slip, how, byKey) {
    hide();
    const shrink = settling(slip, () => {
      if (how === 'fixed') $('.now', slip).textContent = right(slip);
      slip.dataset.done = how;
    });
    for (const name of ['role', 'aria-expanded', 'aria-description']) slip.removeAttribute(name);
    slip.tabIndex = -1;
    lastFixed = slip;
    tell(how === 'fixed' ? 'Fixed. ' : 'Dismissed. ');
    const after = slips.slice(slips.indexOf(slip)).find((s) => !s.dataset.done) ?? left()[0];
    // From the keyboard the next card opens with focus, as in the extension: Enter, Enter, Enter.
    if (after && byKey) goTo(after, true);
    else slip.focus({ preventScroll: true });
    shrink();
    // The last fix is seen before the page opens up under it.
    if (!after) opening = setTimeout(openEnding, calm.matches ? 0 : 700, slip);
  }

  function restore(slip) {
    if (!slip.dataset.done) return;
    $('.now', slip).textContent = slip.dataset.now;
    delete slip.dataset.done;
    if (lastFixed === slip) lastFixed = null;
    arm(slip);
  }

  function arm(slip) {
    slip.dataset.now ??= $('.now', slip).textContent;
    slip.setAttribute('role', 'button');
    // Undo can put one back while the page is paused, when it can't be opened.
    slip.tabIndex = paused ? -1 : 0;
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

  let ending = null;
  let opening = 0;
  let rolling = 0;
  const away = new IntersectionObserver(([entry]) => corner.toggleAttribute('data-away', entry.isIntersecting && entry.target.isConnected), { threshold: 0.2 });

  /** Rolls the last sheet out to its full height, or back in, while the window travels to `to`. It stops steering if the visitor scrolls. */
  function roll(out, to, done) {
    cancelAnimationFrame(rolling);
    const sheet = ending;
    const closed = parseFloat(getComputedStyle($('.paper-turn', sheet)).height);
    const full = sheet.scrollHeight;
    const from = scrollY;
    const ms = calm.matches ? 0 : out ? 1000 : 600;
    const start = performance.now();
    let steering = to !== undefined;
    const letGo = () => { steering = false; };
    for (const type of ['wheel', 'touchstart', 'keydown']) addEventListener(type, letGo, { passive: true, once: true });
    sheet.setAttribute('data-rolling', '');
    const step = (now) => {
      const t = ms ? Math.min(1, Math.max(0, (now - start) / ms)) : 1;
      const p = t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2;
      sheet.style.height = `${closed + (full - closed) * (out ? p : 1 - p)}px`;
      if (steering) scrollTo({ top: from + (to - from) * p, behavior: 'instant' });
      if (t < 1) { rolling = requestAnimationFrame(step); return; }
      for (const type of ['wheel', 'touchstart', 'keydown']) removeEventListener(type, letGo);
      sheet.style.height = '';
      sheet.removeAttribute('data-rolling');
      done?.();
    };
    step(start);
  }

  /** One more sheet, in a colour kept for this, comes out from under the one with the last fix. The buddy folds itself into a fan on it. */
  function openEnding(slip) {
    ending = $('#all-clear').content.firstElementChild.cloneNode(true);
    slip.closest('.paper-sheet').after(ending);
    $('[data-again]', ending).addEventListener('click', again);
    $('[data-close]', ending).addEventListener('click', () => closeEnding());
    away.observe(ending);
    ending.focus({ preventScroll: true });
    const fan = $('[data-fan]', ending);
    // The note is there as the sheet rolls out, and folds when it can be seen.
    fan.dispatchEvent(new CustomEvent('gf:fan', { bubbles: true, detail: { wait: calm.matches ? 0 : 900 } }));
    roll(true, scrollY + ending.getBoundingClientRect().top);
  }

  /** Rolls it back in and returns to `slip`, the last one fixed. */
  function closeEnding(slip = lastFixed) {
    clearTimeout(opening);
    slip?.focus({ preventScroll: true });
    if (!ending) return;
    const r = slip?.getBoundingClientRect();
    const seen = r && r.top > 40 && r.bottom < innerHeight - 80;
    roll(false, seen || !r ? undefined : Math.max(0, scrollY + r.top - innerHeight * 0.35), dropEnding);
  }
  function dropEnding() {
    away.unobserve(ending);
    ending.remove();
    ending = null;
    corner.removeAttribute('data-away');
  }
  function again() {
    clearTimeout(opening);
    slips.forEach(restore);
    tell('The mistakes are back. ');
    slips[0].focus({ preventScroll: true });
    if (ending) roll(false, 0, dropEnding);
    else scrollTo({ top: 0, behavior: behavior() });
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
    /** Whether an answer for the text as it stood is still on its way. */
    let waiting = false;
    /** What the visitor turned down, which a later check finds again. */
    const dismissed = new Set();
    const nameOf = (title, was) => `${title}\n${was}`;
    const marks = () => [...text.querySelectorAll('mark')];
    const live = () => own.hasAttribute('data-live');

    function count() {
      const n = marks().length;
      said.textContent = !text.textContent.trim() ? '' : n ? `${n} ${n === 1 ? 'suggestion' : 'suggestions'}. Click an underline.` : 'Nothing to fix.';
    }

    const ownItem = (mark) => {
      const swap = (words, kept) => (byKey) => {
        const following = marks()[marks().indexOf(mark) + 1] ?? marks().find((m) => m !== mark);
        hide();
        if (kept) dismissed.add(nameOf(mark.dataset.title, words));
        mark.replaceWith(words);
        text.normalize();
        // An answer on its way is about the old words, and would put them back.
        if (waiting) check();
        else count();
        if (byKey && following) show(ownItem(following), true);
        else text.focus({ preventScroll: true });
      };
      return { mark, words: mark, block: text.parentElement, ...mark.dataset, was: mark.textContent, accept: swap(mark.dataset.fix), dismiss: swap(mark.textContent, true) };
    };

    /** Redraws the text with its marks, keeping the caret at the same letter and an open card with its words. */
    function draw(value, found) {
      const selection = getSelection();
      let caret = null;
      if (text.contains(selection.focusNode)) {
        const range = document.createRange();
        range.selectNodeContents(text);
        range.setEnd(selection.focusNode, selection.focusOffset);
        caret = range.toString().length;
      }
      const about = open?.block === text.parentElement ? open : null;
      const held = about && card.contains(document.activeElement) ? document.activeElement : null;
      let from = -1;
      let again = null;
      if (about) {
        const before = document.createRange();
        before.selectNodeContents(text);
        before.setEndBefore(about.mark);
        from = before.toString().length;
      }
      const parts = [];
      let end = 0;
      for (const item of found) {
        if (item.start < end || item.start === item.end || dismissed.has(nameOf(item.title, value.slice(item.start, item.end)))) continue;
        const mark = document.createElement('mark');
        Object.assign(mark.dataset, { kind: item.kind, fix: item.fix, title: item.title, reason: item.reason });
        mark.tabIndex = 0;
        mark.setAttribute('role', 'button');
        mark.setAttribute('aria-expanded', 'false');
        mark.textContent = value.slice(item.start, item.end);
        if (item.start === from && mark.textContent === about.was) again = mark;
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
      // The card's mark was redrawn with the rest. The card moves to the new one, or closes if there is none.
      if (again) {
        show(ownItem(again));
        held?.focus({ preventScroll: true });
        place();
      } else if (about) {
        hide();
        if (held) text.focus({ preventScroll: true });
      }
    }

    // Harper is a big download, so it comes with the first letter and not before.
    function check() {
      clearTimeout(timer);
      waiting = false;
      const mine = ++revision;
      if (open?.block === text.parentElement) hide();
      const value = text.textContent;
      if (!value.trim()) { dismissed.clear(); text.replaceChildren(); return count(); }
      if (value.length > 800) { said.textContent = 'Try a shorter sample, up to 800 characters.'; return; }
      said.textContent = 'Checking…';
      waiting = true;
      timer = setTimeout(async () => {
        try {
          const found = await (await (checker ??= import('/home-check.js'))).check(value);
          if (mine !== revision || live()) return;
          waiting = false;
          draw(value, found);
        } catch {
          checker = undefined;
          if (mine !== revision) return;
          waiting = false;
          said.textContent = 'The checker didn’t load. Type again to retry.';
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
      dismissed.clear();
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
      new IntersectionObserver(([entry]) => own.toggleAttribute('data-seen', entry.isIntersecting)).observe(text);
      if (open?.block === text.parentElement) hide();
      for (const mark of marks()) mark.replaceWith(mark.textContent);
      // What it does with the words depends on its settings, so the page's own promise comes down.
      $('#own-hint').textContent = 'Type a sentence. grammarfree checks it, with the AI you connected, if any.';
      said.textContent = 'grammarfree is checking this box.';
    }
    watcher.observe(document.documentElement, { childList: true });
    look();
  }
}
