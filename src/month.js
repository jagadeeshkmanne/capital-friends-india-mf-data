#!/usr/bin/env node
/**
 * The monthly run:  npm run month
 *
 *   1. fetch    each fund house's files for last month into raw/<month>/<fund house>/        (src/fetch.js, src/browser.js)
 *   2. read     those files into docs/v1/<month>/schemes.json and holdings.csv.gz           (src/read.js, src/core.js)
 *   3. publish  docs/v1/latest/... and docs/v1/index.json from the saved months             (src/publish.js)
 *
 * Then commit and push: GitHub Pages serves docs/ as the API. Run it as often as you like - what is already there is
 * not fetched again, a fund house that has not published yet is picked up by the next run, and one whose saved month has
 * clearly fewer funds than the month before (its files were still coming in when it was read) is downloaded again.
 *
 *   npm run month -- 2026-10            a month of your choice
 *   npm run month -- --house=hdfc,axis  only these fund houses (ids from fund-houses.json)
 *   npm run month -- --only=fetch       one stage: fetch, read, publish, build (read + publish), relink or recap
 *                                       (relink matches the saved months to AMFI's funds again and recap corrects
 *                                        their market cap buckets; both download nothing, and every run does both
 *                                        before publishing anyway)
 *   npm run month -- --refetch          download again what is already there
 *   npm run month -- --no-browser       skip the sites that need Chrome
 *   npm run month -- --force            take a new read even when it covers fewer funds than what is saved
 *   npm run month -- --verbose          say more
 */
const fs = require('fs'), path = require('path');
const F = require('./core'), RT = require('./runtime'), H = require('./houses'), A = require('./amfi'), AR = require('./archive');
const read = require('./read'), fetcher = require('./fetch'), P = require('./publish');

const lines = [];
function say(s) { s = String(s === undefined ? '' : s); lines.push(s); console.log(s); }
function pad(s, n) { s = String(s); return s.length >= n ? s.slice(0, n - 1) + ' ' : s + ' '.repeat(n - s.length); }

function parseArgs(argv) {
  const o = { browser: true };
  argv.forEach(function (a) {
    let m;
    if (/^\d{4}-\d{2}$/.test(a)) o.month = a;
    else if ((m = a.match(/^--only=(fetch|read|publish|build|relink|recap)$/))) o.only = m[1];
    else if ((m = a.match(/^--house=(.+)$/))) o.house = m[1].split(',').map(function (x) { return x.trim(); }).filter(Boolean);
    else if (a === '--refetch') o.refetch = true;
    else if (a === '--no-browser') o.browser = false;
    else if (a === '--headless') o.headless = true;
    else if (a === '--force') o.force = true;
    else if (a === '--verbose') o.verbose = true;
    else if (a === '--help' || a === '-h') o.help = true;
    else throw new Error('Not understood: ' + a + '  (npm run month -- --help)');
  });
  return o;
}

let session = null;
async function browserFor(opt) {
  if (session) return session;
  say('  opening Chrome for the sites that need a browser...');
  session = await require('./browser').start({ headless: opt.headless });
  if (session.error) say('  ' + session.error + ' - those fund houses are left for now');
  return session;
}

