/**
 * LISOVNA – API nad Google tabulkou
 * ---------------------------------
 * Vlož do: Google tabulka → Rozšíření → Apps Script → Code.gs
 * Pak: Nasadit → Nové nasazení → Webová aplikace
 *      Spustit jako: Já   |   Kdo má přístup: Kdokoli
 * URL končící na /exec vlož do aplikace Lisovna (Nastavení).
 */

// ===== NASTAVENÍ =====
const TOKEN = 'ZMEN-TOTO-HESLO';     // stejné heslo zadáš v aplikaci
const SHEET_NAME = '';               // prázdné = první list; jinak název listu, např. 'Zakázky'
const ADD_MISSING_COLUMNS = true;    // chybějící sloupce se přidají na konec tabulky

// Pole aplikace ↔ názvy sloupců v tabulce.
// "header" = název nově vytvořeného sloupce, "aliases" = jak se sloupec může jmenovat u tebe.
// Porovnává se bez diakritiky a velikosti písmen.
const FIELDS = [
  { key: 'id',         header: 'ID',           aliases: ['id zakazky', 'cislo'] },
  { key: 'stav',       header: 'Stav',         aliases: ['status', 'stav zakazky'] },
  { key: 'titul',      header: 'Titul',        aliases: ['nazev', 'nazev titulu', 'album', 'deska'] },
  { key: 'zakaznik',   header: 'Zákazník',     aliases: ['odberatel', 'klient', 'od koho', 'vydavatel', 'label'] },
  { key: 'ks',         header: 'Ks',           aliases: ['pocet', 'pocet ks', 'kusy', 'mnozstvi', 'naklad'], type: 'number' },
  { key: 'lisovano',   header: 'Vylisováno',   aliases: ['hotovo ks', 'vylisovano ks', 'nalisovano'], type: 'number' },
  { key: 'barva',      header: 'Barva',        aliases: ['barva vinylu', 'color', 'barva desky'] },
  { key: 'kodBarvy',   header: 'Kód barvy',    aliases: ['kod', 'kod barvy', 'kodove oznaceni', 'oznaceni barvy'] },
  { key: 'obal',       header: 'Pytlík',       aliases: ['pytlik', 'pytliky', 'obal', 'sacek', 'vnitrni obal'] },
  { key: 'kompletace', header: 'Kompletace',   aliases: ['baleni', 'kompletace a baleni'] },
  { key: 'expedice',   header: 'Expedice',     aliases: ['doprava', 'zpusob expedice', 'dopravce'] },
  { key: 'prijato',    header: 'Přijato',      aliases: ['datum prijeti', 'objednavka prisla', 'prijata', 'datum objednavky', 'objednano'], type: 'date' },
  { key: 'termin',     header: 'Odeslat do',   aliases: ['termin', 'termin odeslani', 'expedice do', 'deadline', 'datum odeslani', 'ma odejit', 'odeslat'], type: 'date' },
  { key: 'poznamka',   header: 'Poznámka',     aliases: ['poznamky', 'pozn', 'note'] },
  { key: 'upraveno',   header: 'Upraveno',     aliases: ['posledni zmena', 'zmeneno'], type: 'datetime' },
];

const STATUSES = ['Čeká', 'V lisu', 'Kompletace', 'Hotovo', 'Odesláno', 'Problém'];
const STATUS_COLORS = { 'V lisu': '#fff4c2', 'Kompletace': '#dbe8ff', 'Hotovo': '#d6f5dd', 'Odesláno': '#e3efe6', 'Problém': '#ffd9d6' };

// ===== HTTP =====
function doGet(e) {
  return handle_(() => {
    const p = (e && e.parameter) || {};
    checkToken_(p.token);
    return list_();
  });
}

function doPost(e) {
  return handle_(() => {
    const body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    checkToken_(body.token);
    switch (body.action) {
      case 'list':   return list_();
      case 'add':    return withLock_(() => add_(body.row || {}));
      case 'update': return withLock_(() => update_(body.id, body.changes || {}));
      case 'delete': return withLock_(() => remove_(body.id));
      case 'ping':   return { ok: true, sheet: getSheet_().getName() };
      default: throw new Error('Neznámá akce: ' + body.action);
    }
  });
}

