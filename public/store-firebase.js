import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import {
  getAuth, GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged,
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import {
  getFirestore, collection, doc, onSnapshot, setDoc, getDocs,
  query, where, orderBy, limit, runTransaction, serverTimestamp, writeBatch, arrayRemove,
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';
import {
  computeStatusChange, stockChanges, qtyMap, planMigration,
  statusAction, requestSummary, stockText, deleteStockChanges, kindLabel,
} from './logic.js';

export function createFirebaseStore(firebaseConfig) {
  const app = initializeApp(firebaseConfig);
  const auth = getAuth(app);
  const db = getFirestore(app);

  const toUser = (u) => u && {
    email: (u.email || '').toLowerCase(),
    name: u.displayName || '',
    photo: u.photoURL || '',
  };
  const withId = (d) => ({ id: d.id, ...d.data() });
  const freebieRef = (id) => doc(db, 'freebies', id);

  // Every change also writes an entry to the activity log, in the same step.
  const logEntry = (e) => ({
    type: 'request', note: '', ...e,
    by: (auth.currentUser?.email || '').toLowerCase(),
    byName: auth.currentUser?.displayName || '',
    at: serverTimestamp(),
  });
  const newLogRef = () => doc(collection(db, 'logs'));

  async function readFreebies(tx, ids) {
    const out = {};
    for (const id of ids) {
      const s = await tx.get(freebieRef(id));
      out[id] = s.exists() ? s.data() : null;
    }
    return out;
  }

  return {
    mode: 'firebase',

    onAuth: (cb) => onAuthStateChanged(auth, (u) => cb(toUser(u))),
    signIn: () => {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      return signInWithPopup(auth, provider);
    },
    signOut: () => signOut(auth),

    watchFreebies: (cb, onErr) =>
      onSnapshot(collection(db, 'freebies'), (s) => cb(s.docs.map(withId)), onErr),
    watchPromos: (cb, onErr) =>
      onSnapshot(collection(db, 'promos'), (s) => cb(s.docs.map(withId)), onErr),
    watchSettings: (name, cb, onErr) =>
      onSnapshot(doc(db, 'settings', name), (s) => cb(s.exists() ? s.data() : null), onErr),
    watchRequests: ({ email }, cb, onErr) => {
      const ref = collection(db, 'requests');
      const q = email ? query(ref, where('requesterEmail', '==', email)) : ref;
      return onSnapshot(q, (s) => cb(s.docs.map((d) => {
        const r = withId(d);
        r.createdAt = r.createdAt?.toMillis?.() ?? Date.now();
        return r;
      })), onErr);
    },
    // Latest 2,000 log entries, newest first (staff only).
    watchLogs: (cb, onErr) =>
      onSnapshot(query(collection(db, 'logs'), orderBy('at', 'desc'), limit(2000)), (s) => cb(s.docs.map((d) => {
        const x = d.data({ serverTimestamps: 'estimate' });
        return { id: d.id, ...x, at: x.at?.toMillis?.() ?? Date.now() };
      })), onErr),

    // ---- freebies (staff)
    async addFreebie(f) {
      const ref = doc(collection(db, 'freebies'));
      const b = writeBatch(db);
      b.set(ref, f);
      b.set(newLogRef(), logEntry({
        type: 'inventory', action: `${kindLabel(f)} added`,
        note: `${f.name}${f.materialType ? ` (${f.materialType}${f.details ? `, ${f.details}` : ''})` : ''}: ${f.stock} ${f.unit} in stock`,
      }));
      await b.commit();
      return ref.id;
    },
    async saveFreebie(id, f, note, label = 'Freebie') {
      const b = writeBatch(db);
      b.update(freebieRef(id), f);
      b.set(newLogRef(), logEntry({ type: 'inventory', action: `${label} updated`, note }));
      await b.commit();
    },
    async deleteFreebie(id, promoIds, name, label = 'Freebie') {
      const b = writeBatch(db);
      b.delete(freebieRef(id));
      for (const pid of promoIds) b.update(doc(db, 'promos', pid), { freebieIds: arrayRemove(id) });
      b.set(newLogRef(), logEntry({ type: 'inventory', action: `${label} deleted`, note: name }));
      await b.commit();
    },

    // ---- promos (staff). `log` = { action, note } or null (no log entry).
    async savePromo({ id, ...data }, log = null) {
      const ref = id ? doc(db, 'promos', id) : doc(collection(db, 'promos'));
      const b = writeBatch(db);
      b.set(ref, data);
      if (log) b.set(newLogRef(), logEntry({ type: 'inventory', ...log }));
      await b.commit();
      return ref.id;
    },
    async deletePromo(id, name) {
      const b = writeBatch(db);
      b.delete(doc(db, 'promos', id));
      b.set(newLogRef(), logEntry({ type: 'inventory', action: 'Promo deleted', note: name }));
      await b.commit();
    },

    saveSettings: (name, data) => setDoc(doc(db, 'settings', name), data),

    // ---- user profile (name + branch), one per Google account
    watchProfile: (email, cb, onErr) =>
      onSnapshot(doc(db, 'users', email), (s) => cb(s.exists() ? s.data() : null), onErr),
    saveProfile: (email, data) =>
      setDoc(doc(db, 'users', email), { ...data, email, updatedAt: serverTimestamp() }, { merge: true }),

    // ---- requester accounts (staff)
    watchUsers: (cb, onErr) =>
      onSnapshot(collection(db, 'users'), (s) => cb(s.docs.map((d) => {
        const x = d.data({ serverTimestamps: 'estimate' });
        return { ...x, email: d.id, updatedAt: x.updatedAt?.toMillis?.() ?? null };
      })), onErr),
    watchRemoved: (cb, onErr) =>
      onSnapshot(collection(db, 'removedUsers'), (s) => cb(s.docs.map((d) => {
        const x = d.data({ serverTimestamps: 'estimate' });
        return { ...x, email: d.id, removedAt: x.removedAt?.toMillis?.() ?? Date.now() };
      })), onErr),
    // Tells a signed-in person whether their account was deleted.
    watchMyRemoval: (email, cb, onErr) =>
      onSnapshot(doc(db, 'removedUsers', email), (s) => cb(s.exists() ? s.data() : null), onErr),
    // Deletes the profile and blocks the Google account from the system.
    // Past requests stay for the records.
    deleteAccount: async ({ email, name, branch }, note) => {
      const b = writeBatch(db);
      b.delete(doc(db, 'users', email));
      b.set(doc(db, 'removedUsers', email), {
        email, name: name || '', branch: branch || '',
        removedBy: (auth.currentUser?.email || '').toLowerCase(), removedAt: serverTimestamp(),
      });
      b.set(newLogRef(), logEntry({ type: 'account', action: 'Account deleted', requester: name || email, requesterEmail: email, branch: branch || '', promo: '', note }));
      await b.commit();
    },
    restoreAccount: async ({ email, name, branch }) => {
      const b = writeBatch(db);
      b.delete(doc(db, 'removedUsers', email));
      b.set(newLogRef(), logEntry({ type: 'account', action: 'Account restored', requester: name || email, requesterEmail: email, branch: branch || '', promo: '', note: 'Can sign in again and set up a new profile.' }));
      await b.commit();
    },

    // Saves the request and deducts its freebies from stock in one step.
    createRequest: (req) =>
      runTransaction(db, async (tx) => {
        const qtyById = qtyMap(req.items);
        const freebies = await readFreebies(tx, Object.keys(qtyById));
        const stock = stockChanges(freebies, req.items, -1);
        const reqRef = doc(collection(db, 'requests'));
        tx.set(reqRef, { ...req, qtyById, createdAt: serverTimestamp() });
        for (const [id, n] of Object.entries(stock)) tx.update(freebieRef(id), { stock: n, lastRequestId: reqRef.id });
        tx.set(newLogRef(), logEntry({
          action: 'Submitted', ...requestSummary({ ...req, id: reqRef.id }), note: `Stock: ${stockText(freebies, stock)}`,
        }));
      }),

    async setAcknowledged(id, on, req) {
      const b = writeBatch(db);
      b.update(doc(db, 'requests', id), {
        acknowledged: on,
        acknowledgedBy: on ? (auth.currentUser?.email || '').toLowerCase() : '',
        acknowledgedAt: on ? Date.now() : null,
      });
      b.set(newLogRef(), logEntry({ action: on ? 'Acknowledged' : 'Acknowledgement removed', ...requestSummary({ ...req, id }) }));
      await b.commit();
    },

    changeStatus: (id, newStatus, actor, remarks) =>
      runTransaction(db, async (tx) => {
        const reqRef = doc(db, 'requests', id);
        const reqSnap = await tx.get(reqRef);
        if (!reqSnap.exists()) throw new Error('This request no longer exists.');
        const req = reqSnap.data();
        const freebies = await readFreebies(tx, Object.keys(qtyMap(req.items)));
        const { stock, patch } = computeStatusChange(req, freebies, newStatus, actor, remarks);
        for (const [fid, n] of Object.entries(stock || {})) tx.update(freebieRef(fid), { stock: n });
        tx.update(reqRef, patch);
        tx.set(newLogRef(), logEntry({
          action: statusAction(req.status, newStatus), ...requestSummary({ ...req, id }),
          note: [remarks ? `Reason: ${remarks}` : '', stock ? `Stock: ${stockText(freebies, stock)}` : ''].filter(Boolean).join(' · '),
        }));
      }),

    deleteRequest: (id) =>
      runTransaction(db, async (tx) => {
        const reqRef = doc(db, 'requests', id);
        const reqSnap = await tx.get(reqRef);
        if (!reqSnap.exists()) throw new Error('This request was already deleted.');
        const req = reqSnap.data();
        const freebies = await readFreebies(tx, Object.keys(qtyMap(req.items)));
        const stock = deleteStockChanges(req, freebies);
        for (const [fid, n] of Object.entries(stock || {})) tx.update(freebieRef(fid), { stock: n });
        tx.delete(reqRef);
        tx.set(newLogRef(), logEntry({
          action: 'Deleted', ...requestSummary({ ...req, id }),
          note: [`Was ${req.status}`, stock && Object.keys(stock).length ? `Stock returned: ${stockText(freebies, stock)}` : ''].filter(Boolean).join(' · '),
        }));
      }),

    // One-time conversion of data saved before the shared freebie list.
    async migrateLegacy() {
      const [p, r, f] = await Promise.all(['promos', 'requests', 'freebies'].map((c) => getDocs(collection(db, c))));
      const promos = p.docs.map(withId);
      if (!promos.some((x) => Array.isArray(x.items))) return false;
      const plan = planMigration(promos, r.docs.map(withId), f.docs.map(withId), () => doc(collection(db, 'freebies')).id);
      const ops = [
        ...plan.freebies.map(({ id, ...data }) => (b) => b.set(freebieRef(id), data)),
        ...plan.promos.map(({ id, ...data }) => (b) => b.set(doc(db, 'promos', id), data)),
        ...plan.requests.map(({ id, ...data }) => (b) => b.update(doc(db, 'requests', id), data)),
        (b) => b.set(newLogRef(), logEntry({ type: 'inventory', action: 'Freebies converted', note: `${plan.freebies.length} freebies moved to the shared freebie list` })),
      ];
      for (let i = 0; i < ops.length; i += 400) {
        const b = writeBatch(db);
        ops.slice(i, i + 400).forEach((op) => op(b));
        await b.commit();
      }
      return true;
    },
  };
}
