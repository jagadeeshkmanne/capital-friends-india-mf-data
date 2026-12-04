/**
 * AMFI's two public lists, which give the holdings their meaning:
 *   - every fund with its AMFI code, name, fund house and ISIN (AMFI's daily NAV file, NAVAll.txt)
 *   - which stocks are large, mid and small cap (AMFI's half-yearly "categorisation of stocks")
 *
 * A copy of each is kept in data/, so a run works even when AMFI cannot be reached. A run that does reach AMFI
 * replaces the copy when the list has changed.
 */
const fs = require('fs'), path = require('path');
const F = require('./core'), RT = require('./runtime');

const DATA = require('./paths').DATA;
const FUNDS_FILE = path.join(DATA, 'amfi-funds.csv'), MCAP_FILE = path.join(DATA, 'market-cap.json');
const NAV_URLS = ['https://www.amfiindia.com/spages/NAVAll.txt', 'https://portal.amfiindia.com/spages/NAVAll.txt'];
const HEAD = ['code', 'name', 'fund_house', 'category', 'isin', 'isin_reinvest', 'nav_date'];
const MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** AMFI's NAV file -> [{ code, name, house, category, isin, isinReinvest, navDate }]. The file is a list of funds under
 *  two kinds of heading lines: a category ("Open Ended Schemes(Equity Scheme - Large Cap Fund)") and a fund house. */
function parseNavAll(text) {
  const out = [];
  let house = '', category = '';
  String(text).split(/\r?\n/).forEach(function (line) {
    line = line.trim();
    if (!line) return;
    if (line.indexOf(';') < 0) {
      const cat = line.match(/^(?:open|close|interval)[a-z\s-]*schemes?\s*\(\s*(.*?)\s*\)\s*$/i);
      if (cat) category = cat[1]; else house = line.replace(/\s+/g, ' ');
      return;
    }
    const p = line.split(';'), code = Number(p[0]);
    if (!code || p.length < 6) return;   // the header line, or a line that is not a fund
    const isin = function (v) { v = String(v || '').trim().toUpperCase(); return /^IN[A-Z0-9]{10}$/.test(v) ? v : ''; };
    const d = String(p[p.length - 1]).trim().match(/^(\d{1,2})-([A-Za-z]{3})-(\d{4})$/), mo = d ? MON.indexOf(d[2].toLowerCase()) + 1 : 0;
    out.push({ code: code, name: p.slice(3, p.length - 2).join(';').replace(/\s+/g, ' ').trim(), house: house, category: category,
      isin: isin(p[1]), isinReinvest: isin(p[2]), navDate: mo ? d[3] + '-' + ('0' + mo).slice(-2) + '-' + ('0' + d[1]).slice(-2) : '' });
  });
  return out;
}

function csvLine(cells) {
  return cells.map(function (v) { v = v === undefined || v === null ? '' : String(v); return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }).join(',');
}

/** Text of a CSV file -> rows of cells. */
function parseCsv(text) {
  const rows = [];
  let cur = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; }
    else if (ch === '"') q = true;
    else if (ch === ',') { cur.push(cell); cell = ''; }
    else if (ch === '\n') { cur.push(cell); rows.push(cur); cur = []; cell = ''; }
    else if (ch !== '\r') cell += ch;
  }
  if (cell || cur.length) { cur.push(cell); rows.push(cur); }
  return rows;
}

/**
 * AMFI does not write a fund house's name the same way everywhere ("ASK MUTUAL FUND" in one file, "ASK Mutual Fund" in
 * another). Each fund is given the name fund-houses.json uses: the same name whatever the case, else the same name once
 * "Mutual Fund" and punctuation are dropped, else the one fund house whose short name starts the same way. A fund house
 * that is in none of these ways in fund-houses.json keeps AMFI's name (and shows up in coverage.json as new).
 */
