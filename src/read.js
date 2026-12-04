/**
 * Stage 2: the workbooks in raw/<month>/<fund house>/ -> that fund house's schemes for the month.
 *
 * Every workbook (or zip of workbooks) in the folder is read, whoever put it there: one listed in files.json was
 * downloaded by src/fetch.js and is read with what its link said about it; any other was put there by hand and is
 * read by its own name and contents. The reading itself is all in src/core.js.
 */
const fs = require('fs'), path = require('path');
const F = require('./core'), RT = require('./runtime');
const { splitOf, giveIds, today } = require('./archive');

const RAW = require('./paths').RAW;
function houseDir(month, id) { return path.join(RAW, month, id); }
function readManifest(dir) { try { return JSON.parse(fs.readFileSync(path.join(dir, 'files.json'), 'utf8')); } catch (e) { return null; } }

/** The files to read in a fund house's folder: the listed ones that are there, then the rest, each list by name. */
function filesIn(dir) {
  if (!fs.existsSync(dir)) return [];
  const man = readManifest(dir), listed = {}, out = [];
  ((man && man.files) || []).forEach(function (f) { if (f.file && fs.existsSync(path.join(dir, f.file))) { listed[f.file] = 1; out.push(Object.assign({ listed: true }, f)); } });
  fs.readdirSync(dir).sort().forEach(function (name) {
    if (listed[name] || /^[._~]/.test(name) || !/\.(xlsx|xlsm|xls|zip)$/i.test(name)) return;
    out.push({ file: name, listed: false });
  });
  return out;
}

/**
 * One fund house, one month. ctx: { mf: the AMFI funds for name matching (amfi.matchModel), caps: { ISIN: Large|Mid|Small } }.
 * Returns { schemes: [scheme as in src/archive.js], files, notSaved: [why], unmatched: [names], log: [lines] }.
 */
function readHouse(house, month, ctx) {
  const dir = houseDir(month, house.id), files = filesIn(dir), m = F.fhParseKey_(month);
  const R = { log: [], problems: [], resume: false, rows: 0, target: month };
  const s = Object.assign({}, house, { notes: '' });
  let found = [];
  files.forEach(function (f) {
    let buf, kind;
    try { buf = fs.readFileSync(path.join(dir, f.file)); kind = F.fhSniff_(buf); } catch (e) { kind = ''; }
    if (!kind) { F.fhLog_(R, month, house.name, '', 'ERROR', '', f.file, 'Not a workbook or a zip (a PDF cannot be read)'); return; }
    // a file whose name does not say the month is read for the month the sheet itself states, when it states one
    const k = f.listed ? { code: f.code || '', name: f.name || '', title: f.title || '', asOn: !!f.asOn } : { code: '', name: '', asOn: !F.fhMonthHit_(f.file, m) };
    const got = F.fhFileBlob_(new RT.Blob(buf, f.file), kind, f.url || f.file, s, month, R, k, 200);
    if (got.other) { F.fhLog_(R, month, house.name, '', 'INFO', '', f.file, 'This file is for ' + got.other + ', not ' + month + ' - left out'); return; }
    if (got.ok) { got.schemes.forEach(function (sc) { sc.from = f; }); found = found.concat(got.schemes); }
  });
  const res = { month: month, schemes: found };
  res.schemes.forEach(function (sc) { F.fhFinishScheme_(s, sc, month, ctx.mf, ctx.caps, R); });
  F.fhPlace_(s, res, ctx.mf, R);
  // One entry per scheme. A fund house can publish a scheme twice (a workbook of everything as well as a file per scheme):
  // the same AMFI funds with the same split is the same scheme, and the first one read is kept.
  const ids = {}, nums = {}, byFunds = {};
  const alike = function (a, b) { const x = F.fhNums_(a).split('|'), y = F.fhNums_(b).split('|'); return x.every(function (v, i) { return Math.abs(Number(v) - Number(y[i])) <= 0.05; }); };
  const good = res.schemes.filter(function (sc) {
    if (sc.bad || ids[sc.id]) return false;
    const codes = sc.fundCodes.join(', '), n = codes ? codes + '\u0001' + F.fhNums_(sc.b) : '';
    if (n && nums[n]) return false;
    if (codes && (byFunds[codes] || []).some(function (o) { return alike(o.b, sc.b); })) return false;   // the same but for rounding
    ids[sc.id] = 1;
    if (n) nums[n] = 1;
    if (codes) (byFunds[codes] = byFunds[codes] || []).push(sc);
    return true;
  });
  const day = today(), site = house.site || String(house.page || '').split(/\s+/).filter(function (x) { return /^https?:\/\//i.test(x); })[0] || '';
  const schemes = giveIds(house.id, good.map(function (sc) {
    return Object.assign({ key: sc.code || sc.name, name: sc.name, month: month, amfiCodes: sc.fundCodes.map(Number).sort(function (a, b) { return a - b; }) }, splitOf(sc.b), {
      source: sourceOf(sc, site), read: day,
      holdings: sc.rows.slice().sort(function (a, b) { return (b.w || 0) - (a.w || 0); }).map(function (h) {
        const o = { name: h.name || '', isin: h.isin || '', industry: h.ind || '', asset: h.asset, weight: F.fhRound_(h.w, 4) };
        if (h.cap) o.cap = h.cap;
        if (h.hedged) o.hedged = F.fhRound_(h.hedged, 4);
        return o;
      })
    });
  }));
  return {
    schemes: schemes, files: files.length,
    notSaved: res.schemes.filter(function (sc) { return sc.bad; }).map(function (sc) { return (sc.name || sc.code) + ': ' + sc.bad; }),
    unmatched: good.filter(function (sc) { return !sc.fundCodes.length; }).map(function (sc) { return sc.name; }),
    shared: Object.keys(byFunds).filter(function (k) { return byFunds[k].length > 1; }).map(function (k) { return byFunds[k].map(function (sc) { return sc.name; }).join(' / '); }),
    log: R.log.filter(function (l) { return l[4] !== 'OK'; }).map(function (l) { return l[4] + (l[3] ? ' ' + l[3] : '') + ': ' + l[7] + (l[6] && l[4] === 'ERROR' ? ' [' + String(l[6]).slice(-80) + ']' : ''); })
  };
}

/** Where a scheme's file came from, for the published "source": the file's own address when it was downloaded from one,
 *  else the page it was taken from, else the fund house's disclosure page (a file put in the folder by hand). */
function sourceOf(sc, site) {
  const f = sc.from || {};
  return f.url ? sc.url : f.page || site || sc.url;
}

/** The fund houses that have a folder for the month. */
function housesWithFiles(month) {
  const dir = path.join(RAW, month);
  return fs.existsSync(dir) ? fs.readdirSync(dir).filter(function (d) { return fs.statSync(path.join(dir, d)).isDirectory(); }) : [];
}

module.exports = { RAW: RAW, houseDir: houseDir, readManifest: readManifest, filesIn: filesIn, readHouse: readHouse, housesWithFiles: housesWithFiles };