function handle_(fn) {
  let out;
  try { out = fn(); if (out.ok === undefined) out.ok = true; }
  catch (err) { out = { ok: false, error: String(err && err.message || err) }; }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function checkToken_(t) { if (TOKEN && String(t || '') !== TOKEN) throw new Error('Neplatný token (heslo)'); }

function withLock_(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try { return fn(); } finally { lock.releaseLock(); }
}

// ===== POMOCNÉ =====
function norm_(s) {
  return String(s == null ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function getSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = SHEET_NAME ? ss.getSheetByName(SHEET_NAME) : ss.getSheets()[0];
  if (!sh) throw new Error('List "' + SHEET_NAME + '" nenalezen');
  return sh;
}

function tz_() { return SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone(); }

/** Vrátí {key: číslo sloupce (1-based)}. Volitelně doplní chybějící sloupce. */
function getMap_(sheet, addMissing) {
  let lastCol = sheet.getLastColumn();
  const headers = lastCol ? sheet.getRange(1, 1, 1, lastCol).getValues()[0] : [];
  const map = {};
  headers.forEach((h, i) => {
    const n = norm_(h);
    if (!n) return;
    for (const f of FIELDS) {
      if (map[f.key]) continue;
      if (norm_(f.header) === n || f.aliases.some(a => norm_(a) === n)) { map[f.key] = i + 1; break; }
    }
  });
  if (addMissing) {
    FIELDS.forEach(f => {
      if (map[f.key]) return;
      const required = ['id', 'stav', 'upraveno'].indexOf(f.key) >= 0;
      if (!required && !ADD_MISSING_COLUMNS) return;
      lastCol += 1;
      if (lastCol > sheet.getMaxColumns()) sheet.insertColumnAfter(sheet.getMaxColumns());
      sheet.getRange(1, lastCol).setValue(f.header).setFontWeight('bold');
      if (f.type === 'date') sheet.getRange(2, lastCol, Math.max(sheet.getMaxRows() - 1, 1), 1).setNumberFormat('d. m. yyyy');
      if (f.type === 'datetime') sheet.getRange(2, lastCol, Math.max(sheet.getMaxRows() - 1, 1), 1).setNumberFormat('d. m. yyyy H:mm');
      map[f.key] = lastCol;
    });
  }
  return map;
}

function newId_() { return Utilities.getUuid().replace(/-/g, '').slice(0, 8).toUpperCase(); }

function fieldType_(key) { const f = FIELDS.find(x => x.key === key); return f && f.type; }

function toClient_(key, v) {
  if (v === '' || v == null) return '';
  const type = fieldType_(key);
  if (v instanceof Date) {
    if (type === 'datetime') return v.toISOString();
    return Utilities.formatDate(v, tz_(), 'yyyy-MM-dd');
  }
  if (type === 'date' && typeof v === 'string') {
    const m = v.trim().match(/^(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4})$/);
    if (m) return m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2);
  }
  return v;
}

function toSheet_(key, v) {
  if (v === '' || v == null) return '';
  const type = fieldType_(key);
  if (type === 'date' && /^\d{4}-\d{2}-\d{2}$/.test(String(v))) return Utilities.parseDate(String(v), tz_(), 'yyyy-MM-dd');
  if (type === 'datetime') return new Date(v);
  if (type === 'number') { const n = Number(String(v).replace(/\s/g, '').replace(',', '.')); return isNaN(n) ? v : n; }
  return v;
}

function rowToObj_(values, map) {
  const o = {};
  Object.keys(map).forEach(k => { o[k] = toClient_(k, values[map[k] - 1]); });
  return o;
}

function findRow_(sheet, map, id) {
  const last = sheet.getLastRow();
  if (last < 2) return -1;
  const ids = sheet.getRange(2, map.id, last - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) if (String(ids[i][0]) === String(id)) return i + 2;
  return -1;
}

// ===== AKCE =====
function list_() {
  const sheet = getSheet_();
  const map = withLock_(() => {
    const m = getMap_(sheet, true);
    ensureIds_(sheet, m);
    return m;
  });
  const last = sheet.getLastRow();
  const width = sheet.getLastColumn();
  const rows = [];
  if (last >= 2) {
    const values = sheet.getRange(2, 1, last - 1, width).getValues();
    values.forEach(r => {
      if (r.every(c => c === '' || c == null)) return;
      rows.push(rowToObj_(r, map));
    });
  }
  return { ok: true, rows: rows, fields: Object.keys(map), sheet: sheet.getName(), serverTime: new Date().toISOString() };
}

/** Řádkům bez ID (zapsaným ručně v tabulce) vygeneruje ID. */
function ensureIds_(sheet, map) {
  const last = sheet.getLastRow();
  if (last < 2) return;
  const width = sheet.getLastColumn();
  const values = sheet.getRange(2, 1, last - 1, width).getValues();
  let changed = false;
  const ids = values.map(r => {
    const id = r[map.id - 1];
    const hasData = r.some((c, i) => i !== map.id - 1 && c !== '' && c != null);
    if (!id && hasData) { changed = true; return [newId_()]; }
    return [id];
  });
  if (changed) sheet.getRange(2, map.id, ids.length, 1).setValues(ids);
}

