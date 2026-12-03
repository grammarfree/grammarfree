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
    for (const chip of surface.querySelectorAll('[data-hashtag]')) chip.setAttribute('aria-pressed', 'false');
    for (const count of surface.querySelectorAll('[data-count-for]')) updateCount(count);
    refreshTryPreviews?.();
  });
}

// Live character count for the social post + hashtag chips + "Shorten to fit".
function updateCount(output) {
  const field = document.getElementById(output.dataset.countFor);
  if (!field) return;
  const limit = Number(output.dataset.limit);
  const length = [...field.value].length;
  output.textContent = `${length} of ${limit} characters`;
  output.toggleAttribute('data-over', length > limit);
  const postField = field.id === 'post-text' ? field : null;
  if (postField) {
    for (const chip of document.querySelectorAll('[data-hashtag]')) {
      const tag = chip.dataset.hashtag;
      chip.setAttribute('aria-pressed', String(Boolean(tag && postField.value.includes(tag))));
    }
  }
}
for (const output of document.querySelectorAll('[data-count-for]')) {
  const field = document.getElementById(output.dataset.countFor);
  field?.addEventListener('input', () => updateCount(output));
  updateCount(output);
}

const postField = document.getElementById('post-text');
const postCount = document.querySelector('[data-count-for="post-text"]');
if (postField) {
  for (const chip of document.querySelectorAll('[data-hashtag]')) {
    chip.addEventListener('click', () => {
      const tag = chip.dataset.hashtag;
      if (!tag) return;
      const has = postField.value.includes(tag);
      if (has) {
        postField.value = postField.value.replace(new RegExp(`\\s*${tag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'g'), '').trimEnd();
      } else {
        postField.value = `${postField.value.trimEnd()} ${tag}`;
      }
      postField.dispatchEvent(new Event('input', { bubbles: true }));
      if (postCount) updateCount(postCount);
    });
  }
}

const shortenBtn = document.querySelector('[data-shorten-post]');
if (shortenBtn && postField) {
  shortenBtn.hidden = false;
  shortenBtn.addEventListener('click', () => {
    const before = postField.value;
    const tags = [...document.querySelectorAll('[data-hashtag][aria-pressed="true"]')].map((b) => b.dataset.hashtag).filter(Boolean);
    const trimmed =
      'Big news: the Riverside community garden is finally open! A few plots are still left — stop by Saturday morning for free coffee and grow your own tomatoes.';
    postField.value = tags.length ? `${trimmed} ${tags.join(' ')}` : trimmed;
    postField.dispatchEvent(new Event('input', { bubbles: true }));
    if (postCount) updateCount(postCount);
    showUndoToast('Shortened post to fit 300 characters', () => {
      postField.value = before;
      postField.dispatchEvent(new Event('input', { bubbles: true }));
      if (postCount) updateCount(postCount);
    });
    refreshTryPreviews?.();
  });
}

// Built-in interactive preview mode for /try (works WITH OR WITHOUT the extension!).
// Automatically hides itself the instant the real extension mounts <grammarfree-ui>.
const TRY_SAMPLES = {
  'mail-body': [
    { kind: 'clarity', original: 'in order to', fix: 'to', title: 'Clarity', reason: '“to” is shorter and clearer.' },
    { kind: 'correctness', original: 'send on monday', fix: 'sent on Monday', title: 'Grammar', reason: 'Use past tense “sent” and capitalise “Monday”.' },
    { kind: 'correctness', original: 'alot higher then', fix: 'a lot higher than', title: 'Spelling', reason: '“a lot” is two words; compare with “than”.' },
    { kind: 'delivery', original: 'sorry for bothering you with this.', fix: 'Thanks for taking a look.', title: 'Delivery', reason: 'Keep it polite without apologising.' },
  ],
  'post-text': [
    { kind: 'correctness', original: 'finaly', fix: 'finally', title: 'Spelling', reason: 'Typo for “finally”.' },
    { kind: 'correctness', original: 'Their are', fix: 'There are', title: 'Grammar', reason: 'Use “There” instead of “Their”.' },
    { kind: 'correctness', original: "your interested in growing you're own", fix: "you're interested in growing your own", title: 'Grammar', reason: 'Swap “your” and “you’re”.' },
    { kind: 'correctness', original: 'saturday', fix: 'Saturday', title: 'Capitalisation', reason: 'Capitalise days of the week.' },
    { kind: 'correctness', original: 'Its free', fix: "It's free", title: 'Punctuation', reason: 'Use the contraction “It’s”.' },
    { kind: 'engagement', original: 'really really nice', fix: 'welcoming', title: 'Engagement', reason: 'Replace repeated filler with one concrete word.' },
  ],
  'doc-editor': [
    { kind: 'correctness', original: "you're first week", fix: 'your first week', title: 'Grammar', reason: 'Use possessive “your”.' },
    { kind: 'correctness', original: 'alot', fix: 'a lot', title: 'Spelling', reason: '“a lot” is two words.' },
    { kind: 'clarity', original: 'are utilized the most by customers', fix: 'customers use most', title: 'Clarity', reason: 'Active voice is shorter and easier to scan.' },
    { kind: 'correctness', original: 'they handles', fix: 'they handle', title: 'Grammar', reason: 'Match the verb to “they”.' },
    { kind: 'correctness', original: 'march', fix: 'March', title: 'Capitalisation', reason: 'Capitalise month names.' },
  ],
  'support-help': [
    { kind: 'correctness', original: 'allready', fix: 'already', title: 'Spelling', reason: 'Typo for “already”.' },
    { kind: 'correctness', original: 'payed', fix: 'paid', title: 'Spelling', reason: 'Past tense of “pay” is “paid”.' },
  ],
};

let refreshTryPreviews = null;
const tryNotice = document.querySelector('[data-try-notice]');
const tryToast = document.querySelector('[data-try-toast]');
const tryPopover = document.querySelector('[data-try-popover]');

let toastTimer;
function showUndoToast(message, onUndo) {
  if (!tryToast) return;
  clearTimeout(toastTimer);
  const text = document.createElement('span');
  text.textContent = message;
  const els = [text];
  if (onUndo) {
    const undo = document.createElement('button');
    undo.type = 'button';
    undo.textContent = 'Undo';
    undo.addEventListener('click', () => {
      onUndo();
      tryToast.replaceChildren();
    });
    els.push(undo);
  }
  tryToast.replaceChildren(...els);
  toastTimer = setTimeout(() => tryToast.replaceChildren(), 4500);
}

if (tryNotice) setUpTryInteractive(tryNotice);

function setUpTryInteractive(notice) {
  const running = () => Boolean(document.querySelector('grammarfree-ui'));
  const triggers = [...document.querySelectorAll('[data-preview-trigger]')];
  const dismissed = new Set();
  let openFieldId = null;

  const readVal = (el) => (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement ? el.value : el.innerHTML);
  const writeVal = (el, v) => {
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
      el.value = v;
      el.dispatchEvent(new Event('input', { bubbles: true }));
    } else {
      el.innerHTML = v;
    }
    const count = document.querySelector(`[data-count-for="${el.id}"]`);
    if (count) updateCount(count);
  };
  // Like the extension: a text field gets the fix typed in, so ⌘Z / Ctrl+Z takes it back.
  const applyFix = (el, original, fix) => {
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
      const at = el.value.indexOf(original);
      if (at < 0) return;
      el.focus({ preventScroll: true });
      el.setSelectionRange(at, at + original.length);
      if (!document.execCommand('insertText', false, fix)) writeVal(el, el.value.replace(original, fix));
      const count = document.querySelector(`[data-count-for="${el.id}"]`);
      if (count) updateCount(count);
    } else {
      writeVal(el, readVal(el).replace(original, fix));
    }
  };

  function closePopover() {
    openFieldId = null;
    if (tryPopover) tryPopover.hidden = true;
  }

  function activeFor(fieldId) {
    const field = document.getElementById(fieldId);
    const list = TRY_SAMPLES[fieldId] ?? [];
    if (!field) return [];
    const content = readVal(field);
    return list.filter((it) => content.includes(it.original) && !dismissed.has(`${fieldId}:${it.original}`));
  }

  function openPopover(anchor, fieldId) {
    if (!tryPopover) return;
    const field = document.getElementById(fieldId);
    if (!field) return;
    openFieldId = fieldId;
    const items = activeFor(fieldId);
    tryPopover.replaceChildren();

    if (!items.length) {
      const empty = document.createElement('p');
      empty.className = 'try-pop-empty';
      empty.textContent = 'All clear here — nicely done!';
      tryPopover.append(empty);
    } else {
      for (const item of items) {
        const key = `${fieldId}:${item.original}`;
        const row = document.createElement('div');
        row.className = 'try-pop-item';
        row.dataset.kind = item.kind;

        const head = document.createElement('div');
        head.className = 'card-top';
        const mark = document.createElement('span');
        mark.className = 'gf-mark';
        mark.dataset.kind = item.kind;
        const title = document.createElement('span');
        title.className = 'card-kind';
        title.textContent = item.title;
        head.append(mark, title);

        const proof = document.createElement('p');
        proof.className = 'gf-proof';
        proof.dataset.kind = item.kind;
        const del = document.createElement('del');
        del.textContent = item.original;
        const ins = document.createElement('ins');
        ins.textContent = item.fix;
        proof.append(del, ' ', ins);

        const reason = document.createElement('p');
        reason.className = 'card-reason';
        reason.textContent = item.reason;

        const actions = document.createElement('div');
        actions.className = 'card-actions';
        const acceptBtn = document.createElement('button');
        acceptBtn.type = 'button';
        acceptBtn.className = 'btn btn-primary btn-sm';
        acceptBtn.textContent = 'Accept';
        acceptBtn.addEventListener('click', () => {
          if (readVal(field).includes(item.original)) applyFix(field, item.original, item.fix);
          renderTriggers();
          if (activeFor(fieldId).length) openPopover(anchor, fieldId);
          else closePopover();
        });

        const dismissBtn = document.createElement('button');
        dismissBtn.type = 'button';
        dismissBtn.className = 'btn btn-quiet btn-sm';
        dismissBtn.textContent = 'Dismiss';
        dismissBtn.addEventListener('click', () => {
          dismissed.add(key);
          renderTriggers();
          if (activeFor(fieldId).length) openPopover(anchor, fieldId);
          else closePopover();
        });

        actions.append(acceptBtn, dismissBtn);
        row.append(head, proof, reason, actions);
        tryPopover.append(row);
      }
    }

    tryPopover.hidden = false;
    const r = anchor.getBoundingClientRect();
    const w = tryPopover.offsetWidth || 340;
    const h = tryPopover.offsetHeight || 220;
    const left = Math.max(12, Math.min(r.right - w, window.innerWidth - w - 12));
    const top = r.bottom + 8 + h <= window.innerHeight - 12 ? r.bottom + 8 : Math.max(12, r.top - h - 8);
    tryPopover.style.left = `${left}px`;
    tryPopover.style.top = `${top}px`;
  }

  function renderTriggers() {
    const extLive = running();
    notice.hidden = extLive;
    for (const btn of triggers) {
      if (extLive) {
        btn.hidden = true;
        continue;
      }
      const fieldId = btn.dataset.previewTrigger;
      const items = activeFor(fieldId);
      btn.replaceChildren();
      const dot = document.createElement('span');
      dot.className = 'preview-pill-dot';
      const label = document.createElement('span');
      label.textContent = items.length ? `${items.length} ${items.length === 1 ? 'tip' : 'tips'}` : 'All clear';
      btn.append(dot, label);
      btn.toggleAttribute('data-clear', items.length === 0);
      btn.hidden = false;
    }
  }

  for (const btn of triggers) {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const fieldId = btn.dataset.previewTrigger;
      if (openFieldId === fieldId && tryPopover && !tryPopover.hidden) return closePopover();
      openPopover(btn, fieldId);
    });
  }

  refreshTryPreviews = () => {
    dismissed.clear();
    closePopover();
    renderTriggers();
  };

  for (const id of Object.keys(TRY_SAMPLES)) {
    const field = document.getElementById(id);
    field?.addEventListener('input', () => {
      closePopover();
      renderTriggers();
    });
  }

  document.addEventListener('click', (e) => {
    if (tryPopover && !tryPopover.hidden && !tryPopover.contains(e.target)) closePopover();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closePopover();
  });

  const observer = new MutationObserver(() => {
    if (running()) {
      closePopover();
      renderTriggers();
      observer.disconnect();
    }
  });
  observer.observe(document.documentElement, { childList: true });
  renderTriggers();
}

// Home page: clickable "Four kinds" sample words.
for (const btn of document.querySelectorAll('[data-sample-fix]')) {
  const originalHtml = btn.innerHTML;
  const fix = btn.dataset.sampleFix;
  btn.addEventListener('click', () => {
    const fixed = btn.hasAttribute('data-fixed');
    if (fixed) {
      btn.removeAttribute('data-fixed');
      btn.innerHTML = originalHtml;
    } else {
      btn.setAttribute('data-fixed', '');
      btn.textContent = fix;
    }
  });
}

// The home page's interactive hero demo: click any underlined phrase to inspect & accept/dismiss,
// or edit the text directly. Steps aside automatically if grammarfree itself is running.
const demo = document.querySelector('[data-demo]');
if (demo) setUpDemo(demo);

function setUpDemo(demo) {
  const KINDS = ['correctness', 'clarity', 'engagement', 'delivery'];
  const sheet = demo.querySelector('.demo-sheet');
  const text = demo.querySelector('.demo-text');
  if (!text) return;
  const initialDemoHtml = text.innerHTML;
  const card = demo.querySelector('[data-demo-card]');
  const cardKind = card?.querySelector('[data-card-kind]');
  const cardProof = card?.querySelector('[data-card-proof]');
  const cardReason = card?.querySelector('[data-card-reason]');
  const acceptBtn = card?.querySelector('[data-demo-accept]');
  const altBtn = card?.querySelector('[data-demo-alt]');
  const dismissBtn = card?.querySelector('[data-demo-dismiss]');
  const resetBtn = demo.querySelector('[data-demo-reset]');
  const tag = demo.querySelector('[data-demo-tag]');
  const fieldBuddy = demo.querySelector('.field-buddy');
  const pill = document.querySelector('[data-demo-pill]');

  let marks = [];
  let selected = null;

  function scanMarks() {
    marks = [...text.querySelectorAll('mark.mk')].map((el) => ({
      el,
      kind: el.dataset.kind ?? 'correctness',
      original: el.textContent ?? '',
      fix: el.dataset.fix ?? '',
      alt: el.dataset.alt ?? '',
      title: el.dataset.title ?? 'Suggestion',
      reason: el.dataset.reason ?? '',
      dismissed: false,
    }));
    selected = null;
    for (const m of marks) {
      m.el.addEventListener('click', (e) => {
        if (demo.hasAttribute('data-live') || m.el.hasAttribute('data-done')) return;
        e.preventDefault();
        e.stopPropagation();
        selected = selected === m ? null : m;
        update();
      });
    }
  }

  function positionCard(m) {
    if (!card || !sheet || !m || !m.el.isConnected) return;
    const sr = sheet.getBoundingClientRect();
    const mr = m.el.getBoundingClientRect();
    const cardW = card.offsetWidth || Math.min(336, sr.width - 24);
    const left = Math.max(12, Math.min(mr.left - sr.left - 12, sr.width - cardW - 12));
    const top = mr.bottom - sr.top + 8;
    card.style.left = `${left}px`;
    card.style.top = `${top}px`;
  }

  function renderCard(m) {
    if (!card) return;
    if (!m || demo.hasAttribute('data-live')) {
      card.hidden = true;
      return;
    }
    card.dataset.kind = m.kind;
    if (cardKind) cardKind.textContent = m.title;
    if (cardReason) cardReason.textContent = m.reason;
    if (cardProof) {
      cardProof.replaceChildren();
      const del = document.createElement('del');
      del.textContent = m.original;
      const ins = document.createElement('ins');
      ins.textContent = m.fix;
      cardProof.append(del, ' ', ins);
    }
    if (altBtn) {
      altBtn.hidden = !m.alt;
      altBtn.textContent = m.alt;
    }
    card.hidden = false;
    positionCard(m);
  }

  function update() {
    const counts = Object.fromEntries(KINDS.map((kind) => [kind, 0]));
    for (const mark of marks) {
      const done = mark.dismissed || !mark.el.isConnected || mark.el.textContent !== mark.original;
      mark.el.toggleAttribute('data-done', done);
      if (!done && mark.kind in counts) counts[mark.kind] += 1;
    }
    if (selected && selected.el.hasAttribute('data-done')) selected = null;
    for (const m of marks) m.el.toggleAttribute('data-active', m === selected && !m.el.hasAttribute('data-done'));

    const total = KINDS.reduce((sum, kind) => sum + counts[kind], 0);
    const top = KINDS.find((kind) => counts[kind] > 0);

    renderCard(selected);
    if (resetBtn) resetBtn.hidden = total === marks.length;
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

  acceptBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!selected || !selected.fix) return;
    selected.el.textContent = selected.fix;
    selected = null;
    update();
  });
  altBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!selected || !selected.alt) return;
    selected.el.textContent = selected.alt;
    selected = null;
    update();
  });
  dismissBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!selected) return;
    selected.dismissed = true;
    selected = null;
    update();
  });
  resetBtn?.addEventListener('click', () => {
    text.innerHTML = initialDemoHtml;
    scanMarks();
    update();
  });
  fieldBuddy?.addEventListener('click', (e) => {
    if (demo.hasAttribute('data-live')) return;
    e.stopPropagation();
    if (selected) {
      selected = null;
    } else {
      selected = marks.find((m) => !m.el.hasAttribute('data-done')) ?? null;
    }
    update();
  });

  document.addEventListener('click', (e) => {
    if (!selected || !card || card.hidden) return;
    if (card.contains(e.target) || selected.el.contains(e.target)) return;
    selected = null;
    update();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && selected) {
      selected = null;
      update();
    }
  });
  window.addEventListener('resize', () => {
    if (selected) positionCard(selected);
  });

  text.addEventListener('input', () => {
    selected = null;
    update();
  });
  scanMarks();
  update();

  const observer = new MutationObserver(checkLive);
  function checkLive() {
    if (!document.querySelector('grammarfree-ui')) return;
    demo.setAttribute('data-live', '');
    selected = null;
    renderCard(null);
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

// /start: branded AI provider tab switcher with deep-link hash support (#chatgpt, #gemini, #ollama, etc.).
for (const switcher of document.querySelectorAll('[data-provider-tabs]')) {
  const tabs = [...switcher.querySelectorAll('[role="tab"]')];
  const panels = [...switcher.querySelectorAll('[role="tabpanel"]')];
  function selectTab(id, focus = false) {
    const target = tabs.find((t) => t.dataset.tab === id) ?? tabs[0];
    if (!target) return;
    for (const t of tabs) t.setAttribute('aria-selected', String(t === target));
    for (const p of panels) p.hidden = p.id !== target.dataset.tab;
    if (focus) target.focus();
  }
  for (const tab of tabs) {
    tab.addEventListener('click', () => selectTab(tab.dataset.tab));
    tab.addEventListener('keydown', (e) => {
      const i = tabs.indexOf(tab);
      if (e.key === 'ArrowRight') { e.preventDefault(); selectTab(tabs[(i + 1) % tabs.length].dataset.tab, true); }
      if (e.key === 'ArrowLeft') { e.preventDefault(); selectTab(tabs[(i - 1 + tabs.length) % tabs.length].dataset.tab, true); }
    });
  }
  function syncHash() {
    const id = location.hash.slice(1);
    if (id && panels.some((p) => p.id === id)) {
      selectTab(id);
      switcher.scrollIntoView({ block: 'nearest' });
    }
  }
  addEventListener('hashchange', syncHash);
  syncHash();
}

// /changelog: live progressive sync with GitHub Releases (10-min sessionStorage cache, graceful fallback to build-time log).
const releaseList = document.querySelector('[data-gh-releases]');
if (releaseList) syncGithubReleases(releaseList);

async function syncGithubReleases(container) {
  const CACHE_KEY = 'gf-gh-releases-v2';
  const TTL_MS = 10 * 60 * 1000;
  const syncNote = document.querySelector('[data-gh-sync]');
  let releases = null;
  try {
    const cached = JSON.parse(sessionStorage.getItem(CACHE_KEY) || 'null');
    if (cached && Date.now() - cached.at < TTL_MS && Array.isArray(cached.data)) releases = cached.data;
  } catch {}
  if (!releases) {
    try {
      const res = await fetch('https://api.github.com/repos/grammarfree/grammarfree/releases?per_page=20', {
        headers: { Accept: 'application/vnd.github+json' },
      });
      if (!res.ok) return;
      const data = await res.json();
      if (!Array.isArray(data)) return;
      // Numbered releases only: the rolling `beta` release is a download alias for the newest beta.
      releases = data
        .filter((r) => !r.draft && /^v\d+\.\d+\.\d+(-beta\.\d+)?$/.test(r.tag_name || ''))
        .sort((a, b) => new Date(b.published_at || 0).getTime() - new Date(a.published_at || 0).getTime());
      try { sessionStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), data: releases })); } catch {}
    } catch {
      return;
    }
  }
  if (!releases?.length) return;

  function appendInline(parent, text) {
    const re = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\(https?:\/\/[^)\s]+\))/g;
    let last = 0;
    for (const m of text.matchAll(re)) {
      if (m.index > last) parent.append(text.slice(last, m.index));
      const tok = m[0];
      if (tok.startsWith('**')) {
        const b = document.createElement('strong');
        appendInline(b, tok.slice(2, -2));
        parent.append(b);
      } else if (tok.startsWith('`')) {
        const c = document.createElement('code');
        c.textContent = tok.slice(1, -1);
        parent.append(c);
      } else {
        const lm = tok.match(/^\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)$/);
        if (lm) {
          const a = document.createElement('a');
          a.href = lm[2];
          a.textContent = lm[1];
          parent.append(a);
        }
      }
      last = m.index + tok.length;
    }
    if (last < text.length) parent.append(text.slice(last));
  }

  function renderBody(md) {
    const wrap = document.createElement('div');
    wrap.className = 'release-body';
    // Strip repetitive install/update boilerplate and build-SHA footers so the web changelog stays crisp & human-readable.
    const trimmed = String(md || '')
      .replace(/###\s+Install[^\n]*[\s\S]*?(?=\n#{1,3}\s+|$)/gi, '')
      .replace(/###\s+Staying up to date[^\n]*[\s\S]*?(?=\n#{1,3}\s+|$)/gi, '')
      .replace(/^Build\s+`[a-f0-9]+`.*$/gim, '')
      .replace(/^Full visual guide:.*$/gim, '')
      .replace(/^See\s+\[?CHANGELOG\.md.*$/gim, '')
      .trim();
    let ul = null;
    for (const line of trimmed.split('\n')) {
      const t = line.trim();
      if (!t) { ul = null; continue; }
      if (/^#{2,3} /.test(t)) {
        ul = null;
        const h3 = document.createElement('h3');
        h3.textContent = t.replace(/^#+ /, '').trim();
        wrap.append(h3);
      } else if (t.startsWith('- ') || t.startsWith('* ')) {
        if (!ul) { ul = document.createElement('ul'); wrap.append(ul); }
        const li = document.createElement('li');
        appendInline(li, t.slice(2).trim());
        ul.append(li);
      } else {
        ul = null;
        const p = document.createElement('p');
        p.className = 'release-summary';
        appendInline(p, t);
        wrap.append(p);
      }
    }
    return wrap;
  }

  const frag = document.createDocumentFragment();
  for (const r of releases) {
    const card = document.createElement('article');
    card.className = 'release-card';
    card.id = `release-${r.tag_name}`;

    const head = document.createElement('header');
    head.className = 'release-head';
    const idBox = document.createElement('div');
    idBox.className = 'release-id';

    const badge = document.createElement('span');
    badge.className = 'release-badge';
    badge.dataset.kind = r.prerelease ? 'beta' : 'stable';
    badge.textContent = r.prerelease ? 'Pre-release' : 'Release';

    const h2 = document.createElement('h2');
    h2.textContent = r.name || r.tag_name;

    idBox.append(badge, h2);
    if (r.published_at) {
      const time = document.createElement('time');
      time.dateTime = r.published_at;
      time.textContent = new Date(r.published_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
      idBox.append(time);
    }

    const links = document.createElement('div');
    links.className = 'release-links';
    const zip = (r.assets || []).find((a) => /-chrome\.zip$/i.test(a.name));
    if (zip?.browser_download_url) {
      const dl = document.createElement('a');
      dl.className = 'btn btn-quiet btn-sm';
      dl.href = zip.browser_download_url;
      const mb = zip.size ? ` (${(zip.size / 1e6).toFixed(1)} MB)` : '';
      dl.textContent = `Download zip${mb}`;
      links.append(dl);
    }
    const gh = document.createElement('a');
    gh.className = 'btn btn-ghost btn-sm';
    gh.href = r.html_url;
    gh.textContent = 'GitHub';
    links.append(gh);

    head.append(idBox, links);
    card.append(head, renderBody(r.body));
    frag.append(card);
  }
  // The build-time [Unreleased] card from CHANGELOG.md stays on top of the live list.
  const unreleased = container.querySelector('#release-unreleased');
  container.replaceChildren(...(unreleased ? [unreleased] : []), frag);
  if (syncNote) syncNote.textContent = `Live from GitHub · ${releases.length} ${releases.length === 1 ? 'release' : 'releases'}`;
}

// Clips: small looping pictures of grammarfree at work. Each has a pause button, stops while
// off screen, and holds one still frame for people who ask for less motion.
const motionQuery = matchMedia('(prefers-reduced-motion: reduce)');
const CLIP_ICONS = {
  pause: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="14" y="3" width="5" height="18" rx="1"/><rect x="5" y="3" width="5" height="18" rx="1"/></svg>',
  play: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 5a2 2 0 0 1 3.008-1.728l11.997 6.998a2 2 0 0 1 .003 3.458l-12 7A2 2 0 0 1 5 19z"/></svg>',
};
const clipSight = 'IntersectionObserver' in window
  ? new IntersectionObserver((entries) => {
      for (const entry of entries) {
        entry.target.toggleAttribute('data-offscreen', !entry.isIntersecting);
        entry.target.dispatchEvent(new Event('clipstate'));
      }
    })
  : null;
for (const clip of document.querySelectorAll('[data-clip]')) {
  clipSight?.observe(clip);
  const toggle = clip.querySelector('[data-clip-toggle]');
  if (!toggle) continue;
  const sync = () => {
    const paused = clip.hasAttribute('data-paused');
    toggle.hidden = motionQuery.matches;
    toggle.innerHTML = paused ? CLIP_ICONS.play : CLIP_ICONS.pause;
    toggle.setAttribute('aria-label', paused ? 'Play animation' : 'Pause animation');
  };
  toggle.addEventListener('click', () => {
    clip.toggleAttribute('data-paused');
    sync();
    clip.dispatchEvent(new Event('clipstate'));
  });
  motionQuery.addEventListener('change', sync);
  sync();
}

// Runs a clip's steps in a loop: each is [milliseconds to hold, what to change]. While the
// system asks for reduced motion it draws `still` instead, and picks up again if that changes.
function playClip(clip, steps, still) {
  let index = 0, timer = 0, left = 0, since = 0;
  const running = () => !motionQuery.matches && !clip.hasAttribute('data-paused') && !clip.hasAttribute('data-offscreen');
  const schedule = () => { since = performance.now(); timer = setTimeout(advance, left); };
  const halt = () => {
    clearTimeout(timer);
    timer = 0;
    left = Math.max(0, left - (performance.now() - since));
  };
  function advance() {
    timer = 0;
    const [ms, change] = steps[index];
    change();
    index = (index + 1) % steps.length;
    left = ms;
    if (running()) schedule();
  }
  clip.addEventListener('clipstate', () => {
    if (running() && !timer) schedule();
    else if (!running() && timer) halt();
  });
  motionQuery.addEventListener('change', () => {
    if (motionQuery.matches) {
      if (timer) halt();
      still();
    } else {
      index = 0;
      left = 0;
      if (running() && !timer) schedule();
    }
  });
  if (motionQuery.matches) still();
  else if (running()) schedule();
}

const setMood = (clip, mood) => clip.querySelector('[data-demo-buddy]')?.setAttribute('data-mood', mood);

// /docs/suggestions: a word is typed wrong, squiggled, opened and fixed.
for (const clip of document.querySelectorAll('[data-clip-review]')) {
  const word = clip.querySelector('[data-clip-word]');
  const rest = clip.querySelector('[data-clip-rest]');
  const accept = clip.querySelector('[data-clip-accept]');
  const pointer = clip.querySelector('[data-clip-pointer]');
  const stage = clip.querySelector('.clip-window');
  const TYPO = word.textContent, FIX = 'Their', REST = rest.textContent;
  const sentence = TYPO + REST;
  const pointAt = (el, dx = 0.5, dy = 0.75) => {
    const box = stage.getBoundingClientRect(), r = el.getBoundingClientRect();
    pointer.style.setProperty('--px', `${r.left - box.left + r.width * dx}px`);
    pointer.style.setProperty('--py', `${r.top - box.top + r.height * dy}px`);
  };
  const type = (n) => {
    word.textContent = sentence.slice(0, Math.min(n, TYPO.length));
    rest.textContent = sentence.slice(TYPO.length, Math.max(n, TYPO.length));
  };
  const steps = [[500, () => {
    type(0);
    clip.removeAttribute('data-flag');
    clip.removeAttribute('data-pointer');
    clip.dataset.step = 'type';
    word.removeAttribute('data-active');
    setMood(clip, 'clear');
    pointer.style.removeProperty('--px');
    pointer.style.removeProperty('--py');
  }]];
  for (let n = 1; n <= sentence.length; n++) steps.push([n === sentence.length ? 700 : 45, () => type(n)]);
  steps.push(
    [1100, () => { clip.setAttribute('data-flag', ''); setMood(clip, 'surprised'); }],
    [900, () => { clip.setAttribute('data-pointer', ''); pointAt(word); }],
    [1500, () => { word.setAttribute('data-active', ''); clip.dataset.step = 'card'; }],
    [700, () => pointAt(accept)],
    [250, () => accept.setAttribute('data-press', '')],
    [2600, () => {
      accept.removeAttribute('data-press');
      word.removeAttribute('data-active');
      word.textContent = FIX;
      clip.removeAttribute('data-flag');
      clip.removeAttribute('data-pointer');
      clip.dataset.step = 'done';
      setMood(clip, 'clear');
    }],
  );
  playClip(clip, steps, () => {
    type(sentence.length);
    accept.removeAttribute('data-press');
    clip.removeAttribute('data-pointer');
    clip.setAttribute('data-flag', '');
    word.setAttribute('data-active', '');
    clip.dataset.step = 'card';
    setMood(clip, 'surprised');
  });
}

// /docs/buddy: the buddy runs through its moods, each named underneath.
for (const clip of document.querySelectorAll('[data-clip-moods]')) {
  const name = clip.querySelector('[data-mood-name]');
  const says = clip.querySelector('[data-mood-says]');
  const MOOD_STEPS = [
    ['clear', 'Content', 'The field is clear.'],
    ['checking', 'Focused', 'Checking what you wrote.'],
    ['curious', 'Curious', 'It has style or clarity ideas.'],
    ['surprised', 'Surprised', 'It found a correctness issue.'],
    ['asleep', 'Asleep', 'Checking is paused.'],
    ['error', 'Worried', 'The AI check failed.'],
    ['done', 'Happy', 'A rewrite landed.'],
  ];
  const show = ([mood, title, line]) => { setMood(clip, mood); name.textContent = title; says.textContent = line; };
  playClip(clip, MOOD_STEPS.map((m) => [2800, () => show(m)]), () => show(MOOD_STEPS[3]));
}

// /docs/providers: the primary is rate limited, so the backup answers.
for (const clip of document.querySelectorAll('[data-clip-failover]')) {
  const row = (id) => clip.querySelector(`[data-fo="${id}"]`);
  const set = (id, state, text) => {
    const li = row(id);
    if (state) li.dataset.state = state; else li.removeAttribute('data-state');
    li.querySelector('[data-fo-status]').textContent = text;
  };
  const steps = [
    [700, () => { set('chatgpt', '', 'Waiting'); set('gemini', '', 'Waiting'); }],
    [1400, () => set('chatgpt', 'asking', 'Asking…')],
    [1000, () => set('chatgpt', 'limited', 'Rate limited')],
    [1300, () => set('gemini', 'asking', 'Asking…')],
    [2800, () => set('gemini', 'answered', 'Answered')],
  ];
  playClip(clip, steps, () => { set('chatgpt', 'limited', 'Rate limited'); set('gemini', 'answered', 'Answered'); });
}
