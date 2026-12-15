// Builds the Excel (.xlsx) export: a "Requests" sheet in list form (one row
// per freebie) and an "Inventory" sheet with current stock.
// `ExcelJS` is passed in so this file works in the browser and in tests.

const GREEN = 'FF006633';
const YELLOW = 'FFFFD800';
const WHITE = 'FFFFFFFF';
const LIGHT_GREEN = 'FFEAF4EE';
const LIGHT_YELLOW = 'FFFFF9D6';
const LIGHT_RED = 'FFFDECEA';
const BORDER = { style: 'thin', color: { argb: 'FFDFE7E2' } };
const ALL_BORDERS = { top: BORDER, left: BORDER, bottom: BORDER, right: BORDER };

const STATUS_FILL = {
  Pending: LIGHT_YELLOW, Approved: LIGHT_GREEN, Released: 'FFD3E8DB', Declined: LIGHT_RED,
};

// Excel has no time zones: store the local calendar date/time as-is.
const isoToDate = (iso) => {
  if (!iso) return null;
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
};
const msToLocal = (ms) => {
  if (!ms) return null;
  const d = new Date(ms);
  return new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes()));
};

const niceDate = (iso) => (iso
  ? isoToDate(iso).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
  : '…');

const fill = (argb) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });

function titleBlock(ws, title, subtitle, width) {
  ws.mergeCells(1, 1, 1, width);
  ws.mergeCells(2, 1, 2, width);
  const t = ws.getCell(1, 1);
  t.value = title;
  t.font = { name: 'Calibri', size: 16, bold: true, color: { argb: WHITE } };
  t.fill = fill(GREEN);
  t.alignment = { vertical: 'middle', indent: 1 };
  ws.getRow(1).height = 30;
  const s = ws.getCell(2, 1);
  s.value = subtitle;
  s.font = { italic: true, size: 10, color: { argb: 'FF5F6F66' } };
  s.alignment = { indent: 1 };
  s.border = { top: { style: 'medium', color: { argb: YELLOW } } };
}

function headerRow(ws, rowNo, headers) {
  const row = ws.getRow(rowNo);
  headers.forEach((h, i) => {
    const c = row.getCell(i + 1);
    c.value = h.header;
    c.font = { bold: true, color: { argb: GREEN } };
    c.fill = fill(YELLOW);
    c.border = ALL_BORDERS;
    c.alignment = { vertical: 'middle', horizontal: h.align || 'left', wrapText: true };
  });
  row.height = 22;
}

// Width = longest text in the column (header included), within limits.
function autoWidth(ws, headers, firstRow) {
  headers.forEach((h, i) => {
    let max = String(h.header).length;
    ws.getColumn(i + 1).eachCell({ includeEmpty: false }, (cell, r) => {
      if (r < firstRow) return;
      let len;
      if (cell.value instanceof Date) len = h.fmt && h.fmt.includes('h') ? 18 : 12;
      else if (cell.value && typeof cell.value === 'object' && 'formula' in cell.value) len = 6;
      else len = String(cell.value ?? '').length;
      max = Math.max(max, len);
    });
    ws.getColumn(i + 1).width = Math.min(Math.max(max + 2, h.min || 8), h.max || 45);
  });
}

/**
 * @param ExcelJS   the ExcelJS library
 * @param requests  the requests to export (already filtered)
 * @param freebies  the shared freebie list (for the Inventory sheet)
 * @param promos    all promo programs (to show where each freebie is offered)
 * @param meta      { exportedBy, filters: string, pendingQty: {freebieId: n}, lowStock: number }
 */