function add_(row) {
  const sheet = getSheet_();
  const map = getMap_(sheet, true);
  const width = sheet.getLastColumn();
  const out = new Array(width).fill('');
  row.id = newId_();
  if (!row.stav) row.stav = STATUSES[0];
  row.upraveno = new Date().toISOString();
  Object.keys(row).forEach(k => { if (map[k]) out[map[k] - 1] = toSheet_(k, row[k]); });
  sheet.appendRow(out);
  const r = sheet.getLastRow();
  return { ok: true, row: rowToObj_(sheet.getRange(r, 1, 1, width).getValues()[0], map) };
}

function update_(id, changes) {
  if (!id) throw new Error('Chybí ID');
  const sheet = getSheet_();
  const map = getMap_(sheet, true);
  const r = findRow_(sheet, map, id);
  if (r < 0) throw new Error('Zakázka ' + id + ' nebyla nalezena (možná byla smazána)');
  changes.upraveno = new Date().toISOString();
  Object.keys(changes).forEach(k => {
    if (k === 'id' || !map[k]) return;
    sheet.getRange(r, map[k]).setValue(toSheet_(k, changes[k]));
  });
  const width = sheet.getLastColumn();
  return { ok: true, row: rowToObj_(sheet.getRange(r, 1, 1, width).getValues()[0], map) };
}

function remove_(id) {
  const sheet = getSheet_();
  const map = getMap_(sheet, false);
  if (!map.id) throw new Error('Chybí sloupec ID');
  const r = findRow_(sheet, map, id);
  if (r < 0) return { ok: true, deleted: false };
  sheet.deleteRow(r);
  return { ok: true, deleted: true };
}

// ===== ÚPRAVY PŘÍMO V TABULCE =====
/** Jednoduchý trigger: při ruční úpravě v tabulce zapíše čas do "Upraveno" a doplní ID. */
function onEdit(e) {
  try {
    const sheet = e.range.getSheet();
    if (sheet.getSheetId() !== getSheet_().getSheetId()) return;
    const r0 = e.range.getRow(), n = e.range.getNumRows();
    if (r0 + n - 1 < 2) return;
    const map = getMap_(sheet, false);
    const start = Math.max(r0, 2), count = r0 + n - start;
    if (map.upraveno && !(e.range.getColumn() === map.upraveno && e.range.getNumColumns() === 1)) {
      const now = new Date();
      sheet.getRange(start, map.upraveno, count, 1).setValues(Array.from({ length: count }, () => [now]));
    }
    if (map.id) {
      const idr = sheet.getRange(start, map.id, count, 1);
      const ids = idr.getValues();
      let ch = false;
      ids.forEach(x => { if (!x[0]) { x[0] = newId_(); ch = true; } });
      if (ch) idr.setValues(ids);
    }
  } catch (err) { /* tichý */ }
}

// ===== JEDNORÁZOVÉ NASTAVENÍ TABULKY =====
/** Spusť jednou ručně (Spustit → setupSheet): doplní sloupce, roletku stavů a barvy řádků i v tabulce. */
function setupSheet() {
  const sheet = getSheet_();
  const map = getMap_(sheet, true);
  ensureIds_(sheet, map);
  sheet.setFrozenRows(1);
  const rows = Math.max(sheet.getMaxRows() - 1, 1);
  const width = sheet.getLastColumn();
  const rule = SpreadsheetApp.newDataValidation().requireValueInList(STATUSES, true).setAllowInvalid(true).build();
  sheet.getRange(2, map.stav, rows, 1).setDataValidation(rule);
  const col = columnLetter_(map.stav);
  const range = sheet.getRange(2, 1, rows, width);
  const rules = sheet.getConditionalFormatRules().filter(r => !String(r.getBooleanCondition() && r.getBooleanCondition().getCriteriaValues()).includes('$' + col + '2'));
  Object.keys(STATUS_COLORS).forEach(s => {
    rules.push(SpreadsheetApp.newConditionalFormatRule()
      .whenFormulaSatisfied('=$' + col + '2="' + s + '"')
      .setBackground(STATUS_COLORS[s]).setRanges([range]).build());
  });
  sheet.setConditionalFormatRules(rules);
}

function columnLetter_(n) { let s = ''; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; }
