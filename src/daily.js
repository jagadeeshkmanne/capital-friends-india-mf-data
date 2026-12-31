/**
 * NPS prices and bond details, from two official public lists. GitHub runs this every weekday morning (.github/workflows/daily.yml):
 *
 *   NPS Trust   every NPS scheme with its latest NAV      -> docs/v1/nps/prices.json, and a line a day in docs/v1/nps/<year>.json
 *   NSDL        every bond in demat form: interest rate,  -> docs/v1/bonds/<two characters>.json and docs/v1/bonds/index.json
 *               how often it pays, face value, maturity   docs/v1/bonds/companies.json to search by name
 *
 * A bond's file is characters 4 and 5 of its ISIN: INE148I07QX7 is in 14.json. So an app reads one small file, not all of them.
 *
 *   node src/daily.js                          both
 *   node src/daily.js --only=nps               one of them (nps or bonds)
 *   node src/daily.js --bonds-file=list.xls    from a list already downloaded (--nps-file= the same way)
 *
 * Nothing is published from a list that looks cut short or older than the one published: the last good one stays.
 */
const fs = require('fs'), path = require('path');
const P = require('./paths');
const CREDIT = 'Data: Capital Friends (https://capitalfriends.in) - free to use with this credit, CC BY 4.0';
const UA = 'capital-friends-india-mf-data (+https://github.com/jagadeeshkmanne/capital-friends-india-mf-data)';
const NPS_LIST = 'https://npstrust.org.in/nav-report-excel';
const NSDL_PAGE = 'https://nsdl.com/resources/data/detailed-list-debt-instruments';

const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const p2 = n => String(n).padStart(2, '0');
/** "9 November 2030", "09-Nov-2030" or "2030-11-09" -> "2030-11-09"; '' when it is not a date */
function isoDate(s) {
  const t = String(s || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return t;
  const m = t.match(/^(\d{1,2})[\s\-/]([A-Za-z]{3,9})[\s\-/](\d{4})$/), mm = m && MON[m[2].slice(0, 3).toLowerCase()];
  return mm && +m[1] >= 1 && +m[1] <= 31 ? m[3] + '-' + p2(mm) + '-' + p2(+m[1]) : '';
}
/** Writes a file only when its content is new, so git sees no change otherwise. True when written. */
function put(file, content) {
  try { if (fs.readFileSync(file, 'utf8') === content) return false; } catch (e) { /* not there yet */ }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
  return true;
}
const read = file => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return null; } };
const table = text => String(text).split(/\r?\n/).filter(l => l.trim()).map(l => l.split('\t').map(c => c.trim()));

// ─────────────────────────────── NPS ───────────────────────────────

/** NPS Trust's list (tab separated: ID, DATE OF NAV, PFM NAME, SCHEME ID, SCHEME NAME, NAV VALUE) -> [{ id, fund, name, nav, on }] */
function parseNps(text) {
  const rows = table(text), head = (rows[0] || []).map(h => h.toUpperCase());
  const at = re => head.findIndex(h => re.test(h));
  const c = { on: at(/DATE/), fund: at(/PFM/), id: at(/SCHEME ID/), name: at(/SCHEME NAME/), nav: at(/NAV VALUE|^NAV$/) };
  if (Object.keys(c).some(k => c[k] < 0)) throw new Error('NPS Trust\'s list has other columns now: ' + head.join(', '));
  const seen = {};
  return rows.slice(1).map(r => ({ id: r[c.id], fund: r[c.fund], name: (r[c.name] || '').replace(/\s+/g, ' '), nav: parseFloat(r[c.nav]), on: isoDate(r[c.on]) }))
    .filter(s => /^SM\d{6}$/.test(s.id || '') && s.name && s.nav > 0 && s.on && !seen[s.id] && (seen[s.id] = 1)).sort((a, b) => (a.id < b.id ? -1 : 1));
}

/** Writes the prices and adds the day to the year's file. Returns { on, schemes, changed } */
function publishNps(list, V1) {
  if (list.length < 200) throw new Error('only ' + list.length + ' NPS schemes in the list: left as it was');
  const on = list.reduce((d, s) => (s.on > d ? s.on : d), ''), dir = path.join(V1, 'nps'), was = read(path.join(dir, 'prices.json'));
  if (was && was.on > on) throw new Error('the list is of ' + on + ', older than the one published (' + was.on + ')');
  let changed = put(path.join(dir, 'prices.json'), '{"on":"' + on + '","schemes":[\n' + list.map(s => JSON.stringify(s)).join(',\n') + '\n],"source":' + JSON.stringify(NPS_LIST) + ',"credit":' + JSON.stringify(CREDIT) + '}\n') ? 1 : 0;
  // the year: its days in order, and each scheme's price on each of them (null when it had none that day)
  const year = on.slice(0, 4), file = path.join(dir, year + '.json'), h = read(file) || { days: [], navs: {} };
  let k = h.days.indexOf(on);
  if (k < 0) { h.days.push(on); h.days.sort(); k = h.days.indexOf(on); Object.keys(h.navs).forEach(id => h.navs[id].splice(k, 0, null)); }
  list.forEach(s => { if (s.on !== on) return; const n = h.navs[s.id] || (h.navs[s.id] = h.days.map(() => null)); n[k] = s.nav; });
  if (put(file, '{"year":' + year + ',"days":' + JSON.stringify(h.days) + ',"navs":{\n' + Object.keys(h.navs).sort().map(id => '"' + id + '":' + JSON.stringify(h.navs[id])).join(',\n') + '\n},"credit":' + JSON.stringify(CREDIT) + '}\n')) changed++;
  return { on: on, schemes: list.length, changed: changed };
}