export function buildWorkbook(ExcelJS, requests, freebies, promos, meta) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'BUGEMCO Freebies Request System';
  wb.created = new Date();
  const stamp = new Date().toLocaleString('en-PH', { dateStyle: 'medium', timeStyle: 'short' });

  // ------------------------------------------------------------ Requests
  const ws = wb.addWorksheet('Requests', { properties: { tabColor: { argb: GREEN } } });
  const cols = [
    { header: 'No.', align: 'center', min: 5 },
    { header: 'Requested Date', fmt: 'mmm d, yyyy', min: 14 },
    { header: 'Requester', min: 16 },
    { header: 'Branch', min: 14 },
    { header: 'Promo Program', min: 18 },
    { header: 'Freebie / Material', min: 14 },
    { header: 'Qty', align: 'right', fmt: '#,##0', min: 7 },
    { header: 'Unit', min: 7 },
    { header: 'Status', align: 'center', min: 11 },
    { header: 'Acknowledged', align: 'center', min: 13 },
    { header: 'Acknowledged By', min: 16 },
    { header: 'Email', min: 22 },
    { header: 'Submitted', fmt: 'mmm d, yyyy h:mm AM/PM', min: 20 },
    { header: 'Notes', max: 50 },
    { header: 'Remarks', max: 50 },
  ];
  const W = cols.length;
  titleBlock(ws, 'BUGEMCO Freebies Requests',
    `Exported ${stamp} by ${meta.exportedBy}${meta.filters ? ` · Filters: ${meta.filters}` : ''}`, W);
  const HEAD = 4;
  headerRow(ws, HEAD, cols);

  // Oldest requested date first, then branch, then requester.
  const sorted = [...requests].sort((a, b) => String(a.requestedDate).localeCompare(String(b.requestedDate))
    || String(a.branch).localeCompare(String(b.branch))
    || String(a.requesterName).localeCompare(String(b.requesterName))
    || (a.createdAt || 0) - (b.createdAt || 0));

  let r = HEAD + 1;
  sorted.forEach((req, idx) => {
    const items = req.items?.length ? req.items : [{ name: '', qty: 0, unit: '' }];
    const band = idx % 2 === 1; // shade every other request so multi-item requests read as one block
    items.forEach((it, j) => {
      const row = ws.getRow(r);
      row.values = [
        idx + 1, isoToDate(req.requestedDate), req.requesterName, req.branch, req.promoName,
        it.name, Number(it.qty) || 0, it.unit || '', req.status,
        req.acknowledged ? 'Yes ✓' : 'No', req.acknowledgedBy || '', req.requesterEmail,
        msToLocal(req.createdAt), req.notes || '', req.remarks || '',
      ];
      cols.forEach((c, i) => {
        const cell = row.getCell(i + 1);
        cell.border = ALL_BORDERS;
        cell.alignment = { vertical: 'top', horizontal: c.align || 'left', wrapText: i >= 13 };
        if (c.fmt) cell.numFmt = c.fmt;
        if (band) cell.fill = fill('FFF7FAF8');
      });
      row.getCell(9).fill = fill(STATUS_FILL[req.status] || WHITE);
      row.getCell(9).font = { bold: true, color: { argb: req.status === 'Declined' ? 'FFC0392B' : GREEN } };
      row.getCell(10).font = req.acknowledged ? { bold: true, color: { argb: GREEN } } : { color: { argb: 'FF8A6D00' } };
      row.getCell(7).font = { bold: true };
      if (j > 0) row.getCell(1).font = { color: { argb: 'FF9AA9A0' } };
      r += 1;
    });
  });

  const lastData = r - 1;
  // Total row
  const tot = ws.getRow(r);
  tot.getCell(6).value = 'TOTAL';
  tot.getCell(7).value = lastData > HEAD
    ? { formula: `SUBTOTAL(9,G${HEAD + 1}:G${lastData})` }
    : 0;
  tot.getCell(7).numFmt = '#,##0';
  for (let i = 1; i <= W; i += 1) {
    const c = tot.getCell(i);
    c.font = { bold: true, color: { argb: WHITE } };
    c.fill = fill(GREEN);
    c.alignment = { horizontal: i === 7 ? 'right' : 'left' };
  }

  ws.autoFilter = { from: { row: HEAD, column: 1 }, to: { row: Math.max(lastData, HEAD), column: W } };
  ws.views = [{ state: 'frozen', ySplit: HEAD, xSplit: 0 }];
  ws.pageSetup = { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: `${HEAD}:${HEAD}` };
  autoWidth(ws, cols, HEAD + 1);

  // ------------------------------------------------------------ Inventory
  const inv = wb.addWorksheet('Freebies & Materials', { properties: { tabColor: { argb: YELLOW } } });
  const icols = [
    { header: 'Item', min: 14 },
    { header: 'Type', min: 12 },
    { header: 'Unit', min: 7 },
    { header: 'Stock Left', align: 'right', fmt: '#,##0', min: 11 },
    { header: 'On Pending Requests', align: 'right', fmt: '#,##0', min: 12 },
    { header: 'Available In (Promo Programs)', min: 24, max: 60 },
  ];
  titleBlock(inv, 'BUGEMCO Freebies/Marketing Materials',
    `As of ${stamp}. Stock Left already excludes freebies on pending requests.`, icols.length);
  headerRow(inv, HEAD, icols);
  let ir = HEAD + 1;
  [...freebies].sort((a, b) => String(a.name).localeCompare(String(b.name))).forEach((f) => {
    const stock = Number(f.stock) || 0;
    const where = promos.filter((p) => (p.freebieIds || []).includes(f.id))
      .map((p) => `${p.name}${p.active === false ? ' (inactive)' : ''}`).join(', ');
    const mm = f.kind === 'marketing';
    const type = mm ? `Marketing material${f.materialType ? ` · ${f.materialType}` : ''}${f.details ? ` (${f.details})` : ''}` : 'Freebie';
    const row = inv.getRow(ir);
    row.values = [f.name, type, f.unit || '', stock, meta.pendingQty?.[f.id] || 0, where || (mm ? 'Marketing Materials (no promo program)' : 'Other Freebies (no promo program)')];
    icols.forEach((c, i) => {
      const cell = row.getCell(i + 1);
      cell.border = ALL_BORDERS;
      cell.alignment = { horizontal: c.align || 'left', wrapText: i === 5 };
      if (c.fmt) cell.numFmt = c.fmt;
    });
    const sc = row.getCell(4);
    sc.font = { bold: true, color: { argb: stock <= 0 ? 'FFC0392B' : GREEN } };
    if (stock <= 0) sc.fill = fill(LIGHT_RED);
    else if (stock <= (meta.lowStock ?? 10)) sc.fill = fill(LIGHT_YELLOW);
    ir += 1;
  });
  inv.autoFilter = { from: { row: HEAD, column: 1 }, to: { row: Math.max(ir - 1, HEAD), column: icols.length } };
  inv.views = [{ state: 'frozen', ySplit: HEAD }];
  inv.pageSetup = { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
  autoWidth(inv, icols, HEAD + 1);

  return wb;
}

