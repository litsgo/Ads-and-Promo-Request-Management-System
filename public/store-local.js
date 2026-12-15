// Demo store: same interface as store-firebase.js, but keeps everything in
// this browser's localStorage. Used until Firebase is configured.
import {
  computeStatusChange, stockChanges, qtyMap, statusAction, requestSummary, stockText, deleteStockChanges, kindLabel,
} from './logic.js';

const KEY = 'bugemco-freebies-demo-v2'; // v2 = shared freebie list
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now() + Math.random())).replace(/-/g, '').slice(0, 16);
const clone = (o) => (o == null ? o : JSON.parse(JSON.stringify(o)));

function seed() {
  const day = 86400000;
  const iso = (offset) => new Date(Date.now() + offset * day).toISOString().slice(0, 10);
  const freebies = [
    { id: 'f-mug', name: 'Mug', unit: 'pcs', stock: 120 },
    { id: 'f-rice', name: 'Rice (5 kg)', unit: 'sacks', stock: 40 },
    { id: 'f-pillow', name: 'Neck Pillow', unit: 'pcs', stock: 8 },
    { id: 'f-umbrella', name: 'Umbrella', unit: 'pcs', stock: 0 },
    { id: 'f-bag', name: 'Eco Bag', unit: 'pcs', stock: 100 },
    { id: 'f-tumbler', name: 'Tumbler', unit: 'pcs', stock: 25 },
    { id: 'm-tarp', kind: 'marketing', materialType: 'Tarpaulin', details: '3 x 6 ft', name: 'Holiday Sale Tarpaulin', unit: 'pcs', stock: 15 },
    { id: 'm-flyer', kind: 'marketing', materialType: 'Flyer', details: 'A5, full colour', name: 'Product Price List Flyer', unit: 'pads', stock: 60 },
  ];
  const req = (o) => ({
    notes: '', status: 'Pending', acknowledged: false, acknowledgedBy: '', acknowledgedAt: null,
    remarks: '', statusBy: '', statusAt: null, ...o, qtyById: qtyMap(o.items),
    history: [{ at: o.createdAt, by: o.requesterEmail, action: 'Submitted' }],
  });
  const requests = [
      req({
        id: uid(), promoId: 'p-holiday', promoName: 'Holiday Raffle Promo 2026',
        requesterName: 'Juan Dela Cruz', requesterEmail: 'requester.sample@gmail.com',
        branch: 'Sample Branch A', requestedDate: iso(-1), createdAt: Date.now() - day,
        items: [{ itemId: 'f-mug', name: 'Mug', unit: 'pcs', qty: 20 }, { itemId: 'f-rice', name: 'Rice (5 kg)', unit: 'sacks', qty: 5 }],
        notes: 'For the weekend raffle draw.',
      }),
      req({
        id: uid(), promoId: 'p-anniv', promoName: 'Anniversary Sale Promo',
        requesterName: 'Maria Santos', requesterEmail: 'maria.sample@gmail.com',
        branch: 'Sample Branch B', requestedDate: iso(-3), createdAt: Date.now() - 3 * day,
        items: [{ itemId: 'f-bag', name: 'Eco Bag', unit: 'pcs', qty: 30 }],
        acknowledged: true, acknowledgedBy: 'msmanaran.bugemco@gmail.com', acknowledgedAt: Date.now() - 2 * day,
      }),
  ];
  const logs = [
    ...requests.map((r) => ({ id: uid(), type: 'request', action: 'Submitted', ...requestSummary(r), note: '', by: r.requesterEmail, byName: r.requesterName, at: r.createdAt })),
    { id: uid(), type: 'request', action: 'Acknowledged', ...requestSummary(requests[1]), note: '', by: 'msmanaran.bugemco@gmail.com', byName: 'M.S. Manaran', at: Date.now() - 2 * day },
  ];
  return {
    users: {
      'requester.sample@gmail.com': { email: 'requester.sample@gmail.com', name: 'Juan Dela Cruz', branch: 'Sample Branch A', updatedAt: Date.now() - 5 * day },
      'maria.sample@gmail.com': { email: 'maria.sample@gmail.com', name: 'Maria Santos', branch: 'Sample Branch B', updatedAt: Date.now() - 4 * day },
    },
    removedUsers: {},
    logs,
    freebies,
    promos: [
      { id: 'p-holiday', name: 'Holiday Raffle Promo 2026', active: true, startDate: '2026-12-01', endDate: '2027-01-15',
        freebieIds: ['f-mug', 'f-rice', 'f-pillow', 'f-umbrella'] },
      { id: 'p-anniv', name: 'Anniversary Sale Promo', active: true, startDate: '2026-11-15', endDate: '2026-12-31',
        freebieIds: ['f-umbrella', 'f-bag', 'f-tumbler', 'f-mug'] },
    ],
    settings: {
      branches: { list: ['Main Office', 'Sample Branch A', 'Sample Branch B', 'Sample Branch C'] },
      roles: { staff: [] },
    },
    requests,
  };
}