function sameHouses(funds, houses) {
  houses = houses || require('./houses').load();
  const exact = {}, byKey = {}, memo = {};
  houses.forEach(function (h) { exact[h.name.toLowerCase()] = h.name; byKey[F.fhHouseKey_(h.name)] = h.name; });
  funds.forEach(function (f) {
    if (memo[f.house] === undefined) {
      const k = F.fhHouseKey_(f.house);
      let name = exact[f.house.toLowerCase()] || byKey[k];
      if (!name && k.length > 1) { const near = Object.keys(byKey).filter(function (x) { return x && (x.indexOf(k) === 0 || k.indexOf(x) === 0); }); if (near.length === 1) name = byKey[near[0]]; }
      memo[f.house] = name || f.house;
    }
    f.house = memo[f.house];
  });
  return funds;
}

/** The funds in data/amfi-funds.csv. */
function readFunds(file, houses) {
  const rows = parseCsv(fs.readFileSync(file || FUNDS_FILE, 'utf8'));
  return sameHouses(rows.slice(1).filter(function (r) { return Number(r[0]); }).map(function (r) {
    return { code: Number(r[0]), name: r[1], house: r[2], category: r[3] || '', isin: r[4] || '', isinReinvest: r[5] || '', navDate: r[6] || '' };
  }), houses);
}

/** Special investment funds (SIFs) share AMFI's file; their codes start at 900000000 and they are not mutual funds. */
function isMutualFund(f) { return f.code < 900000000 && !!f.name && !!f.house; }

/** Fetches AMFI's NAV file and rewrites data/amfi-funds.csv when the list of funds has changed. Returns the funds either way. */
function refreshFunds(say) {
  say = say || function () {};
  let funds = null;
  for (let i = 0; i < NAV_URLS.length && !funds; i++) {
    try {
      const res = RT.UrlFetchApp.fetch(NAV_URLS[i], { headers: { 'User-Agent': F.FH_UA } });
      const list = res.getResponseCode() === 200 ? parseNavAll(res.getContentText()).filter(isMutualFund) : [];
      if (list.length >= 5000) funds = list; else say('AMFI fund list: ' + NAV_URLS[i] + ' gave ' + (res.getResponseCode() === 200 ? list.length + ' funds (too few to be the list)' : 'HTTP ' + res.getResponseCode()));
    } catch (e) { say('AMFI fund list: ' + NAV_URLS[i] + ' could not be read (' + e.message + ')'); }
  }
  if (!funds) { say('AMFI fund list: using the copy in data/amfi-funds.csv'); return readFunds(); }
  funds.sort(function (a, b) { return a.code - b.code; });
  const text = [HEAD.join(',')].concat(funds.map(function (f) { return csvLine([f.code, f.name, f.house, f.category, f.isin, f.isinReinvest, f.navDate]); })).join('\n') + '\n';
  // the NAV date changes every day; the copy is only rewritten when a fund was added, removed or renamed, or once the copy is a month old
  const strip = function (t) { return t.replace(/,[^,\n]*\n/g, '\n'); };
  let old = '';
  try { old = fs.readFileSync(FUNDS_FILE, 'utf8'); } catch (e) { old = ''; }
  const stale = !old || Date.now() - fs.statSync(FUNDS_FILE).mtimeMs > 25 * 86400e3;
  if (stale || strip(old) !== strip(text)) { fs.mkdirSync(DATA, { recursive: true }); fs.writeFileSync(FUNDS_FILE, text); say('AMFI fund list: ' + funds.length + ' funds (data/amfi-funds.csv updated)'); }
  else say('AMFI fund list: ' + funds.length + ' funds (no change)');
  return sameHouses(funds);
}

/** The funds as the reader's name matching wants them: { byHouse: { 'hdfc mutual fund': [{code, norm, name}] }, houses: { 'HDFC Mutual Fund': 1 } }. */
function matchModel(funds) {
  const out = { byHouse: {}, houses: {} };
  funds.filter(isMutualFund).forEach(function (f) {
    const k = f.house.toLowerCase();
    (out.byHouse[k] = out.byHouse[k] || []).push({ code: String(f.code), norm: F.fhNorm_(schemeName(f.name)), name: f.name });
    out.houses[f.house] = 1;
  });
  return out;
}