/** Stage 1 for one month and a list of fund houses. Returns { id: { status, detail, files } }. */
async function fetchMonth(m, houses, opt, funds) {
  const key = F.fhKey_(m), out = {}, later = [], saved = AR.housesIn(key);
  // A saved month with clearly fewer of AMFI's live funds than the month before was read while the fund house's files
  // were still coming in: it is downloaded again on every run until it is complete. A read that is no better changes
  // nothing, because archive.putHouse keeps what is saved.
  const liveCode = {};
  if (funds) { const isLive = A.liveCheck(funds); funds.forEach(function (f) { if (isLive(f)) liveCode[f.code] = 1; }); }
  const thin = funds ? AR.thinHouses(key, F.fhKey_(F.fhPrevMonth_(m)), function (c) { return !!liveCode[c]; }) : {};
  // After the 10th every fund house has published the month: one that plain requests still did not find is tried in
  // Chrome too (its page may now be filled in by a script, or turn plain requests away without saying so)
  const due = Date.now() >= Date.UTC(m.y, m.m, 11);
  say('');
  say('Fetching ' + F.fhLabel_(m) + ' (' + houses.length + ' fund houses)');
  houses.forEach(function (h) {
    const again = !!thin[h.id] && !opt.refetch;
    // A fund house whose month is already saved in docs/ and has no folder here (a fresh copy of the repo, or a run on
    // GitHub) is not downloaded all over again. --refetch does it anyway, and so does a month saved incomplete.
    if (saved[h.id] && !opt.refetch && !again && !fs.existsSync(read.houseDir(key, h.id))) {
      out[h.id] = { status: 'SAVED', detail: '', files: 0, log: [] };
      if (opt.verbose) say('  ' + pad(h.name, 36) + 'already saved (' + saved[h.id] + ' schemes)');
      return;
    }
    if (again) say('  ' + pad(h.name, 36) + 'has ' + thin[h.id].got + ' of the ' + thin[h.id].had + ' funds it had the month before: downloading it again');
    const r = fetcher.fetchHouse(h, m, again ? Object.assign({}, opt, { refetch: true }) : opt);
    out[h.id] = r;
    const open = r.status !== 'OK' && r.status !== 'SKIPPED';
    // Chrome is tried for a fund house that has a recipe, and for any other whose site refused the plain requests
    const refused = r.status === 'ERROR' || r.status === 'PARTIAL' || r.log.some(function (l) { return /could not be read|-> HTTP/.test(l); });
    const chrome = open && opt.browser && (h.browser || refused || due);
    if (chrome) later.push(h);
    if (r.status === 'SKIPPED') { if (opt.verbose) say('  ' + pad(h.name, 36) + 'already here (' + r.files + ' file(s))'); return; }
    say('  ' + pad(h.name, 36) + (r.status === 'OK' ? r.files + ' file(s)' : r.status === 'NOT_PUBLISHED' ? (r.log.some(function (l) { return /could not be read/.test(l); }) ? 'its page could not be read' : 'not on its site yet') : r.status === 'PARTIAL' ? 'part: ' + r.detail : 'could not be fetched: ' + r.detail) +
      (chrome ? '  -> will try in Chrome' : ''));
    if (opt.verbose || r.status === 'ERROR' || r.status === 'PARTIAL') r.log.slice(0, opt.verbose ? 40 : 4).forEach(function (l) { say('      ' + l.slice(0, 300)); });
  });
  for (let i = 0; i < later.length; i++) {
    const h = later[i], s = await browserFor(opt);
    if (s.error) break;
    const r = out[h.id], b = await require('./browser').fetchHouse(s, h, m, r.dir, r.man);
    out[h.id] = { status: b.status, detail: b.detail, files: r.man.files.length, dir: r.dir, man: r.man, log: [] };
    say('  ' + pad(h.name, 36) + (b.status === 'OK' ? r.man.files.length + ' file(s) in Chrome' : b.status === 'NOT_PUBLISHED' ? 'not on its site yet (Chrome): ' + b.detail : 'Chrome: ' + b.detail));
  }
  return out;
}

