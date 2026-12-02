// grammarfree website. Everything here is optional: every page works without it.

// The Chrome Web Store listing. Paste its URL here once the listing is live;
// every install link on the site then goes there instead of the setup guide.
const WEB_STORE_URL = '';

if (WEB_STORE_URL) {
  for (const link of document.querySelectorAll('a[data-install]')) link.href = WEB_STORE_URL;
  for (const el of document.querySelectorAll('[data-store="pending"]')) el.hidden = true;
  for (const el of document.querySelectorAll('[data-store="live"]')) el.hidden = false;
}

// "Reset text" puts a surface's fields back to the text the page shipped with.
// It doesn't fire input events: grammarfree notices the change itself.
const initialHtml = new Map();
for (const el of document.querySelectorAll('.surface [contenteditable]')) initialHtml.set(el, el.innerHTML);

for (const button of document.querySelectorAll('[data-reset]')) {
  button.hidden = false;
  button.addEventListener('click', () => {
    const surface = button.closest('.surface');
    if (!surface) return;
    for (const field of surface.querySelectorAll('input, textarea')) field.value = field.defaultValue;
    for (const field of surface.querySelectorAll('[contenteditable]')) field.innerHTML = initialHtml.get(field) ?? field.innerHTML;
    for (const count of surface.querySelectorAll('[data-count-for]')) updateCount(count);
  });
}

// The sample page does nothing without the extension, and says so. grammarfree adds its
// <grammarfree-ui> element the first time a text box is used, so the notice goes once that is
// there. When a box has been clicked and nothing came of it, the notice says so, and a short
// line at the foot of the window repeats it, since the notice has usually scrolled away.
const tryNotice = document.querySelector('[data-try-notice]');
if (tryNotice) setUpTryNotice(tryNotice);

function setUpTryNotice(notice) {
  const running = () => Boolean(document.querySelector('grammarfree-ui'));
  const title = notice.querySelector('[data-missing-title]');
  const observer = new MutationObserver(checkRunning);
  const toast = document.querySelector('[data-try-toast]');
  function checkRunning() {
    if (!running()) return;
    notice.hidden = true;
    toast?.replaceChildren();
    observer.disconnect();
  }
  observer.observe(document.documentElement, { childList: true });
  checkRunning();

  // Only the boxes grammarfree would check count: it skips email fields and anything marked off.
  const CHECKED = 'textarea, input[type="text"], [contenteditable="true"]';
  document.addEventListener('focusin', (event) => {
    const field = event.target instanceof Element ? event.target.closest(CHECKED) : null;
    if (!field || !field.closest('.surface') || field.closest('[data-grammarfree="off"]')) return;
    setTimeout(() => {
      if (running() || notice.hasAttribute('data-missing')) return;
      notice.setAttribute('data-missing', '');
      if (title) title.textContent = title.dataset.missingTitle;
      if (toast) showToast(toast);
    }, 1500);
  });
}

function showToast(toast) {
  const text = document.createElement('span');
  text.textContent = toast.dataset.text;
  const why = document.createElement('a');
  why.href = '#needs-extension';
  why.textContent = toast.dataset.why;
  const hide = document.createElement('button');
  hide.type = 'button';
  hide.textContent = toast.dataset.hide;
  hide.addEventListener('click', () => toast.replaceChildren());
  toast.replaceChildren(text, why, hide);
}

// Live character count for the social post.
function updateCount(output) {
  const field = document.getElementById(output.dataset.countFor);
  if (!field) return;
  const limit = Number(output.dataset.limit);
  const length = [...field.value].length;
  output.textContent = `${length} of ${limit} characters`;
  output.toggleAttribute('data-over', length > limit);
}
for (const output of document.querySelectorAll('[data-count-for]')) {
  const field = document.getElementById(output.dataset.countFor);
  field?.addEventListener('input', () => updateCount(output));
  updateCount(output);
}

// The home page's example: a picture of grammarfree's underlines, card and buddy over a real,
// editable note. Change a marked word and its underline goes, and the counts and the buddy's
// face follow; change it back and the underline returns. Once grammarfree itself is running
// on the page, the picture steps aside so its real underlines aren't drawn twice.
const demo = document.querySelector('[data-demo]');
if (demo) setUpDemo(demo);