/** Activity Log export: one row per log entry, newest first. */
export function buildLogWorkbook(ExcelJS, logs, meta) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'BUGEMCO Freebies Request System';
  wb.created = new Date();
  const stamp = new Date().toLocaleString('en-PH', { dateStyle: 'medium', timeStyle: 'short' });
  const ws = wb.addWorksheet('Activity Log', { properties: { tabColor: { argb: GREEN } } });
  const cols = [
    { header: 'Date & Time', fmt: 'mmm d, yyyy h:mm AM/PM', min: 20 },
    { header: 'Done By', min: 16 },
    { header: 'Email', min: 22 },
    { header: 'Action', min: 14 },
    { header: 'Type', min: 10 },
    { header: 'Requester', min: 14 },
    { header: 'Branch', min: 12 },
    { header: 'Promo Program', min: 16 },
    { header: 'Requested Date', fmt: 'mmm d, yyyy', min: 14 },
    { header: 'Freebies', max: 45 },
    { header: 'Details', max: 60 },
  ];
  const W = cols.length;
  titleBlock(ws, 'BUGEMCO Freebies Activity Log',
    `Exported ${stamp} by ${meta.exportedBy}${meta.filters ? ` · Filters: ${meta.filters}` : ''}`, W);
  const HEAD = 4;
  headerRow(ws, HEAD, cols);
  const ACTION_FILL = {
    Submitted: LIGHT_YELLOW, Acknowledged: LIGHT_GREEN, Approved: LIGHT_GREEN, Released: 'FFD3E8DB',
    Declined: LIGHT_RED, Deleted: LIGHT_RED, 'Account deleted': LIGHT_RED, 'Account restored': LIGHT_GREEN, 'Freebie deleted': LIGHT_RED, 'Promo deleted': LIGHT_RED,
  };
  let r = HEAD + 1;
  for (const l of logs) {
    const row = ws.getRow(r);
    const isReq = l.type !== 'inventory'; // requests and accounts both name a requester
    row.values = [
      msToLocal(l.at), l.byName || '', l.by || '', l.action, { inventory: 'Inventory', account: 'Account' }[l.type] || 'Request',
      isReq ? l.requester : '', isReq ? l.branch : '', isReq ? l.promo : '',
      isReq ? isoToDate(l.requestedDate) : null, l.items || '', l.note || '',
    ];
    cols.forEach((c, i) => {
      const cell = row.getCell(i + 1);
      cell.border = ALL_BORDERS;
      cell.alignment = { vertical: 'top', wrapText: i >= 9 };
      if (c.fmt) cell.numFmt = c.fmt;
    });
    row.getCell(4).fill = fill(ACTION_FILL[l.action] || 'FFF1F3F2');
    row.getCell(4).font = { bold: true, color: { argb: ACTION_FILL[l.action] === LIGHT_RED ? 'FFC0392B' : GREEN } };
    r += 1;
  }
  ws.autoFilter = { from: { row: HEAD, column: 1 }, to: { row: Math.max(r - 1, HEAD), column: W } };
  ws.views = [{ state: 'frozen', ySplit: HEAD }];
  ws.pageSetup = { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: `${HEAD}:${HEAD}` };
  autoWidth(ws, cols, HEAD + 1);
  return wb;
}