export function createLocalStore() {
  const listeners = new Set();
  let db = load();

  function load() {
    try {
      const v = JSON.parse(localStorage.getItem(KEY));
      if (v && v.freebies) { v.logs ||= []; v.users ||= {}; v.removedUsers ||= {}; return v; }
    } catch { /* fall through to seed */ }
    const s = seed();
    localStorage.setItem(KEY, JSON.stringify(s));
    return s;
  }
  function commit() {
    localStorage.setItem(KEY, JSON.stringify(db));
    listeners.forEach((fn) => fn());
  }
  // Keep several open tabs in sync (e.g. requester in one, monitor in another).
  window.addEventListener('storage', (e) => {
    if (e.key === KEY) { db = load(); listeners.forEach((fn) => fn()); }
  });
  function watch(fn) {
    listeners.add(fn);
    queueMicrotask(fn);
    return () => listeners.delete(fn);
  }
  const freebieMap = (ids) => Object.fromEntries(ids.map((id) => [id, db.freebies.find((f) => f.id === id) || null]));
  function applyStock(stock) {
    for (const [id, n] of Object.entries(stock || {})) db.freebies.find((f) => f.id === id).stock = n;
  }

  function log(e) {
    db.logs.push({ id: uid(), type: 'request', note: '', ...e, by: user?.email || '', byName: user?.name || '', at: Date.now() });
  }

  const USER_KEY = `${KEY}:user`;
  let user = JSON.parse(sessionStorage.getItem(USER_KEY) || 'null');
  let authCb = null;

  return {
    mode: 'demo',

    onAuth(cb) { authCb = cb; queueMicrotask(() => cb(user)); return () => { authCb = null; }; },
    async signIn({ email, name }) {
      const e = String(email || '').trim().toLowerCase();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) throw new Error('Enter a valid email address.');
      user = { email: e, name: (name || '').trim() || e.split('@')[0], photo: '' };
      sessionStorage.setItem(USER_KEY, JSON.stringify(user));
      authCb?.(user);
    },
    async signOut() { user = null; sessionStorage.removeItem(USER_KEY); authCb?.(null); },

    watchFreebies: (cb) => watch(() => cb(clone(db.freebies))),
    watchPromos: (cb) => watch(() => cb(clone(db.promos))),
    watchSettings: (name, cb) => watch(() => cb(clone(db.settings[name] ?? null))),
    watchLogs: (cb) => watch(() => cb(clone([...db.logs].sort((a, b) => b.at - a.at)))),
    watchRequests: ({ email }, cb) => watch(() => cb(clone(
      email ? db.requests.filter((r) => r.requesterEmail === email) : db.requests,
    ))),

    async addFreebie(f) {
      const id = uid();
      db.freebies.push({ id, ...clone(f) });
      log({
        type: 'inventory', action: `${kindLabel(f)} added`,
        note: `${f.name}${f.materialType ? ` (${f.materialType}${f.details ? `, ${f.details}` : ''})` : ''}: ${f.stock} ${f.unit} in stock`,
      });
      commit();
      return id;
    },
    async saveFreebie(id, f, note, label = 'Freebie') {
      const x = db.freebies.find((y) => y.id === id);
      if (!x) throw new Error('That freebie no longer exists.');
      Object.assign(x, clone(f));
      log({ type: 'inventory', action: `${label} updated`, note });
      commit();
    },
    async deleteFreebie(id, promoIds, name, label = 'Freebie') {
      db.freebies = db.freebies.filter((f) => f.id !== id);
      db.promos.forEach((p) => { p.freebieIds = (p.freebieIds || []).filter((x) => x !== id); });
      log({ type: 'inventory', action: `${label} deleted`, note: name });
      commit();
    },

    async savePromo({ id, ...data }, logInfo = null) {
      const pid = id || uid();
      const i = db.promos.findIndex((p) => p.id === pid);
      if (i >= 0) db.promos[i] = { id: pid, ...clone(data) };
      else db.promos.push({ id: pid, ...clone(data) });
      if (logInfo) log({ type: 'inventory', ...logInfo });
      commit();
      return pid;
    },
    async deletePromo(id, name) {
      db.promos = db.promos.filter((p) => p.id !== id);
      log({ type: 'inventory', action: 'Promo deleted', note: name });
      commit();
    },

    async saveSettings(name, data) { db.settings[name] = clone(data); commit(); },

    watchProfile: (email, cb) => watch(() => cb(clone(db.users[email] ?? null))),
    async saveProfile(email, data) {
      if (db.removedUsers[email]) throw new Error('This account was deleted by the Ads & Promo team.');
      db.users[email] = { ...(db.users[email] || {}), ...clone(data), email, updatedAt: Date.now() }; commit();
    },

    watchUsers: (cb) => watch(() => cb(clone(Object.values(db.users)))),
    watchRemoved: (cb) => watch(() => cb(clone(Object.values(db.removedUsers)))),
    watchMyRemoval: (email, cb) => watch(() => cb(clone(db.removedUsers[email] ?? null))),
    async deleteAccount({ email, name, branch }, note) {
      delete db.users[email];
      db.removedUsers[email] = { email, name: name || '', branch: branch || '', removedBy: user?.email || '', removedAt: Date.now() };
      log({ type: 'account', action: 'Account deleted', requester: name || email, requesterEmail: email, branch: branch || '', promo: '', note });
      commit();
    },
    async restoreAccount({ email, name, branch }) {
      delete db.removedUsers[email];
      log({ type: 'account', action: 'Account restored', requester: name || email, requesterEmail: email, branch: branch || '', promo: '', note: 'Can sign in again and set up a new profile.' });
      commit();
    },

    async createRequest(req) {
      if (db.removedUsers[req.requesterEmail]) throw new Error('This account was deleted by the Ads & Promo team.');
      const qtyById = qtyMap(req.items);
      const freebies = clone(freebieMap(Object.keys(qtyById)));
      const stock = stockChanges(freebies, req.items, -1); // throws if not enough
      applyStock(stock);
      const id = uid();
      db.requests.push({ id, ...clone(req), qtyById, createdAt: Date.now() });
      log({ action: 'Submitted', ...requestSummary({ ...req, id }), note: `Stock: ${stockText(freebies, stock)}` });
      commit();
    },
    async setAcknowledged(id, on) {
      const r = db.requests.find((x) => x.id === id);
      if (!r) throw new Error('This request no longer exists.');
      Object.assign(r, { acknowledged: on, acknowledgedBy: on ? user.email : '', acknowledgedAt: on ? Date.now() : null });
      log({ action: on ? 'Acknowledged' : 'Acknowledgement removed', ...requestSummary(r) });
      commit();
    },
    async deleteRequest(id) {
      const r = db.requests.find((x) => x.id === id);
      if (!r) throw new Error('This request was already deleted.');
      const freebies = clone(freebieMap(Object.keys(qtyMap(r.items))));
      const stock = deleteStockChanges(r, freebies);
      applyStock(stock);
      db.requests = db.requests.filter((x) => x.id !== id);
      log({
        action: 'Deleted', ...requestSummary(r),
        note: [`Was ${r.status}`, stock && Object.keys(stock).length ? `Stock returned: ${stockText(freebies, stock)}` : ''].filter(Boolean).join(' · '),
      });
      commit();
    },
    async changeStatus(id, newStatus, actor, remarks) {
      const r = db.requests.find((x) => x.id === id);
      if (!r) throw new Error('This request no longer exists.');
      const freebies = clone(freebieMap(Object.keys(qtyMap(r.items))));
      const { stock, patch } = computeStatusChange(r, freebies, newStatus, actor, remarks);
      applyStock(stock);
      log({
        action: statusAction(r.status, newStatus), ...requestSummary(r),
        note: [remarks ? `Reason: ${remarks}` : '', stock ? `Stock: ${stockText(freebies, stock)}` : ''].filter(Boolean).join(' · '),
      });
      Object.assign(r, patch);
      commit();
    },

    async migrateLegacy() { return false; },
    resetDemo() { db = seed(); commit(); },
  };
}
