import { CONFIG } from './config.js';
import { createStore } from './store.js';
import { STATUSES, validateFreebie, MATERIAL_TYPES, isMarketing, kindLabel } from './logic.js';

const $app = document.getElementById('app');
const $toast = document.getElementById('toast');

// ---------------------------------------------------------------- helpers
function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
const lc = (s) => String(s || '').trim().toLowerCase();
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
function today() {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 10);
}
const fmtDate = (iso) => (iso ? new Date(`${iso}T00:00:00`).toLocaleDateString('en-PH', { year: 'numeric', month: 'short', day: 'numeric' }) : '—');
const fmtTime = (ms) => (ms ? new Date(ms).toLocaleString('en-PH', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');
const byName = (a, b) => String(a.name).localeCompare(String(b.name));
const byNewest = (a, b) => (b.createdAt || 0) - (a.createdAt || 0);
const period = (p) => (p.startDate || p.endDate ? `${p.startDate ? fmtDate(p.startDate) : '…'} – ${p.endDate ? fmtDate(p.endDate) : '…'}` : '');
const itemsText = (items) => (items || []).map((i) => `${i.qty} × ${i.name}`).join(', ');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Loading pop-up (modal) with the mascot, shown while a request is submitted.
const $loading = document.getElementById('loading');
let loadingReturnFocus = null;
function showLoading() {
  loadingReturnFocus = document.activeElement;
  $loading.className = 'modal-backdrop is-loading';
  $loading.querySelector('.modal-title').textContent = 'Submitting your request…';
  $loading.querySelector('.modal-text').textContent = 'Please wait while we reserve your freebies.';
  $loading.hidden = false;
  document.body.classList.add('modal-open');
  $loading.querySelector('.modal').focus();
}
function loadingDone() {
  $loading.className = 'modal-backdrop is-done';
  $loading.querySelector('.modal-title').textContent = 'Request submitted!';
  $loading.querySelector('.modal-text').textContent = 'You can follow its status in My Requests.';
}
function hideLoading() {
  $loading.hidden = true;
  document.body.classList.remove('modal-open');
  loadingReturnFocus?.focus?.();
}

// ------------------------------------------------------------ confirmation pop-up
// A BUGEMCO-styled replacement for the browser's confirm()/prompt() boxes.
// ask({...}) resolves to true/false, or with `input` to the typed text / null.
const $dialog = document.getElementById('dialog');
function ask({
  title, message = '', details = [], note = '', confirmLabel = 'OK', cancelLabel = 'Cancel',
  tone = 'default', input = null,
}) {
  return new Promise((resolve) => {
    const prevFocus = document.activeElement;
    const badge = { danger: '!', warn: '!', default: '?' }[tone] || '?';
    $dialog.className = `modal-backdrop dialog-backdrop tone-${tone}`;
    $dialog.innerHTML = `<div class="modal dialog" role="alertdialog" aria-modal="true" aria-labelledby="dlg-title" ${message ? 'aria-describedby="dlg-msg"' : ''}>
      <div class="dialog-mascot"><img src="mascot.svg" alt=""><span class="dialog-badge" aria-hidden="true">${badge}</span></div>
      <h2 id="dlg-title" class="modal-title">${esc(title)}</h2>
      ${message ? `<p id="dlg-msg" class="modal-text">${esc(message)}</p>` : ''}
      ${details.length ? `<dl class="dialog-details">${details.filter(([, v]) => v !== '' && v != null).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>` : ''}
      ${note ? `<p class="dialog-note">${esc(note)}</p>` : ''}
      ${input ? `<div class="field dialog-input">
          <label for="dlg-input">${esc(input.label)}${input.required ? ' <span class="req">*</span>' : ' <span class="opt">(optional)</span>'}</label>
          ${input.single
    ? `<input id="dlg-input" placeholder="${esc(input.placeholder || '')}" value="${esc(input.value || '')}">`
    : `<textarea id="dlg-input" rows="3" placeholder="${esc(input.placeholder || '')}">${esc(input.value || '')}</textarea>`}
          <p class="field-error" id="dlg-err" hidden></p>
        </div>` : ''}
      <div class="dialog-actions">
        <button type="button" class="btn btn-ghost" data-dlg="cancel">${esc(cancelLabel)}</button>
        <button type="button" class="btn ${tone === 'danger' ? 'btn-danger' : 'btn-primary'}" data-dlg="ok">${esc(confirmLabel)}</button>
      </div>
    </div>`;
    $dialog.hidden = false;
    $app.inert = true;
    document.body.classList.add('modal-open');

    const cancelValue = input ? null : false;
    function close(value) {
      document.removeEventListener('keydown', onKey, true);
      $dialog.onclick = null;
      $dialog.hidden = true;
      $dialog.innerHTML = '';
      $app.inert = false;
      if ($loading.hidden) document.body.classList.remove('modal-open');
      prevFocus?.focus?.();
      resolve(value);
    }
    function ok() {
      if (!input) return close(true);
      const v = $dialog.querySelector('#dlg-input').value.trim();
      if (input.required && !v) {
        const err = $dialog.querySelector('#dlg-err');
        err.textContent = `${input.label} is required.`;
        err.hidden = false;
        $dialog.querySelector('#dlg-input').focus();
        return undefined;
      }
      return close(v);
    }
    function onKey(e) {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(cancelValue); return; }
      if (e.key === 'Enter' && e.target.id === 'dlg-input' && e.target.tagName === 'INPUT') { e.preventDefault(); ok(); return; }
      if (e.key === 'Tab') { // keep keyboard focus inside the pop-up
        const f = [...$dialog.querySelectorAll('input, textarea, button')];
        const i = f.indexOf(document.activeElement);
        if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); } else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); }
      }
    }
    $dialog.onclick = (e) => {
      const b = e.target.closest('[data-dlg]');
      if (b) { if (b.dataset.dlg === 'ok') ok(); else close(cancelValue); } else if (e.target === $dialog) close(cancelValue);
    };
    document.addEventListener('keydown', onKey, true);
    // Safe default: for destructive actions the focus starts on Cancel.
    (input ? $dialog.querySelector('#dlg-input') : $dialog.querySelector(tone === 'danger' ? '[data-dlg=cancel]' : '[data-dlg=ok]')).focus();
  });
}

let toastTimer;
function toast(msg, kind = 'ok') {
  $toast.innerHTML = `<img src="mascot.svg" alt="" class="toast-mascot"><span>${esc(msg)}</span>`;
  $toast.className = `toast toast-${kind}`;
  $toast.hidden = false;
  clearTimeout(toastTimer);
  // Success notices go away by themselves after 3 s; errors and new-request alerts stay a little longer.
  toastTimer = setTimeout(() => {
    $toast.classList.add('leaving'); // fade out, then hide
    toastTimer = setTimeout(() => { $toast.hidden = true; $toast.classList.remove('leaving'); }, 300);
  }, kind === 'error' ? 6000 : kind === 'new' ? 8000 : 3000);
}
const onErr = (e) => { console.error(e); toast(friendly(e), 'error'); };
function friendly(e) {
  const code = e?.code || '';
  if (code.includes('permission-denied')) return 'You do not have permission to do that.';
  if (code.includes('popup-closed')) return 'Sign-in was cancelled.';
  if (code.includes('unavailable')) return 'You appear to be offline. Changes will sync when you reconnect.';
  return e?.message || String(e);
}

// ---------------------------------------------------------------- state
const S = {
  authReady: false,
  user: null,
  freebies: [],
  promos: [],
  branches: [],
  materialTypes: null, // null = the built-in list
  editTypes: false,
  qaPromoId: null, // new promo being added from the "What would you like to add?" menu
  extraStaff: [],
  requests: [], // all requests (staff only)
  myRequests: [],
  tab: 'new',
  filters: { q: '', promo: '', branch: '', status: '', ack: '' },
  draft: null, // new-request form
  invDrafts: {}, // promo program edits
  frDrafts: {}, // freebie list edits
  formErrors: {},
  profile: undefined, // undefined = loading, null = not set up yet
  editingProfile: false,
  pfError: '',
  logs: [],
  logFilters: { q: '', action: '', type: '', from: '', to: '' },
  migrated: false,
  keep: {}, // values of small stand-alone inputs
  unsub: [],
  staffUnsub: null,
  busy: false,
  accounts: [], // requester profiles (staff only)
  removed: [], // deleted requester accounts (staff only)
  removedMe: null, // set when this person's own account was deleted
};

const isSuper = () => !!S.user && CONFIG.superAdmins.map(lc).includes(S.user.email);
const isMonitor = () => !!S.user && (CONFIG.monitors.map(lc).includes(S.user.email) || S.extraStaff.includes(S.user.email));
const isStaff = () => isSuper() || isMonitor();
const isStaffEmail = (e) => [...CONFIG.superAdmins, ...CONFIG.monitors].map(lc).includes(lc(e)) || S.extraStaff.includes(lc(e));
const roleLabel = () => (isSuper() ? 'Super Admin' : isMonitor() ? 'Monitor' : 'Requester');

let store;
try {
  store = await createStore(CONFIG);
} catch (err) {
  $app.innerHTML = `<div class="boot"><img src="mascot.svg" alt=""><p>Could not start the app: ${esc(err.message)}</p></div>`;
  throw err;
}

function syncStaff() {
  if (isStaff() && !S.staffUnsub) {
    let seen = null; // request ids already known; null until the first load
    S.staffUnsub = store.watchRequests({}, (list) => {
      const fresh = seen ? list.filter((r) => !seen.has(r.id)) : [];
      seen = new Set(list.map((r) => r.id));
      fresh.forEach((r) => flashes.set(`new:${r.id}`, now()));
      S.requests = list;
      render();
      const r = fresh.find((x) => x.requesterEmail !== S.user.email);
      if (r) {
        toast(fresh.length > 1
          ? `${fresh.length} new requests came in. Inventory updated.`
          : `New request from ${r.requesterName} (${r.branch}): ${itemsText(r.items)}. Inventory updated.`, 'new');
      }
    }, onErr);
    const offLogs = store.watchLogs((l) => { S.logs = l; if (S.tab === 'log') render(); }, onErr);
    const offUsers = store.watchUsers((l) => { S.accounts = l; if (S.tab === 'settings') render(); }, onErr);
    const offRemoved = store.watchRemoved((l) => { S.removed = l; if (S.tab === 'settings') render(); }, onErr);
    const offReqs = S.staffUnsub;
    S.staffUnsub = () => { offReqs(); offLogs(); offUsers(); offRemoved(); };
  } else if (!isStaff() && S.staffUnsub) {
    S.staffUnsub(); S.staffUnsub = null; S.requests = []; S.logs = []; S.accounts = []; S.removed = [];
  }
}

store.onAuth((user) => {
  S.unsub.forEach((u) => u());
  S.unsub = [];
  if (S.staffUnsub) { S.staffUnsub(); S.staffUnsub = null; }
  Object.assign(S, {
    authReady: true, user, profile: undefined, editingProfile: false, pfError: '', formErrors: {}, logs: [], freebies: [], promos: [], branches: [], materialTypes: null, editTypes: false, qaPromoId: null, extraStaff: [], requests: [], myRequests: [], accounts: [], removed: [], removedMe: null,
    draft: null, invDrafts: {}, frDrafts: {}, tab: 'new',
  });
  if (user) {
    S.unsub.push(
      store.watchFreebies((l) => { S.freebies = l; render(); }, onErr),
      store.watchPromos((l) => {
        S.promos = l;
        render();
        // Data saved before the shared freebie list is converted once, by staff.
        if (isStaff() && !S.migrated && l.some((p) => Array.isArray(p.items))) {
          S.migrated = true;
          store.migrateLegacy()
            .then((did) => did && toast('Your freebies were moved to the new shared freebie list. Please check the stock numbers.', 'new'))
            .catch((err) => { S.migrated = false; onErr(err); });
        }
      }, onErr),
      store.watchSettings('branches', (d) => { S.branches = d?.list || []; render(); }, onErr),
      store.watchSettings('materialTypes', (d) => { S.materialTypes = Array.isArray(d?.list) ? d.list : null; render(); }, onErr),
      store.watchSettings('roles', (d) => {
        const wasStaff = isStaff();
        S.extraStaff = (d?.staff || []).map(lc);
        syncStaff();
        if (!wasStaff && isStaff() && S.tab === 'new') S.tab = 'dashboard';
        render();
      }, onErr),
      store.watchRequests({ email: user.email }, (l) => {
        const before = new Map(S.myRequests.map((r) => [r.id, r.status]));
        if (before.size) l.forEach((r) => { if (before.has(r.id) && before.get(r.id) !== r.status) flashes.set(`st:${r.id}:${r.status}`, now()); });
        S.myRequests = l; render();
      }, onErr),
      store.watchMyRemoval(user.email, (d) => { S.removedMe = d; render(); }, onErr),
      store.watchProfile(user.email, (p) => {
        S.profile = p;
        // The saved branch (and name) fill in the request form automatically.
        if (p && S.draft) {
          if (p.branch || !S.draft.branch) S.draft.branch = p.branch || ''; // a saved branch is locked
          if (!S.draft.name) S.draft.name = p.name || '';
        }
        render();
      }, onErr),
    );
    syncStaff();
    if (isStaff()) S.tab = 'dashboard';
  }
  render();
});

