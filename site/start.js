// /start: the buddy counts the steps still to do, and cheers when grammarfree itself turns up in the
// practice box. The page works without this file.

const buddy = () => document.querySelector('.helper [data-demo-buddy]');
const list = document.querySelector('.do');
const ticks = list.closest('[hidden]') ? [] : [...list.querySelectorAll('input')];
const KEY = 'gf-start-steps';
let installed = false;

function tell() {
  const rest = ticks.filter((t) => !t.checked).length;
  buddy().dataset.count = installed ? 0 : rest;
  buddy().dataset.mood = installed ? 'done' : rest ? 'curious' : 'clear';
  document.querySelector('[data-status]').textContent = installed ? 'I’m in. Happy writing.' : rest ? `${rest} ${rest === 1 ? 'step' : 'steps'} to go` : 'That’s all of them. Try the box below.';
}

// Ticks last through a reload, which the last step asks for. Where storage is blocked they don't.
try {
  const saved = JSON.parse(localStorage.getItem(KEY) ?? '[]');
  for (const t of ticks) t.checked = saved.includes(t.id);
} catch {}
for (const t of ticks) {
  t.addEventListener('change', () => {
    try { localStorage.setItem(KEY, JSON.stringify(ticks.filter((x) => x.checked).map((x) => x.id))); } catch {}
    tell();
  });
}

// The extension adds this element to a page once it starts checking a field there.
const watch = new MutationObserver(look);
function look() {
  if (!document.querySelector('grammarfree-ui')) return;
  watch.disconnect();
  installed = true;
  document.querySelector('[data-found]').textContent = 'grammarfree is running on this page. Click an underlined word.';
  tell();
}
watch.observe(document.documentElement, { childList: true });
look();
tell();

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

// Links from the docs land on the answer, opened.
function openLinked() {
  const target = document.getElementById(location.hash.slice(1));
  if (target?.matches('details')) target.open = true;
}
openLinked();
addEventListener('hashchange', openLinked);
