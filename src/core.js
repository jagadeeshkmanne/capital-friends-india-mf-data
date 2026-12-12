/**
 * The reader: turns a fund house's monthly portfolio workbook into schemes with holdings, and finds this month's files
 * on a fund house's site from the rule in fund-houses.json.
 *
 * This file is the tested core of the project. It began as a Google Apps Script job (the older Capital Friends sheet job) and
 * is kept in that style on purpose: plain functions, no classes, everything a fund house does differently written down in
 * a comment beside the line that handles it. test/reader.test.js has a check for every one of those cases - run "npm test"
 * after any change here.
 *
 * What a workbook must have: a header row with an ISIN column and a "% to net assets" column. Everything else (where the
 * scheme's name is, how sections are headed, where futures are listed) differs by fund house and is handled below.
 */
var RT = require('./runtime');
var UrlFetchApp = RT.UrlFetchApp, Utilities = RT.Utilities, Logger = RT.Logger;

var FH_CFG = {
  autoMaxFiles: 60,            // "auto": at most this many files from one page
  mcapPage: 'https://www.amfiindia.com/otherdata/categorisation-of-stocks',
  mcapFallback: 'https://portal.amfiindia.com/spages/AverageMarketCapitalization30Jun2026.xlsx'
};
var FH_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
var FH_PAGES = {};   // pages read in this run
var FH_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
var FH_ASSET_KEY = { 'Equity': 'eqIn', 'Foreign Equity': 'eqAb', 'Debt': 'debt', 'Money Market': 'mm', 'Cash': 'cash',
  'REIT/InvIT': 'reit', 'Gold': 'gold', 'Silver': 'silver', 'Fund Units': 'units', 'Other': 'other' };

/** Names a fund house uses for a scheme that differ from AMFI's: { fund house: { code or name in the file: AMFI's name } }.
 *  Filled from the "names" of each fund house in fund-houses.json (src/houses.js). */
var FH_PINS = {};

/** The Apps Script job ran in six-minute slices and stopped itself in time; here a run simply goes on to the end. */
function fhOver_() { return false; }

/** An old-format .xls workbook -> [{name, rows}] (src/runtime.js reads it with SheetJS). */
function fhReadXls_(blob) { return RT.readXls(blob.getBytes()); }

/* =============================== finding a fund house's files for a month =============================== */

/** The name pinned in FH_PINS for a fund house's scheme: by its code, else by the name its file gives. '' when there is none. */
function fhPinName_(house, code, name) {
  var out = '';
  [code, name].forEach(function (key) {
    var want = String(key || '').toLowerCase();
    if (!want || out) return;
    Object.keys(FH_PINS).forEach(function (k) {
      if (out || !fhHasWords_(house, k)) return;
      Object.keys(FH_PINS[k]).forEach(function (c) { if (c.toLowerCase() === want) out = FH_PINS[k][c]; });
    });
  });
  return out;
}

function fhHave_(R, house, month) { return (R.have && R.have[String(house).toLowerCase() + '\u0001' + month]) || FH_NONE; }

var FH_NONE = { ids: {}, src: {}, nums: {}, codes: {}, lost: 0 };

/** A saved file's address in a form that still matches next time: no "?..." after a file name, no extension (a .xls can come
 *  back as .xlsx), lower case. A workbook inside a zip is "<zip>#<its name inside>". */
function fhSrcKey_(u) {
  var p = String(u || '').split('#'), path = p[0].replace(/\?.*$/, '');
  var base = fhDecode_(/\.(xlsx|xls|zip)$/i.test(path) ? path : p[0]).replace(/\.(xlsx|xls|zip)$/i, '');   // NJ keeps the file name in the query
  return (base + (p.length > 1 ? '#' + p.slice(1).join('#') : '')).toLowerCase();
}

/** A scheme's split as one string: two rows of one fund house with the same fund codes and the same split are one scheme
 *  read from two files. */
function fhNums_(b) {
  return [b.eqIn, b.eqAb, b.arb, b.debt, b.mm, b.cash, b.reit, b.gold, b.silver, b.units, b.other, b.large, b.mid, b.small,
    b.capNA, b.india, b.abroad, b.stocks, b.total].join('|');
}

/** Download and read every scheme file of one fund house for one month. Status: OK, PARTIAL, NOT_PUBLISHED or ERROR. */
function fhTryMonth_(s, m, R) {
  var key = fhKey_(m), out = { status: 'ERROR', month: key, schemes: [], newCodes: [], detail: '', had: 0 };
  if (/^auto$/i.test(s.format)) return fhTryAuto_(s, m, R);
  var hasCode = /\{CODE\}/.test(s.format), wild = /\{\*\}/.test(s.format);
  var list = hasCode ? s.codes.slice() : [{ code: '', name: '' }];
  if (wild && !s.page) { out.detail = 'The URL format has {*}: it needs a disclosure page to find the links'; fhLog_(R, key, s.name, '', 'ERROR', '', s.format, out.detail); return out; }
  if (!list.length && !wild) { out.detail = 'The URL format has {CODE} but the fund house has no "codes" in fund-houses.json'; fhLog_(R, key, s.name, '', 'ERROR', '', s.format, out.detail); return out; }
  var have = R.resume ? fhHave_(R, s.name, key).src : {};   // files an earlier run saved for this month are not fetched again
  var take = function (got) { out.schemes = out.schemes.concat(got.schemes); out.had += got.had || 0; if (got.cut) out.cut = true; };
  var missing = [], errors = 0, probeMissed = wild, seen = {}, tried = 0;
  for (var i = 0; i < list.length && !wild && !out.cut; i++) {
    var k = list[i], url = fhFill_(s.format, m, k.code);
    if (have[fhSrcKey_(url)]) { out.had++; seen[k.code] = 1; continue; }
    if (fhOver_(R)) { out.cut = true; break; }   // out of time: what was read is saved, the next run reads the rest
    var got = fhFile_(url, k, s, key, R);
    tried++;
    if (got.missing) {
      if (tried === 1 && !out.had) { probeMissed = true; break; }   // the first scheme isn't there: not published yet (or the format changed)
      missing.push(k); continue;
    }
    if (!got.ok) { errors++; continue; }
    seen[k.code] = 1;
    take(got);
  }
  // The disclosure page: a new scheme's code, or this month's links when the URL format didn't work.
  if (s.page && (hasCode || probeMissed) && !out.cut) {
    var diag = R.target && key < R.target ? [] : null;   // the older month should be there by now: if not, say what the page holds
    var links = fhPageLinks_(s.page, s.format, m, R, s.name, diag);
    if (probeMissed && !wild && links.length) fhLog_(R, key, s.name, '', 'CHECK', '', s.page, 'The URL format gave no file but the page has ' + links.length + ' links for the month - check the URL format');
    if (!links.length && diag && diag.length && !out.had && !out.schemes.length) fhLog_(R, key, s.name, '', 'INFO', '', String(s.page).slice(0, 200), 'No ' + fhLabel_(m) + ' link on the page. What the page holds: ' + diag.join(' || '));
    links.forEach(function (L) {
      if (out.cut || seen[L.code || L.url]) return;
      var known = L.code ? fhFindCode_(list, L.code) : null;
      if (!probeMissed && known && missing.indexOf(known) < 0) return;   // already tried (saved, or failed for another reason)
      if (have[fhSrcKey_(L.url)]) {
        out.had++; seen[L.code || L.url] = 1;
        if (known && missing.indexOf(known) >= 0) missing.splice(missing.indexOf(known), 1);
        return;
      }
      if (fhOver_(R)) { out.cut = true; return; }
      // The link's own title names the scheme only when the link carries the scheme's code. Otherwise it is the title of a
      // whole file ("Monthly portfolio"), and every scheme in the file would be given it: the sheet's own name comes first.
      // a link that does not name the month and year (Baroda's "..._30th_Nov_21254.xls"): the file's own date must agree,
      // so last year's file of the same month, still on the page, is not taken for this one
      var got2 = fhFile_(L.url, { code: L.code, name: known ? known.name : L.code ? L.title : '', title: L.title, asOn: !fhMonthHit_(fhDecode_(L.url), m) }, s, key, R);
      if (!got2.ok) { if (!got2.missing) errors++; return; }
      seen[L.code || L.url] = 1;
      take(got2);
      if (known && missing.indexOf(known) >= 0) missing.splice(missing.indexOf(known), 1);
      else if (L.code && !known) { out.newCodes.push({ code: L.code, name: L.title }); fhLog_(R, key, s.name, L.code, 'NEW_CODE', '', L.url, 'New scheme found on the page: ' + (L.title || L.code)); }
    });
  }
  missing.forEach(function (k) { fhLog_(R, key, s.name, k.code, 'MISSING', '', fhFill_(s.format, m, k.code), 'No file for this scheme this month (closed or renamed?)'); });
  if (out.cut) { out.status = 'PARTIAL'; out.detail = (out.schemes.length + out.had) + ' file(s) so far'; return out; }
  if (!out.schemes.length && !out.had) {
    out.status = probeMissed && !errors ? 'NOT_PUBLISHED' : 'ERROR';
    out.detail = probeMissed ? 'No ' + fhLabel_(m) + ' file yet' : 'No scheme could be read';
    return out;
  }
  out.status = errors || missing.length ? 'PARTIAL' : 'OK';
  out.detail = out.schemes.length + ' schemes' + (missing.length ? ', missing: ' + missing.map(function (k) { return k.code; }).join(' ') : '') + (errors ? ', ' + errors + ' could not be read' : '');
  return out;
}

