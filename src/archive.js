/**
 * A month's data as it is kept in the repo: docs/v1/<month>/schemes.json (one line per scheme: its name, AMFI codes and
 * split) and docs/v1/<month>/holdings.csv.gz (one line per holding). Together they are everything known about the month,
 * so the rest of the published files (docs/v1/latest/...) can be made again from them at any time (src/publish.js).
 *
 * A scheme, here and everywhere else in the code:
 *   { id: 'hdfc/hdfc-flexi-cap-fund', key, name, fundHouse: 'hdfc', month: '2026-10', amfiCodes: [..], assets: {..},
 *     marketCap: {..}, geography: {..}, stocks, total, source, read: '2026-12-03',
 *     holdings: [{ name, isin, industry, asset, weight, cap?, hedged? }] }   // biggest weight first
 */
const fs = require('fs'), path = require('path'), zlib = require('zlib'), crypto = require('crypto');
const { parseCsv, csvLine } = require('./amfi');

const DOCS = require('./paths').DOCS, V1 = require('./paths').V1;
const CSV_HEAD = ['month', 'fund_house', 'scheme', 'scheme_id', 'holding', 'isin', 'industry', 'asset', 'weight', 'cap', 'hedged'];

function slug(s) {
  return String(s || '').toLowerCase().replace(/&/g, ' and ').replace(/['\u2019.]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 90).replace(/-+$/, '') || 'scheme';
}
function hash(v) { return crypto.createHash('sha1').update(typeof v === 'string' ? v : JSON.stringify(v)).digest('hex').slice(0, 10); }
function today() { return new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10); }   // the date in India

/** Writes a file only when its content is new, so an unchanged file keeps its date and git sees no change. True when written. */
function writeIfChanged(file, content) {
  const buf = Buffer.isBuffer(content) ? content : Buffer.from(content);
  try { if (fs.readFileSync(file).equals(buf)) return false; } catch (e) { /* not there yet */ }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, buf);
  return true;
}

/** The reader's split of a scheme (core.js fhBreakdown_) under the names the published files use. */
function splitOf(b) {
  return {
    assets: { equityIndia: b.eqIn, equityAbroad: b.eqAb, arbitrage: b.arb, debt: b.debt, moneyMarket: b.mm, cash: b.cash, reit: b.reit, gold: b.gold, silver: b.silver, fundUnits: b.units, other: b.other },
    marketCap: { large: b.large, mid: b.mid, small: b.small, others: b.capNA },
    geography: { india: b.india, abroad: b.abroad },
    stocks: b.stocks, total: b.total
  };
}

/** Gives every scheme of one fund house and month its id: "<fund house>/<name as a slug>". Two schemes whose names give
 *  the same slug (a main and a segregated portfolio written alike) are told apart by their key. */
function giveIds(houseId, schemes) {
  const seen = {};
  schemes.slice().sort(function (a, b) { return String(a.key) < String(b.key) ? -1 : 1; }).forEach(function (sc) {
    let s = slug(sc.name);
    if (seen[s]) s = (s + '-' + slug(sc.key)).slice(0, 110);
    for (let n = 2; seen[s]; n++) s = slug(sc.name) + '-' + n;
    seen[s] = 1;
    sc.fundHouse = houseId;
    sc.id = houseId + '/' + s;
  });
  return schemes;
}

function months() {
  if (!fs.existsSync(V1)) return [];
  return fs.readdirSync(V1).filter(function (d) { return /^\d{4}-\d{2}$/.test(d) && fs.existsSync(path.join(V1, d, 'schemes.json')); }).sort();
}

/** The fund houses a saved month has: { id: number of schemes }. */
function housesIn(month) {
  const file = path.join(V1, month, 'schemes.json'), out = {};
  if (!fs.existsSync(file)) return out;
  JSON.parse(fs.readFileSync(file, 'utf8')).schemes.forEach(function (sc) { out[sc.fundHouse] = (out[sc.fundHouse] || 0) + 1; });
  return out;
}

/** The AMFI codes a saved month has, by fund house: { id: { code: 1 } }. */
function codesIn(month) {
  const file = path.join(V1, month, 'schemes.json'), out = {};
  if (!fs.existsSync(file)) return out;
  JSON.parse(fs.readFileSync(file, 'utf8')).schemes.forEach(function (sc) {
    const o = out[sc.fundHouse] = out[sc.fundHouse] || {};
    sc.amfiCodes.forEach(function (c) { o[c] = 1; });
  });
  return out;
}

/**
 * The fund houses whose saved month has clearly fewer funds than their month before - under 90%, the line putHouse draws
 * too - counting only the funds AMFI still lists (live(code) says which). A fund house can put its files up a few at a
 * time, and a run that came early saved only part of them: these are the ones to download again. { id: { got, had } }
 */
function thinHouses(month, before, live) {
  const now = codesIn(month), was = codesIn(before), out = {};
  const count = function (o) { return Object.keys(o || {}).filter(function (c) { return live(c); }).length; };
  Object.keys(now).forEach(function (id) {
    const got = count(now[id]), had = count(was[id]);
    if (got < had * 0.9) out[id] = { got: got, had: had };
  });
  return out;
}