// ---------------------------------------------------------------- render
// ---------------------------------------------------------------- animation
// The screen is redrawn often (live data, typing), so an entrance animation is
// tied to a "slot" and a key: it plays when the key changes (e.g. a new tab) and
// keeps going smoothly across redraws by starting later redraws part-way through
// (a negative delay). Slots not drawn in a render are forgotten, so they animate
// again the next time they appear.
const ANIM_MS = 1600;
const anims = new Map(); // slot -> { key, t }
let animUsed = new Set();
const now = () => performance.now();
function anim(slot, key = '') {
  animUsed.add(slot);
  let a = anims.get(slot);
  if (!a || a.key !== key) { a = { key, t: now() }; anims.set(slot, a); }
  const ago = now() - a.t;
  return ago < ANIM_MS ? ` data-anim style="--ae:${-Math.round(ago)}ms"` : '';
}
// One-off highlights (a request that just arrived, a box just ticked).
const flashes = new Map(); // id -> time
function flash(id, ms = 2600) {
  const t = flashes.get(id);
  if (t === undefined) return '';
  const ago = now() - t;
  if (ago > ms) { flashes.delete(id); return ''; }
  return ` style="animation-delay:${-Math.round(ago)}ms"`;
}
// Numbers that count up when they first appear (Dashboard totals).
let countRaf = 0;
function countUp() {
  cancelAnimationFrame(countRaf);
  const a = anims.get('stats');
  if (!a || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const step = () => {
    const p = Math.min(1, (now() - a.t) / 700);
    const ease = 1 - (1 - p) ** 3;
    $app.querySelectorAll('[data-count]').forEach((el) => { el.textContent = Math.round(Number(el.dataset.count) * ease); });
    if (p < 1) countRaf = requestAnimationFrame(step);
  };
  if (now() - a.t < 700) step();
}

function render() {
  if (!S.authReady) return;
  animUsed = new Set();
  // keep focus + caret across re-renders (live data can arrive while typing)
  const a = document.activeElement;
  const fid = a && a.id && $app.contains(a) ? a.id : null;
  let sel = null;
  try { if (fid && typeof a.selectionStart === 'number') sel = [a.selectionStart, a.selectionEnd]; } catch { /* not a text field */ }

  $app.innerHTML = !S.user ? loginView() : S.removedMe && !isStaff() ? removedView() : shellView();
  for (const slot of anims.keys()) if (!animUsed.has(slot)) anims.delete(slot);
  countUp();
  const pm = document.querySelector('.profile-modal');

  if (fid) {
    const el = document.getElementById(fid);
    if (el) {
      el.focus({ preventScroll: true });
      if (sel) try { el.setSelectionRange(...sel); } catch { /* ignore */ }
    }
  }
  if (pm && !pm.contains(document.activeElement)) {
    (document.getElementById(S.keep['pf-name'] ? 'pf-branch' : 'pf-name') || pm).focus();
  }
}

// Shown to someone whose account the Ads & Promo team deleted.
function removedView() {
  return `${demoBanner()}
  <div class="login-wrap">
    <div class="login-card"${anim('login')}>
      <img src="mascot.svg" alt="" class="login-mascot">
      <p class="eyebrow">BUGEMCO · Ads &amp; Promo</p>
      <h1>Your account has been removed</h1>
      <p class="muted">The Ads &amp; Promo team deleted the account <b>${esc(S.user.email)}</b> from the Freebies Request System, so it can no longer make requests. If you think this is a mistake, please contact the Ads &amp; Promo team.</p>
      <button class="btn btn-primary btn-block" data-action="signout">Sign out</button>
    </div>
  </div>`;
}

function demoBanner() {
  if (store.mode !== 'demo') return '';
  return `<div class="demo-banner">Demo mode: data is saved in this browser only. Connect Firebase in <code>config.js</code> so all branches can use it.</div>`;
}

const GOOGLE_G = `<svg viewBox="0 0 48 48" width="20" height="20" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>`;

function loginView() {
  const k = S.keep;
  const signin = store.mode === 'demo'
    ? `<form data-form="demo-login" class="demo-login">
        <div class="field"><label for="demo-email">Email</label>
          <input id="demo-email" type="email" data-keep value="${esc(k['demo-email'])}" placeholder="you@gmail.com" required></div>
        <div class="field"><label for="demo-name">Name</label>
          <input id="demo-name" data-keep value="${esc(k['demo-name'])}" placeholder="Juan Dela Cruz"></div>
        <button class="btn btn-primary btn-block">Enter demo</button>
        <div class="chips"><span class="muted">Try it as:</span>
          <button type="button" class="chip" data-action="demo-fill" data-email="${esc(CONFIG.superAdmins[0])}" data-name="Multimedia BUGEMCO">Super Admin</button>
          <button type="button" class="chip" data-action="demo-fill" data-email="${esc(CONFIG.monitors[0])}" data-name="M.S. Manaran">Monitor</button>
          <button type="button" class="chip" data-action="demo-fill" data-email="requester.sample@gmail.com" data-name="Juan Dela Cruz">Branch requester</button>
        </div>
      </form>`
    : `<button class="btn btn-google btn-block" data-action="signin">${GOOGLE_G}<span>Sign in with Google</span></button>
       <p class="muted small">Use your Gmail account. Your email is recorded with each request.</p>`;
  return `${demoBanner()}
  <div class="login-wrap">
    <div class="login-card"${anim('login')}>
      <img src="mascot.svg" alt="Bigay, the freebies mascot" class="login-mascot">
      <p class="eyebrow">BUGEMCO · Ads &amp; Promo</p>
      <h1>Freebies Request System</h1>
      <p class="muted">Branch offices request promo freebies here. The Ads &amp; Promo team tracks, acknowledges and approves every request in one place.</p>
      ${signin}
    </div>
  </div>`;
}

function shellView() {
  const unack = S.requests.filter((r) => !r.acknowledged && r.status !== 'Declined').length;
  const tabs = [['new', 'New Request'], ['mine', 'My Requests']];
  if (isStaff()) tabs.unshift(['dashboard', 'Dashboard', unack]);
  if (isStaff()) tabs.push(['inventory', 'Freebies/Marketing Materials'], ['log', 'Activity Log'], ['settings', 'Settings']);
  if (!tabs.some((t) => t[0] === S.tab)) S.tab = tabs[0][0];
  const u = S.user;
  const initials = (u.name || u.email).split(/[\s@.]+/).filter(Boolean).slice(0, 2).map((s) => s[0].toUpperCase()).join('');
  const roleKey = isSuper() ? 'super' : isMonitor() ? 'monitor' : 'requester';

  const views = { dashboard: dashboardView, new: newRequestView, mine: myRequestsView, inventory: inventoryView, log: logView, settings: settingsView };
  const modal = profileModalView();
  return `<div class="shell" ${modal ? 'inert aria-hidden="true"' : ''}>${demoBanner()}
  <header class="topbar">
    <div class="brand">
      <img src="mascot.svg" alt="" class="brand-mascot">
      <div><h1>Freebies Request System</h1><p>BUGEMCO · Ads &amp; Promo</p></div>
    </div>
    <div class="user">
      <div class="user-meta"><span class="user-name">${esc(S.profile?.name || u.name || u.email)}</span><span class="user-sub">${S.profile?.branch ? `<span class="user-branch">${esc(S.profile.branch)}</span>` : ''}<span class="role role-${roleKey}">${roleLabel()}</span></span></div>
      ${u.photo ? `<img class="avatar" src="${esc(u.photo)}" alt="" referrerpolicy="no-referrer">` : `<span class="avatar">${esc(initials)}</span>`}
      <button class="btn btn-ghost-light btn-sm" data-action="profile-open">My profile</button>
      <button class="btn btn-ghost-light btn-sm" data-action="signout">Sign out</button>
    </div>
  </header>
  <nav class="tabs" role="tablist"${anim('tabs', S.tab)}>
    ${tabs.map(([k, label, badge]) => `<button role="tab" aria-selected="${S.tab === k}" class="tab ${S.tab === k ? 'active' : ''}" data-action="tab" data-tab="${k}">${label}${badge ? `<span class="badge" title="Not yet acknowledged">${badge}</span>` : ''}</button>`).join('')}
  </nav>
  <main class="main"${anim('main', `${S.user.email}|${S.tab}`)}>${views[S.tab]()}</main>
  <footer class="footer">BUGEMCO Ads &amp; Promo · Freebies Request System</footer></div>
  ${modal}`;
}

// ------------------------------------------------------------ profile
// New requesters must set their branch before using the system.
const needsProfile = () => S.user && !isStaff() && S.profile !== undefined && !(S.profile?.branch && S.profile?.name);

function profileModalView() {
  const first = needsProfile();
  if (!first && !S.editingProfile) return '';
  const k = S.keep;
  if (k['pf-name'] === undefined) k['pf-name'] = S.profile?.name || S.user.name || '';
  if (k['pf-branch'] === undefined) k['pf-branch'] = S.profile?.branch || '';
  const branches = S.branches.includes(k['pf-branch']) || !k['pf-branch'] ? S.branches : [...S.branches, k['pf-branch']];
  return `<div class="modal-backdrop profile-backdrop">
    <div class="modal profile-modal"${anim('profile')} role="dialog" aria-modal="true" aria-labelledby="pf-title" aria-describedby="pf-text">
      <img src="mascot.svg" alt="" class="profile-mascot">
      <h2 id="pf-title" class="modal-title">${first ? 'Welcome! Set up your profile' : 'My profile'}</h2>
      <p id="pf-text" class="modal-text">${first
        ? 'Before you start, tell us your name and branch. Your branch fills in your freebie requests automatically.'
        : 'Your branch fills in your freebie requests automatically.'}</p>
      <form data-form="profile" class="profile-form" novalidate>
        <div class="field">
          <label for="pf-name">Full name <span class="req">*</span></label>
          <input id="pf-name" data-keep value="${esc(k['pf-name'])}" autocomplete="name" placeholder="Juan Dela Cruz" required>
        </div>
        <div class="field">
          <label for="pf-branch">Branch <span class="req">*</span></label>
          <select id="pf-branch" data-keep required ${S.branches.length ? '' : 'disabled'}>
            <option value="">Select your branch</option>
            ${branches.map((b) => `<option ${b === k['pf-branch'] ? 'selected' : ''}>${esc(b)}</option>`).join('')}
          </select>
          ${S.branches.length ? '' : '<p class="hint warn">No branches have been set up yet. Please contact the Ads &amp; Promo team.</p>'}
        </div>
        <div class="field">
          <label for="pf-email">Google account</label>
          <input id="pf-email" value="${esc(S.user.email)}" disabled>
        </div>
        ${S.pfError ? `<p class="field-error" role="alert">${esc(S.pfError)}</p>` : ''}
        <div class="profile-actions">
          ${first ? '<button type="button" class="btn btn-ghost" data-action="signout">Sign out</button>' : '<button type="button" class="btn btn-ghost" data-action="profile-close">Cancel</button>'}
          <button class="btn btn-primary" ${S.branches.length ? '' : 'disabled'}>${first ? 'Save and continue' : 'Save'}</button>
        </div>
      </form>
    </div>
  </div>`;
}

async function saveProfile() {
  const name = String(S.keep['pf-name'] || '').trim();
  const branch = String(S.keep['pf-branch'] || '').trim();
  if (!name) { S.pfError = 'Please enter your full name.'; render(); return; }
  if (!branch) { S.pfError = 'Please select your branch.'; render(); return; }
  const first = needsProfile();
  S.pfError = '';
  try {
    await store.saveProfile(S.user.email, { name, branch });
    S.profile = { ...(S.profile || {}), name, branch }; // show immediately
    S.editingProfile = false;
    delete S.keep['pf-name']; delete S.keep['pf-branch'];
    if (S.draft) { S.draft.branch = branch; S.draft.name = name; }
    toast(first ? `Welcome, ${name}! You can now request freebies.` : 'Profile saved');
    render();
  } catch (e) { onErr(e); }
}

// ------------------------------------------------------------ new request
// "Request" drop-down: by Promo Program (then pick the program) or by Freebie
// (every freebie is listed right away).
const FREEBIE_ID = '__freebie';
const FREEBIE_NAME = 'Freebie (no promo program)';
const MARKETING_ID = '__marketing';
const MARKETING_NAME = 'Marketing Materials (no promo program)';
const activePromos = () => S.promos.filter((p) => p.active !== false).sort(byName);
const req = (on) => (on ? '<span class="req" aria-hidden="true">*</span>' : '');

/** Category label for a freebie in the "Freebie" list: its promo names or Other Freebies. */
function freebieCategory(f) {
  if (isMarketing(f)) return [f.materialType, f.details].filter(Boolean).join(' · ') || 'Marketing material';
  const names = activePromos().filter((p) => (p.freebieIds || []).includes(f.id)).map((p) => p.name);
  return names.length ? names.join(', ') : 'Other Freebies';
}

/** The freebies shown for the current draft. */
function draftFreebies(d) {
  if (d.kind === 'freebie') return [...S.freebies].filter((f) => !isMarketing(f)).sort(byName);
  if (d.kind === 'marketing') return [...S.freebies].filter(isMarketing).sort(byName);
  if (d.kind === 'promo') return promoFreebies(activePromos().find((p) => p.id === d.promoId));
  return [];
}

function fieldError(key) {
  const m = S.formErrors?.[key];
  return m ? `<p class="field-error" id="err-${key}">${esc(m)}</p>` : '';
}
const errAttr = (key) => (S.formErrors?.[key] ? `aria-invalid="true" aria-describedby="err-${key}"` : '');

// Once a branch is saved in the profile, requests always use it.
const profileBranch = () => String(S.profile?.branch || '').trim();

function newRequestView() {
  const d = (S.draft ||= {
    kind: '', promoId: '', name: S.profile?.name || S.user.name || '', branch: S.profile?.branch || '',
    date: today(), qty: {}, notes: '',
  });
  const promos = activePromos();
  if (d.promoId && !promos.some((p) => p.id === d.promoId)) d.promoId = '';
  const minDate = today();
  // A date kept from an earlier day (e.g. the page was left open) moves up to today;
  // a past date the requester typed stays, with its error message.
  if (d.date && d.date < minDate && !S.formErrors?.date) d.date = minDate;
  const lockedBranch = profileBranch();
  if (lockedBranch) d.branch = lockedBranch;
  const branches = S.branches.includes(d.branch) || !d.branch ? S.branches : [...S.branches, d.branch];
  const e = (k) => (S.formErrors?.[k] ? 'has-error' : '');

  return `<section class="card form-card">
    <div class="card-head">
      <img src="mascot.svg" alt="" class="card-mascot">
      <div><h2>Request Freebies</h2>
      <p class="muted">Choose what to request, then enter how many of each freebie your branch needs. Fields marked <span class="req">*</span> are required.</p></div>
    </div>
    <form data-form="request" class="form-grid" novalidate>
      <div class="field ${e('kind')}">
        <label for="f-kind">Request ${req(true)}</label>
        <select id="f-kind" data-draft="kind" required ${errAttr('kind')}>
          <option value="">Select</option>
          <option value="promo" ${d.kind === 'promo' ? 'selected' : ''}>Promo Program</option>
          <option value="freebie" ${d.kind === 'freebie' ? 'selected' : ''}>Freebie</option>
          <option value="marketing" ${d.kind === 'marketing' ? 'selected' : ''}>Marketing Materials</option>
        </select>
        ${fieldError('kind')}
      </div>
      <div class="field ${e('promoId')}">
        ${d.kind === 'promo' ? `
          <label for="f-promo">Promo Program ${req(true)}</label>
          <select id="f-promo" data-draft="promoId" required ${errAttr('promoId')}>
            <option value="">Select a promo program</option>
            ${promos.map((p) => `<option value="${esc(p.id)}" ${p.id === d.promoId ? 'selected' : ''}>${esc(p.name)}${period(p) ? ` (${esc(period(p))})` : ''}</option>`).join('')}
          </select>
          ${promos.length ? '' : '<p class="hint warn">No active promo programs right now. Choose "Freebie" instead.</p>'}
          ${fieldError('promoId')}`
        : d.kind === 'freebie' ? '<label>&nbsp;</label><p class="hint kind-hint">All freebies are listed below.</p>'
          : d.kind === 'marketing' ? '<label>&nbsp;</label><p class="hint kind-hint">All marketing materials are listed below.</p>' : ''}
      </div>
      <div class="field ${e('name')}">
        <label for="f-name">Name of Requester ${req(true)}</label>
        <input id="f-name" data-draft="name" value="${esc(d.name)}" placeholder="Full name" autocomplete="name" required ${errAttr('name')}>
        ${fieldError('name')}
      </div>
      <div class="field ${e('branch')}">
        <label for="f-branch">Branch ${req(true)}</label>
        ${lockedBranch ? `
        <div class="locked-field">
          <input id="f-branch" value="${esc(lockedBranch)}" readonly aria-readonly="true" aria-describedby="branch-lock-hint">
          <span class="lock-icon" aria-hidden="true">🔒</span>
        </div>
        <p class="hint" id="branch-lock-hint">Set in your profile, so it can’t be changed here.</p>` : `
        <select id="f-branch" data-draft="branch" required ${errAttr('branch')}>
          <option value="">Select your branch</option>
          ${branches.map((b) => `<option ${b === d.branch ? 'selected' : ''}>${esc(b)}</option>`).join('')}
        </select>
        ${fieldError('branch')}
        ${S.branches.length ? '' : '<p class="hint warn">No branches yet. The Ads &amp; Promo team adds them in Settings.</p>'}`}
      </div>
      <div class="field ${e('date')}">
        <label for="f-date">Requested Date ${req(true)}</label>
        <input id="f-date" type="date" data-draft="date" value="${esc(d.date)}" min="${minDate}" required ${errAttr('date')}>
        ${fieldError('date')}
      </div>
      <div class="field">
        <label for="f-email">Google account</label>
        <input id="f-email" value="${esc(S.user.email)}" disabled>
      </div>
      <div class="field span-2 ${e('items')}">
        <label>Freebies ${req(true)}</label>
        ${freebiesPicker(d)}
        ${fieldError('items')}
      </div>
      <div class="field span-2">
        <label for="f-notes">Purpose / Notes <span class="opt">(optional)</span></label>
        <textarea id="f-notes" data-draft="notes" rows="3" placeholder="e.g. For the Dec 20 raffle draw at our branch">${esc(d.notes)}</textarea>
      </div>
      <div class="form-actions span-2">
        <button type="button" class="btn btn-ghost" data-action="reset-draft">Clear form</button>
        <button class="btn btn-primary" ${S.busy ? 'disabled' : ''}>${S.busy ? 'Submitting…' : 'Submit Request'}</button>
      </div>
    </form>
  </section>`;
}

function stockBadge(stock) {
  const n = Number(stock) || 0;
  if (n <= 0) return '<span class="stock stock-out">Out of stock</span>';
  if (n <= CONFIG.lowStockThreshold) return `<span class="stock stock-low">${n} left</span>`;
  return `<span class="stock">${n} left</span>`;
}

function freebiesPicker(d) {
  if (!d.kind) return '<div class="empty-inline">Choose what to request above: a Promo Program, a Freebie or Marketing Materials.</div>';
  if (d.kind === 'promo' && !d.promoId) return '<div class="empty-inline">Select a promo program to see its freebies.</div>';
  const items = draftFreebies(d);
  if (!items.length) {
    return `<div class="empty-inline">${{ promo: 'This promo has no freebies listed yet.', freebie: 'No freebies are available yet.', marketing: 'No marketing materials are available yet.' }[d.kind]}</div>`;
  }
  return `<div class="freebies"${anim('picker', `${d.kind}|${d.promoId}`)}>${items.map((it) => {
    const stock = Number(it.stock) || 0;
    const q = d.qty[it.id] || 0;
    return `<div class="freebie ${stock <= 0 ? 'is-out' : ''} ${q > 0 ? 'is-picked' : ''}">
      <div class="freebie-info"><span class="freebie-name">${esc(it.name)}</span>
        <span class="freebie-meta">${stockBadge(stock)}${it.unit ? ` <span class="muted small">${esc(it.unit)}</span>` : ''}</span>
        ${d.kind !== 'promo' ? `<span class="freebie-cat">${esc(freebieCategory(it))}</span>` : ''}</div>
      <div class="qty">
        <button type="button" class="qty-btn" data-action="qty" data-item="${esc(it.id)}" data-step="-1" ${q <= 0 ? 'disabled' : ''} aria-label="Less ${esc(it.name)}">−</button>
        <input id="qty-${esc(it.id)}" type="number" inputmode="numeric" min="0" max="${stock}" value="${q}" data-qty="${esc(it.id)}" ${stock <= 0 ? 'disabled' : ''} aria-label="Quantity of ${esc(it.name)}">
        <button type="button" class="qty-btn" data-action="qty" data-item="${esc(it.id)}" data-step="1" ${q >= stock ? 'disabled' : ''} aria-label="More ${esc(it.name)}">+</button>
      </div>
    </div>`;
  }).join('')}</div>`;
}

async function submitRequest() {
  const d = S.draft;
  if (profileBranch()) d.branch = profileBranch(); // the saved branch always wins
  const promo = d.kind === 'promo' ? activePromos().find((p) => p.id === d.promoId) : null;
  const errors = {};
  if (!d.kind) errors.kind = 'Choose Promo Program, Freebie or Marketing Materials.';
  else if (d.kind === 'promo' && !promo) errors.promoId = 'Select a promo program.';
  if (!d.name.trim()) errors.name = 'Enter the requester’s name.';
  if (!d.branch) errors.branch = 'Branch is required.';
  if (!d.date) errors.date = 'Requested date is required.';
  else if (d.date < today()) errors.date = 'The requested date can’t be in the past. Pick today or a later date.';
  const items = [];
  for (const it of draftFreebies(d)) {
    const q = Math.floor(Number(d.qty[it.id]) || 0);
    if (q <= 0) continue;
    if (q > (Number(it.stock) || 0)) { errors.items = `Only ${Number(it.stock) || 0} "${it.name}" left. Lower the quantity.`; break; }
    items.push({ itemId: it.id, name: it.name, unit: it.unit || '', qty: q });
  }
  if (!errors.items && d.kind && (d.kind !== 'promo' || promo) && !items.length) errors.items = 'Enter a quantity for at least one freebie.';
  S.formErrors = errors;
  if (Object.keys(errors).length) {
    render();
    const first = ['kind', 'promoId', 'name', 'branch', 'date', 'items'].find((k) => errors[k]);
    const el = { kind: 'f-kind', promoId: 'f-promo', name: 'f-name', branch: 'f-branch', date: 'f-date' }[first];
    const target = el ? document.getElementById(el) : document.querySelector('.freebies input:not(:disabled)');
    target?.focus();
    target?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
    return toast('Please complete the required fields.', 'error');
  }

  S.busy = true; render();
  const started = Date.now();
  showLoading();
  try {
    await store.createRequest({
      requestType: d.kind,
      promoId: promo ? promo.id : d.kind === 'marketing' ? MARKETING_ID : FREEBIE_ID,
      promoName: promo ? promo.name : d.kind === 'marketing' ? MARKETING_NAME : FREEBIE_NAME,
      requesterName: d.name.trim(), requesterEmail: S.user.email,
      branch: d.branch, requestedDate: d.date, items, notes: d.notes.trim(),
      status: 'Pending', acknowledged: false, acknowledgedBy: '', acknowledgedAt: null,
      remarks: '', statusBy: '', statusAt: null,
      history: [{ at: Date.now(), by: S.user.email, action: 'Submitted' }],
    });
    await sleep(Math.max(0, 900 - (Date.now() - started))); // let the animation be seen
    loadingDone();
    await sleep(1500);
    S.draft = { ...d, kind: '', promoId: '', qty: {}, notes: '' }; // keep name/branch/date for next time
    S.tab = 'mine';
  } catch (e) { onErr(e); } finally { hideLoading(); S.busy = false; render(); }
  return undefined;
}

// ------------------------------------------------------------ my requests
function ackBadge(r) {
  return r.acknowledged
    ? `<span class="ack on" title="${esc(`Acknowledged by ${r.acknowledgedBy || 'Ads & Promo'}${r.acknowledgedAt ? ` · ${fmtTime(r.acknowledgedAt)}` : ''}`)}">✓ Acknowledged</span>`
    : '<span class="ack">Awaiting acknowledgement</span>';
}
const pill = (s) => `<span class="pill pill-${lc(s)}">${esc(s)}</span>`;

function myRequestsView() {
  const list = [...S.myRequests].sort(byNewest);
  if (!list.length) {
    return `<section class="card empty"><img src="mascot.svg" alt="" class="empty-mascot">
      <h2>No requests yet</h2><p class="muted">Requests you submit will appear here with their status.</p>
      <button class="btn btn-primary" data-action="tab" data-tab="new">Request freebies</button></section>`;
  }
  return `<div class="section-head"><h2>My Requests</h2><span class="muted">${list.length} request${list.length === 1 ? '' : 's'}</span></div>
  <div class="req-list"${anim('my-list')}>${list.map((r) => `
    <article class="card req-card${flash(`st:${r.id}:${r.status}`) ? ' card-flash' : ''}"${flash(`st:${r.id}:${r.status}`)}>
      <div class="req-top">
        <div><h3>${esc(r.promoName)}</h3>
          <p class="muted small">${esc(fmtDate(r.requestedDate))} · ${esc(r.branch)} · ${esc(r.requesterName)}</p></div>
        <div class="req-status">${pill(r.status)}${ackBadge(r)}</div>
      </div>
      <ul class="req-items">${(r.items || []).map((i) => `<li><b>${i.qty}</b> ${esc(i.name)}</li>`).join('')}</ul>
      ${r.notes ? `<p class="small"><span class="muted">Notes:</span> ${esc(r.notes)}</p>` : ''}
      ${r.remarks ? `<p class="small remarks"><span class="muted">Remarks from Ads &amp; Promo:</span> ${esc(r.remarks)}</p>` : ''}
    </article>`).join('')}</div>`;
}

// ------------------------------------------------------------ dashboard
function filteredRequests() {
  const f = S.filters;
  const q = lc(f.q);
  return S.requests.filter((r) => (!f.promo || r.promoId === f.promo)
    && (!f.branch || r.branch === f.branch)
    && (!f.status || r.status === f.status)
    && (!f.ack || (f.ack === 'yes') === !!r.acknowledged)
    && (!q || lc([r.requesterName, r.requesterEmail, r.branch, r.promoName, r.notes, itemsText(r.items)].join(' ')).includes(q)))
    .sort(byNewest);
}

const STATUS_ACTIONS = {
  Pending: [['Approved', 'Approve', 'btn-primary'], ['Declined', 'Decline', 'btn-danger-ghost']],
  Approved: [['Released', 'Mark released', 'btn-accent'], ['Pending', 'Undo', 'btn-ghost']],
  Released: [['Approved', 'Undo', 'btn-ghost']],
  Declined: [['Pending', 'Reopen', 'btn-ghost']],
};

function dashboardView() {
  const all = S.requests;
  const count = (fn) => all.filter(fn).length;
  const stats = [
    ['Needs acknowledgement', count((r) => !r.acknowledged && r.status !== 'Declined'), 'stat-alert', { ack: 'no', status: '' }],
    ['Pending', count((r) => r.status === 'Pending'), '', { status: 'Pending', ack: '' }],
    ['Approved', count((r) => r.status === 'Approved'), '', { status: 'Approved', ack: '' }],
    ['Released', count((r) => r.status === 'Released'), '', { status: 'Released', ack: '' }],
    ['Declined', count((r) => r.status === 'Declined'), '', { status: 'Declined', ack: '' }],
  ];
  const low = [...S.freebies].sort(byName).filter((f) => (Number(f.stock) || 0) <= CONFIG.lowStockThreshold);
  const branches = [...S.branches, ...[...new Set(all.map((r) => r.branch))].filter((b) => b && !S.branches.includes(b)).sort()];
  const promos = [...S.promos].sort(byName);
  const known = new Set(promos.map((p) => p.id));
  for (const r of all) if (!known.has(r.promoId)) { known.add(r.promoId); promos.push({ id: r.promoId, name: r.promoName }); }
  const rows = filteredRequests();
  const f = S.filters;
  const anyFilter = Object.values(f).some(Boolean);

  const statAnim = anim('stats');
  return `<div class="stats">${stats.map(([label, n, cls, flt]) => `
      <button class="stat ${cls}" data-action="stat" data-flt='${esc(JSON.stringify(flt))}'><span class="stat-n"${statAnim ? ` data-count="${n}"` : ''}>${n}</span><span class="stat-l">${label}</span></button>`).join('')}
  </div>
  ${low.length ? `<div class="alert"><b>Low stock:</b> ${low.map((i) => `${esc(i.name)}: <b>${Number(i.stock) || 0}</b>`).join(' · ')}
    <button class="link" data-action="tab" data-tab="inventory">Update stock →</button></div>` : ''}
  <section class="card">
    <div class="toolbar">
      <input id="flt-q" type="search" data-filter="q" value="${esc(f.q)}" placeholder="Search name, branch, freebie…">
      <select id="flt-promo" data-filter="promo"><option value="">All promos</option>${promos.map((p) => `<option value="${esc(p.id)}" ${f.promo === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select>
      <select id="flt-branch" data-filter="branch"><option value="">All branches</option>${branches.map((b) => `<option ${f.branch === b ? 'selected' : ''}>${esc(b)}</option>`).join('')}</select>
      <select id="flt-status" data-filter="status"><option value="">All statuses</option>${STATUSES.map((s) => `<option ${f.status === s ? 'selected' : ''}>${s}</option>`).join('')}</select>
      <select id="flt-ack" data-filter="ack"><option value="">Acknowledged?</option><option value="no" ${f.ack === 'no' ? 'selected' : ''}>Not acknowledged</option><option value="yes" ${f.ack === 'yes' ? 'selected' : ''}>Acknowledged</option></select>
      ${anyFilter ? '<button class="btn btn-ghost btn-sm" data-action="clear-filters">Clear</button>' : ''}
      <span class="spacer"></span>
      <button class="btn btn-accent btn-sm" data-action="goto-add-freebie">+ Add freebie / material</button>
      <button class="btn btn-ghost btn-sm" data-action="export" ${rows.length && !S.exporting ? '' : 'disabled'} title="Exports the requests shown below">${S.exporting ? 'Exporting…' : 'Export to Excel'}</button>
    </div>
    ${rows.length ? `<div class="table-wrap"><table class="table">
      <thead><tr><th class="c-ack" title="Acknowledged">✓</th><th>Requested Date</th><th>Requester</th><th>Branch</th><th>Promo</th><th>Freebies</th><th>Status</th><th class="c-actions">Actions</th></tr></thead>
      <tbody${anim('dash-rows', JSON.stringify({ ...f, q: '' }))}>${rows.map(rowView).join('')}</tbody></table></div>`
    : `<div class="empty-inline">${all.length ? 'No requests match these filters.' : 'No requests yet. They appear here as soon as a branch submits one.'}</div>`}
  </section>`;
}

function rowView(r) {
  const ackTitle = r.acknowledged ? `Acknowledged by ${r.acknowledgedBy || '—'} · ${fmtTime(r.acknowledgedAt)}` : 'Mark as acknowledged';
  const fl = flash(`new:${r.id}`);
  return `<tr class="${r.acknowledged ? '' : 'unack'}${fl ? ' row-flash' : ''}"${fl}>
    <td class="c-ack"><label class="check${flashes.has(`ack:${r.id}`) && flash(`ack:${r.id}`, 500) ? ' just-checked' : ''}" title="${esc(ackTitle)}"><input type="checkbox" data-change="ack" data-id="${esc(r.id)}" ${r.acknowledged ? 'checked' : ''} aria-label="Acknowledged"><span></span></label></td>
    <td><b>${esc(fmtDate(r.requestedDate))}</b><div class="sub">sent ${esc(fmtTime(r.createdAt))}</div></td>
    <td>${esc(r.requesterName)}<div class="sub">${esc(r.requesterEmail)}</div></td>
    <td>${esc(r.branch)}</td>
    <td>${esc(r.promoName)}</td>
    <td><ul class="cell-items">${(r.items || []).map((i) => `<li><b>${i.qty}</b> ${esc(i.name)}</li>`).join('')}</ul>${r.notes ? `<div class="sub" title="${esc(r.notes)}">“${esc(r.notes.length > 60 ? `${r.notes.slice(0, 60)}…` : r.notes)}”</div>` : ''}</td>
    <td>${pill(r.status)}${r.statusBy ? `<div class="sub">by ${esc(r.statusBy.split('@')[0])}</div>` : ''}${r.remarks ? `<div class="sub" title="${esc(r.remarks)}">Remarks: ${esc(r.remarks)}</div>` : ''}</td>
    <td class="c-actions">${(STATUS_ACTIONS[r.status] || []).map(([to, label, cls]) => `<button class="btn btn-sm ${cls}" data-action="status" data-id="${esc(r.id)}" data-status="${to}">${label}</button>`).join('')}<button class="icon-btn del-btn" data-action="delete-request" data-id="${esc(r.id)}" title="Delete request" aria-label="Delete request from ${esc(r.requesterName)}"><svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true"><path fill="currentColor" d="M9 3h6l1 2h4v2H4V5h4l1-2zm-3 6h12l-1 12H7L6 9zm4 2v8h2v-8h-2zm4 0v8h2v-8h-2z"/></svg></button></td>
  </tr>`;
}

async function changeStatus(id, status) {
  const r = S.requests.find((x) => x.id === id);
  if (!r) return;
  let remarks;
  if (status === 'Declined') {
    remarks = await ask({
      title: 'Decline this request?',
      details: [['Requester', `${r.requesterName} · ${r.branch}`], ['Request', r.promoName], ['Freebies', itemsText(r.items)]],
      note: 'Its freebies will be returned to stock. The requester will see your reason.',
      input: { label: 'Reason for declining', value: r.remarks || '', placeholder: 'e.g. Out of stock until January' },
      confirmLabel: 'Decline request', tone: 'danger',
    });
    if (remarks === null) return;
  }
  try {
    await store.changeStatus(id, status, S.user.email, remarks);
    const msg = {
      Approved: r.status === 'Released' ? 'Release undone' : 'Request approved',
      Released: 'Marked as released',
      Declined: 'Request declined. Its freebies were returned to stock.',
      Pending: r.status === 'Declined' ? 'Request reopened. Its freebies were deducted from stock again.' : 'Approval undone',
    };
    toast(msg[status]);
  } catch (e) { onErr(e); }
}

async function deleteRequest(id) {
  const r = S.requests.find((x) => x.id === id);
  if (!r) return;
  const stockNote = {
    Pending: 'Its freebies will be returned to stock.',
    Approved: 'Its freebies will be returned to stock (approved but not yet released).',
    Released: 'Stock will NOT change, because these freebies were already released.',
    Declined: 'Stock will not change (it was already returned when the request was declined).',
  }[r.status] || '';
  const ok = await ask({
    title: 'Delete this request?',
    message: 'This permanently removes the request. The deletion is recorded in the Activity Log.',
    details: [['Requester', `${r.requesterName} · ${r.branch}`], ['Request', r.promoName], ['Freebies', itemsText(r.items)], ['Status', r.status]],
    note: stockNote, confirmLabel: 'Delete request', tone: 'danger',
  });
  if (!ok) return;
  try {
    await store.deleteRequest(id);
    toast('Request deleted. Recorded in the Activity Log.');
  } catch (e) { onErr(e); }
}

// ------------------------------------------------------------ activity log
const LOG_STYLE = {
  Submitted: 'pending', Acknowledged: 'approved', Approved: 'approved', Released: 'released',
  Declined: 'declined', Deleted: 'declined', 'Freebie deleted': 'declined', 'Marketing material deleted': 'declined', 'Promo deleted': 'declined',
  'Account deleted': 'declined', 'Account restored': 'approved',
};
const LOG_PAGE = 500;

function filteredLogs() {
  const f = S.logFilters;
  const q = lc(f.q);
  const from = f.from ? new Date(`${f.from}T00:00:00`).getTime() : 0;
  const to = f.to ? new Date(`${f.to}T23:59:59.999`).getTime() : Infinity;
  return S.logs.filter((l) => (!f.type || l.type === f.type)
    && (!f.action || l.action === f.action)
    && l.at >= from && l.at <= to
    && (!q || lc([l.byName, l.by, l.action, l.requester, l.requesterEmail, l.branch, l.promo, l.items, l.note].join(' ')).includes(q)));
}

function logView() {
  const f = S.logFilters;
  const rows = filteredLogs();
  const actions = [...new Set(S.logs.map((l) => l.action))].sort();
  const any = Object.values(f).some(Boolean);
  return `<div class="section-head">
      <div><h2>Activity Log</h2><p class="muted small">Every request, inventory and account change, newest first. Entries can't be edited or deleted.</p></div>
    </div>
    <section class="card">
      <div class="toolbar">
        <input id="log-q" type="search" data-lfilter="q" value="${esc(f.q)}" placeholder="Search person, branch, freebie…">
        <select id="log-type" data-lfilter="type">
          <option value="">All activity</option>
          <option value="request" ${f.type === 'request' ? 'selected' : ''}>Requests only</option>
          <option value="inventory" ${f.type === 'inventory' ? 'selected' : ''}>Inventory only</option>
          <option value="account" ${f.type === 'account' ? 'selected' : ''}>Accounts only</option>
        </select>
        <select id="log-action" data-lfilter="action"><option value="">All actions</option>${actions.map((a) => `<option ${f.action === a ? 'selected' : ''}>${esc(a)}</option>`).join('')}</select>
        <label class="date-filter">From <input type="date" id="log-from" data-lfilter="from" value="${esc(f.from)}"></label>
        <label class="date-filter">To <input type="date" id="log-to" data-lfilter="to" value="${esc(f.to)}"></label>
        ${any ? '<button class="btn btn-ghost btn-sm" data-action="log-clear">Clear</button>' : ''}
        <span class="spacer"></span>
        <span class="muted small">${rows.length.toLocaleString()} entr${rows.length === 1 ? 'y' : 'ies'}</span>
        <button class="btn btn-ghost btn-sm" data-action="log-export" ${rows.length && !S.exporting ? '' : 'disabled'}>${S.exporting ? 'Exporting…' : 'Export to Excel'}</button>
      </div>
      ${rows.length ? `<div class="table-wrap"><table class="table log-table">
        <thead><tr><th>When</th><th>Done by</th><th>Action</th><th>Request</th><th>Details</th></tr></thead>
        <tbody>${rows.slice(0, LOG_PAGE).map((l) => `<tr>
          <td class="nowrap">${esc(fmtTime(l.at))}<div class="sub">${esc(new Date(l.at).getFullYear())}</div></td>
          <td>${esc(l.byName || l.by)}${l.byName ? `<div class="sub">${esc(l.by)}</div>` : ''}</td>
          <td><span class="pill pill-${LOG_STYLE[l.action] || 'neutral'}">${esc(l.action)}</span></td>
          <td>${l.type === 'inventory' ? '<span class="muted small">Inventory</span>'
            : l.type === 'account' ? `<span class="muted small">Account</span><div><b>${esc(l.requester)}</b>${l.branch ? ` · ${esc(l.branch)}` : ''}</div><div class="sub">${esc(l.requesterEmail)}</div>`
            : `<b>${esc(l.requester)}</b> · ${esc(l.branch)}<div class="sub">${esc(l.promo)}${l.requestedDate ? ` · requested ${esc(fmtDate(l.requestedDate))}` : ''}</div>`}</td>
          <td>${l.items ? `<div>${esc(l.items)}</div>` : ''}${l.note ? `<div class="sub wrap">${esc(l.note)}</div>` : ''}</td>
        </tr>`).join('')}</tbody></table></div>
        ${rows.length > LOG_PAGE ? `<p class="muted small center">Showing the newest ${LOG_PAGE} of ${rows.length.toLocaleString()}. Narrow the filters, or export to Excel to see all.</p>` : ''}`
        : `<div class="empty-inline">${S.logs.length ? 'No log entries match these filters.' : 'No activity yet.'}</div>`}
    </section>`;
}

async function exportLog() {
  const rows = filteredLogs();
  if (!rows.length) return;
  S.exporting = true; render();
  try {
    const [ExcelJS, { buildLogWorkbook }] = await Promise.all([loadExcelJS(), import('./export-excel.js')]);
    const f = S.logFilters;
    const filters = [
      f.type && ({ request: 'Requests only', inventory: 'Inventory only', account: 'Accounts only' }[f.type]), f.action,
      f.from && `from ${f.from}`, f.to && `to ${f.to}`, f.q && `search "${f.q}"`,
    ].filter(Boolean).join(', ');
    const wb = buildLogWorkbook(ExcelJS, rows, { exportedBy: S.user.name || S.user.email, filters });
    await downloadWorkbook(wb, `BUGEMCO-Freebies-Activity-Log-${today()}.xlsx`);
    toast(`Exported ${rows.length} log entr${rows.length === 1 ? 'y' : 'ies'} to Excel`);
  } catch (e) { onErr(e); } finally { S.exporting = false; render(); }
}

async function downloadWorkbook(wb, filename) {
  const buf = await wb.xlsx.writeBuffer();
  const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

// Loads ExcelJS from a CDN the first time someone exports.
let excelLib;
function loadExcelJS() {
  if (window.ExcelJS) return Promise.resolve(window.ExcelJS);
  excelLib ||= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js';
    s.onload = () => resolve(window.ExcelJS);
    s.onerror = () => { excelLib = null; reject(new Error('Could not load the Excel exporter. Check your internet connection and try again.')); };
    document.head.appendChild(s);
  });
  return excelLib;
}

function filterSummary() {
  const f = S.filters;
  const parts = [];
  if (f.promo) parts.push(S.promos.find((p) => p.id === f.promo)?.name || S.requests.find((r) => r.promoId === f.promo)?.promoName || 'promo');
  if (f.branch) parts.push(f.branch);
  if (f.status) parts.push(f.status);
  if (f.ack) parts.push(f.ack === 'yes' ? 'Acknowledged' : 'Not acknowledged');
  if (f.q) parts.push(`search "${f.q}"`);
  return parts.join(', ');
}

async function exportExcel() {
  const rows = filteredRequests();
  if (!rows.length) return;
  S.exporting = true; render();
  try {
    const [ExcelJS, { buildWorkbook }] = await Promise.all([loadExcelJS(), import('./export-excel.js')]);
    const wb = buildWorkbook(ExcelJS, rows, S.freebies, S.promos, {
      exportedBy: S.user.name || S.user.email,
      filters: filterSummary(),
      pendingQty: pendingQty(),
      lowStock: CONFIG.lowStockThreshold,
    });
    await downloadWorkbook(wb, `BUGEMCO-Freebies-Requests-${today()}.xlsx`);
    toast(`Exported ${rows.length} request${rows.length === 1 ? '' : 's'} to Excel`);
  } catch (e) { onErr(e); } finally { S.exporting = false; render(); }
}

async function exportInventory() {
  if (!S.freebies.length) return;
  S.exporting = true; render();
  try {
    const [ExcelJS, { buildInventoryWorkbook }] = await Promise.all([loadExcelJS(), import('./export-excel.js')]);
    const wb = buildInventoryWorkbook(ExcelJS, S.freebies, S.promos, {
      exportedBy: S.user.name || S.user.email,
      pendingQty: pendingQty(),
      lowStock: CONFIG.lowStockThreshold,
      typeOrder: materialTypes(),
    });
    await downloadWorkbook(wb, `BUGEMCO-Inventory-${today()}.xlsx`);
    toast(`Downloaded the inventory: ${S.freebies.length} item${S.freebies.length === 1 ? '' : 's'}`);
  } catch (e) { onErr(e); } finally { S.exporting = false; render(); }
}

// ------------------------------------------------------------ inventory
const freebieById = (id) => S.freebies.find((f) => f.id === id);
const promoFreebies = (p) => (p?.freebieIds || []).map(freebieById).filter(Boolean);
const promosUsing = (fid) => S.promos.filter((p) => (p.freebieIds || []).includes(fid));

function pendingQty() {
  const m = {};
  for (const r of S.requests) {
    if (r.status !== 'Pending') continue;
    for (const i of r.items || []) m[i.itemId] = (m[i.itemId] || 0) + i.qty;
  }
  return m;
}

function invDraft(id) {
  if (!S.invDrafts[id]) {
    const p = S.promos.find((x) => x.id === id);
    if (!p) return null;
    S.invDrafts[id] = { ...JSON.parse(JSON.stringify(p)), freebieIds: [...(p.freebieIds || [])] };
  }
  return S.invDrafts[id];
}

function frDraft(id) {
  if (!S.frDrafts[id]) {
    const f = freebieById(id);
    if (!f) return null;
    S.frDrafts[id] = { name: f.name, unit: f.unit || '', stock: f.stock, _base: Number(f.stock) || 0 };
  }
  return S.frDrafts[id];
}

function inventoryView() {
  const drafts = Object.values(S.invDrafts).filter((d) => d.isNew && d.id !== S.qaPromoId);
  const promos = [...drafts, ...[...S.promos].sort(byName).map((p) => S.invDrafts[p.id] || p)];
  return `<div class="section-head">
      <div><h2>Freebies/Marketing Materials</h2><p class="muted small">Updates live. Each new request is deducted from <b>Stock left</b> as soon as it is submitted. Declining a request puts its freebies back.</p></div>
      <button class="btn btn-accent" id="inv-export" data-action="inv-export" ${S.freebies.length && !S.exporting ? '' : 'disabled'} title="Excel file of all freebies and marketing materials, grouped by category and by promo program">${S.exporting ? 'Preparing…' : '⬇ Download inventory (Excel)'}</button>
    </div>
    ${quickAddView()}
    ${freebieListView()}
    <div class="section-head promo-section-head">
      <div><h2>Promo programs</h2><p class="muted small">Tick which freebies or marketing materials branches can request under each promo. Everything can also be requested directly with <b>Freebie</b> or <b>Marketing Materials</b> on the request form. To add a promo program, choose <b>Add Promo Program</b> in <b>What would you like to add?</b> above.</p></div>
    </div>
    ${promos.length ? promos.map(promoCard).join('') : `<section class="card empty"><img src="mascot.svg" alt="" class="empty-mascot"><h2>No promo programs yet</h2><p class="muted">Choose <b>Add Promo Program</b> in <b>What would you like to add?</b> above, then tick its freebies.</p></section>`}`;
}

function quickAddView() {
  const k = S.keep;
  const kind = k['qa-kind'] || '';
  const fields = kind === 'freebie' ? `
      <div class="qa-grid">
        <div class="field"><label for="qa-name">Freebie name <span class="req">*</span></label>
          <input id="qa-name" data-keep value="${esc(k['qa-name'])}" placeholder="e.g. Umbrella, Rice (5 kg)" required></div>
        <div class="field"><label for="qa-unit">Unit</label>
          <input id="qa-unit" data-keep value="${esc(k['qa-unit'])}" placeholder="pcs"></div>
        <div class="field"><label for="qa-stock">How many left <span class="req">*</span></label>
          <input id="qa-stock" type="number" min="0" step="1" inputmode="numeric" data-keep value="${esc(k['qa-stock'])}" placeholder="0" required></div>
        <button class="btn btn-primary">+ Add freebie</button>
      </div>
      <p class="muted small qa-note">New freebies go under <b>Other Freebies</b>. To offer one under a promo program, tick it in that promo below.</p>`
    : kind === 'marketing' ? `
      <div class="qa-grid qa-grid-mm">
        <div class="field"><label for="qa-name">Marketing material name <span class="req">*</span></label>
          <input id="qa-name" data-keep value="${esc(k['qa-name'])}" placeholder="e.g. Holiday Sale Tarpaulin" required></div>
        <div class="field"><div class="label-row"><label for="qa-type">Type <span class="req">*</span></label>
          <button type="button" class="link small" id="types-toggle" data-action="types-toggle" aria-expanded="${S.editTypes}" aria-controls="types-editor">${S.editTypes ? 'Done' : 'Edit types'}</button></div>
          <select id="qa-type" data-keep required>
            <option value="">Select type</option>
            ${materialTypes().map((t) => `<option ${k['qa-type'] === t ? 'selected' : ''}>${esc(t)}</option>`).join('')}
          </select></div>
        <div class="field"><label for="qa-details">Size / specs <span class="opt">(optional)</span></label>
          <input id="qa-details" data-keep value="${esc(k['qa-details'])}" placeholder="e.g. 3 x 6 ft, A4, full colour"></div>
        <div class="field"><label for="qa-unit">Unit</label>
          <input id="qa-unit" data-keep value="${esc(k['qa-unit'])}" placeholder="pcs"></div>
        <div class="field"><label for="qa-stock">How many left <span class="req">*</span></label>
          <input id="qa-stock" type="number" min="0" step="1" inputmode="numeric" data-keep value="${esc(k['qa-stock'])}" placeholder="0" required></div>
        <button class="btn btn-primary">+ Add marketing material</button>
      </div>
      ${S.editTypes ? typesEditorView() : ''}
      <p class="muted small qa-note">Branches can request it under <b>Marketing Materials</b> on the request form.</p>`
    : '';
  const qaPromo = kind === 'promo' ? S.invDrafts[S.qaPromoId] : null;
  return `<section class="card quick-add">
    <form data-form="quick-add" novalidate>
      <div class="qa-top">
        <h3>Add freebies, marketing materials or promo programs</h3>
        <div class="field qa-kind"><label for="qa-kind">What would you like to add? <span class="req">*</span></label>
          <select id="qa-kind" data-keep>
            <option value="">Select</option>
            <option value="freebie" ${kind === 'freebie' ? 'selected' : ''}>Add Freebie</option>
            <option value="marketing" ${kind === 'marketing' ? 'selected' : ''}>Add Marketing Materials</option>
            <option value="promo" ${kind === 'promo' ? 'selected' : ''}>Add Promo Program</option>
          </select></div>
      </div>
      ${fields}
    </form>
    ${qaPromo ? `<div class="qa-promo">${promoCard(qaPromo)}
      <p class="muted small qa-note">Name the promo, set its period, tick the freebies or marketing materials branches can request under it, then click <b>Add promo program</b>.</p></div>` : ''}
  </section>`;
}

// ------------------------------------------------------- marketing material types
const materialTypes = () => S.materialTypes || MATERIAL_TYPES;

function typesEditorView() {
  const list = materialTypes();
  return `<div class="types-editor" id="types-editor">
    <p class="small muted">Types in the <b>Type</b> drop-down. Removing a type doesn’t change materials that already use it.</p>
    <ul class="types-list">${list.map((t, i) => `<li class="type-chip">
      <span>${esc(t)}</span>
      <button type="button" class="icon-btn" id="type-rename-${i}" data-action="type-rename" data-i="${i}" title="Rename" aria-label="Rename ${esc(t)}">✎</button>
      <button type="button" class="icon-btn" id="type-remove-${i}" data-action="type-remove" data-i="${i}" title="Remove" aria-label="Remove ${esc(t)}">×</button>
    </li>`).join('') || '<li class="muted small">No types yet. Add one below.</li>'}</ul>
    <div class="inline-form">
      <input id="qa-newtype" data-keep value="${esc(S.keep['qa-newtype'])}" placeholder="New type, e.g. Calendar" aria-label="New type name">
      <button type="button" class="btn btn-primary btn-sm" data-action="type-add">Add type</button>
    </div>
  </div>`;
}

async function saveTypes(list, focusId) {
  const before = S.materialTypes;
  S.materialTypes = list; render();
  try { await store.saveSettings('materialTypes', { list }); } catch (e) { S.materialTypes = before; render(); onErr(e); }
  document.getElementById(focusId)?.focus();
}

function cleanType(v, list, skip = -1) {
  const name = String(v || '').trim();
  if (!name) { toast('Type a name for the type.', 'error'); return ''; }
  if (list.some((t, i) => i !== skip && lc(t) === lc(name))) { toast(`"${name}" is already in the list.`, 'error'); return ''; }
  return name;
}

async function addType() {
  const list = materialTypes();
  const name = cleanType(S.keep['qa-newtype'], list);
  if (!name) return;
  S.keep['qa-newtype'] = '';
  await saveTypes([...list, name], 'qa-newtype');
  toast(`Added "${name}" to the Type list.`);
}

// Turns "Add Promo Program" on or off in the add menu.
function setQuickAddKind(kind) {
  if (kind === 'promo' && !S.invDrafts[S.qaPromoId]) {
    const id = `new-${uid()}`;
    S.invDrafts[id] = { id, isNew: true, name: '', active: true, startDate: '', endDate: '', freebieIds: [] };
    S.qaPromoId = id;
  }
  if (kind !== 'promo' && S.qaPromoId) { delete S.invDrafts[S.qaPromoId]; S.qaPromoId = null; }
  if (kind !== 'marketing') S.editTypes = false;
  S.keep['qa-kind'] = kind;
}

async function quickAdd() {
  const k = S.keep;
  const kind = k['qa-kind'];
  if (!kind) return toast('Choose what you would like to add.', 'error');
  if (kind === 'marketing' && !k['qa-type']) return toast('Select the type of marketing material.', 'error');
  const raw = String(k['qa-stock'] ?? '').trim();
  let f;
  try {
    f = validateFreebie({ name: k['qa-name'], unit: k['qa-unit'], stock: raw === '' ? NaN : Number(raw) }, S.freebies);
  } catch (e) { return toast(e.message, 'error'); }
  if (kind === 'marketing') Object.assign(f, { kind: 'marketing', materialType: k['qa-type'], details: String(k['qa-details'] || '').trim() });
  else f.kind = 'freebie';
  try {
    await store.addFreebie(f);
    for (const key of ['qa-name', 'qa-unit', 'qa-stock', 'qa-type', 'qa-details']) k[key] = '';
    toast(kind === 'marketing'
      ? `Added ${f.name} to Marketing Materials. Branches can request it now.`
      : `Added ${f.name} under Other Freebies. Branches can request it now.`);
    render();
    document.getElementById('qa-name')?.focus();
  } catch (e) { onErr(e); }
  return undefined;
}

function freebieListView() {
  const pend = pendingQty();
  const dirty = Object.keys(S.frDrafts).length > 0;
  const show = S.invFilter || 'all';
  const all = [...S.freebies].sort(byName);
  const counts = { all: all.length, freebie: all.filter((f) => !isMarketing(f)).length, marketing: all.filter(isMarketing).length };
  const list = all.filter((f) => show === 'all' || (show === 'marketing') === isMarketing(f));
  const chip = (key, label) => `<button class="seg ${show === key ? 'on' : ''}" data-action="inv-filter" data-f="${key}" aria-pressed="${show === key}">${label} <span>${counts[key]}</span></button>`;
  return `<section class="card freebie-list ${dirty ? 'dirty' : ''}">
    <div class="list-head">
      <h3>All freebies &amp; marketing materials</h3>
      <div class="segs" role="group" aria-label="Show">${chip('all', 'All')}${chip('freebie', 'Freebies')}${chip('marketing', 'Marketing Materials')}</div>
    </div>
    ${list.length ? `<div class="table-wrap"><table class="table inv-table">
      <thead><tr><th>Item</th><th>Type</th><th>Unit</th><th>Available in</th><th class="num" title="Already deducted from Stock left, waiting for approval">On pending requests</th><th class="num">Stock left</th><th></th></tr></thead>
      <tbody>${list.map((f0) => {
        const f = { ...f0, ...(S.frDrafts[f0.id] || {}) };
        const id = esc(f.id);
        const stock = Number(f.stock);
        const lvl = !(stock > 0) ? 'out' : stock <= CONFIG.lowStockThreshold ? 'low' : '';
        const used = promosUsing(f.id);
        const pq = pend[f.id] || 0;
        const mm = isMarketing(f0);
        return `<tr>
          <td><input id="fr-${id}-name" data-fr="${id}" data-ffield="name" value="${esc(f.name)}" aria-label="Name"></td>
          <td>${mm ? `<span class="tag tag-mm">Marketing</span><div class="sub">${esc(f0.materialType || '')}${f0.details ? ` · ${esc(f0.details)}` : ''}</div>` : '<span class="tag">Freebie</span>'}</td>
          <td><input class="unit" id="fr-${id}-unit" data-fr="${id}" data-ffield="unit" value="${esc(f.unit || '')}" placeholder="pcs" aria-label="Unit"></td>
          <td>${used.length ? used.map((p) => `<span class="tag ${p.active === false ? 'tag-off' : ''}">${esc(p.name)}</span>`).join(' ')
            : mm ? '<span class="tag tag-other" title="Branches can request it under Marketing Materials">Marketing Materials</span>'
              : '<span class="tag tag-other" title="Branches can request it under Freebie">Other Freebies</span>'}</td>
          <td class="num">${pq ? `<b>${pq}</b>` : '<span class="muted">0</span>'}</td>
          <td class="num"><input class="stock-input ${lvl}" type="number" min="0" step="1" id="fr-${id}-stock" data-fr="${id}" data-ffield="stock" value="${esc(f.stock ?? '')}" aria-label="Stock left for ${esc(f.name)}"></td>
          <td><button class="icon-btn" data-action="fr-delete" data-id="${id}" title="Delete" aria-label="Delete ${esc(f.name)}">×</button></td>
        </tr>`;
      }).join('')}</tbody>
    </table></div>
    <div class="promo-actions"><span class="spacer"></span>
      <button class="btn btn-ghost btn-sm show-dirty" data-action="fr-cancel">Discard</button>
      <button class="btn btn-primary btn-sm show-dirty" data-action="fr-save">Save changes</button>
    </div>` : `<div class="empty-inline">${all.length ? 'Nothing in this category yet.' : 'Nothing added yet. Use the form above.'}</div>`}
  </section>`;
}

async function saveFreebies() {
  const ids = Object.keys(S.frDrafts);
  const updates = [];
  for (const id of ids) {
    const d = S.frDrafts[id];
    const live = freebieById(id);
    if (!live) continue;
    const others = S.freebies.filter((f) => f.id !== id).map((f) => ({ name: S.frDrafts[f.id]?.name ?? f.name }));
    let v;
    try { v = validateFreebie({ name: d.name, unit: d.unit, stock: d.stock === '' ? NaN : Number(d.stock) }, others); } catch (e) { return toast(e.message, 'error'); }
    const changes = [];
    if (v.name !== live.name) changes.push(`renamed "${live.name}" → "${v.name}"`);
    if (v.unit !== (live.unit || '')) changes.push(`unit ${live.unit || '—'} → ${v.unit}`);
    if (v.stock !== (Number(live.stock) || 0)) changes.push(`stock ${Number(live.stock) || 0} → ${v.stock}`);
    if (changes.length) updates.push([id, v, live, `${v.name}: ${changes.join(', ')}`, kindLabel(live)]);
  }
  const moved = updates.filter(([id, , live]) => (Number(live.stock) || 0) !== S.frDrafts[id]._base);
  if (moved.length && !(await ask({
    title: 'Stock changed while you were editing',
    message: 'Someone changed the stock in the meantime, for example a branch just submitted a request. Saving will replace the latest numbers with yours.',
    details: moved.map(([id, v, l]) => [l.name, `now ${Number(l.stock) || 0} → yours ${v.stock}`]),
    confirmLabel: 'Save my numbers', cancelLabel: 'Go back', tone: 'warn',
  }))) return undefined;
  try {
    await Promise.all(updates.map(([id, v, , note, label]) => store.saveFreebie(id, v, note, label)));
    S.frDrafts = {};
    toast('Freebies saved');
    render();
  } catch (e) { onErr(e); }
  return undefined;
}

function promoCard(p) {
  const dirty = !!S.invDrafts[p.id];
  const pid = esc(p.id);
  const fid = (s) => `inv-${pid}-${s}`;
  const chosen = new Set(p.freebieIds || []);
  const all = [...S.freebies].sort(byName);
  return `<section class="card promo-card ${dirty ? 'dirty' : ''} ${p.active === false ? 'inactive' : ''}" data-promo="${pid}">
    <div class="promo-head">
      <input class="promo-name" id="${fid('name')}" data-inv="${pid}" data-field="name" value="${esc(p.name)}" placeholder="Promo program name" aria-label="Promo program name">
      <label class="switch"><input type="checkbox" id="${fid('active')}" data-inv="${pid}" data-field="active" ${p.active !== false ? 'checked' : ''}><span class="switch-ui"></span><span class="switch-l">${p.active !== false ? 'Active' : 'Inactive'}</span></label>
    </div>
    <div class="promo-dates">
      <label>Promo period <input type="date" id="${fid('start')}" data-inv="${pid}" data-field="startDate" value="${esc(p.startDate || '')}"></label>
      <span>to</span>
      <input type="date" id="${fid('end')}" data-inv="${pid}" data-field="endDate" value="${esc(p.endDate || '')}" aria-label="End date">
    </div>
    <p class="small muted pick-label">Freebies branches can request (${chosen.size} of ${all.length}):</p>
    ${all.length ? `<div class="pick-grid">${all.map((f) => `
      <label class="pick ${chosen.has(f.id) ? 'on' : ''}">
        <input type="checkbox" id="${fid(`pick-${esc(f.id)}`)}" data-inv="${pid}" data-pick="${esc(f.id)}" ${chosen.has(f.id) ? 'checked' : ''}>
        <span class="pick-name">${esc(f.name)}${isMarketing(f) ? ' <span class="tag tag-mm">Marketing</span>' : ''}</span>${stockBadge(f.stock)}
      </label>`).join('')}</div>` : '<div class="empty-inline">Add freebies above first.</div>'}
    <div class="promo-actions">
      <span class="spacer"></span>
      ${p.isNew ? '' : `<button class="btn btn-danger-ghost btn-sm" data-action="inv-delete" data-promo="${pid}">Delete promo</button>`}
      <button class="btn btn-ghost btn-sm show-dirty" data-action="inv-cancel" data-promo="${pid}">Discard</button>
      <button class="btn btn-primary btn-sm show-dirty" data-action="inv-save" data-promo="${pid}">${p.isNew ? 'Add promo program' : 'Save changes'}</button>
    </div>
  </section>`;
}

async function savePromoDraft(id) {
  const d = S.invDrafts[id];
  if (!d) return undefined;
  if (!String(d.name || '').trim()) return toast('Give the promo program a name.', 'error');
  try {
    await store.savePromo({
      ...(d.isNew ? {} : { id }),
      name: d.name.trim(), active: d.active !== false,
      startDate: d.startDate || '', endDate: d.endDate || '',
      freebieIds: d.freebieIds.filter((x) => freebieById(x)),
    }, {
      action: d.isNew ? 'Promo added' : 'Promo updated',
      note: `${d.name.trim()}${d.active === false ? ' (inactive)' : ''}: ${d.freebieIds.map((x) => freebieById(x)?.name).filter(Boolean).join(', ') || 'no freebies'}`,
    });
    delete S.invDrafts[id];
    if (id === S.qaPromoId) { S.qaPromoId = null; S.keep['qa-kind'] = ''; }
    toast(d.isNew ? `Added the promo program "${d.name.trim()}".` : 'Promo program saved');
    render();
  } catch (e) { onErr(e); }
  return undefined;
}

// ------------------------------------------------------------ settings
function settingsView() {
  const k = S.keep;
  const fixed = [
    ...CONFIG.superAdmins.map((e) => [e, 'Super Admin']),
    ...CONFIG.monitors.map((e) => [e, 'Monitor']),
  ];
  return `<div class="settings-grid">
    <section class="card">
      <h2>Branches</h2>
      <div class="branch-head">
        <p class="muted small">These appear, in this order, in the Branch drop-downs. Drag <span aria-hidden="true">⠿</span> or use the arrows to arrange them.</p>
        ${S.branches.length > 1 ? '<button class="btn btn-ghost btn-sm" data-action="branch-sort">Sort A–Z</button>' : ''}
      </div>
      <ol class="list branch-list">${S.branches.map((b, i) => `<li class="branch-item" draggable="true" data-bi="${i}">
          <span class="drag-handle" title="Drag to move" aria-hidden="true">⠿</span>
          <span class="branch-no">${i + 1}.</span>
          <span class="branch-name">${esc(b)}</span>
          <button class="icon-btn move-btn" id="bmove-up-${i}" data-action="branch-move" data-i="${i}" data-dir="-1" ${i === 0 ? 'disabled' : ''} title="Move up" aria-label="Move ${esc(b)} up">↑</button>
          <button class="icon-btn move-btn" id="bmove-down-${i}" data-action="branch-move" data-i="${i}" data-dir="1" ${i === S.branches.length - 1 ? 'disabled' : ''} title="Move down" aria-label="Move ${esc(b)} down">↓</button>
          <button class="icon-btn" data-action="branch-remove" data-i="${i}" title="Remove" aria-label="Remove ${esc(b)}">×</button>
        </li>`).join('') || '<li class="muted">No branches yet.</li>'}</ol>
      <form class="inline-form" data-form="branch-add">
        <input id="set-branch" data-keep value="${esc(k['set-branch'])}" placeholder="e.g. Valencia Branch" aria-label="New branch name">
        <button class="btn btn-primary btn-sm">Add branch</button>
      </form>
    </section>
    <section class="card">
      <h2>Staff accounts</h2>
      <p class="muted small">Staff can see every request, tick acknowledgements, approve or decline, and update stock.${isSuper() ? '' : ' Only the Super Admin can change this list.'}</p>
      <ul class="list">
        ${fixed.map(([e, r]) => `<li><span>${esc(e)}</span><span class="role role-${r === 'Super Admin' ? 'super' : 'monitor'}">${r}</span></li>`).join('')}
        ${S.extraStaff.map((e, i) => `<li><span>${esc(e)}</span><span class="role role-monitor">Monitor</span>${isSuper() ? `<button class="icon-btn" data-action="staff-remove" data-i="${i}" title="Remove" aria-label="Remove ${esc(e)}">×</button>` : ''}</li>`).join('')}
      </ul>
      ${isSuper() ? `<form class="inline-form" data-form="staff-add">
        <input id="set-staff" type="email" data-keep value="${esc(k['set-staff'])}" placeholder="name@gmail.com" aria-label="Staff email">
        <button class="btn btn-primary btn-sm">Add monitor</button>
      </form>` : ''}
    </section>
    ${accountsView()}
    ${store.mode === 'demo' ? `<section class="card">
      <h2>Demo data</h2><p class="muted small">Restore the sample promos, branches and requests.</p>
      <button class="btn btn-danger-ghost btn-sm" data-action="demo-reset">Reset demo data</button>
    </section>` : ''}
  </div>`;
}

// ------------------------------------------------------------ requester accounts
function accountsView() {
  const q = lc(S.keep['acct-q']);
  const reqsOf = (e) => S.requests.filter((r) => lc(r.requesterEmail) === lc(e));
  const branchRank = (b) => { const i = S.branches.indexOf(b); return i < 0 ? S.branches.length : i; };
  const all = S.accounts.filter((a) => !isStaffEmail(a.email))
    .sort((a, b) => branchRank(a.branch) - branchRank(b.branch) || String(a.name).localeCompare(String(b.name)));
  const list = all.filter((a) => !q || lc([a.name, a.email, a.branch].join(' ')).includes(q));
  const removed = [...S.removed].sort((a, b) => (b.removedAt || 0) - (a.removedAt || 0));
  return `<section class="card accounts-card">
    <div class="list-head">
      <div><h2>Requester accounts</h2>
      <p class="muted small">Everyone who set up a profile to request freebies. Deleting an account signs that person out and stops them from making requests. Their past requests stay in the records.</p></div>
      ${all.length > 5 ? `<input id="acct-q" type="search" data-keep value="${esc(S.keep['acct-q'])}" placeholder="Search name, email, branch…" aria-label="Search requester accounts">` : ''}
    </div>
    ${list.length ? `<div class="table-wrap"><table class="table acct-table">
      <thead><tr><th>Requester</th><th>Branch</th><th class="num">Requests</th><th class="num">Pending</th><th></th></tr></thead>
      <tbody>${list.map((a) => {
        const rs = reqsOf(a.email);
        const pend = rs.filter((r) => r.status === 'Pending').length;
        return `<tr>
          <td><b>${esc(a.name || '—')}</b><div class="sub">${esc(a.email)}</div></td>
          <td>${esc(a.branch || '—')}</td>
          <td class="num">${rs.length}</td>
          <td class="num">${pend ? `<span class="pill pill-pending">${pend}</span>` : '0'}</td>
          <td class="num"><button class="btn btn-danger-ghost btn-sm" id="acct-del-${esc(a.email)}" data-action="acct-delete" data-email="${esc(a.email)}">Delete account</button></td>
        </tr>`;
      }).join('')}</tbody></table></div>`
      : `<div class="empty-inline">${all.length ? 'No accounts match your search.' : 'No requester accounts yet. They appear here once someone signs in and sets up their profile.'}</div>`}
    ${removed.length ? `<h3 class="removed-head">Deleted accounts (${removed.length})</h3>
      <p class="muted small">These Google accounts can’t use the system. Restore one to let that person sign in and set up a new profile.</p>
      <ul class="list removed-list">${removed.map((a) => `<li>
        <span><b>${esc(a.name || a.email)}</b>${a.branch ? ` · ${esc(a.branch)}` : ''}<span class="sub">${esc(a.email)} · deleted ${esc(fmtTime(a.removedAt))}</span></span>
        <button class="btn btn-ghost btn-sm" id="acct-restore-${esc(a.email)}" data-action="acct-restore" data-email="${esc(a.email)}">Restore</button>
      </li>`).join('')}</ul>` : ''}
  </section>`;
}

async function deleteAccount(email) {
  const a = S.accounts.find((x) => x.email === email);
  if (!a || isStaffEmail(email)) return;
  const rs = S.requests.filter((r) => lc(r.requesterEmail) === lc(email));
  const pend = rs.filter((r) => r.status === 'Pending').length;
  if (!(await ask({
    title: 'Delete this requester account?',
    details: [['Name', a.name], ['Branch', a.branch], ['Email', a.email], ['Requests', `${rs.length}${pend ? ` (${pend} pending)` : ''}`]],
    note: `They will be signed out and can’t sign in or make requests again unless you restore the account. ${rs.length === 1 ? 'Their 1 past request stays' : `Their ${rs.length} past requests stay`} in the records${pend ? '; delete pending ones on the Dashboard if they are no longer needed' : ''}.`,
    confirmLabel: 'Delete account', tone: 'danger',
  }))) return;
  try {
    await store.deleteAccount(a, `${rs.length} past request${rs.length === 1 ? '' : 's'} kept${pend ? `, ${pend} pending` : ''}`);
    toast(`Deleted the account of ${a.name || a.email}.`);
  } catch (e) { onErr(e); }
}

async function restoreAccount(email) {
  const a = S.removed.find((x) => x.email === email);
  if (!a) return;
  if (!(await ask({
    title: 'Restore this account?', details: [['Name', a.name], ['Branch', a.branch], ['Email', a.email]],
    note: 'They can sign in again. They will be asked to set up their name and branch.', confirmLabel: 'Restore',
  }))) return;
  try { await store.restoreAccount(a); toast(`Restored the account of ${a.name || a.email}.`); } catch (e) { onErr(e); }
}

// ------------------------------------------------------------ branch order
function moveItem(list, from, to) {
  const out = [...list];
  const [x] = out.splice(from, 1);
  out.splice(to, 0, x);
  return out;
}
async function saveBranchOrder(list) {
  if (list.join('\u0000') === S.branches.join('\u0000')) return;
  const before = S.branches;
  S.branches = list; // show the new order right away
  render();
  try { await store.saveSettings('branches', { list }); } catch (e) { S.branches = before; render(); onErr(e); }
}

let dragFrom = null;
$app.addEventListener('dragstart', (e) => {
  const li = e.target.closest?.('.branch-item');
  if (!li) return;
  dragFrom = Number(li.dataset.bi);
  li.classList.add('dragging');
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/plain', String(dragFrom));
});
$app.addEventListener('dragover', (e) => {
  const li = e.target.closest?.('.branch-item');
  if (!li || dragFrom === null) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'move';
  $app.querySelectorAll('.branch-item.drop-before, .branch-item.drop-after').forEach((x) => x.classList.remove('drop-before', 'drop-after'));
  const r = li.getBoundingClientRect();
  li.classList.add(e.clientY < r.top + r.height / 2 ? 'drop-before' : 'drop-after');
});
$app.addEventListener('drop', (e) => {
  const li = e.target.closest?.('.branch-item');
  if (!li || dragFrom === null) return;
  e.preventDefault();
  const over = Number(li.dataset.bi);
  const after = li.classList.contains('drop-after');
  let to = over + (after ? 1 : 0);
  if (dragFrom < to) to -= 1;
  const from = dragFrom;
  dragFrom = null;
  saveBranchOrder(moveItem(S.branches, from, to));
});
$app.addEventListener('dragend', () => {
  dragFrom = null;
  $app.querySelectorAll('.branch-item').forEach((x) => x.classList.remove('dragging', 'drop-before', 'drop-after'));
});

// ------------------------------------------------------------ events
$app.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-action]');
  if (!el) return;
  const { action } = el.dataset;
  const pid = el.dataset.promo;

  switch (action) {
    case 'signin': store.signIn().catch(onErr); break;
    case 'signout':
      if (await ask({
        title: 'Sign out?',
        message: S.removedMe ? 'You will leave the Freebies Request System.' : 'You will need to sign in with your Google account again to use the Freebies Request System.',
        details: [['Signed in as', S.user?.email]],
        confirmLabel: 'Sign out', cancelLabel: 'Stay signed in',
      })) store.signOut().catch(onErr);
      break;
    case 'profile-open': S.editingProfile = true; S.pfError = ''; delete S.keep['pf-name']; delete S.keep['pf-branch']; render(); break;
    case 'profile-close': S.editingProfile = false; S.pfError = ''; delete S.keep['pf-name']; delete S.keep['pf-branch']; render(); break;
    case 'demo-fill':
      S.keep['demo-email'] = el.dataset.email;
      S.keep['demo-name'] = el.dataset.name;
      render();
      break;
    case 'tab': S.tab = el.dataset.tab; render(); window.scrollTo({ top: 0 }); break;
    case 'goto-add-freebie':
      S.tab = 'inventory';
      render();
      window.scrollTo({ top: 0 });
      (document.getElementById('qa-name') || document.getElementById('qa-kind'))?.focus();
      break;
    case 'reset-draft': S.draft = null; S.formErrors = {}; render(); break;
    case 'qty': {
      const it = freebieById(el.dataset.item);
      if (!it) break;
      const next = (S.draft.qty[it.id] || 0) + Number(el.dataset.step);
      S.draft.qty[it.id] = Math.max(0, Math.min(Number(it.stock) || 0, next));
      if (S.formErrors?.items) delete S.formErrors.items;
      render();
      break;
    }
    case 'stat': Object.assign(S.filters, { promo: '', branch: '', q: '' }, JSON.parse(el.dataset.flt)); render(); break;
    case 'clear-filters': S.filters = { q: '', promo: '', branch: '', status: '', ack: '' }; render(); break;
    case 'status': changeStatus(el.dataset.id, el.dataset.status); break;
    case 'delete-request': deleteRequest(el.dataset.id); break;
    case 'log-clear': S.logFilters = { q: '', action: '', type: '', from: '', to: '' }; render(); break;
    case 'log-export': exportLog(); break;
    case 'export': exportExcel(); break;
    case 'inv-export': exportInventory(); break;

    case 'inv-cancel':
      delete S.invDrafts[pid];
      if (pid === S.qaPromoId) { S.qaPromoId = null; S.keep['qa-kind'] = ''; }
      render(); break;
    case 'types-toggle':
      S.editTypes = !S.editTypes; render();
      document.getElementById(S.editTypes ? 'qa-newtype' : 'types-toggle')?.focus();
      break;
    case 'type-add': await addType(); break;
    case 'type-rename': {
      const i = Number(el.dataset.i);
      const list = materialTypes();
      const v = await ask({
        title: 'Rename this type?', details: [['Type', list[i]]],
        input: { label: 'New name', value: list[i], required: true, single: true }, confirmLabel: 'Rename',
        note: 'Materials that already use the old name keep it.',
      });
      if (v === null) break;
      const name = cleanType(v, list, i);
      if (!name || name === list[i]) break;
      if (S.keep['qa-type'] === list[i]) S.keep['qa-type'] = name;
      await saveTypes(list.map((t, j) => (j === i ? name : t)), `type-rename-${i}`);
      break;
    }
    case 'type-remove': {
      const i = Number(el.dataset.i);
      const list = materialTypes();
      const used = S.freebies.filter((f) => isMarketing(f) && f.materialType === list[i]).length;
      if (!(await ask({
        title: 'Remove this type?', details: [['Type', list[i]]],
        note: used ? `${used} marketing material${used === 1 ? ' already uses' : 's already use'} it and will keep it.` : 'No marketing materials use it yet.',
        confirmLabel: 'Remove type', tone: 'danger',
      }))) break;
      if (S.keep['qa-type'] === list[i]) S.keep['qa-type'] = '';
      const next = list.filter((_, j) => j !== i);
      await saveTypes(next, next.length ? `type-remove-${Math.min(i, next.length - 1)}` : 'qa-newtype');
      break;
    }
    case 'inv-save': savePromoDraft(pid); break;
    case 'inv-delete': {
      const p = S.promos.find((x) => x.id === pid);
      if (!p || !(await ask({
        title: 'Delete this promo program?', details: [['Promo program', p.name]],
        note: 'The freebies and existing requests are kept.', confirmLabel: 'Delete promo', tone: 'danger',
      }))) break;
      try { await store.deletePromo(pid, p.name); delete S.invDrafts[pid]; toast('Promo program deleted'); } catch (err) { onErr(err); }
      break;
    }
    case 'fr-cancel': S.frDrafts = {}; render(); break;
    case 'inv-filter': S.invFilter = el.dataset.f; render(); break;
    case 'fr-save': saveFreebies(); break;
    case 'fr-delete': {
      const f = freebieById(el.dataset.id);
      if (!f) break;
      const pending = S.requests.some((r) => r.status === 'Pending' && (r.items || []).some((i) => i.itemId === f.id));
      if (!(await ask({
        title: `Delete this ${kindLabel(f).toLowerCase()}?`,
        message: 'It will be removed from the list and from every promo program.',
        details: [[kindLabel(f), f.name], ['Stock left', `${Number(f.stock) || 0} ${f.unit || ''}`.trim()]],
        note: pending ? 'Some pending requests include it. Approving those still works, but declining them can\'t return it to stock.' : '',
        confirmLabel: 'Delete', tone: 'danger',
      }))) break;
      try {
        await store.deleteFreebie(f.id, promosUsing(f.id).map((p) => p.id), `${f.name} (had ${Number(f.stock) || 0} in stock)`, kindLabel(f));
        delete S.frDrafts[f.id];
        Object.values(S.invDrafts).forEach((d) => { d.freebieIds = d.freebieIds.filter((x) => x !== f.id); });
        toast(`${f.name} deleted`);
      } catch (err) { onErr(err); }
      break;
    }

    case 'branch-move': {
      const i = Number(el.dataset.i);
      const j = i + Number(el.dataset.dir);
      if (j < 0 || j >= S.branches.length) break;
      const focusId = `bmove-${Number(el.dataset.dir) < 0 ? 'up' : 'down'}-${j}`;
      await saveBranchOrder(moveItem(S.branches, i, j));
      // keep the keyboard on the same branch so it can be moved again
      (document.getElementById(focusId)?.disabled ? document.getElementById(`bmove-${Number(el.dataset.dir) < 0 ? 'down' : 'up'}-${j}`) : document.getElementById(focusId))?.focus();
      break;
    }
    case 'branch-sort':
      await saveBranchOrder([...S.branches].sort((a, b) => a.localeCompare(b, 'en', { numeric: true, sensitivity: 'base' })));
      toast('Branches sorted A–Z');
      break;
    case 'branch-remove': {
      const b = S.branches[Number(el.dataset.i)];
      if (!(await ask({
        title: 'Remove this branch?', details: [['Branch', b]],
        note: 'Past requests and profiles keep their branch name.', confirmLabel: 'Remove branch', tone: 'danger',
      }))) break;
      store.saveSettings('branches', { list: S.branches.filter((_, i) => i !== Number(el.dataset.i)) }).catch(onErr);
      break;
    }
    case 'acct-delete': await deleteAccount(el.dataset.email); break;
    case 'acct-restore': await restoreAccount(el.dataset.email); break;
    case 'staff-remove': {
      const em = S.extraStaff[Number(el.dataset.i)];
      if (!(await ask({
        title: 'Remove this staff account?', details: [['Account', em]],
        note: 'They will no longer see the Dashboard, inventory or Activity Log.', confirmLabel: 'Remove', tone: 'danger',
      }))) break;
      store.saveSettings('roles', { staff: S.extraStaff.filter((x) => x !== em) }).catch(onErr);
      break;
    }
    case 'demo-reset':
      if (await ask({
        title: 'Reset all demo data?', message: 'Sample promos, freebies, branches, requests and the log will be restored. Your demo changes will be lost.',
        confirmLabel: 'Reset demo', tone: 'danger',
      })) { store.resetDemo(); S.invDrafts = {}; S.frDrafts = {}; toast('Demo data restored'); }
      break;
    default: break;
  }
});

$app.addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.target.dataset.form;
  if (form === 'request') return submitRequest();
  if (form === 'profile') return saveProfile();
  if (form === 'demo-login') {
    return store.signIn({ email: S.keep['demo-email'], name: S.keep['demo-name'] }).catch(onErr);
  }
  if (form === 'branch-add') {
    const v = String(S.keep['set-branch'] || '').trim();
    if (!v) return undefined;
    if (S.branches.some((b) => lc(b) === lc(v))) return toast('That branch is already listed.', 'error');
    try {
      await store.saveSettings('branches', { list: [...S.branches, v] });
      S.keep['set-branch'] = '';
      toast(`Added ${v}`);
    } catch (err) { onErr(err); }
    return undefined;
  }
  if (form === 'quick-add') return document.activeElement?.id === 'qa-newtype' ? addType() : quickAdd();
  if (form === 'staff-add') {
    const v = lc(S.keep['set-staff']);
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)) return toast('Enter a valid email address.', 'error');
    if ([...CONFIG.superAdmins, ...CONFIG.monitors, ...S.extraStaff].map(lc).includes(v)) return toast('That account is already staff.', 'error');
    try {
      await store.saveSettings('roles', { staff: [...S.extraStaff, v] });
      S.keep['set-staff'] = '';
      toast(`${v} is now a Monitor`);
    } catch (err) { onErr(err); }
  }
  return undefined;
});

function onField(e) {
  const t = e.target;
  const ds = t.dataset;
  if ('keep' in ds) {
    S.keep[t.id] = t.value;
    if (S.pfError && t.id.startsWith('pf-') && e.type === 'change') { S.pfError = ''; render(); }
    if (t.id === 'acct-q') { render(); return; }
    if (t.id === 'qa-kind' && e.type === 'change') {
      setQuickAddKind(t.value); render();
      (document.getElementById('qa-name') || document.getElementById(`inv-${S.qaPromoId}-name`))?.focus();
    }
    return;
  }

  if (ds.draft) {
    S.draft[ds.draft] = t.value;
    const hadError = S.formErrors?.[ds.draft];
    if (hadError) delete S.formErrors[ds.draft];
    if (e.type === 'change' && ds.draft === 'kind') { S.draft.promoId = ''; S.draft.qty = {}; delete S.formErrors?.promoId; delete S.formErrors?.items; render(); return; }
    if (e.type === 'change' && ds.draft === 'date' && t.value && t.value < today()) {
      S.formErrors = { ...S.formErrors, date: 'The requested date can’t be in the past. Pick today or a later date.' }; render(); document.getElementById('f-date')?.focus(); return;
    }
    if (e.type === 'change' && ds.draft === 'promoId') { S.draft.qty = {}; delete S.formErrors?.items; render(); return; }
    if (hadError) render(); // remove the red message as soon as the field is fixed
    return;
  }
  if (ds.qty) {
    const it = freebieById(ds.qty);
    const max = Number(it?.stock) || 0;
    let v = Math.floor(Number(t.value) || 0);
    if (e.type === 'change') {
      v = Math.max(0, Math.min(max, v));
      if (Number(t.value) > max) toast(`Only ${max} "${it.name}" left.`, 'error');
      S.draft.qty[ds.qty] = v;
      if (S.formErrors?.items) delete S.formErrors.items;
      render();
    } else {
      S.draft.qty[ds.qty] = Math.max(0, v);
    }
    return;
  }
  if (ds.lfilter) {
    S.logFilters[ds.lfilter] = t.value;
    render();
    return;
  }
  if (ds.filter) {
    S.filters[ds.filter] = t.value;
    render();
    return;
  }
  if (ds.inv) {
    const d = invDraft(ds.inv);
    if (!d) return;
    if (ds.pick) {
      if (e.type !== 'change') return;
      d.freebieIds = t.checked ? [...new Set([...d.freebieIds, ds.pick])] : d.freebieIds.filter((x) => x !== ds.pick);
      render();
      return;
    }
    d[ds.field] = t.type === 'checkbox' ? t.checked : t.value;
    t.closest('.promo-card')?.classList.add('dirty');
    if (e.type === 'change' && t.type === 'checkbox') render();
    return;
  }
  if (ds.fr) {
    const d = frDraft(ds.fr);
    if (!d) return;
    d[ds.ffield] = ds.ffield === 'stock' ? (t.value === '' ? '' : Number(t.value)) : t.value;
    t.closest('.freebie-list')?.classList.add('dirty');
    return;
  }
  if (ds.change === 'ack' && e.type === 'change') {
    const on = t.checked;
    if (on) flashes.set(`ack:${ds.id}`, now());
    store.setAcknowledged(ds.id, on, S.requests.find((r) => r.id === ds.id) || {}).then(() => toast(on ? 'Marked as acknowledged' : 'Acknowledgement removed')).catch((err) => { t.checked = !on; onErr(err); });
  }
}
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && S.editingProfile && !needsProfile()) { S.editingProfile = false; S.pfError = ''; render(); }
});
$app.addEventListener('input', onField);
$app.addEventListener('change', onField);