/** "auto": this month's portfolio-looking links on the disclosure page(s), each file read like any other. */
function fhTryAuto_(s, m, R) {
  var key = fhKey_(m), out = { status: 'NOT_PUBLISHED', month: key, schemes: [], newCodes: [], detail: '', had: 0 }, errors = 0;
  if (!s.page) { out.status = 'ERROR'; out.detail = 'auto needs a disclosure page'; return out; }
  var diag = [], links = fhAutoLinks_(s.page, m, R, s.name, diag);
  if (!links.length) {
    out.detail = 'No ' + fhLabel_(m) + ' portfolio file found on the page (it may need a rule)';
    fhLog_(R, key, s.name, '', 'INFO', '', s.page, 'auto found nothing. What the page holds: ' + diag.join(' || '));
    return out;
  }
  fhLog_(R, key, s.name, '', 'INFO', '', s.page, 'auto: ' + links.length + ' file(s): ' + links.slice(0, 5).map(function (L) { return fhDecode_(L.url).replace(/^.*\//, ''); }).join(' | '));
  var have = R.resume ? fhHave_(R, s.name, key).src : {};
  links.slice(0, FH_CFG.autoMaxFiles).forEach(function (L) {
    if (out.cut) return;
    if (have[fhSrcKey_(L.url)]) { out.had++; return; }
    if (fhOver_(R)) { out.cut = true; return; }
    var got = fhFile_(L.url, { code: '', name: '', title: L.title }, s, key, R);
    if (got.ok) { out.schemes = out.schemes.concat(got.schemes); out.had += got.had || 0; if (got.cut) out.cut = true; }
    else if (!got.missing) errors++;
  });
  if (out.cut) { out.status = 'PARTIAL'; out.detail = (out.schemes.length + out.had) + ' file(s) so far'; return out; }
  if (!out.schemes.length && !out.had) { out.status = 'ERROR'; out.detail = 'auto: ' + links.length + ' file(s) found, none could be read as a portfolio'; return out; }
  out.status = errors ? 'PARTIAL' : 'OK';
  out.detail = out.schemes.length + ' schemes (auto)' + (errors ? ', ' + errors + ' file(s) could not be read' : '');
  return out;
}

/** Links on the page(s) that name the month and look like a monthly portfolio file. */
function fhAutoLinks_(page, m, R, house, diag) {
  var out = [], seen = {};
  String(page).split(/\s+/).filter(Boolean).forEach(function (p) {
    var url = fhFill_(p, m, ''), pg = fhGetPage_(url), html = String(pg.text).replace(/\\(['"])/g, '$1');
    if (!html) { if (diag) diag.push(url + ' -> HTTP ' + pg.code); return; }
    var base = url.replace(/^POST:/, '').replace(/\?[^?]*$/, ''), cands = fhAnchors_(html, base);
    var txt = String(html).replace(/\\u002F/gi, '/').replace(/\\\//g, '/');
    if (diag) diag.push(fhPageNotes_(url, html, txt));
    (txt.match(/(?:https?:\/\/|\/)[^\s"'<>()\\,]+?\.(?:xlsx|xls|zip)(?:\?[^\s"'<>\\,]*)?(?=["'\s<>),\\]|$)/gi) || []).forEach(function (u) { cands.push({ url: fhAbs_(fhXml_(u), base), title: '', text: '' }); });
    cands.forEach(function (a) {
      var plain = a.url.replace(/[?#].*$/, ''), k = plain.toLowerCase();
      if (seen[k] || !/\.(xlsx|xls|zip)$/i.test(plain)) return;
      var t = fhDecode_(plain).replace(/^.*\//, '') + ' ' + (a.title || '') + ' ' + (a.text || '');
      if (!fhMonthHit_(t, m) || !/portfolio|holding/i.test(t) || /fortnight|half.?year|semi.?annual|overlap|risk|factsheet|fact.?sheet|expense|dashboard|abridged|annual|trustee|summary|\bter\b|\bnav\b|dividend|idcw|yield|performance|stress|liquidity/i.test(t)) return;
      seen[k] = 1;
      out.push({ url: a.url, code: '', title: fhCleanTitle_(a.title || a.text || '') });
    });
  });
  return out;
}

/** A short note of what a page holds, for writing a rule without opening the site: title, file links, data addresses. */
function fhPageNotes_(url, html, txt) {
  var uniq = function (a) { var o = [], k = {}; a.forEach(function (x) { if (!k[x]) { k[x] = 1; o.push(x); } }); return o; };
  var title = fhXml_((String(html).match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '').replace(/\s+/g, ' ').trim().slice(0, 60);
  var files = uniq(txt.match(/[^\s"'<>()\\,]+?\.(?:xlsx|xls|zip|pdf)(?=["'\s<>),\\?#]|$)/gi) || []);
  var data = uniq((txt.match(/(?:https?:\/\/|["'(]\/)[^\s"'<>()\\,]*?(?:ajax|\/api\/|json|getfile|download|portfolio|disclosure)[^\s"'<>()\\,]*/gi) || [])
    .map(function (u) { return u.replace(/^["'(]/, ''); }).filter(function (u) { return !/\.(css|js|png|jpe?g|svg|gif|woff2?)(\?|$)/i.test(u); }));
  return url.slice(0, 110) + ' | ' + html.length + ' chars | "' + title + '" | ' + files.length + ' files, e.g. ' +
    files.slice(0, 4).map(function (f) { return fhDecode_(f).replace(/^.*\//, '').slice(0, 50); }).join(', ') + ' | data: ' + data.slice(0, 6).map(function (u) { return u.slice(0, 90); }).join(' ');
}

/** Does the text name this month (October 2026, Oct-26, 31-10-2026, 2026-10-31, 31102026...)? */
function fhMonthHit_(t, m) {
  var mon = FH_MONTHS[m.m - 1].slice(0, 3), y4 = String(m.y), y2 = y4.slice(2), mm = ('0' + m.m).slice(-2), dd = new Date(m.y, m.m, 0).getDate();
  var res = [
    new RegExp(mon + '[a-z]*\\.?[\\s_.,\'-]*(' + y4 + '|' + y2 + ')(?!\\d)', 'i'),
    new RegExp('(^|\\D)' + y4 + '[\\s_.-]*' + mon + '[a-z]*', 'i'),
    new RegExp('(^|\\D)' + dd + '(st|th)?[\\s_.-]?(' + mm + '|' + m.m + ')[\\s_.-]?(' + y4 + '|' + y2 + ')(?!\\d)'),
    new RegExp('(^|\\D)' + y4 + '[\\s_.-]?' + mm + '[\\s_.-]?' + dd + '(?!\\d)'),
    // the month end written between the month and the year: "Oct 31, 2026" (JM). Only the month's last day, so a
    // fortnightly file of the same month ("October 15, 2026") still does not count as the monthly one.
    new RegExp(mon + '[a-z]*\\.?[\\s_.,\'-]*' + dd + '(st|nd|rd|th)?[\\s_.,\'-]*(' + y4 + '|' + y2 + ')(?!\\d)', 'i')
  ];
  return res.some(function (re) { return re.test(t); });
}

/** One file: download, then every sheet with a holdings table becomes a scheme (a per-scheme file keeps its first one). */
function fhFile_(url, k, s, key, R) {
  var d = fhDownload_(url);
  if (d.missing) return { missing: true, ok: false };
  if (!d.ok) { fhLog_(R, key, s.name, k.code, 'ERROR', d.http, url, d.detail || 'download failed'); return { ok: false }; }
  if (R.onFile) return R.onFile(d, k, s, key);   // src/fetch.js keeps the file in raw/ and reads it afterwards
  return fhFileBlob_(d.blob, d.kind, d.url, s, key, R, k, d.http);
}

/** The same, for a file that is already in hand (a download, or one dropped in the inbox folder). */
function fhFileBlob_(blob, kind, name, s, key, R, k, http) {
  k = k || { code: '', name: '' };
  try {
    var schemes = [], other = '';
    var have = R.resume ? fhHave_(R, s.name, key).src : null;
    var read = fhBooks_(blob, kind, name, 0, R, have ? function (n) { return !!have[fhSrcKey_(name + '#' + n)]; } : null, function (bk) {
      var found = [];
      bk.sheets.forEach(function (sh) {
        var blocks = fhBlocks_(sh.rows), named = 0;
        blocks.forEach(function (rows) {
          var p = fhParseSheet_(rows);   // a table of zeros (a segregated portfolio written down to nil) is skipped
          if (!p || !p.rows.some(function (h) { return h.w; })) return;
          if (k.asOn && p.asOn && p.asOn !== key) { other = p.asOn; return; }   // a link that names no month: the file says which month it is for
          if (blocks.length > 1 && !p.name && named) return;   // a further table with no scheme named above it (a list of defaults, say) is not a scheme
          if (p.name) named++;
          found.push([blocks.length > 1 ? { name: p.name || sh.name } : sh, p]);
        });
      });
      found.forEach(function (x) {   // without a code, a scheme is its sheet's name, or the file's name when the file has one scheme
        var code = k.code || (found.length === 1 ? fhFileCode_(bk.file || name, fhParseKey_(key)) : fhCleanCode_(x[0].name));
        var pin = k.name ? null : fhFindCode_(s.codes || [], code);   // "YO27=<the name AMFI uses>" in the Codes cell
        schemes.push({ code: code, codeName: k.name || (pin && pin.name) || '', pinName: fhPinName_(s.name, code, x[1].name), fileName: x[1].name, linkTitle: k.title || '', rows: x[1].rows,
          url: bk.file && bk.file !== name ? name + '#' + bk.file : name });   // a workbook inside a zip: "<zip>#<its name>"
        R.rows = (R.rows || 0) + x[1].rows.length;
      });
    });
    if (k.code && schemes.length > 1) schemes = schemes.slice(0, 1);
    if (!schemes.length) {
      if (read.had || read.cut) return { ok: true, schemes: [], had: read.had, cut: read.cut };
      if (other) return { ok: false, missing: true, other: other };
      fhLog_(R, key, s.name, k.code, 'ERROR', http || '', name, 'No holdings table found (needs ISIN and "% to net assets" columns)');
      return { ok: false };
    }
    return { ok: true, schemes: schemes, had: read.had, cut: read.cut };
  } catch (e) {
    fhLog_(R, key, s.name, k.code, 'ERROR', http || '', name, 'Could not read the file: ' + e.message);
    return { ok: false };
  }
}

/** Classify, scale, total and match one scheme. A scheme whose total is far from 100% is not saved (bad = reason). */
function fhFinishScheme_(s, sc, month, mf, mcap, R) {
  var hs = sc.rows;
  hs.forEach(function (h) { h.asset = fhAsset_(h); });
  var sum = 0, dsum = 0;
  hs.forEach(function (h) { if (h.asset !== 'Derivative') sum += Math.abs(h.w); else dsum += Math.abs(h.w); });
  // Weights given as fractions (0.0812 = 8.12%). The futures are scaled with them unless they are in percent already, as in
  // Groww's arbitrage fund (stocks 0.0742, their futures -7.4525).
  if (sum > 0 && sum < 2.5) hs.forEach(function (h) { if (h.asset !== 'Derivative' || dsum < 2.5) h.w = h.w * 100; });
  fhHedge_(hs);
  sc.b = fhBreakdown_(hs, mcap);
  // The scheme's name: the one in the Codes cell, else the one pinned in FH_PINS, else the sheet's own, else the download link's, else the code.
  // The code is also the last name tried for a fund when it is a name itself: Navi's sheet says "Navi Ttl Stk Mkt US Specific Eq
  // Pass FoF" while its file is named in full.
  var names = [sc.codeName, sc.pinName, sc.fileName, sc.linkTitle, fhCodeName_(sc.code)].filter(function (n, i, a) { return n && a.indexOf(n) === i; });
  sc.name = names[0] || sc.code;
  sc.alt = /segregated/i.test(names.join(' ')) ? [] : names.slice(1);   // its other names, tried by fhPlace_ when this one matches no fund
  sc.house = s.name;
  sc.id = s.name + '|' + (sc.code || sc.name);
  sc.month = month;
  sc.fundCodes = fhMatch_(mf, s.name, sc.name);
  if (sc.b.total < 90 || sc.b.total > 110) {
    sc.bad = 'Weights add up to ' + sc.b.total + '% - not saved (the file layout may be different)';
    fhLog_(R, month, s.name, sc.code || sc.name, 'ERROR', '', sc.url, sc.bad);
  }
}

/** A scheme's code when it reads like a scheme's name ("Navi Total Stock Market US Specific Equity Passive FoF", taken from the
 *  file's name), else '': a short code ("YO27"), or a file name that names no scheme ("ZARBI - Monthly Portfolio"), is not one. */
function fhCodeName_(code) {
  var t = String(code || '').replace(/\s+/g, ' ').trim();
  return /\b(fund|fof|etf|index|scheme|plan|yoja?na)\b/i.test(t) && (t.match(/[a-z]{3,}/gi) || []).length >= 3 ? t : '';
}

/** A scheme its first name did not place is tried under its other names - the sheet's own title, the download link's (a link
 *  can be titled "... 31 (XLS, 327KB)" while the sheet says it properly, as with HSBC) - but only for a fund no other scheme
 *  of the fund house has for the month: two schemes never get the same fund codes this way. */
function fhPlace_(s, res, mf, R) {
  var taken = {}, H = fhHave_(R, s.name, res.month);
  if (R.resume) Object.keys(H.codes).forEach(function (k) { taken[k] = H.codes[k]; });
  res.schemes.forEach(function (sc) { if (!sc.bad && sc.fundCodes.length) taken[sc.fundCodes.join(', ')] = sc.id; });
  res.schemes.forEach(function (sc) {
    if (sc.bad) return;
    for (var i = 0; i < sc.alt.length && !sc.fundCodes.length; i++) {
      var codes = fhMatch_(mf, s.name, sc.alt[i]), k = codes.join(', ');
      if (!codes.length || (taken[k] && taken[k] !== sc.id)) continue;
      sc.fundCodes = codes; sc.name = sc.alt[i]; taken[k] = sc.id;
    }
    if (!sc.fundCodes.length) fhLog_(R, res.month, s.name, sc.code || sc.name, 'NO_MATCH', '', sc.url, 'No AMFI fund matches "' + sc.name + '" - published without AMFI codes; to place it, add "' + (sc.code || 'code') + '": "<the name AMFI uses>" under "names" for this fund house in fund-houses.json');
    fhLog_(R, res.month, s.name, sc.code || sc.name, 'OK', 200, sc.url, sc.name + ': ' + sc.rows.length + ' rows, equity ' + sc.b.eqIn + '% India + ' + sc.b.eqAb + '% abroad, total ' + sc.b.total + '%');
  });
}

function fhLog_(R, month, house, scheme, status, http, url, detail) {
  R.log.push([new Date(), month || '', house || '', scheme || '', status, http || '', url || '', String(detail || '').slice(0, 1000)]);
  if (status === 'ERROR' || status === 'NO_MATCH' || status === 'CHECK') R.problems.push((house ? house + (scheme ? ' / ' + scheme : '') + ': ' : '') + String(detail || status).slice(0, 300));
}

/** A fund house's name as it would appear in a file name: "Bandhan Mutual Fund" -> "bandhan". */
function fhHouseKey_(name) {
  return String(name || '').toLowerCase().replace(/\b(mutual\s*fund|asset\s*management(\s*company)?|amc|investment\s*manager(s)?|india|limited|ltd|pvt|private)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, '');
}

/** Links pasted into a fund house's Notes cell or listed in a links file in the inbox, used only when the month's own fetch did not come back OK.
 *  For a site that hides its file list, paste this month's file addresses there (any separator) and the job
 *  downloads them like any other. A link that names a different month is skipped, so last month's can stay. */
function fhPasted_(s, m, out, R) {
  var key = fhKey_(m), urls = String(s.notes || '').match(/https?:\/\/[^\s"'<>,;]+/gi) || [];   // s.notes = the fund house's links.txt for the month
  urls = urls.filter(function (u, i, a) { return /\.(xlsx|xls|zip)(\?|$)/i.test(u) && a.indexOf(u) === i; })   // a link listed twice is read once
    .filter(function (u) { return fhMonthHit_(fhDecode_(u), m) || !/(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[\s_.,'-]*\d{2,4}|\d{4}[\s_.-]\d{1,2}/i.test(fhDecode_(u)); });
  if (!urls.length) return out;
  var have = R.resume ? fhHave_(R, s.name, key).src : {};
  var errors = 0, before = out.schemes.length, had = 0;
  urls.forEach(function (u) {
    if (out.cut) return;
    if (have[fhSrcKey_(u)]) { had++; return; }
    if (fhOver_(R)) { out.cut = true; return; }
    // a link that names no month is read for the month the file itself states ("as on October 31, 2026"), when it states one
    var got = fhFile_(u, { code: '', name: '', asOn: !fhMonthHit_(fhDecode_(u), m) }, s, key, R);
    if (got.other) return;   // it is another month's file: not an error, and it is read when that month is tried
    if (!got.ok) { errors++; return; }
    out.schemes = out.schemes.concat(got.schemes);
    had += got.had || 0;
    if (got.cut) out.cut = true;
  });
  out.had = (out.had || 0) + had;
  var got2 = out.schemes.length - before;
  if (got2) fhLog_(R, key, s.name, '', 'INFO', '', '', 'Read ' + got2 + ' scheme(s) from ' + urls.length + ' link(s) in links.txt');
  if (out.cut) { out.status = 'PARTIAL'; out.pasted = true; out.detail = (out.schemes.length + out.had) + ' file(s) so far'; return out; }
  if (!out.schemes.length && !out.had) { out.status = errors ? 'ERROR' : out.status; out.detail = errors ? 'None of the pasted links could be read' : out.detail; return out; }
  out.status = errors ? 'PARTIAL' : 'OK';
  out.pasted = true;
  out.detail = out.schemes.length + ' schemes from pasted links' + (errors ? ', ' + errors + ' link(s) could not be read' : '');
  return out;
}

function fhHasWords_(text, words) {
  return new RegExp('(^|[^a-z0-9])' + fhEsc_(words.toLowerCase()) + '($|[^a-z0-9])').test(String(text).toLowerCase());
}

/** "PPFCF=Parag Parikh Flexi Cap Fund; PPLF" -> [{code:'PPFCF', name:'Parag Parikh Flexi Cap Fund'}, {code:'PPLF', name:''}] */
function fhParseCodes_(raw) {
  return String(raw || '').split(/[;\n]+/).map(function (p) {
    var i = p.indexOf('=');
    return { code: (i < 0 ? p : p.slice(0, i)).trim(), name: i < 0 ? '' : p.slice(i + 1).trim() };
  }).filter(function (c) { return c.code; });
}

function fhFindCode_(list, code) {
  for (var i = 0; i < list.length; i++) if (String(list[i].code).toLowerCase() === String(code).toLowerCase()) return list[i];
  return null;
}


/* =============================== market cap list (AMFI) =============================== */

/** The newest list's .xlsx link on AMFI's page, by the half-year end in its file name ('' when the page can't be read). */
function fhMcapLatestUrl_() {
  var html = fhGetText_(FH_CFG.mcapPage);
  if (!html) return '';
  var best = '', bestKey = '', first = '';
  fhAnchors_(html, FH_CFG.mcapPage).forEach(function (a) {
    var u = fhDecode_(a.url);
    if (!/\.xlsx(\?|#|$)/i.test(u) || !/market\s*_?capitali[sz]ation|marketcap/i.test(u)) return;
    if (!first) first = a.url;
    var k = fhMcapPeriod_(u);
    if (k > bestKey) { bestKey = k; best = a.url; }
  });
  return best || first;
}

/** 'YYYY-06' / 'YYYY-12' from a list's file name, '' when it has none. */
function fhMcapPeriod_(u) {
  u = fhDecode_(u);
  var m = u.match(/(30|31)[\s_-]*(jun|june|dec|december)[a-z]*[\s_-]*(20\d\d)/i);
  if (m) return m[3] + (/^jun/i.test(m[2]) ? '-06' : '-12');
  m = u.match(/(jan|jul)[a-z]*\s*-\s*(jun|dec)[a-z]*\s*(20\d\d)/i);
  if (m) return m[3] + (/^jun/i.test(m[2]) ? '-06' : '-12');
  return '';
}

function fhMcapLabel_(url) {
  var p = fhMcapPeriod_(url);
  return p ? (p.slice(5) === '06' ? 'Jan-Jun ' : 'Jul-Dec ') + p.slice(0, 4) : fhDecode_(url).replace(/^.*\//, '');
}

/** AMFI's sheet -> [{isin, name, cap: Large|Mid|Small, rank}] or null when the layout isn't recognised. */
function fhParseMcap_(rows) {
  for (var r = 0; r < Math.min(rows.length, 20); r++) {
    var row = rows[r] || [], cI = -1, cC = -1, cN = -1, cR = -1;
    for (var c = 0; c < row.length; c++) {
      var t = fhStr_(row[c]).toLowerCase();
      if (!t) continue;
      if (cI < 0 && /\bisin\b/.test(t)) cI = c;
      else if (cC < 0 && /categori/.test(t)) cC = c;
      else if (cR < 0 && /^(sr|s)\.?\s*no|^rank/.test(t)) cR = c;
      else if (cN < 0 && /company|name/.test(t)) cN = c;
    }
    if (cI < 0 || cC < 0) continue;
    var out = [];
    for (var i = r + 1; i < rows.length; i++) {
      var x = rows[i] || [], isin = fhStr_(x[cI]).toUpperCase().replace(/\s+/g, ''), cat = fhStr_(x[cC]).toLowerCase();
      if (!/^IN[A-Z0-9]{9}\d$/.test(isin)) continue;
      var cap = /large/.test(cat) ? 'Large' : /mid/.test(cat) ? 'Mid' : /small/.test(cat) ? 'Small' : '';
      if (!cap) continue;
      out.push({ isin: isin, name: cN >= 0 ? fhStr_(x[cN]) : '', cap: cap, rank: cR >= 0 ? fhNum_(x[cR]) || '' : '' });
    }
    return out;
  }
  return null;
}


/* =============================== fetching =============================== */

/** { ok, missing, http, url, blob, kind: 'zip' | 'xls' }. A 404 (or a web page instead of a file) also tries .xls <-> .xlsx. */
function fhDownload_(url) {
  var tries = [url], alt = fhAltExt_(url);
  if (alt) tries.push(alt);
  var last = { ok: false, missing: true, http: '', url: url };
  for (var i = 0; i < tries.length; i++) {
    var res;
    try { res = UrlFetchApp.fetch(fhSafeUrl_(tries[i]), { muteHttpExceptions: true, followRedirects: true, headers: { 'User-Agent': FH_UA } }); }
    catch (e) { return { ok: false, missing: false, http: '', url: tries[i], detail: 'Fetch failed: ' + e.message }; }
    var code = res.getResponseCode();
    if (code === 200) {
      var blob = res.getBlob(), kind = fhSniff_(blob.getBytes());
      if (kind) return { ok: true, missing: false, http: 200, url: tries[i], blob: blob, kind: kind };
      last = { ok: false, missing: true, http: 200, url: tries[i], detail: 'A web page came back instead of a file' };
      continue;
    }
    if (code === 404 || code === 410 || code === 403) { last = { ok: false, missing: true, http: code, url: tries[i] }; continue; }
    return { ok: false, missing: false, http: code, url: tries[i], detail: 'HTTP ' + code };
  }
  return last;
}

function fhAltExt_(url) {
  var m = String(url).match(/^([^?#]*?)\.(xlsx|xls)([?#].*)?$/i);
  if (!m) return '';
  return m[1] + (m[2].toLowerCase() === 'xlsx' ? '.xls' : '.xlsx') + (m[3] || '');
}

function fhSniff_(b) {
  if (!b || b.length < 4) return '';
  var x = function (i) { return b[i] & 255; };
  if (x(0) === 0x50 && x(1) === 0x4B && x(2) === 3 && x(3) === 4) return 'zip';
  if (x(0) === 0xD0 && x(1) === 0xCF && x(2) === 0x11 && x(3) === 0xE0) return 'xls';
  return '';
}

function fhGetText_(url) { return fhGetPage_(url).text; }

/** { code, text } of a page ("POST:<url>?<form>" posts the form); text is '' unless the code is 200. */
function fhGetPage_(url) {
  if (FH_PAGES[url]) return FH_PAGES[url];   // a page already read in this run (the month before is looked for on the same page)
  try {
    var opt = { muteHttpExceptions: true, followRedirects: true, headers: { 'User-Agent': FH_UA } }, m = String(url).match(/^POST:(?:(.*)\?(.*)|(.*))$/), key = url;
    if (m) {
      url = m[1] || m[3]; opt.method = 'post'; opt.payload = m[2] || ''; opt.headers['X-Requested-With'] = 'XMLHttpRequest';
      if (/^\{/.test(opt.payload)) { opt.payload = decodeURIComponent(opt.payload); opt.contentType = 'application/json; charset=utf-8'; }   // POST:<url>?{json}
      else opt.contentType = 'application/x-www-form-urlencoded; charset=UTF-8';
    }
    var res = UrlFetchApp.fetch(fhSafeUrl_(url), opt), code = res.getResponseCode();
    var out = { code: code, text: code === 200 ? res.getContentText() : '' };
    if (out.text) FH_PAGES[key] = out;
    return out;
  } catch (e) { return { code: 'failed: ' + e.message, text: '' }; }
}

/** Spaces and other unsafe characters in a link (some sites have them in file names) encoded for UrlFetchApp. */
function fhSafeUrl_(url) {
  return /[\s"<>|^`{}]/.test(url) ? encodeURI(fhDecode_(url)) : url;
}

/** This month's file links on a fund house's page(s) that fit its URL format: [{url, code, title}]. */
function fhPageLinks_(page, format, m, R, house, diag) {
  var out = [], seen = {}, base = '', near = false, eom = false, host = '';
  String(page).split(/\s+/).filter(Boolean).filter(function (p) {
    if (/^HOST:/i.test(p)) { host = p.slice(5).replace(/\/+$/, ''); return false; }   // the list still names an old file server (Aditya Birla): serve from this one
    var nm = p.match(/^NEAR(?::(\d{1,4}))?$/i);   // the month is beside the link, not in it (Invesco's "OctUrl"); NEAR:200 looks further back
    if (nm) { near = Number(nm[1] || 40); return false; }
    if (/^EOM:?$/i.test(p)) { eom = true; return false; }     // {DD} is the month's last day only, not any day (Bandhan: monthly 31, fortnightly 15)
    if (!/^BASE:/i.test(p)) return true;
    base = p.slice(5);   // "BASE:<prefix>": the page's own links are served under this prefix (Franklin: /download + the link)
    return false;
  }).forEach(function (p) {
    var url = fhFill_(p, m, ''), pg = fhGetPage_(url), html = pg.text;
    if (!html) { fhLog_(R, fhKey_(m), house, '', 'INFO', pg.code === 200 ? '' : String(pg.code).slice(0, 60), url, 'Disclosure page could not be read (' + (pg.code === 200 ? 'it came back empty' : 'HTTP ' + String(pg.code).slice(0, 80)) + ')'); if (diag) diag.push(url.slice(0, 110) + ' -> HTTP ' + pg.code); return; }
    if (diag) diag.push(fhPageNotes_(url, html, String(html).replace(/\\u002F/gi, '/').replace(/\\\//g, '/')));
    fhLinksIn_(html, url.replace(/^POST:/, ''), format, m, base, near, eom).forEach(function (L) {
      if (host) L.url = L.url.replace(/^https?:\/\/[^\/]+/i, host);
      var b = L.url.replace(/[?#].*$/, ''), k = (/\.(xlsx|xls|zip)$/i.test(b) ? b : L.url).toLowerCase();   // NJ: the name is in the query, so it must stay in the key
      if (!seen[k]) { seen[k] = 1; out.push(L); }
    });
  });
  return out;
}

function fhLinksIn_(html, page, format, m, base, near, eom) {
  html = String(html).replace(/\\(['"])/g, '$1');   // HTML inside a JavaScript string: <a href=\'...\'>
  var res = String(format).split(/\s+\|\s+/).map(function (f) { return fhFormatRegex_(f, m, eom); });   // "A | B": a house with two file names (Samco)
  var out = [], seen = {}, cands = fhAnchors_(html, page), back = typeof near === 'number' && near > 0 ? near : 40;
  var txt = String(html).replace(/\\u002F/gi, '/').replace(/\\\//g, '/');   // links inside JSON or scripts
  var fre = /(?:https?:\/\/|\/)[^\s"'<>()\\,]+?\.(?:xlsx|xls|zip)(?:\?[^\s"'<>\\,]*)?(?=["'\s<>),\\]|$)/gi, fm;
  while ((fm = fre.exec(txt))) cands.push({ url: fhAbs_(fhXml_(fm[0]), page), title: '', text: '', before: txt.slice(Math.max(0, fm.index - back), fm.index) });
  var qre = /["']((?:https?:\/\/|\/)[^"'<>]+?\.(?:xlsx|xls|zip)(?:\?[^"'<>]*)?)["']/gi, qm;   // a link with spaces in its name, inside quotes (PGIM)
  while ((qm = qre.exec(txt))) cands.push({ url: fhAbs_(fhXml_(qm[1]), page), title: '', text: '', before: txt.slice(Math.max(0, qm.index - back), qm.index) });
  if (base) {   // with "BASE:", a quoted path with no slash in front is served under that prefix too (Choice: "portfolio-reports/...xlsx")
    var rre = /["']([A-Za-z0-9][^"'<>:]*?\.(?:xlsx|xls|zip))["']/gi, rm;
    while ((rm = rre.exec(txt))) cands.push({ url: base.replace(/\/+$/, '') + '/' + fhXml_(rm[1]), title: '', text: '', before: txt.slice(Math.max(0, rm.index - back), rm.index), based: true });
  }
  if (base) cands.forEach(function (a) { if (!a.based) a.url = fhRebase_(a.url, page, base); });
  cands.forEach(function (a) {
    var bare = a.url.replace(/[?#].*$/, '');
    var plain = /\.(xlsx|xls|zip)$/i.test(bare) ? bare : a.url;   // NJ keeps the file name in the query: viewfile.php?file=...xlsx
    var mm = null;
    for (var r = 0; r < res.length && !mm; r++) mm = res[r].exec(fhDecode_(plain)) || res[r].exec(plain);
    if (!mm) return;
    if (near && !fhNearMonth_(a, m)) return;
    var code = mm[1] || '', k = code.toLowerCase() + '|' + plain.toLowerCase();
    if (seen[k]) return;
    seen[k] = 1;
    out.push({ url: a.url, code: code, title: fhCleanTitle_(a.title || a.text || '') });
  });
  return out;
}

/** "NEAR" on the disclosure page: the month must be named in the link's text or title, or in the few characters
 *  right before it in the page's source ("OctUrl": "https://..."). A year beside it must be the right one. */
function fhNearMonth_(a, m) {
  var t = (a.title || '') + ' ' + (a.text || '') + ' ' + (a.before || ''), mm = ('0' + m.m).slice(-2);
  var dated = new RegExp('[.\\-/]' + mm + '[.\\-/]' + m.y + '\\b|\\b' + m.y + '[.\\-/]' + mm + '\\b').test(t);   // "as on 31.10.2026" (Trust)
  if (dated) return true;
  if (!new RegExp('\\b' + FH_MONTHS[m.m - 1].slice(0, 3), 'i').test(t)) return false;
  var years = t.match(/\b20\d\d\b/g);
  return !years || years.indexOf(String(m.y)) >= 0;
}

/** A link's text as a scheme name: "IN – Canara Robeco Infrastructure Fund – October -2026" -> "Canara Robeco Infrastructure Fund" */
function fhCleanTitle_(t, lead) {
  return String(t || '').replace(/[\u200B-\u200D\uFEFF]/g, '').replace(/\s+/g, ' ')
    .replace(/[\s\u2013\u2014,:-]*\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?[\s\u2013\u2014,'-]*\d{2,4}\b/gi, '')
    .replace(lead ? /^$/ : /^[A-Z0-9]{1,8}\s*[\u2013\u2014-]\s+/, '').replace(/^(download|view)$/i, '').replace(/^[\s\u2013\u2014-]+|[\s\u2013\u2014-]+$/g, '').trim();
}

/** The URL format as a regex for one month: {CODE} is captured, {*} is any text, {DD} any day, a month name may be short
 *  or long (Jul / July, Sep / Sept), and the extension may be .xls / .xlsx / .zip. */
function fhFormatRegex_(format, m, eom) {
  var path = String(format).replace(/^https?:\/\/[^\/]+/i, ''), src = '', code = false, mon = FH_MONTHS[m.m - 1].slice(0, 3);
  path.split(/(\{[A-Za-z*]+\d?\})/).forEach(function (p) {
    var ph = p.match(/^\{([A-Za-z*]+\d?)\}$/);
    if (!ph) { src += fhEsc_(p); return; }
    var k = ph[1];
    if (k === 'CODE') { src += code ? '[^/"\'<>\\s]+?' : '([A-Za-z0-9][^/"\'<>\\s]*?)'; code = true; return; }
    if (k === '*') { src += '[^"\'<>]*?'; return; }
    if ((k === 'DD' || k === 'D') && eom) { src += fhEsc_(fhFill_(p, m, '')); return; }   // "EOM": the month's last day only
    if (k === 'DD' || k === 'D') { src += '\\d{1,2}'; return; }
    if (k === 'Dth') { src += '\\d{1,2}(?:st|nd|rd|th)'; return; }
    if (/^(month|mon|mon4)$/i.test(k)) { src += mon + '[a-z]*'; return; }
    src += fhEsc_(fhFill_(p, m, ''));
  });
  src = src.replace(/\\\.xlsx?$/i, '\\.(?:xlsx|xls|zip)');
  return new RegExp('^https?://[^/]+' + src + '$', 'i');
}

function fhAnchors_(html, base) {
  var out = [], re = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi, m;
  while ((m = re.exec(html))) {
    var href = fhAttr_(m[1], 'href');
    if (!href || /^(#|javascript:|mailto:)/i.test(href)) continue;
    out.push({ url: fhAbs_(fhXml_(href).trim(), base), title: fhXml_(fhAttr_(m[1], 'title')), text: fhXml_(m[2].replace(/<[^>]+>/g, ' ')).trim() });
  }
  return out;
}

/** "BASE:<prefix>" on the disclosure page: a link of the page's own site is served under that prefix instead. */
function fhRebase_(url, page, base) {
  var o = String(page).match(/^https?:\/\/[^\/]+/i);
  return o && url.indexOf(o[0] + '/') === 0 ? base.replace(/\/+$/, '') + url.slice(o[0].length) : url;
}

function fhAbs_(href, base) {
  if (/^https?:\/\//i.test(href)) return href;
  var b = String(base).match(/^(https?:)\/\/([^\/?#]+)([^?#]*)/i);
  if (!b) return href;
  if (href.indexOf('//') === 0) return b[1] + href;
  if (href.charAt(0) === '/') return b[1] + '//' + b[2] + href;
  return b[1] + '//' + b[2] + b[3].replace(/[^\/]*$/, '') + href;
}


/* =============================== reading files =============================== */

/** A downloaded file -> [{file, sheets: [{name, rows}]}]. A zip that isn't a workbook is read as a bundle of workbooks. */
function fhBooks_(blob, kind, name, depth, R, skip, each) {
  var out = [], give = function (b) { if (each) each(b); else out.push(b); };
  out.had = 0; out.cut = false;
  if (kind === 'xls') { give({ file: name, sheets: fhReadXls_(blob) }); return out; }
  var parts = Utilities.unzip(blob.setContentType('application/zip')), files = {};
  parts.forEach(function (p) { files[p.getName()] = p; });
  if (files['xl/workbook.xml']) {
    var read = function (n) { return files[n] ? files[n].getDataAsString('UTF-8') : null; };
    give({ file: name, sheets: fhXlsxSheets_(read, Object.keys(files)) });
    return out;
  }
  if (depth > 0) return out;
  parts.forEach(function (p) {   // a zip of workbooks (ICICI: about 150), each handed over as it is read, so a run short of time can stop between two
    var n = p.getName();
    if (out.cut || !/\.xlsx?$/i.test(n) || /(^|\/)(__MACOSX|\.)/.test(n)) return;
    if (skip && skip(n)) { out.had++; return; }       // saved by an earlier run
    if (R && fhOver_(R)) { out.cut = true; return; }   // the next run carries on from here
    var k = fhSniff_(p.getBytes());
    if (k) fhBooks_(p, k, n, 1).forEach(give);
  });
  return out;
}

/** .xlsx parts (read(path) -> text) -> [{name, rows}] in workbook order. Plain text parsing, no Drive. */
function fhXlsxSheets_(read, names) {
  var shared = fhSharedStrings_(read('xl/sharedStrings.xml') || '');
  var wb = read('xl/workbook.xml') || '', rels = read('xl/_rels/workbook.xml.rels') || '', relMap = {}, sheets = [], m;
  var rre = /<(?:\w+:)?Relationship\b([^>]*?)\/?>/g;
  while ((m = rre.exec(rels))) { var id = fhAttr_(m[1], 'Id'), tg = fhAttr_(m[1], 'Target'); if (id && tg) relMap[id] = tg; }
  var sre = /<(?:\w+:)?sheet\b([^>]*?)\/?>/g;
  while ((m = sre.exec(wb))) {
    var rid = fhAttr_(m[1], 'r:id');
    if (!rid) { var mm = m[1].match(/\s[\w.-]+:id\s*=\s*["']([^"']+)["']/); rid = mm ? mm[1] : ''; }
    var t = relMap[rid];
    if (!t) continue;
    sheets.push({ name: fhXml_(fhAttr_(m[1], 'name')), path: t.charAt(0) === '/' ? t.slice(1) : 'xl/' + t.replace(/^\.\//, '') });
  }
  if (!sheets.length) {
    names.filter(function (n) { return /^xl\/worksheets\/[^\/]+\.xml$/.test(n); }).sort().forEach(function (p) { sheets.push({ name: p.replace(/^.*\/|\.xml$/g, ''), path: p }); });
  }
  return sheets.map(function (s) { var x = read(s.path); return { name: s.name, rows: x ? fhSheetRows_(x, shared) : [] }; });
}

function fhSharedStrings_(xml) {
  var out = [], re = /<(?:\w+:)?si\b[^>]*?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?si>)/g, m;
  while ((m = re.exec(xml))) out.push(fhTexts_((m[1] || '').replace(/<(?:\w+:)?rPh\b[\s\S]*?<\/(?:\w+:)?rPh>/g, '')));
  return out;
}

function fhTexts_(xml) {
  var s = '', re = /<(?:\w+:)?t\b[^>]*?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?t>)/g, m;
  while ((m = re.exec(xml))) s += m[1] || '';
  return fhXml_(s);
}

/** One worksheet's XML -> rows of cell values (strings, numbers, booleans; '' for empty). */
function fhSheetRows_(xml, shared) {
  var rows = [], rre = /<(?:\w+:)?row\b[^>]*?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?row>)/g, m;
  while ((m = rre.exec(xml))) {
    var cells = [], cre = /<(?:\w+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g, c, col = 0;
    while ((c = cre.exec(m[1] || ''))) {
      var ref = fhAttr_(c[1], 'r'), t = fhAttr_(c[1], 't'), body = c[2] || '';
      if (ref) col = fhColIdx_(ref);
      var vm = body.match(/<(?:\w+:)?v\b[^>]*>([\s\S]*?)<\/(?:\w+:)?v>/), v = '';
      if (t === 's') v = vm ? (shared[Number(vm[1])] || '') : '';
      else if (t === 'inlineStr') v = fhTexts_(body);
      else if (t === 'str' || t === 'e') v = vm ? fhXml_(vm[1]) : '';
      else if (t === 'b') v = vm ? vm[1] === '1' : '';
      else if (vm) { var num = Number(vm[1]); v = vm[1] !== '' && isFinite(num) ? num : fhXml_(vm[1]); }
      cells[col] = v;
      col++;
    }
    for (var i = 0; i < cells.length; i++) if (cells[i] === undefined) cells[i] = '';
    rows.push(cells);
  }
  return rows;
}

function fhColIdx_(ref) {
  var s = String(ref).toUpperCase().replace(/[^A-Z]/g, ''), n = 0;
  for (var i = 0; i < s.length; i++) n = n * 26 + (s.charCodeAt(i) - 64);
  return n - 1;
}


/* =============================== the holdings table =============================== */

/** One sheet holding several schemes one under another (UTI): each scheme's rows, cut a few rows above its table header.
 *  A second header only starts a new scheme when a scheme name sits above it (not a derivatives table's heading) - and a row
 *  of the table itself is not a name: Tata repeats the header for the debt part, right under a holding called "TATA SILVER
 *  EXCHANGE TRADED FUND" or a section called "C) MUTUAL FUND UNITS". */
function fhBlocks_(rows) {
  var cuts = [0], last = -1;
  for (var r = 0; r < rows.length; r++) {
    if (!fhHeader_([rows[r]])) continue;
    if (last >= 0) {
      var top = Math.max(last + 1, r - 8), near = rows.slice(Math.max(top, r - 2), r);
      var above = rows.slice(top, r).filter(function (row) { return !fhTableRow_(row); });
      if (fhTitle_(above, above.length, true) && !/derivativ|futures?|hedg|swap/i.test(near.map(function (x) { return (x || []).join(' '); }).join(' '))) cuts.push(top);
    }
    last = r;
  }
  if (cuts.length < 2) return [rows];
  return cuts.map(function (c, i) { return rows.slice(c, i + 1 < cuts.length ? cuts[i + 1] : rows.length); });
}

/** Rows of one sheet -> { name: scheme name from the top rows, rows: [{name, isin, ind, qty, w, head}] } or null.
 *  A "Derivatives" table below the Grand Total (as PPFAS gives its futures) is read too: its short futures are the hedge. */
/** A row that belongs to a holdings table: a holding or a total (it has an ISIN, or two figures), or a lettered or numbered
 *  section heading ("C) MUTUAL FUND UNITS", "(I) GOVERNMENT SECURITIES"). */
function fhTableRow_(row) {
  var nums = 0, isin = false, first = '';
  (row || []).forEach(function (v) {
    if (typeof v === 'number') { nums++; return; }
    var t = typeof v === 'string' ? v.trim() : '';
    if (!t) return;
    if (!first) first = t;
    if (/^IN[A-Z0-9]{10}$/.test(t)) isin = true;
  });
  return isin || nums >= 2 || /^\(?[a-z0-9]{1,4}\)\s/i.test(first);
}

function fhParseSheet_(rows) {
  var H = fhHeader_(rows);
  if (!H) return null;
  var out = [], major = '', minor = '', mode = 'main', D = null, recent = [], sec = 0, lastTot = null, run = 0;   // lastTot: the figure on the last total row, until a holding follows; run: the weights so far
  for (var r = H.r + 1; r < rows.length; r++) {
    var row = rows[r] || [], first = '';
    for (var c = 0; c < row.length && !first; c++) if (typeof row[c] === 'string' && row[c].trim()) first = row[c].replace(/\s+/g, ' ').trim();
    if (mode === 'after') {   // below the Grand Total: only a derivatives table is read (its header, or the line above it, says so)
      D = fhDerivHeader_(row);
      if (D && /derivativ|futures?|hedg/i.test(recent.concat(row.map(String)).join(' '))) { mode = 'deriv'; minor = ''; }
      else if (first) recent = recent.concat(first).slice(-2);
      continue;
    }
    if (mode === 'deriv') {
      if (/^total\b/i.test(first) || /^(#|\$|~|\^|notes?\b|\d+\.\s)/i.test(first)) break;
      var dn = fhStr_(row[D.name]) || first, dw = D.w >= 0 ? fhWeight_(row[D.w]) : null, dq = D.qty >= 0 ? fhNum_(row[D.qty]) : null;
      if (/\btotal\b/i.test(first)) continue;
      if (dw === null && dq === null) { if (dn) minor = dn; continue; }   // "Index / Stock Futures", "Index / Stock Options"
      var isShort = D.side >= 0 && /short|sell/i.test(fhStr_(row[D.side]));
      if (isShort && dw !== null) dw = -Math.abs(dw);   // "Short" in its own column
      if (isShort && dq !== null) dq = -Math.abs(dq);
      // A table with a quantity but no % (Trust) carries no weight of its own: the stock it hedges is already counted in full.
      if (dn) out.push({ name: dn, isin: '', ind: '', qty: dq, w: dw === null ? 0 : dw, mj: 'derivatives', mn: minor, sec: -1, below: true, qtyOnly: D.w < 0 });
      continue;
    }
    var H2 = fhHeader_([row]);   // a header again: the same columns go on; other columns are another table (UTI's defaults list)
    if (H2) { if (H2.isin !== H.isin || H2.w !== H.w) { mode = 'after'; recent = []; } continue; }
    var name = H.name >= 0 ? fhStr_(row[H.name]) : '';
    var isin = fhStr_(row[H.isin]).toUpperCase().replace(/\s+/g, '');
    if (!fhIsinOk_(isin)) isin = '';
    var w = fhWeight_(row[H.w]), tiny = w === 0 && fhNum_(row[H.w]) === null;
    if (!name && !first && w === null) continue;
    var GT = /^(grand[\s_]*total|total[\s_]*net[\s_]*assets|net[\s_]*assets\s*$)/i;   // "GRAND_TOTAL" (NJ)
    if (GT.test(name) || GT.test(first)) { mode = 'after'; continue; }
    if (!isin && (/(\b|_)total(\b|_)/i.test(name) || /^(sub[\s_]*)?total(\b|_)/i.test(first))) { sec++; if (w !== null) lastTot = w; continue; }
    if (!isin && w === null) {   // a section heading
      var hd = name || first;
      if (fhIsMajor_(hd)) { major = hd; minor = ''; lastTot = null; } else minor = hd;
      sec++;
      continue;
    }
    // Jio BlackRock prints a section's total once more on the next section's heading row: "Sub Total 72.03", then
    // "Money Market Instruments | 72.03". A heading that carries the figure of the total just above it, with no holding in
    // between, is that total again - not a holding of 72%. A cash line is never taken for one.
    var hd2 = name || first;
    if (!isin && lastTot !== null && fhIsMajor_(hd2) && !/cash|treps|tri-?\s?party|repo|cblo|net\s*(current|receiv)|margin|call\s*money/i.test(hd2) &&
        (H.qty < 0 || fhNum_(row[H.qty]) === null) && Math.abs(w - lastTot) <= Math.max(Math.abs(w) * 0.002, 1e-6)) { major = hd2; minor = ''; sec++; lastTot = null; continue; }
    if (w === null) continue;
    if (!name) name = first;
    if (!name && !isin) continue;
    var prev = out[out.length - 1], qty = H.qty >= 0 ? fhNum_(row[H.qty]) : null;
    if (prev && prev.r === r - 1 && prev.name === name && prev.isin === isin && prev.w === w && prev.qty === qty && w && (isin || qty !== null)) { prev.r = r; continue; }   // the same line twice (quant); two repo deals of the same size are not (HSBC)
    // A total written under the last item's own name: "Margin placed with CCIL" 0.04, "Net Receivables / (Payables)" 0.53, then
    // "Net Receivables / (Payables)" 0.62 (Mahindra Manulife). It is the two together - or the one alone when the margin is
    // nil - but written as whatever makes the sheet add up to 100, so it can be up to 0.05 away from their sum. Counting it would
    // count the cash twice. Only for a line of that kind: two repo deals of the same size are two holdings.
    var prev2 = out[out.length - 2], unit = run > 2.5 ? 1 : 0.01;   // weights in percent, or as fractions (the rows above add up to about 1)
    var near = function (x) { return Math.abs(w - x) <= Math.max(0.1 * unit, Math.abs(w) * 0.002); };
    if (prev && !isin && !prev.isin && prev.r === r - 1 && prev.name === name && /receivable|payable|net\s*current/i.test(name) &&
        (near(prev.w) || (prev2 && !prev2.isin && near(prev.w + prev2.w)))) continue;
    var dex = H.dex >= 0 ? fhNum_(row[H.dex]) : null, unh = H.unh >= 0 ? fhNum_(row[H.unh]) : null;
    out.push({ name: name, isin: isin, ind: H.ind >= 0 ? fhStr_(row[H.ind]) : '', qty: qty, w: w,
      dex: dex, unh: unh, mj: major, mn: minor, sec: sec, tiny: tiny, r: r });
    lastTot = null;
    run += Math.abs(w);
  }
  out = fhSubtotals_(out);
  out.forEach(function (h) { h.head = (h.mj + ' | ' + h.mn).toLowerCase(); delete h.mj; delete h.mn; delete h.sec; delete h.fx; delete h.tiny; delete h.r; });
  return { name: fhTitle_(rows, H.r), rows: out, asOn: fhAsOn_(rows, H.r) };
}

/** An ISIN: 12 characters; one from outside India must also pass the check digit (so "GSECREPO1183", a repo's code, is not one). */
function fhIsinOk_(s) {
  if (!/^[A-Z]{2}[A-Z0-9]{9}\d$/.test(s)) return false;
  if (/^IN/.test(s)) return true;
  var d = s.replace(/[A-Z]/g, function (c) { return String(c.charCodeAt(0) - 55); }), sum = 0;
  for (var k = d.length - 1, dbl = false; k >= 0; k--, dbl = !dbl) { var x = Number(d.charAt(k)); if (dbl) { x *= 2; if (x > 9) x -= 9; } sum += x; }
  return sum % 10 === 0;
}

/** A "% to net assets" cell: a number, 0 for a footnote mark ("^" = under 0.01%), null when empty or "Nil". */
function fhWeight_(v) {
  var n = fhNum_(v);
  return n === null && typeof v === 'string' && /^[\^$#*~@]+$/.test(v.trim()) ? 0 : n;
}

/** Some files (ICICI) print each section's subtotal on its heading row: "Equity & Equity Related Instruments | 67.60%".
 *  A row without an ISIN whose weight is the sum of the rows right under it is such a heading, not a holding:
 *  it is dropped and its name becomes those rows' heading. Cash lines and derivatives are never headings. */
function fhSubtotals_(out) {
  var cash = /^(treps|tri-?\s?party|reverse\s*repo|c?blo\b|net\s*(current|receivable)|cash\s*margin|margin\b|call\s*money)/i;
  var deriv = /\bfut|futures?\b|options?\b|swaps?\b|\b(call|put)\b/i;
  var headLike = /^(others?\b|listed|unlisted|privately|awaiting|units?\s+of|(term|fixed)\s*deposits?$|deposits?\s*\()/i;
  var key = function (t) { return String(t).toLowerCase().replace(/[^a-z0-9]+/g, ''); };
  var drop = [], big = 0;
  out.forEach(function (x) { big = Math.max(big, Math.abs(x.w)); });
  var tinyMax = big > 1.5 ? 0.01 : 0.0001;   // a "^" row is under 0.01% (0.0001 when weights are fractions)
  for (var i = out.length - 1; i >= 0; i--) {
    var h = out[i];
    if (h.isin || !(h.w > 0) || h.sec < 0 || deriv.test(h.name)) continue;
    var tol = Math.max(h.w * 0.002, 1e-7), s = 0, hasIsin = false, hk = key(h.name), same = hk.length >= 3, major = fhIsMajor_(h.name);
    var hn = h.name.replace(/\s+/g, ' ').trim().toLowerCase();
    for (var j = i + 1; j < out.length; j++) {
      if (drop[j]) continue;
      s += out[j].w;
      if (out[j].isin) hasIsin = true;
      if (out[j].tiny) tol += tinyMax;
      if (key(out[j].name).indexOf(hk) !== 0 || out[j].name.replace(/\s+/g, ' ').trim().toLowerCase() === hn) same = false;   // "Gold" over "Gold (995 Purity)"
      var nx = out[j + 1];
      if (Math.abs(s - h.w) > tol || (nx && nx.isin && nx.sec === out[j].sec)) continue;
      if (!same && (cash.test(h.name) || !(hasIsin || headLike.test(h.name)))) continue;
      drop[i] = true;
      for (var k = i + 1; k <= j; k++) {
        var x = out[k], bit = major ? 1 : 2;
        if (x.fx & bit) continue;   // a heading nearer the row already named it
        if (major) x.mj = h.name; else x.mn = h.name;
        x.fx = (x.fx || 0) | bit;
      }
      break;
    }
  }
  return out.filter(function (h, n) { return !drop[n]; });
}

/** The header row: needs an ISIN column and a "% to net assets" (or NAV / AUM) column. A gold or silver ETF holds bars,
 *  which have no ISIN, so a "Quantity (in Kgs)" column stands in for it. */
function fhHeader_(rows) {
  for (var r = 0; r < Math.min(rows.length, 60); r++) {
    var row = rows[r] || [], H = { r: r, isin: -1, w: -1, name: -1, ind: -1, qty: -1, dex: -1, unh: -1 }, kgs = false;
    for (var c = 0; c < row.length; c++) {
      var t = typeof row[c] === 'string' ? row[c].replace(/\s+/g, ' ').trim() : '';
      if (!t) continue;
      if (H.isin < 0 && /\bisin\b/i.test(t)) H.isin = c;
      else if (H.unh < 0 && /^unhedged\b/i.test(t) && /%|percent/i.test(t)) H.unh = c;   // "Unhedged % to NAV" (HDFC): the rest of the row is hedged
      else if (H.dex < 0 && /derivativ/i.test(t) && /%|percent/i.test(t)) H.dex = c;   // "Outstanding derivative exposure as % to net assets" (Franklin): the row's own hedge
      else if (H.w < 0 && /%|percent/i.test(t) && /net\s*assets?|\bnav\b|\baum\b|to\s*net|of\s*net/i.test(t)) H.w = c;
      else if (H.ind < 0 && /industry|rating|sector/i.test(t)) H.ind = c;
      else if (H.qty < 0 && /quantity|\bqty\b|no\.?\s*of\s*(shares|units)/i.test(t)) { H.qty = c; if (/\b(kgs?|gms?|grams?|kilos?|ounces?|oz)\b/i.test(t)) kgs = true; }
      else if (H.name < 0 && /name|instrument|security|issuer|company|scrip/i.test(t) && !/value|yield|ytm|ytc/i.test(t)) H.name = c;
    }
    if ((H.isin >= 0 || (kgs && H.name >= 0)) && H.w >= 0) {
      if (H.name < 0) H.name = H.isin > 0 ? H.isin - 1 : -1;
      return H;
    }
  }
  return null;
}

/** The header of a derivatives table below the Grand Total: an instrument name column and a % column, no ISIN needed. */
function fhDerivHeader_(row) {
  var D = { name: -1, w: -1, qty: -1, side: -1 };
  for (var c = 0; c < (row || []).length; c++) {
    var t = typeof row[c] === 'string' ? row[c].replace(/\s+/g, ' ').trim() : '';
    if (!t) continue;
    if (D.w < 0 && /%|percent/i.test(t) && /net\s*assets?|\bnav\b|\baum\b|to\s*net|of\s*net/i.test(t)) D.w = c;
    else if (D.qty < 0 && /quantity|\bqty\b/i.test(t)) D.qty = c;
    else if (D.side < 0 && /^long\s*\/\s*short$|^(position|buy\s*\/\s*sell)$/i.test(t)) D.side = c;
    else if (D.name < 0 && /name|instrument|derivativ|underlying/i.test(t) && !/value|yield/i.test(t)) D.name = c;
  }
  // Most tables give a % of net assets. Trust's hedging table gives only the underlying, "Long / Short" and a quantity.
  return D.name >= 0 && (D.w >= 0 || (D.qty >= 0 && D.side >= 0)) ? D : null;
}

function fhIsMajor_(t) {
  var s = String(t).trim();
  if (/^\(?[a-h]\)|^\(?[a-h]\.\s|^\((i|ii|iii|iv|v|vi)\)/.test(s)) return false;   // (a) Listed..., (b) Unlisted...: a sub-heading
  s = s.replace(/^\s*([ivx]+|\d+|[a-z])[\.\)]\s*/i, '');
  return /^(equity|debt|money\s*market|derivative|others?\b|units|mutual\s*fund|investment|reits?\b|invits?\b|real\s*estate|infrastructure\s*investment|treasury|government|central\s*government|state\s*government|fixed\s*deposit|deposits?\b|cash|gold|silver|exchange\s*traded|foreign|overseas|international|preference|warrants?|treps|tri-?\s?party|reverse\s*repo|net\s*(current|receivable)|bonds?\b|debentures?|commercial\s*paper|certificate|securiti[sz]ed|alternative\s*investment|short\s*term\s*deposit)/i.test(s);
}

/** The scheme's name from the rows above the table ('' when there's none). */
function fhTitle_(rows, h, loose) {
  var afterMF = false;   // "HSBC Mutual Fund" on the line above: the next line is the scheme, even without the word "Fund"
  for (var r = 0; r < Math.min(h, 15); r++) {
    var row = rows[r] || [];
    for (var c = 0; c < row.length; c++) {
      var cell = typeof row[c] === 'string' ? row[c] : '';
      if (!cell.trim()) continue;
      // the fund house, the scheme and its description can share one cell, each on its own line (HSBC): try the lines first
      var lines = /[\r\n]/.test(cell) ? cell.split(/[\r\n]+/) : [], cands = lines.concat(cell), head = '';
      for (var q = 0; q < cands.length; q++) {
      var t = cands[q].replace(/\s+/g, ' ').trim(), mfJust = afterMF, piece = q < lines.length;   // only the line right after the fund house's name counts
      afterMF = false;
      if (!piece) head = '';
      if (t.length > 300) t = t.replace(/\s*\([\s\S]*$/, '').trim();   // a name with a long description in brackets after it (Nippon's liquid ETF)
      if (!t || t.length > 300) { head = ''; continue; }
      // A footnote, a sentence or the fund house's address is not a name. UTI stacks all its schemes in one sheet, each table
      // right after the last one's notes ("(e) Total investments in foreign securities..."); Motilal Oswal heads every sheet
      // with "(Investment Manager for Motilal Oswal Mutual Fund)".
      if (!loose && (/^\(\s*[a-z0-9]{1,3}\s*\)|^[*#~^$@●•]|^(this|these|notes?|as\s+per|disclaimer|registered\s+office|toll\s*free|cin|(call|put)\s+options?\s+written)\b|^\d{1,2}[.)]\s|\binvestment\s+manager\b|\bregistration\s+no\b|\bpercentage\s+of\b/i.test(t) || /^\([^()]*\)$/.test(t))) { head = ''; continue; }
      var p = t.match(/portfolio\s+(?:statement\s+)?(?:of|for)\s+(.+?)\s+(?:as\s+(?:on|at)|for\s+(?:the\s+(?:month|period)|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b))/i);
      if (p) t = p[1];
      else if (/as\s+(on|at)\b|^(monthly\s+)?portfolio|asset\s+management|\btrustee|^name\s+of\s+the\s+mutual\s+fund|^(sub\s*)?total\b|^scheme\s*code/i.test(t)) { head = ''; continue; }
      if (/^(back|go|return)\s+to\b|^click\b|^home$/i.test(t)) { head = ''; continue; }   // a navigation label, not a scheme ("Back to Index" on Choice's sheets)
      t = t.replace(/^(name\s*of\s*(the\s*)?scheme|scheme\s*name)\s*[:\-]?\s*|^scheme\s*[:\-]\s*/i, '').replace(/^[A-Z]{1,4}\d{1,3}\s*-\s*(?=[A-Za-z])/, '');   // "IB19-Groww ...": the fund house's own code
      var kw = /fund|scheme|etf|fof\b|plan\b|yoja?na|\bfmp\b|ind(ex|x)\b/i, cut = t.replace(/\s*\(.*$/, '').trim();
      t = (kw.test(cut) ? cut : t.replace(/\s*\(\s*an?\s+(open|close|interval)[\s\S]*$/i, ''))   // "(60:40)" belongs to the name, "(An open ended...)" does not
        .replace(/\s*[-–:,]\s*an?\s+open[\s-]*ended.*$/i, '').trim();
      if (/mutual\s*fund$/i.test(t)) { afterMF = true; head = ''; continue; }
      var named = !!p || kw.test(t) || (mfJust && t.length > 5 && t.length < 80 && !/[:,\d]/.test(t));   // "Portfolio statement of X as on": X is the scheme, even without the word "Fund"
      // A name wrapped over two lines of one cell ("Nippon India Nifty Auto" / "Index Fund"): the first part waits for the rest.
      if (named && head) t = head + ' ' + t;
      if (!named || !/\s/.test(t) || /^\(?an?\s+(open|close|interval)/i.test(t)) {
        head = piece && !named && /[a-z]{3}/i.test(t) && !/^\(|[:@|]/.test(t) && t.length < 120 ? (head ? head + ' ' : '') + t : '';
        continue;
      }
      t = t.replace(/[\s^#*~$@]+$/, '');   // footnote marks after the name: "Union Overnight Fund^^"
      if (!loose && !fhNorm_(t)) { head = ''; continue; }   // only plan and option words ("Direct Plan - IDCW" over a table of NAVs): not a scheme
      if (t === t.toUpperCase()) t = t.toLowerCase().replace(/(^|[^a-z0-9_'\u2019])([a-z])/g, function (x, a, b) { return a + b.toUpperCase(); }).replace(/\b(Elss|Etf|Etfs|Fof|Psu|Bse|Nse|Us|Esg|Mnc|Nasdaq|Sbi|Hdfc|Icici|Uti|Dsp|Lic|Ppfas|Pgim|Mf|Fmp|Sdl|Ii|Iii|Iv|It|Pse|Msci|Crisil|Ibx|Aaa)\b/g, function (x) { return x.toUpperCase(); });
      return t;
      }
    }
  }
  return '';
}

/** The month a sheet says it is for, as "2026-08": "as on August 31, 2026", "for the period ended 31.08.2026", "for October
 *  2026", or a date cell beside "as on :". "" when it does not say. Only a date that follows such words counts, because a
 *  scheme's own name can hold a month too ("... SDL Plus Gilt November 2026 Index Fund"). */
function fhAsOn_(rows, h) {
  var MON = 'jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec';
  var hint = '(?:as\\s+(?:on|at|of)|end(?:ed|ing)(?:\\s+on)?|for(?:\\s+the)?(?:\\s+(?:month|period))?(?:\\s+of)?|dated)\\s*:?\\s*';
  var pats = [
    [new RegExp(hint + '\\d{1,2}(?:st|nd|rd|th)?[\\s\\/.,-]*(' + MON + ')[a-z]*\\.?[\\s\\/.,\'-]*(\\d{4}|\\d{2})(?!\\d)', 'i'), 2, 1],   // 31 Aug 2026
    [new RegExp(hint + '(' + MON + ')[a-z]*\\.?[\\s\\/.,-]*\\d{1,2}(?:st|nd|rd|th)?[\\s,_]+(\\d{4})(?!\\d)', 'i'), 2, 1],                // August 31, 2026
    [new RegExp(hint + '(' + MON + ')[a-z]*\\.?[\\s\\/.,\'-]*(\\d{4})(?!\\d)', 'i'), 2, 1],                                               // October 2026
    [new RegExp(hint + '\\d{1,2}[\\/.-](\\d{1,2})[\\/.-](\\d{4})(?!\\d)', 'i'), 2, 1],                                                    // 31.08.2026
    [new RegExp(hint + '(\\d{4})[\\/.-](\\d{1,2})[\\/.-]\\d{1,2}(?!\\d)', 'i'), 1, 2]                                                     // 2026-08-31
  ];
  var key = function (y, mo) {
    y = Number(y); if (y < 100) y += 2000;
    var m = /^\d+$/.test(mo) ? Number(mo) : MON.split('|').indexOf(String(mo).toLowerCase().slice(0, 3)) + 1;
    return y >= 2015 && y <= 2099 && m >= 1 && m <= 12 ? y + '-' + ('0' + m).slice(-2) : '';
  };
  for (var r = 0; r < Math.min(h, 25); r++) {
    var row = rows[r] || [], text = '', asks = false, day = null;
    for (var c = 0; c < row.length; c++) {
      var v = row[c];
      if (typeof v === 'string') { text += ' ' + v; if (/(?:as\s+(?:on|at|of)|end(?:ed|ing))\s*:?\s*$/i.test(v.trim())) asks = true; }
      else if (day === null && Object.prototype.toString.call(v) === '[object Date]') day = v;
      else if (day === null && typeof v === 'number' && v > 42000 && v < 73000 && v === Math.floor(v)) day = v;
    }
    text = text.replace(/\s+/g, ' ');
    for (var i = 0; i < pats.length; i++) {
      var x = text.match(pats[i][0]), k = x ? key(x[pats[i][1]], x[pats[i][2]]) : '';
      if (k) return k;
    }
    if (asks && day !== null) {   // "PORTFOLIO STATEMENT AS ON :" with the date in the next cell (SBI): a date, or Excel's day number
      if (typeof day !== 'number') return fhMonthStr_(day);
      var d = new Date(Date.UTC(1899, 11, 30) + day * 86400000);
      return d.getUTCFullYear() + '-' + ('0' + (d.getUTCMonth() + 1)).slice(-2);
    }
  }
  return '';
}

/** What a holding is: Equity, Foreign Equity, Debt, Money Market, Cash, REIT/InvIT, Gold, Silver, Fund Units, Derivative, Other. */
function fhAsset_(h) {
  var n = String(h.name || '').toLowerCase(), hd = String(h.head || '').toLowerCase(), i = String(h.isin || '').toUpperCase();
  var ty = i.slice(7, 9), all = n + ' | ' + hd, foreign = !!i && !/^IN/.test(i);
  if ((/derivative|\bfutures?\b|\boptions?\b|\bswaps?\b|\birs\b/.test(hd) || /\bfutures?\b|\bfut\b|\bswaps?\b|\birs\b|\b(call|put)\s+options?\b|covered\s*calls?\b/.test(n)) &&
      !/margin|\bcash\b|treps|repo|receivable|payable/.test(n)) return 'Derivative';
  if (h.w < 0 && /^IN[E9]/.test(i) && ty === '01') return 'Derivative';   // a short future listed under the stock's own ISIN (Tata)
  var metal = !i && fhMetal_(h);
  if (metal && h.w < 0) return 'Derivative';   // a short commodity future
  if (metal) return metal === 'gold' ? 'Gold' : metal === 'silver' ? 'Silver' : 'Other';   // gold, silver, copper... held physically or as futures
  if (!i && /\btreps\b|tri-?\s?party|reverse\s*repo|\brepo\b|\bcblo\b|net\s*current|receivable|payable|\bcash\b|margin|call\s*money|collateral|clearing\s*corporation/.test(n)) return 'Cash';
  if (!i && h.w < 0) return 'Derivative';   // a short future with neither ISIN nor "future" in its name (DSP: "Reliance Industries Limited")
  if (/^IN[0-8]/.test(i)) return /t-?\s?bills?\b|treasury|\bdtb\b|\btb\b|cash\s*management/.test(all) ? 'Money Market' : 'Debt';   // government
  if (/^IN[E9]/.test(i) && ty === '01') return 'Equity';                       // Indian shares (IN9 = partly paid)
  if (/^INE/.test(i) && (ty === '25' || ty === '23')) return 'REIT/InvIT';
  if (/^INE/.test(i) && (ty === '14' || ty === '16')) return 'Money Market';   // commercial paper, certificate of deposit
  if (/\breits?\b|\binvits?\b|real\s*estate\s*investment|infrastructure\s*investment\s*trust/.test(all))
    return /^INE/.test(i) && (ty === '07' || ty === '08') ? 'Debt' : 'REIT/InvIT';   // its bonds ("7.54% Mindspace Business Parks REIT", INE0CCU07132) are debt, its units are not
  if (/^INF/.test(i) || /mutual\s*fund|units\s*of|exchange\s*traded|\betfs?\b|fund\s*of\s*funds?|\bfofs?\b|overseas\s*fund|ucits/.test(hd) ||
      (foreign && /\betfs?\b|ucits|\bfund\b/.test(n))) {
    if (/\bgold\b/.test(n)) return 'Gold';
    if (/\bsilver\b/.test(n)) return 'Silver';
    return foreign ? 'Foreign Equity' : 'Fund Units';
  }
  if (!/^INE/.test(i) && !foreign) {
    if (/\btreps\b|tri-?\s?party|reverse\s*repo|\brepo\b|\bcblo\b|net\s*current|receivable|payable|\bcash\b|margin|call\s*money|collateral|clearing\s*corporation/.test(all)) return 'Cash';
    if (/fixed\s*deposit|term\s*deposit|\bfds?\b|deposits?\s*(with|placed)/.test(all)) return 'Cash';
  }
  if (!/^INE/.test(i) && /\bgold\b/.test(n) && !/equity|share/.test(hd)) return 'Gold';   // not "Liquid Gold Series" (a gold-loan PTC)
  if (!/^INE/.test(i) && /\bsilver\b/.test(n) && !/equity|share/.test(hd)) return 'Silver';
  if (/certificate\s*of\s*deposit|commercial\s*paper|money\s*market|t-?\s?bills?\b|treasury\s*bill|re-?discount/.test(all)) return 'Money Market';
  if (/debt|\bbonds?\b|debentures?|\bncds?\b|non[\s-]*convertible|government\s*securit|\bg-?secs?\b|state\s*development|\bsdls?\b|securiti[sz]ed|pass\s*through|\bptcs?\b|zero\s*coupon|perpetual/.test(all)) return 'Debt';
  if (foreign || /foreign|overseas|international|\badrs?\b|\bgdrs?\b/.test(hd)) return 'Foreign Equity';
  if (/equity|\bshares?\b|\bstocks?\b|listed|awaiting\s*listing|preference|warrants?|\brights\b/.test(all) || /^INE/.test(i)) return 'Equity';
  return 'Other';
}

/** How much of each Indian stock is hedged by short futures (h.hedged, % of the fund): that part is an arbitrage position.
 *  A future is matched to its stock by name; a short future that matches none (an index future, a name written differently)
 *  hedges the remaining Indian stocks in proportion. With no futures in the file, stocks under an "Arbitrage" heading are hedged. */
function fhHedge_(hs) {
  var eq = hs.filter(function (h) { return h.asset === 'Equity'; });
  var shorts = hs.filter(function (h) { return h.asset === 'Derivative' && (h.w < 0 || (h.qty !== null && h.qty < 0)) && !fhMetal_(h); });
  var inTable = shorts.filter(function (h) { return !h.below; });
  if (inTable.length) shorts = inTable;   // the notes below may list the same futures again
  var arbHead = function (h) { return /arbitrage|hedged/.test(h.head || ''); }, pool = 0, free = 0;
  var dex = false;   // some files give each stock's own short future on its row: an "unhedged %" column (HDFC) or a "derivative exposure %" one (Franklin)
  eq.forEach(function (h) {
    var has = (h.unh !== null && h.unh !== undefined) || h.dex < 0, own = has ? (h.unh === null || h.unh === undefined ? -h.dex : h.w - h.unh) : 0;
    h.hedged = Math.min(Math.max(own, 0), Math.max(h.w, 0));
    h.key = fhCoKey_(h.name);
    if (has) dex = true;
  });
  shorts.forEach(function (f) {
    var amt = Math.abs(f.w), k = fhCoKey_(fhFutBase_(f.name));
    var c = f.isin ? eq.filter(function (h) { return h.isin === f.isin; }) : [];
    if (!c.length) c = k ? eq.filter(function (h) { return h.key === k; }) : [];
    if (!c.length && k) {   // "RELIANCE INDUSTRIES LTD-NOV2026": the longest stock name the future's name starts with
      var best = 0;
      eq.forEach(function (h) { if (h.key && k.indexOf(h.key) === 0 && h.key.length > best) best = h.key.length; });
      if (best > 3) c = eq.filter(function (h) { return h.key.length === best && k.indexOf(h.key) === 0; });
    }
    c.sort(function (a, b) { return (arbHead(b) ? 1 : 0) - (arbHead(a) ? 1 : 0); });
    if (f.qtyOnly && f.qty) {   // a hedging table that gives the short's quantity but no % (Trust): hedge that share of the stock
      c.forEach(function (h) {
        if (!(h.qty > 0) || !(h.w > 0)) return;
        var x = Math.min(h.w * Math.min(1, Math.abs(f.qty) / h.qty), Math.max(h.w - h.hedged, 0));
        if (x > 0) h.hedged += x;
      });
      return;
    }
    c.forEach(function (h) { var x = Math.min(amt, h.w - h.hedged); if (x > 0) { h.hedged += x; amt -= x; } });
    pool += amt;
  });
  if (!shorts.length && !dex) eq.forEach(function (h) { if (arbHead(h) && h.w > 0) h.hedged = h.w; });
  eq.forEach(function (h) { free += Math.max(h.w - h.hedged, 0); });
  if (pool > 0 && free > 0) { var k2 = Math.min(1, pool / free); eq.forEach(function (h) { h.hedged += Math.max(h.w - h.hedged, 0) * k2; }); }
  eq.forEach(function (h) { delete h.key; });
}

/** A commodity future (no ISIN): its bucket, 'gold', 'silver' or 'other'; '' for anything else. */
function fhMetal_(h) {
  var n = String(h.name || '').toLowerCase();
  if (h.isin || !/\b(gold|silver|copper|crude|zinc|alumin\w*|nickel|lead|natural\s*gas|cotton|cardamom|mentha)\b/.test(n)) return '';
  if (!/\(\s*[\d.,]+\s*(kgs?|gms|grams?|g|mt|bbl|mmbtu|bales?)\b|commodit(y|ies)\s*[\^*#~]*\s*$|physical|purity|\b99[59]\b|\bbars?\b/.test(n)) return '';
  return /\bgold\b/.test(n) ? 'gold' : /\bsilver\b/.test(n) ? 'silver' : 'other';
}

/** "Reliance Industries Limited November 2026 Future" -> "Reliance Industries Limited" */
function fhFutBase_(n) {
  return String(n || '').replace(/[\s_-]+\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4}\s*$/, '')   // "Astral Limited_23/11/2026" (Trust's hedging table)
    .replace(/\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?[\s'-]*\d{2,4}\b.*$/i, '').replace(/\b(fut|futures?|options?)\b.*$/i, '');
}

/** A company name without Limited / Ltd / The / punctuation, for matching a future to its stock. */
function fhCoKey_(n) {
  return String(n || '').toLowerCase().replace(/&/g, ' and ').replace(/\b(limited|ltd|the|company|co|corporation|corp|inc)\b\.?/g, ' ').replace(/[^a-z0-9]+/g, '');
}

/** % split of one scheme. Hedged stock (fhHedge_) counts as Arbitrage, not Equity, and is left out of large / mid / small.
 *  Large / mid / small also count REITs / InvITs, as AMFI's list and the factsheets do. */
function fhBreakdown_(hs, mcap) {
  var b = { eqIn: 0, eqAb: 0, arb: 0, debt: 0, mm: 0, cash: 0, reit: 0, gold: 0, silver: 0, units: 0, other: 0,
    large: 0, mid: 0, small: 0, capNA: 0, india: 0, abroad: 0, total: 0, stocks: 0 };
  var dLong = 0, dShort = 0;
  hs.forEach(function (h) {
    if (h.asset === 'Derivative') {
      var mt = h.w < 0 ? fhMetal_(h) : '';
      if (mt) { b[mt] += h.w; b.arb -= h.w; return; }   // a short commodity future against metal held (Tata): arbitrage
      if (!h.below) { if (h.w > 0) dLong += h.w; else dShort += h.w; }
      return;
    }
    var net = h.w - (h.hedged || 0);
    if (h.asset === 'Equity') { b.eqIn += net; b.arb += h.hedged || 0; } else b[FH_ASSET_KEY[h.asset] || 'other'] += h.w;
    b.total += h.w;
    if ((h.asset === 'Equity' && net > 0.0001) || h.asset === 'Foreign Equity') b.stocks++;
    // The market cap buckets are the split of the scheme's stocks, so they add up to its equity and nothing else.
    if (h.asset === 'Equity') {
      var cap = mcap[h.isin] || '';
      if (cap) h.cap = cap;
      if (cap === 'Large') b.large += net; else if (cap === 'Mid') b.mid += net; else if (cap === 'Small') b.small += net;
      else b.capNA += net;
    } else if (h.asset === 'REIT/InvIT') {
      // A REIT is on AMFI's list like any listed company, and the holdings file says so, but it is counted as
      // Real Estate above: putting it in a bucket as well would count it twice and overstate the buckets.
      var rcap = mcap[h.isin] || '';
      if (rcap) h.cap = rcap;
    } else if (h.asset === 'Foreign Equity') {
      // AMFI's list is Indian companies only, so a foreign stock is equity it has not placed. Without this a fund
      // holding nothing but US stocks would have no market cap split at all.
      b.capNA += h.w;
    }
    if (h.isin && !/^IN/.test(h.isin)) b.abroad += h.w;
  });
  // Some files count their futures in the 100% (Baroda BNP): a short's other side sits in cash, a long adds to equity
  var t2 = b.total + dLong + dShort;
  if ((dLong || dShort) && Math.abs(t2 - 100) < Math.abs(b.total - 100) - 0.5) { b.eqIn += dLong; b.capNA += dLong; b.cash += dShort; b.total = t2; }
  b.india = b.total - b.abroad;
  Object.keys(b).forEach(function (k) { if (k !== 'stocks') b[k] = fhRound_(b[k], 2); });
  return b;
}


/* =============================== matching a scheme to AMFI's funds =============================== */

/** A scheme name without plan / option words, spaces or punctuation: "Parag Parikh Flexi Cap Fund - Direct Plan - Growth" -> "paragparikhflexicap" */
function fhNorm_(s) {
  return String(s || '').toLowerCase().replace(/\bs\s*(?:&|and)\s*p\s+(?=bse\b)/g, '')   // "S&P BSE Sensex" has been "BSE Sensex" since 2024
    .replace(/&/g, ' and ')
    // A side pocket is its own scheme, also when AMFI writes it in brackets: "UTI - Credit Risk Fund (Segregated - 06032020)".
    // A bracket that only counts them belongs to the main scheme and goes: "(the scheme has 2 segregated portfolios)",
    // "(No. of segregated portfolios-3)", "(Existing Number of Segregated Portfolios - 2)".
    .replace(/\(([^)]*segregated[^)]*)\)/gi, function (all, inside) { return /\b(no\.?|number|has)\b/i.test(inside) ? ' ' : ' ' + inside + ' '; })
    .replace(/\([^)]*\)/g, ' ')
    .replace(/income\s+distribution\s+cum\s+capital\s+withdrawal/g, ' ').replace(/non[\s-]*cumulative/g, ' ')
    // one scheme sold in several ways is one scheme: "50% IDCW Donation Option" (HDFC's charity fund), "Lock in" / "No Lock in" (Axis Children's Fund)
    .replace(/\b\d+\s*%\s*idcw\s+donation\b/g, ' ').replace(/\b(?:compulsory\s+|no\s+)?lock[\s-]*in\b/g, ' ')
    .replace(/\bcash\s+option\b/g, ' ')   // "ICICI Prudential Money Market Fund - Cash Option" is that scheme's cash option
    // The debt categories were renamed in 2026, and a fund house's file and AMFI do not switch on the same day. Old and new come
    // out the same: "Short Duration" = "Short Term", "Low Duration" = "Ultra Short to Short Term", "Dynamic Bond" = "Dynamic Term",
    // "Floater" = "Floating Rate" = "Floating Interest Rates".
    .replace(/\bduration\b/g, 'term').replace(/\bultra\s+short\s+to\s+short\s+term\b/g, 'low term').replace(/\bdynamic\s+bond\b/g, 'dynamic term')
    .replace(/\bfloating\s+(?:interest\s+rates?|interest|rates?)\b/g, 'floater')
    // "X Gold ETF" and "X Gold ETF Fund of Fund" are two schemes: "fund of fund(s)" is kept, as "fof", however it is written
    .replace(/\bfunds?\s+of\s+funds?\b/g, ' fof ').replace(/\bfofs\b/g, 'fof').replace(/\bexchange\s+traded\s+funds?\b/g, ' etf ')
    .replace(/\bfixed\s+maturity\s+plans?\b/g, ' fmp ')
    // short forms fund houses use in their own files: "250Mom Qlty 100 Indx" (Groww), "Qlty 50" (DSP), "Edel Nifty Alpha..." (Edelweiss)
    .replace(/(\d)(?=[a-z])/g, '$1 ').replace(/([a-z])(?=\d)/g, '$1 ').replace(/\bqlty\b/g, 'quality').replace(/\bmom\b/g, 'momentum').replace(/\b(indx|idx)\b/g, 'index').replace(/\balloc\b/g, 'allocation').replace(/\badvt\b/g, 'advantage').replace(/\bedel\b/g, 'edelweiss')
    // a maturity month is written every way: "November 2026", "NOV 2026", "Sept 2027", "SEP27"
    .replace(/\b(jan)uary\b|\b(feb)ruary\b|\b(mar)ch\b|\b(apr)il\b|\b(jun)e\b|\b(jul)y\b|\b(aug)ust\b|\b(sep)t(?:ember)?\b|\b(oct)ober\b|\b(nov)ember\b|\b(dec)ember\b/g, function (a) { return a.slice(0, 3); })
    .replace(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[\s-]*(\d\d)\b(?!\d)/g, '$1 20$2')
    .replace(/\b(direct|regular|plan|option|options|growth|idcw|dividend|div|payout|pay\s*out|reinvestment|re-investment|reinvest|transfer|sweep|bonus|daily|weekly|fortnightly|monthly|quarterly|half\s*yearly|yearly|annual|periodic|cumulative|institution(?:al)?|retail|super|the|funds?|scheme|mutual|of|and)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, '');
}

/** AMFI fund codes (all plans / options) of one scheme of one fund house. */
function fhMatch_(mf, house, name) {
  var list = mf.byHouse[String(house).toLowerCase()] || [], key = fhNorm_(name);
  if (!key) return [];
  var exact = list.filter(function (x) { return x.norm === key; });
  if (exact.length) return exact.map(function (x) { return x.code; });
  if (/segregated/i.test(name)) return [];   // a segregated portfolio is its own scheme: never the main scheme's codes
  // A name that only begins like a fund's (or the other way round) counts when one fund fits - and never across kinds: an ETF
  // is not its fund of funds, an index fund is not the ETF.
  var kind = function (n) { return (n.indexOf('fof') >= 0 ? 'f' : '') + (n.indexOf('etf') >= 0 ? 'e' : ''); }, kk = kind(key), groups = {};
  list.forEach(function (x) {
    if (x.norm && kind(x.norm) === kk && (x.norm.indexOf(key) === 0 || key.indexOf(x.norm) === 0)) (groups[x.norm] = groups[x.norm] || []).push(x.code);
  });
  var ks = Object.keys(groups);
  return ks.length === 1 ? groups[ks[0]] : [];
}


/* =============================== small helpers =============================== */

function fhFill_(fmt, m, code) {
  var name = FH_MONTHS[m.m - 1], dd = new Date(m.y, m.m, 0).getDate();
  var map = { YYYY: String(m.y), YY: String(m.y).slice(2), MM: ('0' + m.m).slice(-2), M: String(m.m), Month: name, MONTH: name.toUpperCase(),
    month: name.toLowerCase(), Mon: name.slice(0, 3), MON: name.slice(0, 3).toUpperCase(), mon: name.slice(0, 3).toLowerCase(), Mon4: name.length <= 4 ? name : name.slice(0, 3),
    DD: ('0' + dd).slice(-2), D: String(dd), Dth: dd + (dd === 31 ? 'st' : 'th'), CODE: code || '',
    FY: m.m >= 4 ? m.y + '-' + (m.y + 1) : (m.y - 1) + '-' + m.y };
  return String(fmt).replace(/\{([A-Za-z]+\d?)\}/g, function (all, k) { return Object.prototype.hasOwnProperty.call(map, k) ? map[k] : all; });
}

function fhMonthOf_(d) { var s = Utilities.formatDate(d, 'Asia/Kolkata', 'yyyy-MM'); return { y: Number(s.slice(0, 4)), m: Number(s.slice(5, 7)) }; }

function fhPrevMonth_(m) { return m.m === 1 ? { y: m.y - 1, m: 12 } : { y: m.y, m: m.m - 1 }; }

function fhKey_(m) { return m.y + '-' + ('0' + m.m).slice(-2); }

function fhParseKey_(k) { return { y: Number(String(k).slice(0, 4)), m: Number(String(k).slice(5, 7)) }; }

function fhLabel_(m) { return FH_MONTHS[m.m - 1].slice(0, 3) + ' ' + m.y; }

function fhMonthStr_(v) {
  if (Object.prototype.toString.call(v) === '[object Date]') return v.getFullYear() + '-' + ('0' + (v.getMonth() + 1)).slice(-2);
  var s = String(v || '').trim();
  return /^\d{4}-\d{2}$/.test(s) ? s : '';
}

function fhStr_(v) { return v === null || v === undefined ? '' : String(v).replace(/\s+/g, ' ').trim(); }

function fhNum_(v) {
  if (typeof v === 'number') return isFinite(v) ? v : null;
  if (typeof v !== 'string') return null;
  var s = v.replace(/[,\s$^#*~@\u20b9]/g, '').replace(/%$/, '');
  var neg = /^\(.*\)$/.test(s);
  if (neg) s = s.slice(1, -1);
  if (!/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(s)) return null;
  var n = parseFloat(s);
  return neg ? -n : n;
}

function fhRound_(v, d) { var f = Math.pow(10, d); return Math.round((Number(v) || 0) * f) / f; }

function fhEsc_(s) { return String(s).replace(/[.*+?^${}()|[\]\\\/]/g, '\\$&'); }

function fhAttr_(attrs, name) {
  var m = String(attrs).match(new RegExp('(?:^|\\s)' + fhEsc_(name) + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\')', 'i'));
  return m ? (m[1] !== undefined ? m[1] : m[2]) : '';
}

function fhXml_(s) {
  return String(s || '').replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, function (all, e) {
    var l = e.toLowerCase();
    if (l === 'amp') return '&'; if (l === 'lt') return '<'; if (l === 'gt') return '>'; if (l === 'quot') return '"'; if (l === 'apos') return "'"; if (l === 'nbsp') return ' ';
    var n = l.charAt(1) === 'x' ? parseInt(l.slice(2), 16) : parseInt(l.slice(1), 10);
    return isNaN(n) ? all : String.fromCharCode(n);
  }).replace(/_x([0-9A-Fa-f]{4})_/g, function (all, h) { return String.fromCharCode(parseInt(h, 16)); });
}

function fhDecode_(u) { try { return decodeURI(u); } catch (e) { return u; } }

function fhCleanCode_(s) { return String(s || '').replace(/\s+/g, ' ').trim(); }

/** A file's name without folders, extension, month or date: the same scheme keeps the same code every month. With the
 *  month being read given, a month that is part of the scheme's own name stays ("Nifty SDL Sep 2027 Index Fund"): only the
 *  month being read, and any date written with its day, is taken out - or three such funds would share one code. */
function fhFileCode_(url, m) {
  // A short code in front of the name ("IN - Canara Robeco Infrastructure Fund") is dropped, unless what is left names no
  // scheme ("ZARBI - Monthly Portfolio", Zerodha): there the code is all that tells two files apart.
  var plain = fhFileCodeOf_(url, m, false);
  if (/[a-z]{3}/i.test(plain.replace(/\b(monthly|fortnightly|portfolios?|disclosures?|statement|report|holdings?|details?|schemes?|funds?|mutual|file|data|final|revised|sebi|format|month|end|all)\b/gi, ''))) return plain;
  return fhFileCodeOf_(url, m, true);
}

function fhFileCodeOf_(url, m, lead) {
  var path = String(url).replace(/[?#].*$/, '');
  if (!/\.(xlsx|xls|zip)$/i.test(path) && /\.(xlsx|xls|zip)$/i.test(String(url).replace(/#.*$/, ''))) path = String(url).replace(/#.*$/, '');   // NJ keeps the file name in the query: viewfile.php?file=....xlsx
  var base = fhDecode_(path).replace(/^.*[\/=]/, '').replace(/\.(xlsx|xls|zip)$/i, ''), kept = [];
  if (m) base = base.replace(/(^|[^a-z0-9])((jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[\s_.,'-]*(\d{4}))(?![a-z0-9])/gi, function (all, pre, date, mon, y, at, str) {
    var mo = FH_MONTHS.map(function (x) { return x.slice(0, 3).toLowerCase(); }).indexOf(mon.toLowerCase()) + 1;
    if ((Number(y) === m.y && mo === m.m) || /\d(st|nd|rd|th)?[\s_.-]*$/i.test(str.slice(0, at + pre.length)) || kept.length > 20) return all;
    kept.push(date);
    return pre + '\u0002' + String.fromCharCode(96 + kept.length) + '\u0003';
  });
  base = fhCleanTitle_(base.replace(/_+/g, ' ').replace(/(^|[^a-z0-9])\d{1,2}(st|nd|rd|th)?[\s.-]*(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[\s.,'-]*(\d{4}|\d{2})(?![a-z0-9])/gi, '$1')
      .replace(/(^|[^a-z0-9])(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[\s.-]*\d{1,2}(st|nd|rd|th)?[\s,.-]+\d{4}(?!\d)/gi, '$1'), lead)   // "Oct 31, 2026" (JM)
    .replace(/(^|\D)\d{1,2}(st|nd|rd|th)?[\s.-]\d{1,2}[\s.-](\d{4}|\d{2})(?!\d)/g, '$1')
    .replace(/(^|\D)\d{4}[\s.-]\d{1,2}[\s.-]\d{1,2}(?!\d)/g, '$1').replace(/(^|\D)\d{8,}(?!\d)/g, '$1')   // 31102026, or an upload stamp (Navi: 20261109185554)
    .replace(/(^|[^a-z0-9])\d{1,2}(st|nd|rd|th)(?![a-z0-9])/gi, '$1').replace(/[\s.-]*\bas[\s.-]*(on|at)\b[\s.-]*$/i, '')
    .replace(/\u0002([a-z])\u0003/g, function (x, c) { return kept[c.charCodeAt(0) - 97].replace(/_+/g, ' '); });
  return base.replace(/^[\s.,–—-]+|[\s.,–—-]+$/g, '').replace(/\s+/g, ' ').slice(0, 80) || 'file';
}


/* =============================== what the other files use =============================== */

module.exports = {
  FH_CFG: FH_CFG, FH_MONTHS: FH_MONTHS, FH_PINS: FH_PINS, FH_UA: FH_UA, FH_ASSET_KEY: FH_ASSET_KEY, fhOver_: fhOver_, fhReadXls_: fhReadXls_,
  fhPinName_: fhPinName_,
  fhHave_: fhHave_,
  fhSrcKey_: fhSrcKey_,
  fhNums_: fhNums_,
  fhTryMonth_: fhTryMonth_,
  fhTryAuto_: fhTryAuto_,
  fhAutoLinks_: fhAutoLinks_,
  fhPageNotes_: fhPageNotes_,
  fhMonthHit_: fhMonthHit_,
  fhFile_: fhFile_,
  fhFileBlob_: fhFileBlob_,
  fhFinishScheme_: fhFinishScheme_,
  fhCodeName_: fhCodeName_,
  fhPlace_: fhPlace_,
  fhLog_: fhLog_,
  fhHouseKey_: fhHouseKey_,
  fhPasted_: fhPasted_,
  fhHasWords_: fhHasWords_,
  fhParseCodes_: fhParseCodes_,
  fhFindCode_: fhFindCode_,
  fhMcapLatestUrl_: fhMcapLatestUrl_,
  fhMcapPeriod_: fhMcapPeriod_,
  fhMcapLabel_: fhMcapLabel_,
  fhParseMcap_: fhParseMcap_,
  fhDownload_: fhDownload_,
  fhAltExt_: fhAltExt_,
  fhSniff_: fhSniff_,
  fhGetText_: fhGetText_,
  fhGetPage_: fhGetPage_,
  fhSafeUrl_: fhSafeUrl_,
  fhPageLinks_: fhPageLinks_,
  fhLinksIn_: fhLinksIn_,
  fhNearMonth_: fhNearMonth_,
  fhCleanTitle_: fhCleanTitle_,
  fhFormatRegex_: fhFormatRegex_,
  fhAnchors_: fhAnchors_,
  fhRebase_: fhRebase_,
  fhAbs_: fhAbs_,
  fhBooks_: fhBooks_,
  fhXlsxSheets_: fhXlsxSheets_,
  fhSharedStrings_: fhSharedStrings_,
  fhTexts_: fhTexts_,
  fhSheetRows_: fhSheetRows_,
  fhColIdx_: fhColIdx_,
  fhBlocks_: fhBlocks_,
  fhTableRow_: fhTableRow_,
  fhParseSheet_: fhParseSheet_,
  fhIsinOk_: fhIsinOk_,
  fhWeight_: fhWeight_,
  fhSubtotals_: fhSubtotals_,
  fhHeader_: fhHeader_,
  fhDerivHeader_: fhDerivHeader_,
  fhIsMajor_: fhIsMajor_,
  fhTitle_: fhTitle_,
  fhAsOn_: fhAsOn_,
  fhAsset_: fhAsset_,
  fhHedge_: fhHedge_,
  fhMetal_: fhMetal_,
  fhFutBase_: fhFutBase_,
  fhCoKey_: fhCoKey_,
  fhBreakdown_: fhBreakdown_,
  fhNorm_: fhNorm_,
  fhMatch_: fhMatch_,
  fhFill_: fhFill_,
  fhMonthOf_: fhMonthOf_,
  fhPrevMonth_: fhPrevMonth_,
  fhKey_: fhKey_,
  fhParseKey_: fhParseKey_,
  fhLabel_: fhLabel_,
  fhMonthStr_: fhMonthStr_,
  fhStr_: fhStr_,
  fhNum_: fhNum_,
  fhRound_: fhRound_,
  fhEsc_: fhEsc_,
  fhAttr_: fhAttr_,
  fhXml_: fhXml_,
  fhDecode_: fhDecode_,
  fhCleanCode_: fhCleanCode_,
  fhFileCode_: fhFileCode_,
  fhFileCodeOf_: fhFileCodeOf_
};
// tests swap these in and out (F.UrlFetchApp = fake; F.UrlFetchApp = undefined puts the real one back)
Object.defineProperty(module.exports, 'UrlFetchApp', { enumerable: true, get: function () { return UrlFetchApp; }, set: function (v) { UrlFetchApp = v || RT.UrlFetchApp; } });
Object.defineProperty(module.exports, 'FH_PAGES', { enumerable: true, get: function () { return FH_PAGES; }, set: function (v) { FH_PAGES = v || {}; } });