/** A month from the repo: [scheme]. [] when the month has not been saved. */
function readMonth(month) {
  const dir = path.join(V1, month), file = path.join(dir, 'schemes.json');
  if (!fs.existsSync(file)) return [];
  const schemes = JSON.parse(fs.readFileSync(file, 'utf8')).schemes, by = {};
  schemes.forEach(function (sc) { sc.month = month; sc.holdings = []; by[sc.id] = sc; });
  const rows = parseCsv(zlib.gunzipSync(fs.readFileSync(path.join(dir, 'holdings.csv.gz'))).toString('utf8'));
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i], sc = by[r[3]];
    if (!sc) continue;
    const h = { name: r[4], isin: r[5], industry: r[6], asset: r[7], weight: Number(r[8]) };
    if (r[9]) h.cap = r[9];
    if (r[10]) h.hedged = Number(r[10]);
    sc.holdings.push(h);
  }
  return schemes;
}

/** Saves a month: [scheme] -> schemes.json and holdings.csv.gz, both in a fixed order so the same data gives the same files. */
function writeMonth(month, schemes, houseNames) {
  const dir = path.join(V1, month);
  schemes = schemes.slice().sort(function (a, b) { return a.id < b.id ? -1 : a.id > b.id ? 1 : 0; });
  const lines = schemes.map(function (sc) {
    return JSON.stringify({ id: sc.id, key: sc.key, name: sc.name, fundHouse: sc.fundHouse, amfiCodes: sc.amfiCodes, assets: sc.assets, marketCap: sc.marketCap,
      geography: sc.geography, stocks: sc.stocks, total: sc.total, holdings: sc.holdings.length, source: sc.source, read: sc.read });
  });
  const a = writeIfChanged(path.join(dir, 'schemes.json'), '{"month":"' + month + '","schemes":[\n' + lines.join(',\n') + '\n]}\n');
  const csv = [CSV_HEAD.join(',')];
  schemes.forEach(function (sc) {
    sc.holdings.forEach(function (h) {
      csv.push(csvLine([month, houseNames[sc.fundHouse] || sc.fundHouse, sc.name, sc.id, h.name, h.isin, h.industry, h.asset, h.weight, h.cap || '', h.hedged === undefined ? '' : h.hedged]));
    });
  });
  const b = writeIfChanged(path.join(dir, 'holdings.csv.gz'), zlib.gzipSync(Buffer.from(csv.join('\n') + '\n'), { level: 9 }));
  return a || b;
}

/** What a fund house's data for a month comes to, whatever date it was read on: the same data gives the same mark. */
function houseMark(schemes) {
  return hash(schemes.slice().sort(function (a, b) { return a.id < b.id ? -1 : 1; }).map(function (sc) {
    return [sc.id, sc.name, sc.amfiCodes, sc.assets, sc.marketCap, sc.geography, sc.stocks, sc.total, sc.source, sc.holdings];
  }));
}

/**
 * Puts a fund house's freshly read schemes into its month, in place of what was saved for it before. Two safeguards:
 *   - the same data read again changes nothing (the saved "read" date stays);
 *   - a read that covers clearly fewer AMFI funds than what is saved is refused (a file may have failed to download),
 *     unless force is set. Returns { saved, kept, why }.
 */
function putHouse(all, houseId, fresh, force) {
  const old = all.filter(function (sc) { return sc.fundHouse === houseId; });
  const count = function (list) { const c = {}; list.forEach(function (sc) { sc.amfiCodes.forEach(function (x) { c[x] = 1; }); }); return Object.keys(c).length; };
  if (!fresh.length) return { saved: false, why: 'nothing was read' };
  if (old.length && houseMark(old) === houseMark(fresh)) return { saved: false, same: true, why: 'no change' };
  const had = count(old), got = count(fresh);
  if (old.length && !force && (got < had * 0.9 || fresh.length < old.length * 0.8)) {
    return { saved: false, why: 'the new read has ' + fresh.length + ' schemes (' + got + ' AMFI funds) where ' + old.length + ' (' + had + ') are saved - kept what was saved; run again with --force to take the new read' };
  }
  for (let i = all.length - 1; i >= 0; i--) if (all[i].fundHouse === houseId) all.splice(i, 1);
  fresh.forEach(function (sc) { all.push(sc); });
  return { saved: true, why: old.length ? 'replaced ' + old.length + ' schemes with ' + fresh.length : fresh.length + ' schemes' };
}

module.exports = { DOCS: DOCS, V1: V1, CSV_HEAD: CSV_HEAD, slug: slug, hash: hash, today: today, writeIfChanged: writeIfChanged, splitOf: splitOf, giveIds: giveIds,
  months: months, housesIn: housesIn, codesIn: codesIn, thinHouses: thinHouses, readMonth: readMonth, writeMonth: writeMonth, houseMark: houseMark, putHouse: putHouse };