/**
 * Inventory export: every freebie and marketing material, categorized.
 *   Summary          – totals per category and items that need restocking
 *   By Category      – Freebies, then marketing materials grouped by type, with subtotals
 *   By Promo Program – what each promo offers and how much is left
 * @param meta { exportedBy, pendingQty: {id: n}, lowStock: number, typeOrder: string[] }
 */
export function buildInventoryWorkbook(ExcelJS, freebies, promos, meta) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'BUGEMCO Freebies Request System';
  wb.created = new Date();
  const stamp = new Date().toLocaleString('en-PH', { dateStyle: 'medium', timeStyle: 'short' });
  wb.calcProperties.fullCalcOnLoad = true; // totals are formulas: work them out on open
  const low = meta.lowStock ?? 10;
  const pend = meta.pendingQty || {};
  const HEAD = 4;
  const byName = (a, b) => String(a.name).localeCompare(String(b.name), 'en', { numeric: true, sensitivity: 'base' });
  const isMM = (f) => f.kind === 'marketing';
  const stockOf = (f) => Number(f.stock) || 0;
  const statusOf = (f) => (stockOf(f) <= 0 ? 'Out of stock' : stockOf(f) <= low ? 'Low stock' : 'In stock');
  const STATUS_STYLE = {
    'Out of stock': [LIGHT_RED, 'FFC0392B'], 'Low stock': [LIGHT_YELLOW, 'FF8A6D00'], 'In stock': [LIGHT_GREEN, GREEN],
  };
  const whereOf = (f) => promos.filter((p) => (p.freebieIds || []).includes(f.id))
    .map((p) => `${p.name}${p.active === false ? ' (inactive)' : ''}`).join(', ')
    || (isMM(f) ? 'Marketing Materials (no promo program)' : 'Other Freebies (no promo program)');

  // ---- categories: Freebies first, then marketing material types in the app's order
  const order = meta.typeOrder || [];
  const groups = new Map([['Freebies', []]]);
  const mmKey = (f) => `Marketing Materials · ${f.materialType || 'Unspecified type'}`;
  const typeRank = (t) => { const i = order.indexOf(t); return i < 0 ? order.length : i; };
  [...freebies].filter(isMM)
    .sort((a, b) => typeRank(a.materialType) - typeRank(b.materialType)
      || (!a.materialType) - (!b.materialType)
      || String(a.materialType || '').localeCompare(String(b.materialType || '')))
    .forEach((f) => groups.set(mmKey(f), []));
  [...freebies].sort(byName).forEach((f) => groups.get(isMM(f) ? mmKey(f) : 'Freebies').push(f));
  if (!groups.get('Freebies').length) groups.delete('Freebies');

  const styleCells = (row, cols) => cols.forEach((c, i) => {
    const cell = row.getCell(i + 1);
    cell.border = ALL_BORDERS;
    cell.alignment = { vertical: 'top', horizontal: c.align || 'left', wrapText: !!c.wrap };
    if (c.fmt) cell.numFmt = c.fmt;
  });
  const paintRow = (row, width, argb, font) => {
    for (let i = 1; i <= width; i += 1) {
      const c = row.getCell(i);
      c.fill = fill(argb);
      c.font = font;
      c.border = ALL_BORDERS;
    }
  };
  const sumFormula = (col, from, to, result) => (to >= from ? { formula: `SUM(${col}${from}:${col}${to})`, result } : 0);

  // ------------------------------------------------------------ Summary
  const sum = wb.addWorksheet('Summary', { properties: { tabColor: { argb: GREEN } } });
  const scols = [
    { header: 'Category', min: 30 },
    { header: 'Items', align: 'right', fmt: '#,##0', min: 8 },
    { header: 'Total Stock Left', align: 'right', fmt: '#,##0', min: 14 },
    { header: 'On Pending Requests', align: 'right', fmt: '#,##0', min: 14 },
    { header: 'Low Stock', align: 'right', fmt: '#,##0', min: 10 },
    { header: 'Out of Stock', align: 'right', fmt: '#,##0', min: 11 },
  ];
  titleBlock(sum, 'BUGEMCO Freebies/Marketing Materials Inventory',
    `As of ${stamp} · Downloaded by ${meta.exportedBy} · Low stock = ${low} or fewer left`, scols.length);
  headerRow(sum, HEAD, scols);
  let r = HEAD + 1;
  const totals = [0, 0, 0, 0, 0];
  for (const [name, items] of groups) {
    const vals = [
      items.length,
      items.reduce((n, f) => n + stockOf(f), 0),
      items.reduce((n, f) => n + (pend[f.id] || 0), 0),
      items.filter((f) => statusOf(f) === 'Low stock').length,
      items.filter((f) => statusOf(f) === 'Out of stock').length,
    ];
    vals.forEach((v, i) => { totals[i] += v; });
    const row = sum.getRow(r);
    row.values = [name, ...vals];
    styleCells(row, scols);
    row.getCell(1).font = { bold: true, color: { argb: GREEN } };
    if (vals[3]) row.getCell(5).fill = fill(LIGHT_YELLOW);
    if (vals[4]) { row.getCell(6).fill = fill(LIGHT_RED); row.getCell(6).font = { bold: true, color: { argb: 'FFC0392B' } }; }
    r += 1;
  }
  const first = HEAD + 1;
  const last = r - 1;
  const tot = sum.getRow(r);
  tot.values = ['TOTAL', ...['B', 'C', 'D', 'E', 'F'].map((c, i) => sumFormula(c, first, last, totals[i]))];
  paintRow(tot, scols.length, GREEN, { bold: true, color: { argb: WHITE } });
  scols.forEach((c, i) => { if (c.fmt) tot.getCell(i + 1).numFmt = c.fmt; tot.getCell(i + 1).alignment = { horizontal: c.align || 'left' }; });
  r += 2;

  // Items that need restocking
  const need = [...freebies].filter((f) => statusOf(f) !== 'In stock')
    .sort((a, b) => stockOf(a) - stockOf(b) || byName(a, b));
  sum.mergeCells(r, 1, r, scols.length);
  const nh = sum.getCell(r, 1);
  nh.value = need.length ? `Needs restocking (${need.length})` : 'Needs restocking: none. Everything is in stock.';
  nh.font = { bold: true, size: 12, color: { argb: GREEN } };
  nh.border = { bottom: { style: 'medium', color: { argb: YELLOW } } };
  r += 1;
  if (need.length) {
    // Same column widths as the table above: Item | Stock Left | Unit | Status | Category (2 columns)
    const ncols = [{ header: 'Item' }, { header: 'Stock Left', align: 'right', fmt: '#,##0' }, { header: 'Unit' },
      { header: 'Status', align: 'center' }, { header: 'Category', wrap: true }, { header: '' }];
    headerRow(sum, r, ncols);
    sum.mergeCells(r, 5, r, 6);
    r += 1;
    for (const f of need) {
      const row = sum.getRow(r);
      row.values = [f.name, stockOf(f), f.unit || '', statusOf(f), isMM(f) ? `Marketing · ${f.materialType || 'Unspecified'}` : 'Freebies'];
      styleCells(row, ncols);
      sum.mergeCells(r, 5, r, 6);
      const [bg, fg] = STATUS_STYLE[statusOf(f)];
      row.getCell(4).fill = fill(bg);
      row.getCell(4).font = { bold: true, color: { argb: fg } };
      row.getCell(2).font = { bold: true, color: { argb: fg } };
      r += 1;
    }
  }
  sum.views = [{ state: 'frozen', ySplit: HEAD }];
  sum.pageSetup = { orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
  // Column A holds category and item names; the number columns stay narrow.
  const longest = Math.max(10, ...[...groups.keys(), ...need.map((f) => f.name)].map((x) => String(x).length));
  sum.getColumn(1).width = Math.min(longest + 3, 50);
  [2, 3, 4, 5, 6].forEach((c) => { sum.getColumn(c).width = 15; });

  // ------------------------------------------------------------ By Category
  const ws = wb.addWorksheet('By Category', { properties: { tabColor: { argb: YELLOW } } });
  const cols = [
    { header: 'No.', align: 'center', min: 5 },
    { header: 'Item', min: 18 },
    { header: 'Type / Specs', min: 14 },
    { header: 'Unit', min: 7 },
    { header: 'Stock Left', align: 'right', fmt: '#,##0', min: 11 },
    { header: 'On Pending Requests', align: 'right', fmt: '#,##0', min: 12 },
    { header: 'Status', align: 'center', min: 12 },
    { header: 'Available In (Promo Programs)', min: 24, max: 60, wrap: true },
  ];
  const W = cols.length;
  titleBlock(ws, 'BUGEMCO Inventory by Category',
    `As of ${stamp}. Stock Left already excludes items on pending requests.`, W);
  headerRow(ws, HEAD, cols);
  r = HEAD + 1;
  const subtotalRows = [];
  for (const [name, items] of groups) {
    ws.mergeCells(r, 1, r, W);
    const gh = ws.getCell(r, 1);
    gh.value = `${name.toUpperCase()}  (${items.length} item${items.length === 1 ? '' : 's'})`;
    gh.font = { bold: true, color: { argb: WHITE } };
    gh.fill = fill(GREEN);
    gh.alignment = { vertical: 'middle', indent: 1 };
    ws.getRow(r).height = 20;
    r += 1;
    const from = r;
    items.forEach((f, i) => {
      const row = ws.getRow(r);
      const specs = isMM(f) ? [f.materialType, f.details].filter(Boolean).join(' · ') : 'Freebie';
      row.values = [i + 1, f.name, specs, f.unit || '', stockOf(f), pend[f.id] || 0, statusOf(f), whereOf(f)];
      styleCells(row, cols);
      if (i % 2 === 1) [1, 2, 3, 4, 6, 8].forEach((c) => { row.getCell(c).fill = fill('FFF7FAF8'); });
      const [bg, fg] = STATUS_STYLE[statusOf(f)];
      row.getCell(5).font = { bold: true, color: { argb: fg === GREEN ? GREEN : fg } };
      row.getCell(5).fill = fill(statusOf(f) === 'In stock' ? (i % 2 ? 'FFF7FAF8' : WHITE) : bg);
      row.getCell(7).fill = fill(bg);
      row.getCell(7).font = { bold: true, color: { argb: fg } };
      r += 1;
    });
    const st = ws.getRow(r);
    st.getCell(2).value = `Subtotal · ${name}`;
    st.getCell(5).value = sumFormula('E', from, r - 1, items.reduce((n, f) => n + stockOf(f), 0));
    st.getCell(6).value = sumFormula('F', from, r - 1, items.reduce((n, f) => n + (pend[f.id] || 0), 0));
    paintRow(st, W, LIGHT_GREEN, { bold: true, color: { argb: GREEN } });
    st.getCell(5).numFmt = '#,##0'; st.getCell(6).numFmt = '#,##0';
    st.getCell(5).alignment = { horizontal: 'right' }; st.getCell(6).alignment = { horizontal: 'right' };
    subtotalRows.push(r);
    r += 2; // blank line between categories
  }
  const gt = ws.getRow(r);
  gt.getCell(2).value = 'GRAND TOTAL';
  const ref = (c) => subtotalRows.map((n) => `${c}${n}`).join(',');
  gt.getCell(5).value = subtotalRows.length ? { formula: `SUM(${ref('E')})`, result: totals[1] } : 0;
  gt.getCell(6).value = subtotalRows.length ? { formula: `SUM(${ref('F')})`, result: totals[2] } : 0;
  paintRow(gt, W, GREEN, { bold: true, color: { argb: WHITE } });
  gt.getCell(5).numFmt = '#,##0'; gt.getCell(6).numFmt = '#,##0';
  gt.getCell(5).alignment = { horizontal: 'right' }; gt.getCell(6).alignment = { horizontal: 'right' };
  ws.views = [{ state: 'frozen', ySplit: HEAD }];
  ws.pageSetup = { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: `${HEAD}:${HEAD}` };
  autoWidth(ws, cols, HEAD + 1);
  ws.getColumn(2).width = Math.max(ws.getColumn(2).width, 24); // room for subtotal labels

  // ------------------------------------------------------------ By Promo Program
  const pw = wb.addWorksheet('By Promo Program', { properties: { tabColor: { argb: 'FF5B8DEF' } } });
  const pcols = [
    { header: 'No.', align: 'center', min: 5 },
    { header: 'Item', min: 18 },
    { header: 'Category', min: 14 },
    { header: 'Unit', min: 7 },
    { header: 'Stock Left', align: 'right', fmt: '#,##0', min: 11 },
    { header: 'Status', align: 'center', min: 12 },
  ];
  titleBlock(pw, 'BUGEMCO Inventory by Promo Program',
    `As of ${stamp}. An item offered in more than one promo is listed under each, sharing the same stock.`, pcols.length);
  headerRow(pw, HEAD, pcols);
  r = HEAD + 1;
  const byId = new Map(freebies.map((f) => [f.id, f]));
  const promoGroups = [...promos].sort((a, b) => (a.active === false) - (b.active === false) || byName(a, b))
    .map((p) => [`${p.name}${p.active === false ? ' (inactive)' : ''}${p.startDate || p.endDate ? ` · ${niceDate(p.startDate)} to ${niceDate(p.endDate)}` : ''}`,
      (p.freebieIds || []).map((id) => byId.get(id)).filter(Boolean).sort(byName)]);
  const inPromo = new Set(promos.flatMap((p) => p.freebieIds || []));
  const otherF = freebies.filter((f) => !isMM(f) && !inPromo.has(f.id)).sort(byName);
  const otherM = freebies.filter((f) => isMM(f) && !inPromo.has(f.id)).sort(byName);
  if (otherF.length) promoGroups.push(['Other Freebies (no promo program)', otherF]);
  if (otherM.length) promoGroups.push(['Marketing Materials (no promo program)', otherM]);
  for (const [name, items] of promoGroups) {
    pw.mergeCells(r, 1, r, pcols.length);
    const gh = pw.getCell(r, 1);
    gh.value = `${name}  (${items.length} item${items.length === 1 ? '' : 's'})`;
    gh.font = { bold: true, color: { argb: WHITE } };
    gh.fill = fill(GREEN);
    gh.alignment = { vertical: 'middle', indent: 1 };
    pw.getRow(r).height = 20;
    r += 1;
    if (!items.length) {
      pw.getCell(r, 2).value = 'No items ticked for this promo yet.';
      pw.getCell(r, 2).font = { italic: true, color: { argb: 'FF5F6F66' } };
      r += 2;
      continue;
    }
    items.forEach((f, i) => {
      const row = pw.getRow(r);
      row.values = [i + 1, f.name, isMM(f) ? `Marketing · ${f.materialType || 'Unspecified'}` : 'Freebie', f.unit || '', stockOf(f), statusOf(f)];
      styleCells(row, pcols);
      const [bg, fg] = STATUS_STYLE[statusOf(f)];
      row.getCell(5).font = { bold: true, color: { argb: fg } };
      row.getCell(6).fill = fill(bg);
      row.getCell(6).font = { bold: true, color: { argb: fg } };
      r += 1;
    });
    r += 1;
  }
  pw.views = [{ state: 'frozen', ySplit: HEAD }];
  pw.pageSetup = { orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: `${HEAD}:${HEAD}` };
  autoWidth(pw, pcols, HEAD + 1);
  pw.getColumn(2).width = Math.max(pw.getColumn(2).width, 24);
  pw.getColumn(3).width = Math.max(pw.getColumn(3).width, 22);

  return wb;
}