// ─────────────────────────────── bonds ───────────────────────────────

const OFTEN = [[/month|twelve times/i, 'Monthly'], [/quarter|four times/i, 'Quarterly'], [/half|twice|semi/i, 'Half-yearly'], [/annual|year/i, 'Yearly'], [/maturity|redemption/i, 'At maturity']];
/** NSDL's words ("Twelve times a year", "SEMI ANNUAL ON 30 MAR AND 30 SEP") -> Monthly, Quarterly, Half-yearly, Yearly, At maturity or '' */
function payout(s) {
  const t = String(s || '').replace(/\b(on|and|&|at)\s+(final\s+)?(maturity|redemption)\b/gi, m => (/^at|^on/i.test(m) ? m : '')), hit = OFTEN.find(o => o[0].test(t));
  return hit ? hit[1] : '';
}
/** the yearly rate: its own column, else the start of the instrument's name ("9.43% SECURED RATED ..."); null when it is not a plain number */
function rateOf(cell, name) {
  const m = String(cell || '').match(/^(\d{1,2}(?:\.\d+)?)\s*%?$/) || (String(cell || '').trim() ? null : String(name || '').match(/^(\d{1,2}(?:\.\d+)?)\s*%/));
  if (m && +m[1] <= 30) return +(+m[1]).toFixed(4);
  return /^ZERO COUPON|^0% /i.test(String(name || '')) ? 0 : null;
}

/** NSDL's list (tab separated, one line an allotment) -> { isin: { name, rate, pays, matures, face, issued } }, for the bonds still running
 *  and those that ended since the start of last year */
function parseBonds(text, today) {
  const lines = String(text).split(/\r?\n/), head = (lines[0] || '').split('\t').map(h => h.trim().toUpperCase());
  const at = re => head.findIndex(h => re.test(h));
  const c = { name: at(/^COMPANY/), isin: at(/^ISIN/), what: at(/^NAME_OF_THE_INSTRUMENT/), face: at(/^FACE_VALUE/), issued: at(/^DATE_OF_ALLOTMENT/), ends: at(/REDEMPTION$/), rate: at(/^COUPON_RATE/), pays: at(/^FREQUENCY/) };
  if (Object.keys(c).some(k => c[k] < 0)) throw new Error('NSDL\'s list has other columns now: ' + head.join(', '));
  const from = (+today.slice(0, 4) - 1) + '-01-01', out = {};
  for (let i = 1; i < lines.length; i++) {
    const r = lines[i].split('\t'), isin = (r[c.isin] || '').trim();
    if (!/^IN[A-Z0-9]{9}\d$/.test(isin) || out[isin]) continue;
    const ends = isoDate(r[c.ends]);
    if (!ends || ends < from) continue;
    const b = { name: (r[c.name] || '').replace(/\s+/g, ' ').trim() }, rate = rateOf(r[c.rate].trim(), r[c.what]), pays = payout(r[c.pays]), face = parseFloat(r[c.face]), issued = isoDate(r[c.issued]);
    if (rate != null) b.rate = rate;
    if (pays) b.pays = pays;
    if (ends > '2090') b.perpetual = true; else b.matures = ends;   // NSDL writes 9999 for a bond without an end date
    if (face > 0) b.face = face;
    if (issued) b.issued = issued;
    out[isin] = b;
  }
  return out;
}
const fileOf = isin => isin.slice(3, 5);

/** Writes one file for each two characters, and the index. Returns { on, bonds, changed } */
function publishBonds(all, on, V1) {
  const isins = Object.keys(all).sort(), dir = path.join(V1, 'bonds'), was = read(path.join(dir, 'index.json'));
  if (isins.length < 20000 || (was && isins.length < was.bonds * 0.9)) throw new Error('only ' + isins.length + ' bonds in the list' + (was ? ' (' + was.bonds + ' published)' : '') + ': left as it was');
  if (was && was.on > on) throw new Error('the list is of ' + on + ', older than the one published (' + was.on + ')');
  const files = {};
  isins.forEach(i => { (files[fileOf(i)] = files[fileOf(i)] || []).push(i); });
  let changed = 0;
  Object.keys(files).forEach(k => { if (put(path.join(dir, k + '.json'), '{"bonds":{\n' + files[k].map(i => '"' + i + '":' + JSON.stringify(all[i])).join(',\n') + '\n},"credit":' + JSON.stringify(CREDIT) + '}\n')) changed++; });
  // the companies with bonds still running, to search by name: [name, the first 7 characters of its ISINs, how many bonds]
  const by = {};
  isins.forEach(i => {
    const b = all[i], k = i.slice(0, 7);
    if (b.matures && b.matures < on) return;
    const c = by[k] || (by[k] = { name: b.name, issued: '', n: 0 });
    c.n++; if ((b.issued || '') > c.issued) { c.name = b.name; c.issued = b.issued; }   // a company that changed its name goes by the new one
  });
  const rows = Object.keys(by).map(k => [by[k].name, k, by[k].n]).sort((a, b) => (a[0] + a[1] < b[0] + b[1] ? -1 : 1));
  if (put(path.join(dir, 'companies.json'), '{"companies":[\n' + rows.map(r => JSON.stringify(r)).join(',\n') + '\n],"credit":' + JSON.stringify(CREDIT) + '}\n')) changed++;
  if (put(path.join(dir, 'index.json'), JSON.stringify({ on: on, bonds: isins.length, how: 'A bond is in the file named by characters 4 and 5 of its ISIN: INE148I07QX7 is in 14.json', files: Object.keys(files).sort().map(k => ({ file: k + '.json', bonds: files[k].length })), source: NSDL_PAGE, credit: CREDIT }) + '\n')) changed++;
  return { on: on, bonds: isins.length, changed: changed };
}

