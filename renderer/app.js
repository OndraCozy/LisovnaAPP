'use strict';
/* =========================================================
   LISOVNA – renderer
   ========================================================= */
const bridge = window.lisovna || null;   // v Electronu; v prohlížeči = jen demo
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];

// ---------- stavy ----------
const STATUSES = [
  { key: 'ceka',       label: 'Čeká',       aliases: ['ceka', 'nova', 'novy', 'prijato', 've fronte', 'fronta', ''] },
  { key: 'lis',        label: 'V lisu',     aliases: ['v lisu', 'lisuje se', 'lisovani', 'lis', 'lisuje'] },
  { key: 'kompletace', label: 'Kompletace', aliases: ['kompletace', 'baleni', 'balí se', 'bali se'] },
  { key: 'hotovo',     label: 'Hotovo',     aliases: ['hotovo', 'dokonceno', 'hotova', 'pripraveno'] },
  { key: 'odeslano',   label: 'Odesláno',   aliases: ['odeslano', 'expedovano', 'vyexpedovano', 'predano'] },
  { key: 'problem',    label: 'Problém',    aliases: ['problem', 'chyba', 'reklamace', 'pozastaveno', 'stop'] },
];
const ST = Object.fromEntries(STATUSES.map((s, i) => [s.key, { ...s, order: i }]));
const DONE = new Set(['hotovo', 'odeslano']);

function norm(s) {
  return String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}
function statusKey(label) {
  const n = norm(label);
  for (const s of STATUSES) if (norm(s.label) === n || s.aliases.includes(n)) return s.key;
  return 'ceka';
}

// ---------- sloupce (pořadí = tok výroby: co → pro koho → lis → balení → expedice → termíny) ----------
const COLUMNS = [
  { key: 'stav',       label: 'Stav' },
  { key: 'titul',      label: 'Titul' },
  { key: 'zakaznik',   label: 'Zákazník' },
  { key: 'ks',         label: 'Ks', num: true },
  { key: 'barva',      label: 'Barva / kód' },
  { key: 'obal',       label: 'Pytlík' },
  { key: 'kompletace', label: 'Kompletace' },
  { key: 'expedice',   label: 'Expedice' },
  { key: 'prijato',    label: 'Přijato' },
  { key: 'termin',     label: 'Odeslat do' },
  { key: 'poznamka',   label: 'Poznámka' },
];
const SORTS = [
  { key: 'termin',   label: 'Termín odeslání' },
  { key: 'prijato',  label: 'Datum přijetí' },
  { key: 'titul',    label: 'Název titulu' },
  { key: 'zakaznik', label: 'Zákazník' },
  { key: 'ks',       label: 'Počet ks' },
  { key: 'stav',     label: 'Stav' },
  { key: 'barva',    label: 'Barva' },
  { key: 'upraveno', label: 'Naposledy upraveno' },
];
const TEXT_FIELDS = ['titul', 'zakaznik', 'barva', 'kodBarvy', 'obal', 'kompletace', 'expedice', 'poznamka'];

