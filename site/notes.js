// grammarfree notes: draw.io-style file saving with browser autosave backup.
// Drafts stay on this device. No server. No account.
import { describeSave, fileNameFor, KEPT, labelOf, nextSave, parseNoteText, recentDrafts, serializeNote, shortcut, usesCommand, wouldLose } from './notes-format.js';

(() => {
  const STORAGE_KEY = 'grammarfree-notes-v2';
  const MAX_RECENT = 5;
  const AUTOSAVE_MS = 500;

  const app = document.querySelector('[data-notes]');
  if (!app) return;
  const $ = (s) => app.querySelector(s);

  // DOM refs
  const sidebar = {
    list: $('[data-list]'),
    none: $('[data-none]'),
    search: $('#notes-search'),
  };
  const editor = {
    title: $('#note-title'),
    body: $('#note-body'),
    status: $('[data-status]'),
    statusDot: $('[data-status-dot]'),
    statusText: $('[data-status-text]'),
    count: $('[data-count]'),
  };

  // State
  let notes = [];
  let currentId = null;
  let fileHandle = null;
  // Kept apart: whether this browser holds the drafts, and whether the open file holds this one.
  let saved = KEPT;
  let saveTimer = 0;
  const mac = usesCommand(navigator);

  // File System Access API support
  const supportsFileSystem = 'showOpenFilePicker' in window;

  // Persistence
  function loadNotes() {
    try {
      const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
      if (Array.isArray(raw)) notes = raw.filter(n => n && typeof n.id === 'string');
    } catch { saved = nextSave(saved, 'store-failed'); }
  }

  // Writes every draft. Only a write that worked marks the browser's copy as saved.
  function persistNotes() {
    let ok = false;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(notes));
      ok = true;
    } catch {}
    saved = nextSave(saved, ok ? 'stored' : 'store-failed');
    return ok;
  }

  // Helpers
  const byId = id => notes.find(n => n.id === id);
  const currentNote = () => ({ title: editor.title.value, name: byId(currentId)?.name, body: editor.body.value });
  const label = labelOf;
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const ago = t => {
    const s = (Date.now() - t) / 1000;
    if (s < 60) return 'Just now';
    if (s < 3600) return `${Math.floor(s / 60)}m ago`;
    if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
    return new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  };

  // Status display: where the draft is kept, or a one-off message until the next change.
  function updateStatus(text, tone) {
    editor.statusText.textContent = text;
    editor.status.dataset.tone = tone;
  }
  function showSaved() {
    const { text, tone } = describeSave(saved, fileHandle?.name);
    updateStatus(text, tone);
  }

  function updateCount() {
    const words = (editor.body.value.match(/\S+/g) || []).length;
    const mins = words ? Math.max(1, Math.round(words / 220)) : 0;
    editor.count.textContent = words ? `${words} ${words === 1 ? 'word' : 'words'} · ${mins} min read` : '0 words';
  }

  // Sidebar list
  const totalEl = $('[data-notes-total]');
  function renderList() {
    if (totalEl) totalEl.textContent = String(notes.length);
    const q = sidebar.search.value.trim().toLowerCase();
    const shown = notes
      .filter(n => !q || (n.title + ' ' + n.body).toLowerCase().includes(q))
      .sort((a, b) => b.updated - a.updated);

    sidebar.list.replaceChildren(...shown.map(n => {
      const li = document.createElement('li');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'notes-item';
      btn.setAttribute('aria-current', String(n.id === currentId));
      const strong = document.createElement('strong');
      strong.textContent = label(n);
      const span = document.createElement('span');
      const when = document.createElement('time');
      when.dateTime = new Date(n.updated).toISOString();
      when.textContent = ago(n.updated);
      span.append(when, ` ${n.body.trim().replace(/\s+/g, ' ').slice(0, 40) || 'Empty'}`);
      btn.append(strong, span);
      btn.addEventListener('click', () => openNote(n.id));
      li.append(btn);
      return li;
    }));

    sidebar.none.hidden = shown.length > 0 || !q;
  }

  // Open a note
  function openNote(id, focus = true) {
    flushSave();
    const n = byId(id);
    if (!n) return;

    currentId = id;
    fileHandle = null;
    saved = nextSave(saved, 'opened');

    editor.title.value = n.title;
    editor.title.placeholder = (n.name || '').trim() || 'Untitled';
    editor.body.value = n.body;
    app.dataset.view = 'edit';

    try { sessionStorage.setItem(STORAGE_KEY + ':open', id); } catch {}
    showSaved();
    updateCount();
    renderList();

    if (focus) (n.body || !n.title ? editor.body : editor.title).focus();
  }

  // Create new note
  function createNote() {
    flushSave();
    const n = {
      id: newId(),
      title: '',
      body: '',
      updated: Date.now(),
    };
    notes.push(n);
    persistNotes();
    sidebar.search.value = '';
    openNote(n.id);
    editor.title.focus();
  }

  // Save to browser storage. A failed write leaves the browser's copy marked as not saved.
  function saveToBrowser() {
    const n = byId(currentId);
    if (!n) return;
    n.title = editor.title.value;
    n.body = editor.body.value;
    n.updated = Date.now();
    persistNotes();
    showSaved();
    renderList();
  }

  // Save to file (File System Access API)
  async function saveToFile(handle = fileHandle) {
    if (!handle) return false;
    try {
      const writable = await handle.createWritable();
      await writable.write(serializeNote(editor.title.value, editor.body.value));
      await writable.close();
      fileHandle = handle;
      saved = nextSave(saved, 'file-saved');
      saveToBrowser(); // also save to browser as backup
      return true;
    } catch (err) {
      if (err.name !== 'AbortError') {
        updateStatus(`Couldn't save to ${handle.name}. Try Save as`, 'failed');
        console.error('Save failed:', err);
      }
      return false;
    }
  }

  // Save As (always show picker)
  async function saveAs() {
    if (!supportsFileSystem) {
      downloadNote();
      return;
    }
    try {
      const handle = await window.showSaveFilePicker({
        suggestedName: fileNameFor(currentNote()),
        types: [{ description: 'Text file', accept: { 'text/plain': ['.txt'] } }],
      });
      await saveToFile(handle);
    } catch (err) {
      if (err.name !== 'AbortError') console.error('Save As failed:', err);
    }
  }

  // Save (to the current file, else Save as). Without file access the draft is already in the browser.
  async function save() {
    if (fileHandle) {
      await saveToFile();
    } else if (supportsFileSystem) {
      await saveAs();
    } else {
      saveToBrowser();
      if (saved.browser === 'saved') updateStatus('Saved in browser. Use Save as to keep a copy', 'saved');
    }
  }

  // Open a text file: the picker where the browser has one, else a file input.
  async function openFile() {
    flushSave();
    if (!supportsFileSystem) {
      fileInput.value = '';
      fileInput.click();
      return;
    }
    try {
      const [handle] = await window.showOpenFilePicker({
        types: [{ description: 'Text files', accept: { 'text/plain': ['.txt', '.md'] } }],
        multiple: false,
      });
      const file = await handle.getFile();
      importText(await file.text(), file.name, handle);
    } catch (err) {
      if (err.name !== 'AbortError') {
        updateStatus("Couldn't open that file", 'failed');
        console.error('Open failed:', err);
      }
    }
  }

  // The file input path: no handle, so Save asks where to put it.
  async function openChosen() {
    const file = fileInput.files && fileInput.files[0];
    if (!file) return;
    try {
      importText(await file.text(), file.name, null);
    } catch (err) {
      updateStatus("Couldn't open that file", 'failed');
      console.error('Open failed:', err);
    }
  }

  function importText(text, name, handle) {
    const { title, body } = parseNoteText(text);
    // The file name is display metadata (list label, title placeholder), not note content: a title
    // only appears when the file had one, so Save writes the file back as it was.
    const n = { id: newId(), title, name: name.replace(/\.(txt|md)$/i, ''), body, updated: Date.now() };
    notes.push(n);
    persistNotes();
    sidebar.search.value = '';
    openNote(n.id);
    fileHandle = handle;
    if (handle) saved = nextSave(saved, 'file-opened');
    updateStatus(`Opened ${name}`, 'saved');
  }

  // Download fallback
  function downloadNote() {
    const n = byId(currentId);
    if (!n) return;
    n.title = editor.title.value;
    n.body = editor.body.value;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([serializeNote(n.title, n.body)], { type: 'text/plain' }));
    a.download = fileNameFor(currentNote());
    a.click();
    URL.revokeObjectURL(a.href);
    updateStatus('Downloaded a copy', 'saved');
  }

  // Copy to clipboard
  async function copyNote() {
    try {
      await navigator.clipboard.writeText(editor.body.value);
      updateStatus('Copied', 'saved');
    } catch {
      editor.body.select();
      updateStatus(`Press ${shortcut('C', mac)} to copy`, 'pending');
    }
  }

  // Delete note
  function deleteNote() {
    const n = byId(currentId);
    if (!n || !confirm(`Delete "${label(n)}"? This can't be undone.`)) return;
    clearTimeout(saveTimer);
    saveTimer = 0;
    notes = notes.filter(x => x.id !== currentId);
    persistNotes();
    currentId = null;
    fileHandle = null;

    const next = [...notes].sort((a, b) => b.updated - a.updated)[0];
    if (next) openNote(next.id, false);
    else createNote();
    app.dataset.view = 'list';
  }

  // Edit handlers
  function markDirty() {
    saved = nextSave(saved, 'edit');
    showSaved();
    updateCount();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saveTimer = 0;
      saveToBrowser();
    }, AUTOSAVE_MS);
  }

  function flushSave() {
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = 0;
      saveToBrowser();
    }
  }

  // File menu
  const fileMenuBtn = $('[data-file-menu]');
  const fileDropdown = $('[data-file-dropdown]');
  const fileInput = $('[data-file-input]');
  const menuItems = () => [...fileDropdown.querySelectorAll('[role="menuitem"]:not(:disabled)')];

  function toggleFileMenu(show, focus = false) {
    if (show) renderFileMenu();
    fileDropdown.hidden = !show;
    fileMenuBtn.setAttribute('aria-expanded', String(show));
    if (show && focus) menuItems()[0]?.focus();
  }

  // Drafts are real notes in this browser, so unlike file names they can always be reopened.
  function renderFileMenu() {
    const drafts = recentDrafts(notes, currentId, MAX_RECENT);
    const section = fileDropdown.querySelector('.notes-recent-section');
    section.hidden = drafts.length === 0;
    section.querySelector('.notes-recent-list').replaceChildren(...drafts.map(n => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'notes-recent-item';
      btn.setAttribute('role', 'menuitem');
      btn.textContent = label(n);
      btn.title = `${label(n)}, ${ago(n.updated).toLowerCase()}`;
      btn.addEventListener('click', () => { toggleFileMenu(false); openNote(n.id); app.dataset.view = 'edit'; });
      return btn;
    }));
  }

  function onMenuKey(e) {
    const items = menuItems();
    const i = items.indexOf(document.activeElement);
    const go = (j) => { e.preventDefault(); items[(j + items.length) % items.length]?.focus(); };
    if (e.key === 'ArrowDown') go(i + 1);
    else if (e.key === 'ArrowUp') go(i - 1);
    else if (e.key === 'Home') go(0);
    else if (e.key === 'End') go(items.length - 1);
    else if (e.key === 'Escape') { e.preventDefault(); toggleFileMenu(false); fileMenuBtn.focus(); }
    else if (e.key === 'Tab') toggleFileMenu(false);
  }

  // Event listeners
  editor.title.addEventListener('input', markDirty);
  editor.body.addEventListener('input', markDirty);
  sidebar.search.addEventListener('input', renderList);

  $('[data-new]').addEventListener('click', createNote);
  $('[data-delete]').addEventListener('click', deleteNote);
  $('[data-back]').addEventListener('click', () => { flushSave(); app.dataset.view = 'list'; });
  $('[data-copy]').addEventListener('click', copyNote);

  // File menu
  fileMenuBtn.addEventListener('click', () => toggleFileMenu(fileDropdown.hidden));
  fileMenuBtn.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown') { e.preventDefault(); toggleFileMenu(true, true); }
  });
  fileDropdown.addEventListener('keydown', onMenuKey);
  fileInput.addEventListener('change', openChosen);
  $('[data-file-new]')?.addEventListener('click', () => { toggleFileMenu(false); createNote(); });
  $('[data-file-open]')?.addEventListener('click', () => { toggleFileMenu(false); openFile(); });
  $('[data-file-save]')?.addEventListener('click', () => { toggleFileMenu(false); save(); });
  $('[data-file-saveas]')?.addEventListener('click', () => { toggleFileMenu(false); saveAs(); });

  // Close menu on outside click
  document.addEventListener('click', e => {
    if (!fileDropdown?.hidden && !fileMenuBtn?.contains(e.target) && !fileDropdown?.contains(e.target)) {
      toggleFileMenu(false);
    }
  });

  // Keyboard shortcuts
  document.addEventListener('keydown', e => {
    const mod = e.metaKey || e.ctrlKey;
    const key = e.key.toLowerCase();

    if (mod && key === 's') {
      e.preventDefault();
      if (e.shiftKey) saveAs();
      else save();
    } else if (mod && key === 'o') {
      e.preventDefault();
      openFile();
    } else if (mod && key === 'k') {
      e.preventDefault();
      sidebar.search.focus();
    } else if (mod && key === 'n') {
      e.preventDefault();
      createNote();
    }
  });

  // Page lifecycle: ask before leaving only when words would be lost.
  addEventListener('pagehide', flushSave);
  addEventListener('beforeunload', e => {
    flushSave();
    if (wouldLose(saved) && notes.some(n => n.title.trim() || n.body.trim())) {
      e.preventDefault();
      e.returnValue = '';
    }
  });
  addEventListener('storage', e => {
    if (e.key === STORAGE_KEY && !saveTimer) {
      loadNotes();
      renderList();
    }
  });

  // Sidebar focus toggle & typeface switcher
  const railToggle = $('[data-toggle-side]');
  railToggle?.addEventListener('click', () => {
    const closed = app.dataset.sidebar === 'closed';
    if (closed) delete app.dataset.sidebar;
    else app.dataset.sidebar = 'closed';
    railToggle.setAttribute('aria-pressed', String(!closed));
  });

  const fontBtns = [...app.querySelectorAll('[data-set-font]')];
  function applyFont(font) {
    app.dataset.font = font;
    for (const b of fontBtns) b.setAttribute('aria-pressed', String(b.dataset.setFont === font));
    try { localStorage.setItem(STORAGE_KEY + ':font', font); } catch {}
  }
  for (const b of fontBtns) b.addEventListener('click', () => applyFont(b.dataset.setFont));
  try {
    const savedFont = localStorage.getItem(STORAGE_KEY + ':font');
    if (savedFont && ['sans', 'serif', 'mono'].includes(savedFont)) applyFont(savedFont);
  } catch {}

  // Init
  for (const el of app.querySelectorAll('[data-shortcut]')) {
    el.textContent = shortcut(el.dataset.shortcut, mac, 'shift' in el.dataset);
  }
  loadNotes();
  app.hidden = false;

  let lastOpenId = null;
  try { lastOpenId = sessionStorage.getItem(STORAGE_KEY + ':open'); } catch {}
  const startNote = byId(lastOpenId) || [...notes].sort((a, b) => b.updated - a.updated)[0];

  if (startNote) {
    openNote(startNote.id, false);
    app.dataset.view = matchMedia('(max-width: 720px)').matches ? 'list' : 'edit';
  } else {
    createNote();
  }
  if (matchMedia('(max-width: 720px)').matches && !startNote) app.dataset.view = 'edit';
  renderList();
})();