/** The list's address on NSDL's page: its name has the date, so it is new every day -> { url, on } */
function bondLink(html) {
  const m = String(html).replace(/\\\//g, '/').match(/(?:https?:\/\/(?:www\.)?nsdl\.com)?\/nsdl\/[^"'\\\s<>]*entire_list_of_Debt_Instruments[^"'\\\s<>]*?\.xls/i);
  if (!m) return null;
  const d = decodeURIComponent(m[0]).match(/(\d{2})[.\-_](\d{2})[.\-_](\d{4})\.xls$/i);
  return { url: new URL(m[0], 'https://nsdl.com').href, on: d ? d[3] + '-' + d[2] + '-' + d[1] : '' };
}

// ─────────────────────────────── the run ───────────────────────────────

async function get(url, as) {
  for (let n = 1; ; n++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(180000) });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return as === 'latin1' ? new TextDecoder('windows-1252').decode(await r.arrayBuffer()) : await r.text();
    } catch (e) {
      if (n >= 3 || /HTTP 4/.test(e.message)) throw new Error(url + ': ' + (e.cause && e.cause.code || e.message));
      await new Promise(ok => setTimeout(ok, n * 5000));
    }
  }
}
/** When the page itself does not show the link: the file's name of today, yesterday ... a week back, the first that is there */
async function bondByDate(today) {
  for (let n = 0; n < 8; n++) {
    const d = new Date(Date.parse(today) - n * 864e5).toISOString().slice(0, 10), [y, m, day] = d.split('-');
    const url = 'https://nsdl.com/nsdl/' + y + '-' + m + '/Download_the_entire_list_of_Debt_Instruments_%28including_Redeemed%29_as_on_' + day + '.' + m + '.' + y + '.xls';
    try { const r = await fetch(url, { method: 'HEAD', headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(30000) }); if (r.ok) return { url: url, on: d }; } catch (e) { /* the day before */ }
  }
  return null;
}
const indiaToday = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);

async function main(args) {
  const opt = k => { const a = args.find(x => x.startsWith('--' + k + '=')); return a ? a.slice(k.length + 3) : ''; }, only = opt('only');
  const jobs = {
    nps: async () => { const r = publishNps(parseNps(opt('nps-file') ? fs.readFileSync(opt('nps-file'), 'utf8') : await get(NPS_LIST)), P.V1); return 'NPS: ' + r.schemes + ' schemes, prices of ' + r.on + ', ' + r.changed + ' file(s) changed'; },
    bonds: async () => {
      let text, on;
      if (opt('bonds-file')) { text = new TextDecoder('windows-1252').decode(fs.readFileSync(opt('bonds-file'))); const d = opt('bonds-file').match(/(\d{2})\.(\d{2})\.(\d{4})/); on = opt('on') || (d ? d[3] + '-' + d[2] + '-' + d[1] : indiaToday()); } else {
        const link = bondLink(await get(NSDL_PAGE).catch(() => '')) || await bondByDate(indiaToday());
        if (!link) throw new Error('no link to the list of debt instruments on ' + NSDL_PAGE);
        text = await get(link.url, 'latin1'); on = link.on || indiaToday();
      }
      const r = publishBonds(parseBonds(text, on), on, P.V1);
      return 'Bonds: ' + r.bonds + ' bonds, list of ' + r.on + ', ' + r.changed + ' file(s) changed';
    }
  };
  let failed = 0;
  // one failing never stops the other
  for (const k of Object.keys(jobs)) {
    if (only && only !== k) continue;
    try { console.log(await jobs[k]()); } catch (e) { failed++; console.error((k === 'nps' ? 'NPS' : 'Bonds') + ' NOT updated: ' + e.message); }
  }
  return failed;
}
if (require.main === module) main(process.argv.slice(2)).then(f => { process.exitCode = f ? 1 : 0; });

module.exports = { isoDate, parseNps, publishNps, payout, rateOf, parseBonds, publishBonds, bondLink, fileOf, main };