function setUpDemo(demo) {
  // Most pressing first: the buddy's count takes the colour of the first kind left.
  const KINDS = ['correctness', 'clarity', 'engagement', 'delivery'];
  const text = demo.querySelector('.demo-text');
  if (!text) return;
  const marks = [...text.querySelectorAll('mark.mk')].map((el) => ({ el, kind: el.dataset.kind, original: el.textContent }));
  const anchor = marks.find((m) => m.el.classList.contains('demo-anchor'));
  const card = demo.querySelector('[data-demo-card]');
  const tag = demo.querySelector('[data-demo-tag]');
  const pill = document.querySelector('[data-demo-pill]');

  function update() {
    const counts = Object.fromEntries(KINDS.map((kind) => [kind, 0]));
    for (const mark of marks) {
      const done = !mark.el.isConnected || mark.el.textContent !== mark.original;
      mark.el.toggleAttribute('data-done', done);
      if (!done && mark.kind in counts) counts[mark.kind] += 1;
    }
    const total = KINDS.reduce((sum, kind) => sum + counts[kind], 0);
    const top = KINDS.find((kind) => counts[kind] > 0);

    if (anchor && card) {
      const open = !anchor.el.hasAttribute('data-done');
      card.hidden = !open;
      anchor.el.toggleAttribute('data-active', open);
    }
    if (tag) {
      tag.hidden = total === 0;
      tag.textContent = String(total);
      if (top) tag.dataset.kind = top;
    }
    if (pill) {
      const parts = [];
      for (const item of pill.querySelectorAll('[data-pill]')) {
        const n = counts[item.dataset.pill] ?? 0;
        item.hidden = n === 0;
        const number = item.querySelector('[data-n]');
        if (number) number.textContent = String(n);
        if (n) parts.push(`${n} ${item.dataset.pill}`);
      }
      const clear = pill.querySelector('[data-pill-clear]');
      if (clear) clear.hidden = total > 0;
      pill.setAttribute('aria-label', parts.length ? listOf(parts) : 'Nothing to fix');
    }
    const mood = counts.correctness ? 'surprised' : total ? 'curious' : 'clear';
    for (const buddy of document.querySelectorAll('[data-demo-buddy]')) buddy.dataset.mood = mood;
  }

  text.addEventListener('input', update);
  update();

  // grammarfree draws its own interface in a <grammarfree-ui> element on the page.
  const observer = new MutationObserver(checkLive);
  function checkLive() {
    if (!document.querySelector('grammarfree-ui')) return;
    demo.setAttribute('data-live', '');
    observer.disconnect();
  }
  observer.observe(document.documentElement, { childList: true });
  checkLive();
}

function listOf(parts) {
  return parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}

// Progressive enhancement: navigation stays visible if JavaScript is unavailable.
const menuButton = document.querySelector('.menu-toggle');
const mainNav = document.getElementById('main-nav');
if (menuButton && mainNav) {
  const mobile = matchMedia('(max-width: 40rem)');
  function setMenu(open) {
    menuButton.setAttribute('aria-expanded', String(open));
    mainNav.toggleAttribute('data-collapsed', mobile.matches && !open);
  }
  function syncMenu() {
    menuButton.hidden = !mobile.matches;
    setMenu(false);
  }
  menuButton.addEventListener('click', () => setMenu(menuButton.getAttribute('aria-expanded') !== 'true'));
  mainNav.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && mobile.matches) { setMenu(false); menuButton.focus(); }
  });
  mobile.addEventListener('change', syncMenu);
  syncMenu();
}

// The docs menu is a sidebar on wide screens. On narrow ones it folds under a button,
// and stays open when JavaScript is unavailable.
const docsButton = document.querySelector('.docs-toggle');
const docsLinks = document.getElementById('docs-links');
if (docsButton && docsLinks) {
  const narrow = matchMedia('(max-width: 56rem)');
  function setDocsMenu(open) {
    docsButton.setAttribute('aria-expanded', String(open));
    docsLinks.toggleAttribute('data-collapsed', narrow.matches && !open);
  }
  function syncDocsMenu() {
    docsButton.hidden = !narrow.matches;
    setDocsMenu(false);
  }
  docsButton.addEventListener('click', () => setDocsMenu(docsButton.getAttribute('aria-expanded') !== 'true'));
  narrow.addEventListener('change', syncDocsMenu);
  syncDocsMenu();
}