/** Stage 2 for one month: every fund house folder in raw/<month>/ into docs/v1/<month>/. */
function readMonth(key, houses, ctx, opt) {
  const ids = read.housesWithFiles(key), byId = {}, names = {};
  H.load().forEach(function (h) { names[h.id] = h.name; });
  houses.forEach(function (h) { byId[h.id] = h; });
  const all = AR.readMonth(key), todo = ids.filter(function (id) { return byId[id]; });
  if (!todo.length) return { saved: 0 };
  say('');
  say('Reading ' + key + ' (' + todo.length + ' fund houses with files)');
  let saved = 0;
  todo.forEach(function (id) {
    const h = byId[id];
    let got;
    try { got = read.readHouse(h, key, ctx); } catch (e) { say('  ' + pad(h.name, 36) + 'could not be read: ' + e.message); return; }
    const put = AR.putHouse(all, id, got.schemes, opt.force);
    if (put.saved) saved++;
    const funds = {};
    got.schemes.forEach(function (sc) { sc.amfiCodes.forEach(function (c) { funds[c] = 1; }); });
    say('  ' + pad(h.name, 36) + pad(got.schemes.length + ' schemes', 13) + pad(Object.keys(funds).length + ' AMFI funds', 16) + (put.saved ? 'saved' : put.same ? 'no change' : 'NOT saved: ' + put.why) +
      (got.unmatched.length ? ', ' + got.unmatched.length + ' without AMFI codes' : '') + (got.notSaved.length ? ', ' + got.notSaved.length + ' not read' : ''));
    got.notSaved.slice(0, opt.verbose ? 20 : 3).forEach(function (l) { say('      not read: ' + l.slice(0, 220)); });
    got.unmatched.slice(0, opt.verbose ? 20 : 3).forEach(function (l) { say('      no AMFI fund for: ' + l.slice(0, 120)); });
    got.shared.slice(0, 3).forEach(function (l) { say('      two schemes with the same AMFI funds: ' + l.slice(0, 200)); });
    if (opt.verbose || !got.schemes.length) got.log.slice(0, opt.verbose ? 40 : 4).forEach(function (l) { say('      ' + l.slice(0, 300)); });
  });
  if (saved) AR.writeMonth(key, all, names);
  return { saved: saved };
}