/** AMFI writes a fund as "<scheme>;<plan>;<option>" in one field: "JM Arbitrage Fund;Direct Plan;Annual IDCW Option".
 *  The scheme is everything before the first ";" - which is what a fund house's own file names. */
function schemeName(name) { return String(name || '').split(';')[0].trim(); }

/** "direct" or "regular", read from the fund's name ('' when it says neither, as with an ETF). */
function planOf(name) { return /\bdirect\b|\bdir\b/i.test(name) ? 'direct' : /\bregular\b|\breg\b/i.test(name) ? 'regular' : ''; }

/** A fund counts as live when AMFI gave it a NAV in the 45 days before the newest date in the list. */
function liveCheck(funds) {
  let newest = '';
  funds.forEach(function (f) { if (f.navDate > newest) newest = f.navDate; });
  const cut = newest ? new Date(Date.parse(newest) - 45 * 86400e3).toISOString().slice(0, 10) : '';
  return function (f) { return !!f.navDate && f.navDate >= cut; };
}

/** data/market-cap.json -> { period, caps: { ISIN: 'Large' | 'Mid' | 'Small' }, names: { ISIN: company } }. */
function readMarketCap(file) {
  const doc = JSON.parse(fs.readFileSync(file || MCAP_FILE, 'utf8')), caps = {}, names = {};
  Object.keys(doc.stocks).forEach(function (isin) { names[isin] = doc.stocks[isin][0]; caps[isin] = doc.stocks[isin][1]; });
  return { period: doc.period || '', caps: caps, names: names };
}

/** Looks on AMFI's page for a newer large / mid / small list and replaces data/market-cap.json with it. */
function refreshMarketCap(say) {
  say = say || function () {};
  let have = null;
  try { have = JSON.parse(fs.readFileSync(MCAP_FILE, 'utf8')); } catch (e) { have = null; }
  try {
    const url = F.fhMcapLatestUrl_() || (have ? '' : F.FH_CFG.mcapFallback);
    if (!url) { say('Market cap list: AMFI\'s page could not be read - keeping ' + (have ? have.period : 'nothing')); return; }
    const label = F.fhMcapLabel_(url);
    if (have && have.period === label) { say('Market cap list: ' + label + ' (no change)'); return; }
    const d = F.fhDownload_(url);
    if (!d.ok) { say('Market cap list: download failed (' + (d.detail || 'HTTP ' + d.http) + ') - keeping ' + (have ? have.period : 'nothing')); return; }
    let list = null;
    F.fhBooks_(d.blob, d.kind, url, 0).forEach(function (bk) { bk.sheets.forEach(function (sh) { if (!list) list = F.fhParseMcap_(sh.rows); }); });
    if (!list || list.length < 1000) { say('Market cap list: not recognised (' + (list ? list.length : 0) + ' rows) - keeping ' + (have ? have.period : 'nothing')); return; }
    const stocks = {};
    list.forEach(function (x) { stocks[x.isin] = [x.name, x.cap, Number(x.rank) || 0]; });
    fs.mkdirSync(DATA, { recursive: true });
    fs.writeFileSync(MCAP_FILE, JSON.stringify({ source: 'AMFI - categorisation of stocks (large / mid / small cap)', period: label, stocks: stocks }).replace(/\],"/g, '],\n"') + '\n');
    say('Market cap list: ' + list.length + ' stocks, ' + label + ' (data/market-cap.json updated)');
  } catch (e) { say('Market cap list: ' + e.message + ' - keeping ' + (have ? have.period : 'nothing')); }
}

module.exports = { parseNavAll: parseNavAll, sameHouses: sameHouses, schemeName: schemeName, parseCsv: parseCsv, csvLine: csvLine, readFunds: readFunds, refreshFunds: refreshFunds, matchModel: matchModel,
  isMutualFund: isMutualFund, planOf: planOf, liveCheck: liveCheck, readMarketCap: readMarketCap, refreshMarketCap: refreshMarketCap, FUNDS_FILE: FUNDS_FILE, MCAP_FILE: MCAP_FILE };
