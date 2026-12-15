// Shared business rules used by both the Firebase and the demo data stores.
//
// Data model
//   freebies/{id}  { name, unit, stock }        one master list, one stock count each
//   promos/{id}    { name, active, startDate, endDate, freebieIds: [...] }
//   requests/{id}  { promoId, items: [{ itemId (= freebie id), name, unit, qty }],
//                    qtyById: { [freebieId]: qty }, status, acknowledged, ... }

export const STATUSES = ['Pending', 'Approved', 'Released', 'Declined'];

// Stock is deducted from the freebie as soon as a request is submitted
// (Pending) and stays deducted while it is Approved / Released.
// Declining a request returns its freebies to stock; reopening takes them again.
export const DEDUCTED = ['Pending', 'Approved', 'Released'];

/** { freebieId: qty } for a request's items (used by the security rules). */
export function qtyMap(items) {
  const m = {};
  for (const i of items || []) m[i.itemId] = (m[i.itemId] || 0) + i.qty;
  return m;
}

/**
 * Works out the new stock for each freebie touched by `reqItems`.
 * sign = -1 takes stock out, +1 puts it back.
 * `freebies` maps id -> freebie (or null when it was deleted).
 * Returns { [freebieId]: newStock }. Throws a readable Error when there isn't enough.
 */
export function stockChanges(freebies, reqItems, sign) {
  const out = {};
  for (const [id, qty] of Object.entries(qtyMap(reqItems))) {
    const f = freebies[id];
    const name = (reqItems.find((i) => i.itemId === id) || {}).name || 'freebie';
    if (!f) {
      if (sign > 0) continue; // freebie was deleted: nothing to give back to
      throw new Error(`"${name}" is no longer in the list. Add it back in Freebies/Marketing Materials first.`);
    }
    const before = Number(f.stock) || 0;
    const after = before + sign * qty;
    if (after < 0) throw new Error(`Not enough "${f.name}": only ${before} left, ${qty} requested.`);
    out[id] = after;
  }
  return out;
}

/**
 * What changes when a request moves to `newStatus`.
 * Returns { stock, patch }: stock is { freebieId: newStock } or null, patch is the request update.
 */
export function computeStatusChange(req, freebies, newStatus, actor, remarks) {
  if (!STATUSES.includes(newStatus)) throw new Error(`Unknown status: ${newStatus}`);
  const was = DEDUCTED.includes(req.status);
  const will = DEDUCTED.includes(newStatus);
  const stock = was !== will ? stockChanges(freebies, req.items, will ? -1 : 1) : null;

  const now = Date.now();
  const patch = {
    status: newStatus,
    statusBy: actor,
    statusAt: now,
    history: [...(req.history || []), { at: now, by: actor, action: newStatus }],
  };
  if (remarks !== undefined) patch.remarks = remarks;
  // Approving or releasing a request also counts as acknowledging it.
  if ((newStatus === 'Approved' || newStatus === 'Released') && !req.acknowledged) {
    Object.assign(patch, { acknowledged: true, acknowledgedBy: actor, acknowledgedAt: now });
  }
  return { stock, patch };
}

/** Checks a new/edited freebie. `others` = the rest of the list (for duplicate names). */
export function validateFreebie({ name, unit, stock }, others = []) {
  const n = String(name || '').trim();
  if (!n) throw new Error('Enter the freebie name.');
  if (others.some((f) => String(f.name).trim().toLowerCase() === n.toLowerCase())) {
    throw new Error(`"${n}" is already in the list. Update its stock there instead.`);
  }
  if (!Number.isInteger(stock) || stock < 0) throw new Error(`Stock for "${n}" must be a whole number, 0 or more.`);
  return { name: n, unit: String(unit || '').trim() || 'pcs', stock };
}

/**
 * Converts data saved before the shared freebie list (each promo had its own
 * `items` with stock) into the new shape. Freebies with the same name in
 * different promos become one freebie and their stock is added together.
 * Returns { freebies: [{id,name,unit,stock}], promos: [{id, ...newFields}],
 *           requests: [{id, items, qtyById}] }.
 */
export function planMigration(promos, requests, existingFreebies, newId) {
  const byName = new Map(existingFreebies.map((f) => [f.name.trim().toLowerCase(), { ...f }]));
  const created = new Map();
  const idMap = {}; // "promoId:oldItemId" -> freebieId
  const outPromos = [];
  for (const p of promos) {
    if (!Array.isArray(p.items)) continue;
    const ids = new Set(p.freebieIds || []);
    for (const it of p.items) {
      const key = String(it.name || '').trim().toLowerCase();
      if (!key) continue;
      let f = byName.get(key);
      if (!f) {
        f = { id: newId(), name: String(it.name).trim(), unit: it.unit || 'pcs', stock: 0 };
        byName.set(key, f);
      }
      f.stock = (Number(f.stock) || 0) + (Number(it.stock) || 0);
      created.set(f.id, f);
      idMap[`${p.id}:${it.id}`] = f.id;
      ids.add(f.id);
    }
    outPromos.push({
      id: p.id, name: p.name, active: p.active !== false,
      startDate: p.startDate || '', endDate: p.endDate || '', freebieIds: [...ids],
    });
  }
  const outReqs = [];
  for (const r of requests) {
    if (r.qtyById) continue;
    const items = (r.items || []).map((i) => ({ ...i, itemId: idMap[`${r.promoId}:${i.itemId}`] || i.itemId }));
    outReqs.push({ id: r.id, items, qtyById: qtyMap(items) });
  }
  return { freebies: [...created.values()], promos: outPromos, requests: outReqs };
}

// ------------------------------------------------------------ item kinds
// Items in the shared list are freebies (default) or marketing materials.
export const MATERIAL_TYPES = ['Tarpaulin', 'Poster', 'Flyer', 'Brochure', 'Banner', 'Standee', 'Sticker', 'Signage', 'Other'];
export const isMarketing = (f) => f?.kind === 'marketing';
export const kindLabel = (f) => (isMarketing(f) ? 'Marketing material' : 'Freebie');

// ------------------------------------------------------------ activity log
/** Log action name for a status change. */
export function statusAction(from, to) {
  if (to === 'Pending') return from === 'Declined' ? 'Reopened' : 'Approval undone';
  if (to === 'Approved' && from === 'Released') return 'Release undone';
  return to; // Approved, Released, Declined
}

/** The request details copied into each log entry (kept even if the request is deleted). */
export function requestSummary(r) {
  return {
    requestId: r.id || '',
    requester: r.requesterName || '',
    requesterEmail: r.requesterEmail || '',
    branch: r.branch || '',
    promo: r.promoName || '',
    items: (r.items || []).map((i) => `${i.qty} × ${i.name}`).join(', '),
    requestedDate: r.requestedDate || '',
  };
}

/** "Mug 105→110, Cap 0→50" */
export function stockText(freebies, stock) {
  return Object.entries(stock || {})
    .map(([id, n]) => `${freebies[id]?.name || 'freebie'} ${Number(freebies[id]?.stock) || 0}→${n}`)
    .join(', ');
}

/**
 * Stock to give back when a request is deleted: Pending/Approved freebies were
 * never handed out, so they return to stock. Released ones were already given
 * out, and Declined ones were already returned.
 */
export function deleteStockChanges(req, freebies) {
  return ['Pending', 'Approved'].includes(req.status) ? stockChanges(freebies, req.items, +1) : null;
}