// ---------- stav aplikace ----------
const LS = {
  get(k, d) { try { const v = localStorage.getItem('lisovna.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('lisovna.' + k, JSON.stringify(v)); } catch {} },
};
const state = {
  rows: [],
  settings: {},
  demo: true,
  filter: LS.get('filter', 'active'),
  q: '',
  sort: LS.get('sort', { key: 'termin', dir: 1 }),
  group: LS.get('group', ''),
  view: LS.get('view', 'table'),
  hidden: new Set(LS.get('hiddenCols', [])),
  theme: LS.get('theme', 'dark'),
  lastSync: null,
  syncState: 'idle',
  syncError: '',
  pending: 0,
  editing: null,       // {id, snapshot} nebo {id:null}
  formStatus: 'ceka',
  timer: null,
};

// ---------- datum ----------
const DAY = 86400000;
function today0() { const d = new Date(); d.setHours(0, 0, 0, 0); return d; }
function parseDate(s) {
  if (!s) return null;
  const m = String(s).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return new Date(+m[1], +m[2] - 1, +m[3]);
  const c = String(s).match(/^(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4})/);
  if (c) return new Date(+c[3], +c[2] - 1, +c[1]);
  return null;
}
const WD = ['ne', 'po', 'út', 'st', 'čt', 'pá', 'so'];
function fmtDate(s, withDay = true) {
  const d = parseDate(s);
  if (!d) return s ? esc(s) : '<span class="muted">—</span>';
  const yr = d.getFullYear() !== new Date().getFullYear() ? ' ' + d.getFullYear() : '';
  return (withDay ? WD[d.getDay()] + ' ' : '') + d.getDate() + '. ' + (d.getMonth() + 1) + '.' + yr;
}
function daysTo(s) { const d = parseDate(s); return d ? Math.round((d - today0()) / DAY) : null; }
function relDays(n) {
  if (n === 0) return 'dnes';
  if (n === 1) return 'zítra';
  if (n === -1) return 'včera';
  if (n > 0) return 'za ' + n + (n < 5 ? ' dny' : ' dní');
  return 'před ' + (-n) + ' dny';
}
function isoWeek(d) {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const day = t.getUTCDay() || 7; t.setUTCDate(t.getUTCDate() + 4 - day);
  const y0 = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  return { y: t.getUTCFullYear(), w: Math.ceil(((t - y0) / DAY + 1) / 7) };
}
function weekStart(d) { const x = new Date(d); const day = (x.getDay() + 6) % 7; x.setDate(x.getDate() - day); return x; }
function timeAgo(t) {
  if (!t) return '';
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 10) return 'právě teď';
  if (s < 60) return 'před ' + s + ' s';
  const m = Math.round(s / 60); if (m < 60) return 'před ' + m + ' min';
  return 'před ' + Math.round(m / 60) + ' h';
}

// ---------- pomocné ----------
function esc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function num(v) { if (v === '' || v == null) return null; const n = Number(String(v).replace(/\s/g, '').replace(',', '.')); return isNaN(n) ? null : n; }
function fmtNum(n) { return n == null ? '' : n.toLocaleString('cs-CZ'); }
function plural(n, a, b, c) { return n === 1 ? a : (n >= 2 && n <= 4 ? b : c); }

function normalizeRow(r) {
  const o = { ...r };
  o.id = String(o.id ?? '');
  o._s = statusKey(o.stav);
  o.stav = ST[o._s].label;
  o.ks = num(o.ks);
  o.lisovano = num(o.lisovano);
  TEXT_FIELDS.forEach(k => { o[k] = o[k] == null ? '' : String(o[k]); });
  return o;
}
function inWeek(r) { const d = daysTo(r.termin); return d != null && d >= 0 && d <= 7 && !DONE.has(r._s); }
function isOverdue(r) { const d = daysTo(r.termin); return d != null && d < 0 && !DONE.has(r._s); }

// ---------- barvy vinylu ----------
const COLOR_WORDS = [
  [['cerna', 'black', 'cerny'], '#141414'],
  [['bila', 'white', 'bily'], '#f2f2ee'],
  [['bordo', 'vinova', 'burgundy', 'oxblood'], '#6e1a2a'],
  [['cervena', 'red', 'cerveny'], '#d3302f'],
  [['ruzova', 'pink', 'magenta'], '#ec6aa6'],
  [['oranzova', 'orange'], '#f57c00'],
  [['zluta', 'yellow', 'mustard', 'horcicova'], '#f2c200'],
  [['zlata', 'gold'], '#c9a227'],
  [['tyrkys', 'turquoise', 'teal', 'petrol'], '#1fb0aa'],
  [['svetle modra', 'baby blue', 'light blue', 'sky'], '#79c3ff'],
  [['modra', 'blue', 'navy'], '#2160d8'],
  [['mint', 'mentol'], '#98e3c0'],
  [['zelena', 'green', 'olive', 'olivova'], '#2e9d4f'],
  [['fialova', 'purple', 'violet', 'lila', 'lilac'], '#7b45c4'],
  [['hneda', 'brown', 'coke bottle', 'cola'], '#7a4a26'],
  [['seda', 'grey', 'gray', 'smoke', 'kourova'], '#8a8a8a'],
  [['stribrna', 'silver'], '#c4c7cc'],
  [['krem', 'cream', 'bezova', 'beige', 'bone'], '#efe3c4'],
];
function colorStyle(barva) {
  const n = ' ' + norm(barva) + ' ';
  if (!n.trim()) return 'background: var(--border2)';
  const found = [];
  for (const [words, hex] of COLOR_WORDS) {
    if (words.some(w => n.includes(' ' + w))) found.push(hex);
    if (found.length >= 3) break;
  }
  const clear = /\b(transparent|pruhledn|cira|ciry|clear|crystal|glass)/.test(n);
  const marble = /\b(marble|mramor|splatter|swirl|mix|galaxy|smoke|vortex|eco|pruh|stripe)/.test(n);
  if (!found.length) found.push(clear ? '#cfe3ef' : '#777');
  let bg;
  if (marble && found.length > 1) bg = `conic-gradient(${found.concat(found[0]).join(',')})`;
  else if (marble) bg = `conic-gradient(${found[0]}, #ddd, ${found[0]}, #333, ${found[0]})`;
  else if (found.length > 1) bg = `linear-gradient(135deg, ${found[0]} 0 50%, ${found[1]} 50% 100%)`;
  else bg = found[0];
  return `background:${bg};${clear ? 'opacity:.6;' : ''}`;
}

// ---------- filtr / řazení / skupiny ----------
function matchesSearch(r, q) {
  if (!q) return true;
  const hay = norm([r.titul, r.zakaznik, r.barva, r.kodBarvy, r.obal, r.kompletace, r.expedice, r.poznamka, r.stav, r.id].join(' '));
  return norm(q).split(' ').every(t => hay.includes(t));
}
function matchesFilter(r, f) {
  switch (f) {
    case 'all': return true;
    case 'active': return r._s !== 'odeslano';
    case 'overdue': return isOverdue(r);
    case 'week': return inWeek(r);
    default: return r._s === f;
  }
}
function cmp(a, b, key) {
  if (key === 'stav') return ST[a._s].order - ST[b._s].order;
  if (key === 'ks') return (a.ks ?? -1) - (b.ks ?? -1);
  if (key === 'prijato' || key === 'termin') {
    const x = parseDate(a[key]), y = parseDate(b[key]);
    if (!x && !y) return 0; if (!x) return 1e15; if (!y) return -1e15;
    return x - y;
  }
  if (key === 'upraveno') return String(a.upraveno || '').localeCompare(String(b.upraveno || ''));
  const x = String(a[key] || ''), y = String(b[key] || '');
  if (!x && y) return 1e15; if (x && !y) return -1e15;
  return x.localeCompare(y, 'cs', { sensitivity: 'base', numeric: true });
}
function sortRows(rows) {
  const { key, dir } = state.sort;
  return rows.slice().sort((a, b) => {
    let c = cmp(a, b, key);
    if (Math.abs(c) >= 1e15) return c > 0 ? 1 : -1;   // prázdné vždy na konec
    c = c * dir;
    if (c === 0) c = cmp(a, b, 'termin') || cmp(a, b, 'titul');
    return Math.sign(c);
  });
}
function visibleRows(ignoreStatus = false) {
  return sortRows(state.rows.filter(r => matchesSearch(r, state.q) && (ignoreStatus || matchesFilter(r, state.filter))));
}
function groupRows(rows) {
  const g = state.group;
  if (!g) return [{ key: '', label: '', rows }];
  const map = new Map();
  for (const r of rows) {
    let k, label, ord;
    if (g === 'stav') { k = r._s; label = ST[r._s].label; ord = ST[r._s].order; }
    else if (g === 'tyden') {
      const d = parseDate(r.termin);
      if (!d) { k = 'zz'; label = 'Bez termínu'; ord = 1e9; }
      else {
        const w = isoWeek(d), ws = weekStart(d), we = new Date(ws); we.setDate(ws.getDate() + 6);
        const tw = isoWeek(new Date());
        k = w.y + '-' + String(w.w).padStart(2, '0');
        const rel = (w.y === tw.y && w.w === tw.w) ? ' · tento týden' : '';
        label = `Týden ${w.w} (${ws.getDate()}. ${ws.getMonth() + 1}. – ${we.getDate()}. ${we.getMonth() + 1}.)${rel}`;
        ord = ws.getTime();
      }
    } else {
      const v = (r[g] || '').trim();
      k = norm(v) || 'zz'; label = v || '(nevyplněno)'; ord = v ? 0 : 1;
    }
    if (!map.has(k)) map.set(k, { key: k, label, ord, rows: [] });
    map.get(k).rows.push(r);
  }
  return [...map.values()].sort((a, b) => (a.ord - b.ord) || a.label.localeCompare(b.label, 'cs'));
}

// ---------- render ----------
function render() {
  document.documentElement.dataset.theme = state.theme;
  $('#demoBanner').hidden = !state.demo;
  renderStats();
  renderChips();
  renderToolbar();
  renderSync();
  if (state.view === 'board') renderBoard(); else renderTable();
  renderDatalists();
}

function renderStats() {
  const active = state.rows.filter(r => r._s !== 'odeslano');
  const sum = rs => rs.reduce((a, r) => a + (r.ks || 0), 0);
  const inPress = state.rows.filter(r => r._s === 'lis');
  const week = state.rows.filter(inWeek);
  const late = state.rows.filter(isOverdue);
  const ready = state.rows.filter(r => r._s === 'hotovo');
  const toPress = active.filter(r => !DONE.has(r._s)).reduce((a, r) => a + Math.max(0, (r.ks || 0) - (r.lisovano || 0)), 0);
  const tiles = [
    { f: 'active', lbl: 'Rozpracováno', val: active.length, sub: fmtNum(toPress) + ' ks zbývá vylisovat', c: 'var(--accent)' },
    { f: 'lis', lbl: 'V lisu', val: inPress.length, sub: fmtNum(sum(inPress)) + ' ks', c: 'var(--s-lis)' },
    { f: 'week', lbl: 'Odeslat do 7 dní', val: week.length, sub: fmtNum(sum(week)) + ' ks', c: 'var(--s-kompletace)' },
    { f: 'hotovo', lbl: 'Hotovo k expedici', val: ready.length, sub: fmtNum(sum(ready)) + ' ks', c: 'var(--s-hotovo)' },
    { f: 'overdue', lbl: 'Po termínu', val: late.length, sub: late.length ? 'nutno řešit' : 'vše v pořádku', c: 'var(--s-problem)', alert: late.length > 0 },
  ];
  $('#stats').innerHTML = tiles.map(t => `
    <div class="stat ${state.filter === t.f ? 'active' : ''} ${t.alert ? 'alert' : ''}" data-f="${t.f}" style="--c:${t.c}">
      <div class="lbl">${t.lbl}</div>
      <div class="val">${t.val}<small>${esc(t.sub)}</small></div>
    </div>`).join('');
}

function renderChips() {
  const base = state.rows.filter(r => matchesSearch(r, state.q));
  const count = f => base.filter(r => matchesFilter(r, f)).length;
  const chips = [
    { f: 'active', label: 'Aktivní' },
    { f: 'all', label: 'Vše' },
    ...STATUSES.map(s => ({ f: s.key, label: s.label, c: `var(--s-${s.key})` })),
  ];
  $('#filterChips').innerHTML = chips.map(c => `
    <button class="chip ${state.filter === c.f ? 'on' : ''}" data-f="${c.f}" ${c.c ? `style="--c:${c.c}"` : ''}>
      ${c.c ? '<span class="sw"></span>' : ''}${c.label} <span class="n">${count(c.f)}</span>
    </button>`).join('');
}

function renderToolbar() {
  const sk = $('#sortKey');
  if (!sk.options.length) sk.innerHTML = SORTS.map(s => `<option value="${s.key}">${s.label}</option>`).join('');
  sk.value = state.sort.key;
  $('#sortDir').innerHTML = state.sort.dir === 1
    ? '<svg viewBox="0 0 24 24"><path d="M12 5v14M6 13l6 6 6-6"/></svg>'
    : '<svg viewBox="0 0 24 24"><path d="M12 19V5M6 11l6-6 6 6"/></svg>';
  $('#sortDir').title = state.sort.dir === 1 ? 'Vzestupně' : 'Sestupně';
  $('#groupKey').value = state.group;
  $$('#viewSeg button').forEach(b => b.classList.toggle('on', b.dataset.view === state.view));
}

function renderSync() {
  const dot = $('#syncDot'), txt = $('#syncText');
  dot.className = 'dot';
  if (state.demo) { dot.classList.add('demo'); txt.textContent = 'Demo – nepřipojeno'; return; }
  if (state.syncState === 'syncing') { dot.classList.add('syncing'); txt.textContent = 'Synchronizuji…'; }
  else if (state.syncState === 'error') { dot.classList.add('error'); txt.textContent = 'Offline · ' + (state.lastSync ? 'data ' + timeAgo(state.lastSync) : 'bez dat'); }
  else if (state.lastSync) { dot.classList.add('ok'); txt.textContent = 'Synchronizováno ' + timeAgo(state.lastSync); }
  $('#syncBox').title = state.syncError || 'Stav synchronizace s Google tabulkou';
}

function statusPill(r) {
  return `<button class="pill" data-act="status" data-id="${esc(r.id)}" style="--st:var(--s-${r._s})">${ST[r._s].label}<svg class="chev" viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></svg></button>`;
}
function dueCell(r) {
  const d = daysTo(r.termin);
  if (d == null) return fmtDate(r.termin);
  let cls = '';
  if (!DONE.has(r._s)) { if (d < 0) cls = 'late'; else if (d <= 3) cls = 'soon'; }
  const rel = r._s === 'odeslano' ? '' : relDays(d);
  return `<span class="due ${cls}"><span class="abs">${fmtDate(r.termin)}</span>${rel ? `<span class="rel">${rel}</span>` : ''}</span>`;
}
function qtyCell(r) {
  if (r.ks == null) return '<span class="muted">—</span>';
  const done = r.lisovano ?? (DONE.has(r._s) ? r.ks : null);
  const pct = done != null && r.ks ? Math.min(100, Math.round(done / r.ks * 100)) : 0;
  return `<span class="qty"><b>${fmtNum(r.ks)}</b>${done != null && !DONE.has(r._s)
    ? `<span class="bar"><i style="width:${pct}%"></i></span><span class="of">${fmtNum(done)} hotovo</span>` : ''}</span>`;
}
function colorCell(r) {
  if (!r.barva && !r.kodBarvy) return '<span class="muted">—</span>';
  return `<span class="color-cell"><span class="swatch" style="${colorStyle(r.barva)}"></span>${esc(r.barva)}${r.kodBarvy ? ` <span class="code">${esc(r.kodBarvy)}</span>` : ''}</span>`;
}
function cellHtml(col, r) {
  switch (col.key) {
    case 'stav': return statusPill(r);
    case 'titul': return `<span class="titul">${esc(r.titul) || '<span class="muted">(bez názvu)</span>'}</span>${isOverdue(r) ? '<span class="tag-late">po termínu</span>' : ''}`;
    case 'ks': return qtyCell(r);
    case 'barva': return colorCell(r);
    case 'prijato': return fmtDate(r.prijato);
    case 'termin': return dueCell(r);
    default: return r[col.key] ? esc(r[col.key]) : '<span class="muted">—</span>';
  }
}

function renderTable() {
  const rows = visibleRows();
  const el = $('#content');
  if (!state.rows.length) { el.innerHTML = emptyHtml(true); return; }
  if (!rows.length) { el.innerHTML = emptyHtml(false); return; }
  const cols = COLUMNS.filter(c => !state.hidden.has(c.key));
  const head = cols.map(c => {
    const sorted = state.sort.key === c.key;
    return `<th class="${c.num ? 'num' : ''} ${sorted ? 'sorted' : ''}" data-sort="${c.key}">${c.label}${sorted ? `<span class="arr">${state.sort.dir === 1 ? '↑' : '↓'}</span>` : ''}</th>`;
  }).join('');
  const groups = groupRows(rows);
  let body = '';
  for (const g of groups) {
    if (state.group) {
      const ks = g.rows.reduce((a, r) => a + (r.ks || 0), 0);
      body += `<tr class="group"><td colspan="${cols.length}">${esc(g.label)}<span class="gmeta">${g.rows.length} ${plural(g.rows.length, 'zakázka', 'zakázky', 'zakázek')} · ${fmtNum(ks)} ks</span></td></tr>`;
    }
    for (const r of g.rows) {
      const cls = ['row', isOverdue(r) ? 'overdue' : '', r._s === 'odeslano' ? 'done' : ''].join(' ');
      body += `<tr class="${cls}" data-id="${esc(r.id)}" data-s="${r._s}" style="--st:var(--s-${r._s})">` +
        cols.map(c => `<td class="${c.num ? 'num' : ''} ${c.key === 'poznamka' ? 'note' : ''}" ${c.key === 'poznamka' && r.poznamka ? `title="${esc(r.poznamka)}"` : ''}>${cellHtml(c, r)}</td>`).join('') + '</tr>';
    }
  }
  el.innerHTML = `<div class="tbl-wrap"><table class="grid"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
}

function renderBoard() {
  const rows = visibleRows(true);
  const el = $('#content');
  if (!state.rows.length) { el.innerHTML = emptyHtml(true); return; }
  const showDone = state.filter === 'all' || state.filter === 'odeslano';
  const cols = STATUSES.filter(s => s.key !== 'odeslano' || showDone);
  el.innerHTML = `<div class="board">${cols.map(s => {
    const list = rows.filter(r => r._s === s.key);
    const ks = list.reduce((a, r) => a + (r.ks || 0), 0);
    return `<section class="col" data-s="${s.key}" style="--st:var(--s-${s.key})">
      <div class="col-head"><span class="sw"></span>${s.label}<span class="n">${list.length} · ${fmtNum(ks)} ks</span></div>
      <div class="col-body">${list.map(cardHtml).join('')}</div>
    </section>`;
  }).join('')}</div>`;
}
function cardHtml(r) {
  const done = r.lisovano;
  const pct = done != null && r.ks ? Math.min(100, Math.round(done / r.ks * 100)) : null;
  return `<article class="card ${isOverdue(r) ? 'overdue' : ''}" draggable="true" data-id="${esc(r.id)}" style="--st:var(--s-${r._s})">
    <div class="t">${esc(r.titul) || '(bez názvu)'}</div>
    <div class="c">${esc(r.zakaznik) || '—'}</div>
    <div class="row2">
      <span class="color-cell"><span class="swatch" style="${colorStyle(r.barva)}"></span>${esc(r.barva || '—')}</span>
      <span class="grow"></span><b>${r.ks != null ? fmtNum(r.ks) + ' ks' : ''}</b>
    </div>
    <div class="row2" style="margin-top:6px">${r.termin ? dueCell(r) : '<span class="muted">bez termínu</span>'}<span class="grow"></span>${r.kodBarvy ? `<span class="code">${esc(r.kodBarvy)}</span>` : ''}</div>
    ${pct != null && !DONE.has(r._s) ? `<div class="bar"><i style="width:${pct}%"></i></div>` : ''}
  </article>`;
}

function emptyHtml(noData) {
  if (noData) return `<div class="empty"><h3>Zatím tu nejsou žádné zakázky</h3><p>${state.syncState === 'error' ? esc(state.syncError) : 'Přidej první zakázku tlačítkem „Nová zakázka“.'}</p></div>`;
  return `<div class="empty"><h3>Nic neodpovídá filtru</h3><p>Zkus jiný filtr nebo vyhledávání.</p></div>`;
}

function renderDatalists() {
  const keys = ['zakaznik', 'barva', 'kodBarvy', 'obal', 'kompletace', 'expedice'];
  $('#datalists').innerHTML = keys.map(k => {
    const vals = [...new Set(state.rows.map(r => (r[k] || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'cs'));
    return `<datalist id="dl-${k}">${vals.map(v => `<option value="${esc(v)}">`).join('')}</datalist>`;
  }).join('');
}

// ---------- synchronizace ----------
async function api(payload) {
  if (!bridge) return { ok: false, error: 'Mimo aplikaci – jen demo' };
  return bridge.call(payload);
}
async function sync() {
  if (state.demo) { render(); return; }
  if (state.syncState === 'syncing') return;
  state.syncState = 'syncing'; renderSync();
  const r = await api({ action: 'list' });
  if (r.ok) {
    if (state.pending === 0) {
      state.rows = r.data.rows.map(normalizeRow);
      LS.set('cache', state.rows);
    }
    state.lastSync = Date.now();
    state.syncState = 'ok'; state.syncError = '';
    if (r.data.sheet) $('#sheetName').textContent = 'List: ' + r.data.sheet;
  } else {
    state.syncState = 'error'; state.syncError = r.error;
    if (!state.lastSync) toast(r.error, 'error');
  }
  render();
}
function startTimer() {
  clearInterval(state.timer);
  if (state.demo) return;
  const sec = Math.max(10, Number(state.settings.interval) || 30);
  state.timer = setInterval(() => { if (!document.hidden) sync(); }, sec * 1000);
}
setInterval(renderSync, 10000);
document.addEventListener('visibilitychange', () => { if (!document.hidden && !state.demo && Date.now() - (state.lastSync || 0) > 15000) sync(); });

function saveDemo() { if (state.demo) LS.set('demoRows', state.rows); }

async function updateRow(id, changes) {
  const row = state.rows.find(r => r.id === id);
  if (!row) return false;
  const before = { ...row };
  Object.assign(row, normalizeRow({ ...row, ...changes, upraveno: new Date().toISOString() }));
  render();
  if (state.demo) { saveDemo(); return true; }
  state.pending++;
  const r = await api({ action: 'update', id, changes });
  state.pending--;
  if (!r.ok) {
    Object.assign(row, before); render();
    toast('Neuloženo: ' + r.error, 'error');
    return false;
  }
  if (r.data.row) Object.assign(row, normalizeRow(r.data.row));
  LS.set('cache', state.rows);
  render();
  return true;
}
async function addRow(data) {
  const tmp = normalizeRow({ ...data, id: 'tmp-' + Date.now(), upraveno: new Date().toISOString() });
  state.rows.push(tmp); render();
  if (state.demo) { tmp.id = 'D' + Math.random().toString(36).slice(2, 8).toUpperCase(); saveDemo(); render(); return true; }
  state.pending++;
  const r = await api({ action: 'add', row: data });
  state.pending--;
  if (!r.ok) {
    state.rows = state.rows.filter(x => x !== tmp); render();
    toast('Zakázku se nepodařilo přidat: ' + r.error, 'error');
    return false;
  }
  Object.assign(tmp, normalizeRow(r.data.row));
  LS.set('cache', state.rows);
  render();
  return true;
}
async function deleteRow(id) {
  const idx = state.rows.findIndex(r => r.id === id);
  if (idx < 0) return;
  const [row] = state.rows.splice(idx, 1); render();
  if (state.demo) { saveDemo(); return; }
  state.pending++;
  const r = await api({ action: 'delete', id });
  state.pending--;
  if (!r.ok) { state.rows.splice(idx, 0, row); render(); toast('Smazání selhalo: ' + r.error, 'error'); return; }
  LS.set('cache', state.rows);
  toast('Zakázka smazána');
}
async function setStatus(id, key) {
  const row = state.rows.find(r => r.id === id);
  if (!row || row._s === key) return;
  const changes = { stav: ST[key].label };
  if (await updateRow(id, changes)) toast(`${row.titul || 'Zakázka'} → ${ST[key].label}`);
}

// ---------- drawer ----------
const form = $('#form');
function openDrawer(id) {
  const row = id ? state.rows.find(r => r.id === id) : null;
  state.editing = { id: row ? row.id : null, snapshot: row ? { ...row } : null };
  form.reset();
  const t = today0();
  const iso = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const src = row || { prijato: iso(t) };
  for (const el of form.elements) {
    if (!el.name) continue;
    let v = src[el.name];
    if (el.type === 'date') { const d = parseDate(v); v = d ? iso(d) : ''; }
    el.value = v == null ? '' : v;
  }
  state.formStatus = row ? row._s : 'ceka';
  renderStatusPicker();
  $('#formTitle').textContent = row ? (row.titul || '(bez názvu)') : 'Nová zakázka';
  $('#formEyebrow').textContent = row ? 'Zakázka ' + row.id : 'Zakázka';
  $('#btnDelete').hidden = !row;
  $('#formMeta').textContent = row && row.upraveno ? 'Naposledy upraveno: ' + new Date(row.upraveno).toLocaleString('cs-CZ') : '';
  $('#drawerBackdrop').hidden = false;
  $('#drawer').classList.add('open');
  $('#drawer').setAttribute('aria-hidden', 'false');
  setTimeout(() => form.elements.titul.focus(), 150);
}
function closeDrawer() {
  state.editing = null;
  $('#drawer').classList.remove('open');
  $('#drawer').setAttribute('aria-hidden', 'true');
  $('#drawerBackdrop').hidden = true;
}
function renderStatusPicker() {
  $('#statusPicker').innerHTML = STATUSES.map(s =>
    `<button type="button" data-s="${s.key}" class="${state.formStatus === s.key ? 'on' : ''}" style="--st:var(--s-${s.key})">${s.label}</button>`).join('');
}
async function submitForm(e) {
  e && e.preventDefault();
  if (!state.editing) return;
  const data = {};
  for (const el of form.elements) if (el.name) data[el.name] = el.value.trim();
  if (!data.titul) { form.elements.titul.focus(); toast('Vyplň název titulu', 'error'); return; }
  data.stav = ST[state.formStatus].label;
  const { id, snapshot } = state.editing;
  closeDrawer();
  if (!id) { if (await addRow(data)) toast('Zakázka přidána'); return; }
  // posíláme jen změněná pole – nepřepíšeme, co mezitím změnil někdo jiný
  const changes = {};
  for (const k of Object.keys(data)) {
    const old = snapshot[k] == null ? '' : String(snapshot[k]);
    let oldCmp = old;
    if (k === 'prijato' || k === 'termin') { const d = parseDate(old); oldCmp = d ? d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0') : old; }
    if (k === 'stav') oldCmp = ST[snapshot._s].label;
    if (String(data[k]) !== oldCmp) changes[k] = data[k];
  }
  if (!Object.keys(changes).length) return;
  if (await updateRow(id, changes)) toast('Uloženo');
}

// ---------- popover ----------
const pop = $('#popover');
function openPopover(anchor, html, onClick) {
  pop.innerHTML = html;
  pop.hidden = false;
  const r = anchor.getBoundingClientRect();
  const pw = pop.offsetWidth, ph = pop.offsetHeight;
  let x = Math.min(r.left, innerWidth - pw - 10), y = r.bottom + 6;
  if (y + ph > innerHeight - 10) y = r.top - ph - 6;
  pop.style.left = x + 'px'; pop.style.top = Math.max(10, y) + 'px';
  pop.onclick = ev => { onClick(ev); };
}
function closePopover() { pop.hidden = true; pop.onclick = null; }
document.addEventListener('mousedown', e => { if (!pop.hidden && !pop.contains(e.target) && !e.target.closest('[data-act="status"],#btnMore')) closePopover(); });

function statusMenu(anchor, id) {
  const row = state.rows.find(r => r.id === id);
  openPopover(anchor, '<div class="hd">Změnit stav</div>' + STATUSES.map(s =>
    `<button data-s="${s.key}" style="--st:var(--s-${s.key})"><span class="sw"></span>${s.label}${row && row._s === s.key ? ' ✓' : ''}</button>`).join(''),
    ev => { const b = ev.target.closest('button[data-s]'); if (b) { closePopover(); setStatus(id, b.dataset.s); } });
}
function moreMenu(anchor) {
  const colItems = COLUMNS.filter(c => !['stav', 'titul'].includes(c.key)).map(c =>
    `<label><input type="checkbox" data-col="${c.key}" ${state.hidden.has(c.key) ? '' : 'checked'}> ${c.label}</label>`).join('');
  openPopover(anchor, `
    <button data-a="csv">⬇︎ Export CSV (aktuální pohled)</button>
    <button data-a="print">🖨︎ Tisk / PDF (aktuální pohled)</button>
    <div class="sep"></div><div class="hd">Zobrazené sloupce</div>${colItems}`,
    ev => {
      const a = ev.target.closest('button[data-a]');
      if (a) { closePopover(); if (a.dataset.a === 'csv') exportCsv(); else { if (state.view !== 'table') { state.view = 'table'; render(); } setTimeout(() => window.print(), 50); } return; }
      const cb = ev.target.closest('input[data-col]');
      if (cb) { setTimeout(() => { cb.checked ? state.hidden.delete(cb.dataset.col) : state.hidden.add(cb.dataset.col); LS.set('hiddenCols', [...state.hidden]); render(); }, 0); }
    });
}

function exportCsv() {
  const rows = visibleRows();
  const cols = [['id', 'ID'], ['stav', 'Stav'], ['titul', 'Titul'], ['zakaznik', 'Zákazník'], ['ks', 'Ks'], ['lisovano', 'Vylisováno'], ['barva', 'Barva'], ['kodBarvy', 'Kód barvy'], ['obal', 'Pytlík'], ['kompletace', 'Kompletace'], ['expedice', 'Expedice'], ['prijato', 'Přijato'], ['termin', 'Odeslat do'], ['poznamka', 'Poznámka']];
  const q = v => '"' + String(v ?? '').replace(/"/g, '""') + '"';
  const csv = '\ufeff' + [cols.map(c => q(c[1])).join(';'), ...rows.map(r => cols.map(c => q(r[c[0]])).join(';'))].join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  a.download = 'lisovna-' + new Date().toISOString().slice(0, 10) + '.csv';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

// ---------- toast ----------
function toast(msg, type = '') {
  const t = document.createElement('div');
  t.className = 'toast ' + type; t.textContent = msg;
  $('#toasts').appendChild(t);
  setTimeout(() => t.remove(), type === 'error' ? 6000 : 2600);
}

// ---------- nastavení ----------
function openSettings() {
  $('#setUrl').value = state.settings.url || '';
  $('#setToken').value = state.settings.token || '';
  $('#setInterval').value = String(state.settings.interval || 30);
  $('#testResult').textContent = ''; $('#testResult').className = 'test-result';
  $('#settingsModal').hidden = false;
  setTimeout(() => $('#setUrl').focus(), 50);
}
async function saveSettings(test) {
  const patch = { url: $('#setUrl').value.trim(), token: $('#setToken').value, interval: Number($('#setInterval').value) };
  if (!bridge) { $('#testResult').textContent = 'Nastavení funguje jen v desktopové aplikaci.'; $('#testResult').className = 'test-result err'; return false; }
  await bridge.setSettings(patch);
  state.settings = { ...state.settings, ...patch };
  if (test) {
    $('#testResult').textContent = 'Zkouším spojení…'; $('#testResult').className = 'test-result';
    const r = await api({ action: 'list' });
    if (r.ok) { $('#testResult').textContent = `✓ Spojeno – list „${r.data.sheet}“, ${r.data.rows.length} zakázek.`; $('#testResult').className = 'test-result ok'; }
    else { $('#testResult').textContent = '✕ ' + r.error; $('#testResult').className = 'test-result err'; }
    return r.ok;
  }
  return true;
}
async function applySettings() {
  const wasDemo = state.demo;
  state.demo = !state.settings.url;
  if (!state.demo && wasDemo) { state.rows = LS.get('cache', []).map(normalizeRow); state.lastSync = null; }
  if (state.demo) loadDemo();
  startTimer();
  await sync();
}

// ---------- demo data ----------
function loadDemo() {
  const saved = LS.get('demoRows', null);
  if (saved && saved.length) { state.rows = saved.map(normalizeRow); return; }
  const d = n => { const x = today0(); x.setDate(x.getDate() + n); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0'); };
  const demo = [
    ['V lisu', 'Půlnoční vlak – Stanice', 'Indies Records', 500, 320, 'černá', 'BLK-180', 'antistatický', 'obal + insert + fólie', 'PPL', -12, 4, '180 g'],
    ['V lisu', 'Mořská sůl (LP)', 'Supraphon', 1000, 150, 'transparent red', 'TR-07', 'papírový', 'gatefold + fólie', 'paleta', -15, 9, ''],
    ['Čeká', 'Ozvěny 2', 'Kapela Nebe', 300, null, 'bílá/černá marble', 'MRB-BW', 'antistatický', 'obal + fólie + sticker', 'osobní odběr', -3, 18, 'čeká na schválení testpressu'],
    ['Kompletace', 'Live at Lucerna', 'Warner CZ', 750, 750, 'zlatá', 'GLD-02', 'antistatický', 'gatefold + booklet + fólie', 'PPL', -20, 2, ''],
    ['Hotovo', 'Severní Vítr', 'Black Cave Rec.', 200, 200, 'zelená', 'GRN-11', 'papírový', 'obal + fólie', 'Zásilkovna', -25, 1, ''],
    ['Problém', 'Kovová Noc', 'Metalgate', 400, 90, 'černá', 'BLK-140', 'antistatický', 'obal + insert', 'paleta', -30, -2, 'praskliny na straně B – nové matrice'],
    ['Odesláno', 'Pražské jaro 1968', 'Supraphon', 1500, 1500, 'černá', 'BLK-180', 'papírový', 'box 2LP', 'paleta', -40, -6, ''],
    ['Čeká', 'Dream Pop Kompilace', 'Polí5', 250, null, 'světle modrá transparent', 'LBL-T3', 'antistatický', 'obal + fólie', 'PPL', -1, 25, ''],
    ['Čeká', 'Bez obalu (EP)', 'Lenka K.', 100, null, 'oranžová splatter', 'ORS-01', 'antistatický', 'jen deska', 'osobní odběr', 0, 30, '10" formát'],
    ['Hotovo', 'Dub Session Vol. 3', 'Riddim CZ', 300, 300, 'žlutá', 'YLW-04', 'antistatický', 'obal + fólie', 'PPL', -18, 0, 'zákazník volá kvůli dopravě'],
  ];
  state.rows = demo.map((a, i) => normalizeRow({
    id: 'D' + (1001 + i), stav: a[0], titul: a[1], zakaznik: a[2], ks: a[3], lisovano: a[4], barva: a[5], kodBarvy: a[6],
    obal: a[7], kompletace: a[8], expedice: a[9], prijato: d(a[10]), termin: d(a[11]), poznamka: a[12],
    upraveno: new Date(Date.now() - i * 3600e3).toISOString(),
  }));
}

// ---------- drag & drop (nástěnka) ----------
let dragId = null;
document.addEventListener('dragstart', e => {
  const c = e.target.closest && e.target.closest('.card');
  if (!c) return;
  dragId = c.dataset.id; c.classList.add('dragging');
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/plain', dragId);
});
document.addEventListener('dragend', e => { const c = e.target.closest && e.target.closest('.card'); if (c) c.classList.remove('dragging'); $$('.col.drop').forEach(x => x.classList.remove('drop')); });
document.addEventListener('dragover', e => {
  const col = e.target.closest && e.target.closest('.col');
  if (!col || !dragId) return;
  e.preventDefault();
  $$('.col.drop').forEach(x => x !== col && x.classList.remove('drop'));
  col.classList.add('drop');
});
document.addEventListener('drop', e => {
  const col = e.target.closest && e.target.closest('.col');
  if (!col || !dragId) return;
  e.preventDefault();
  col.classList.remove('drop');
  const id = dragId; dragId = null;
  setStatus(id, col.dataset.s);
});

// ---------- události ----------
$('#content').addEventListener('click', e => {
  const st = e.target.closest('[data-act="status"]');
  if (st) { e.stopPropagation(); statusMenu(st, st.dataset.id); return; }
  const th = e.target.closest('th[data-sort]');
  if (th) {
    const k = th.dataset.sort;
    if (!SORTS.some(s => s.key === k)) {
      SORTS.push({ key: k, label: COLUMNS.find(c => c.key === k).label });
      $('#sortKey').innerHTML = '';
    }
    state.sort = state.sort.key === k ? { key: k, dir: -state.sort.dir } : { key: k, dir: 1 };
    LS.set('sort', state.sort); render(); return;
  }
  const row = e.target.closest('tr.row, .card');
  if (row) openDrawer(row.dataset.id);
});
$('#stats').addEventListener('click', e => {
  const s = e.target.closest('.stat'); if (!s) return;
  state.filter = state.filter === s.dataset.f ? 'active' : s.dataset.f;
  LS.set('filter', state.filter); render();
});
$('#filterChips').addEventListener('click', e => {
  const c = e.target.closest('.chip'); if (!c) return;
  state.filter = c.dataset.f; LS.set('filter', state.filter); render();
});
$('#search').addEventListener('input', e => { state.q = e.target.value; render(); });
$('#sortKey').addEventListener('change', e => { state.sort = { key: e.target.value, dir: 1 }; LS.set('sort', state.sort); render(); });
$('#sortDir').addEventListener('click', () => { state.sort.dir *= -1; LS.set('sort', state.sort); render(); });
$('#groupKey').addEventListener('change', e => { state.group = e.target.value; LS.set('group', state.group); render(); });
$('#viewSeg').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; state.view = b.dataset.view; LS.set('view', state.view); render(); });
$('#btnMore').addEventListener('click', e => { if (!pop.hidden) { closePopover(); return; } moreMenu(e.currentTarget); });
$('#btnRefresh').addEventListener('click', () => state.demo ? toast('Demo režim – nejprve nastav připojení') : sync());
$('#btnTheme').addEventListener('click', () => { state.theme = state.theme === 'dark' ? 'light' : 'dark'; LS.set('theme', state.theme); render(); });
$('#btnSettings').addEventListener('click', openSettings);
$('#demoSettings').addEventListener('click', openSettings);
$('#btnNew').addEventListener('click', () => openDrawer(null));
$('#btnCloseDrawer').addEventListener('click', closeDrawer);
$('#btnCancel').addEventListener('click', closeDrawer);
$('#drawerBackdrop').addEventListener('click', closeDrawer);
$('#statusPicker').addEventListener('click', e => { const b = e.target.closest('button[data-s]'); if (!b) return; state.formStatus = b.dataset.s; renderStatusPicker(); });
form.addEventListener('submit', submitForm);
$('#btnDelete').addEventListener('click', () => {
  const ed = state.editing; if (!ed || !ed.id) return;
  const row = state.rows.find(r => r.id === ed.id);
  if (!confirm(`Opravdu smazat zakázku „${row ? row.titul : ed.id}“? Smaže se i řádek v Google tabulce.`)) return;
  closeDrawer(); deleteRow(ed.id);
});
$('#btnTest').addEventListener('click', () => saveSettings(true));
$('#btnSetCancel').addEventListener('click', () => { $('#settingsModal').hidden = true; });
$('#btnSetSave').addEventListener('click', async () => {
  if (await saveSettings(false)) { $('#settingsModal').hidden = true; toast('Nastavení uloženo'); applySettings(); }
});

document.addEventListener('keydown', e => {
  const mod = e.metaKey || e.ctrlKey;
  if (e.key === 'Escape') {
    if (!pop.hidden) return closePopover();
    if (!$('#settingsModal').hidden) { $('#settingsModal').hidden = true; return; }
    if (state.editing) return closeDrawer();
    if (state.q) { $('#search').value = ''; state.q = ''; render(); }
  }
  if (mod && e.key.toLowerCase() === 'n') { e.preventDefault(); openDrawer(null); }
  if (mod && e.key.toLowerCase() === 'f') { e.preventDefault(); $('#search').focus(); $('#search').select(); }
  if (mod && e.key.toLowerCase() === 'r') { e.preventDefault(); if (!state.demo) sync(); }
  if (mod && e.key === 'Enter' && state.editing) { e.preventDefault(); submitForm(); }
});

// ---------- start ----------
(async function init() {
  if (bridge) {
    state.settings = await bridge.getSettings();
    if ((await bridge.platform()) === 'darwin') document.body.classList.add('is-mac');
  }
  state.demo = !state.settings.url;
  if (state.demo) loadDemo();
  else { state.rows = LS.get('cache', []).map(normalizeRow); }
  render();
  startTimer();
  if (!state.demo) sync();
})();
