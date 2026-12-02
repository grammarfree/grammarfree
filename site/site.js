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
          const before = readVal(field);
          if (before.includes(item.original)) {
            writeVal(field, before.replace(item.original, item.fix));
            showUndoToast(`Changed to “${item.fix}”`, () => {
              writeVal(field, before);
              renderTriggers();
            });
          }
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