async function main() {
  const opt = parseArgs(process.argv.slice(2));
  if (opt.help) { console.log(fs.readFileSync(__filename, 'utf8').split('*/')[0].replace(/^#!.*\n/, '').replace(/^\/\*\*\n?/, '').replace(/^ \* ?/gm, '')); return; }
  const all = H.load();
  let houses = all;
  if (opt.house) {
    opt.house.forEach(function (id) { if (!all.some(function (h) { return h.id === id; })) throw new Error('No fund house "' + id + '" in fund-houses.json'); });
    houses = all.filter(function (h) { return opt.house.indexOf(h.id) >= 0; });
  }
  const target = opt.month ? F.fhParseKey_(opt.month) : F.fhPrevMonth_(F.fhMonthOf_(new Date())), key = F.fhKey_(target);
  const prev = F.fhPrevMonth_(target), prevKey = F.fhKey_(prev);
  const doFetch = !opt.only || opt.only === 'fetch', doRead = !opt.only || opt.only === 'read' || opt.only === 'build';
  const doRelink = opt.only === 'relink', doRecap = opt.only === 'recap';
  const doPublish = !opt.only || opt.only === 'publish' || opt.only === 'build' || doRelink || doRecap;
  if (opt.verbose) RT.trace = [];
  say('Capital Friends - India mutual fund data: ' + F.fhLabel_(target) + (opt.only ? ' (' + opt.only + ' only)' : ''));
  const months = [key];
  let funds = null;

  if (doFetch) {
    say('');
    funds = A.refreshFunds(say);
    A.refreshMarketCap(say);
    const enabled = houses.filter(function (h) { return h.enabled; });
    const got = await fetchMonth(target, enabled, opt, funds);
    if (!opt.month) {
      // A fund house with nothing for last month yet, and nothing saved for the month before either: that month is tried too.
      const have = {};
      AR.readMonth(prevKey).forEach(function (sc) { have[sc.fundHouse] = 1; });
      const behind = enabled.filter(function (h) { return !have[h.id] && !(got[h.id] && (got[h.id].files || got[h.id].status === 'SAVED')); });
      if (behind.length) { await fetchMonth(prev, behind, opt, funds); months.push(prevKey); }
    }
    if (session && session.close) await session.close();
    if (RT.trace) { say(''); say('Requests made:'); RT.trace.forEach(function (t) { say('  ' + t.code + ' ' + pad(t.bytes + ' bytes', 15) + pad(t.ms + ' ms', 10) + t.url.slice(0, 200)); }); }
  }

  if (doRead) {
    funds = funds || A.readFunds();
    const ctx = { mf: A.matchModel(funds), caps: A.readMarketCap().caps };
    if (!doFetch && !opt.month && read.housesWithFiles(prevKey).length) months.push(prevKey);
    months.forEach(function (k) { readMonth(k, houses, ctx, opt); });
  }

  // Before publishing, every saved month is matched to AMFI's funds again. It downloads nothing and takes a second, and it
  // means a renamed scheme, a new plan of an old scheme, or a fix to the matching reaches the older months too.
  if (doPublish) {
    // The market cap buckets of the saved months are checked against their own equity first, and corrected from the
    // holdings saved beside them when they do not match (src/recap.js). Nothing is downloaded, and a month that is
    // already right is not touched.
    const names = {};
    all.forEach(function (h) { names[h.id] = h.name; });
    const cq = [], c = require('./recap').recap(names, opt.verbose || doRecap ? say : function (s) { cq.push(s); });
    if (c.fixed || c.skipped) {
      if (!opt.verbose && !doRecap) { say(''); say('Market cap corrected: ' + c.fixed + ' scheme(s)' + (c.skipped ? ', ' + c.skipped + ' left alone' : '')); cq.forEach(function (s) { say(s); }); }
    } else if (doRecap) say('  every scheme\'s market cap already adds up to its own equity.');

    funds = funds || A.readFunds();
    const quiet = [], r = require('./relink').relink(all, funds, opt.verbose || doRelink ? say : function (s) { quiet.push(s); });
    if (r.changed) {
      if (!opt.verbose && !doRelink) { say(''); say('Matched to AMFI\'s funds again: ' + r.changed + ' scheme(s) changed, ' + r.gained + ' fund codes gained, ' + r.lost + ' dropped'); quiet.forEach(function (s) { say(s); }); }
    } else if (doRelink) say('  every scheme already has the funds it should.');
  }

  let result = null;
  if (doPublish) { say(''); result = P.publish({ say: say, funds: funds || undefined }); }

  // what is in for the month, and what still needs a hand
  const inMonth = {};
  AR.readMonth(key).forEach(function (sc) { inMonth[sc.fundHouse] = (inMonth[sc.fundHouse] || 0) + 1; });
  const newer = {};   // a fund house that already has a later month saved is not waited for
  AR.months().filter(function (k) { return k > key; }).forEach(function (k) { AR.readMonth(k).forEach(function (sc) { newer[sc.fundHouse] = 1; }); });
  const want = all.filter(function (h) { return h.enabled; }), missing = want.filter(function (h) { return !inMonth[h.id] && !newer[h.id]; });
  say('');
  say(F.fhLabel_(target) + ': ' + want.filter(function (h) { return inMonth[h.id]; }).length + ' of ' + want.length + ' fund houses are in' + (result ? ' - ' + result.coverage.total.percent + '% of AMFI\'s live funds have holdings (newest month of each fund house)' : ''));
  if (missing.length) {
    say('Not in yet: ' + missing.map(function (h) { return h.name.replace(/ Mutual Fund$/i, ''); }).join(', '));
    say('  Most of these have simply not published ' + F.fhLabel_(target) + ' yet (the deadline is the 10th): run this again in a day or two.');
    say('  For one whose site will not let the run in, download its file(s) yourself into raw/' + key + '/<id>/ and run again, e.g.');
    missing.slice(0, 3).forEach(function (h) { say('    raw/' + key + '/' + h.id + '/   from ' + (h.site || h.page.split(' ')[0])); });
  }
  if (doPublish) { say(''); say('To put it online:  git add -A && git commit -m "Add ' + F.fhLabel_(target) + ' holdings" && git push'); }
  try { fs.mkdirSync(read.RAW, { recursive: true }); fs.writeFileSync(path.join(read.RAW, 'last-run.log'), new Date().toISOString() + '\n' + lines.join('\n') + '\n'); } catch (e) { /* the log is a convenience */ }
}

// only when run as a command ("npm run month"): requiring this file must not start a run
if (require.main === module) main().catch(function (e) {
  console.error('\nThe run stopped: ' + (e && e.stack || e));
  try { fs.mkdirSync(read.RAW, { recursive: true }); fs.writeFileSync(path.join(read.RAW, 'last-run.log'), new Date().toISOString() + '\n' + lines.join('\n') + '\nThe run stopped: ' + (e && e.stack || e) + '\n'); } catch (e2) { /* nothing more to do */ }
  if (session && session.close) session.close();
  process.exitCode = 1;
});
