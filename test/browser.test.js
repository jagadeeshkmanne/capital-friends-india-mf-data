// The browser step on a pretend site whose pages behave like the real ones that need it: dropdowns that bring up the
// list, a list shown a page at a time, and a download button with no link. Opens a real browser, so it is not part of
// "npm test":  npm run test:browser   (set MFDATA_BROWSER=bundled to use a browser Playwright installed, instead of Chrome)
const fs = require('fs'), path = require('path'), assert = require('assert');
const S = require('./support/scratch').start();
const H = require('../src/houses'), A = require('../src/amfi'), read = require('../src/read'), B = require('../src/browser');
let n = 0;
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
(async function () {
  const m = { y: 2026, m: 10 }, key = '2026-10', houses = H.load();
  const s = await B.start({ headless: true });
  if (s.error) { console.log('skipped: ' + s.error); S.stop(); return; }
  const run = async function (id) {
    const h = houses.find(x => x.id === id), dir = read.houseDir(key, id), man = { fundHouse: h.name, month: key, files: [] };
    const r = await B.fetchHouse(s, h, m, dir, man);
    return { r: r, files: (read.readManifest(dir) || { files: [] }).files, dir: dir, h: h };
  };
  try {
    let x = await run('dropdowns');
    eq([x.r.status, x.files.map(f => f.file), x.files[0].via], ['OK', ['Sample_Flexi_Cap_Fund_1st_31st_October_2026_20261109191534.xlsx'], 'browser'], 'dropdowns: the year and month are chosen and the file that appears is saved');
    x = await run('paged');
    eq([x.r.status, x.files.map(f => f.file).sort()], ['OK', ['Monthly Portfolio - Sample One Fund - Oct 31, 2026.xlsx', 'Monthly Portfolio- Sample Two Fund - Oct 31, 2026.xlsx']], 'a list a page at a time: every page is looked at, September is left out (runs of spaces in a name are closed up)');
    x = await run('button');
    if (x.r.status !== 'OK') console.log('  ' + x.r.detail);
    eq([x.r.status, x.files.map(f => [f.file, f.url || '', f.page, f.title])], ['OK', [['Sample Monthly Portfolio Oct 2026.xlsx', '', S.site + '/button.html', 'Monthly Portfolio - October 2026']]], 'a download button: the right row is clicked and the file kept under the site\'s name for it');
    const ctx = { mf: A.matchModel(A.readFunds()), caps: A.readMarketCap().caps }, got = read.readHouse(x.h, key, ctx);
    eq([got.schemes.length, got.schemes[0].name, got.schemes[0].source], [1, 'Parag Parikh Flexi Cap Fund', S.site + '/button.html'], 'and what the browser saved is read like any other file');
    x = await run('button');
    eq([x.r.status, x.r.got], ['OK', 1], 'the button again: the file is simply saved again');
    // a site that refuses plain requests: the rule is the same, the browser does the asking (and the downloading)
    const fetcher = require('../src/fetch'), guarded = houses.find(h => h.id === 'guarded');
    const plain = fetcher.fetchHouse(guarded, m, {});
    eq([plain.status, plain.files, plain.log.some(l => /could not be read/.test(l))], ['NOT_PUBLISHED', 0, true], 'a site that refuses plain requests: nothing is fetched, and the run knows the page was refused');
    x = await run('guarded');
    eq([x.r.status, x.files.map(f => f.file)], ['OK', ['Guarded_Flexi_Cap_Fund_October_2026.xlsx']], 'the same rule through the browser: the page is read and the file downloaded');
    x = await run('posted');
    eq([x.r.status, x.files.map(f => f.file)], ['OK', ['Posted_Liquid_Fund_October_2026.xlsx']], 'a rule whose list is asked for with a POST: asked from the fund house\'s own page');
    const sep = await B.fetchHouse(s, houses.find(h => h.id === 'dropdowns'), { y: 2026, m: 9 }, read.houseDir('2026-09', 'dropdowns'), { files: [] });
    eq([sep.status, fs.existsSync(path.join(read.houseDir('2026-09', 'dropdowns'), '_browser-nothing.png'))], ['NOT_PUBLISHED', true], 'a month the site does not show: not published, with a picture of the page');
    eq(B.linksIn({ name: 'X', format: 'auto', page: 'https://x.example/p' }, m, [{ url: 'https://x.example/p', html: '<a href="/f/Monthly_Portfolio_October_2026.xlsx">Monthly Portfolio - October 2026</a><a href="/f/Fortnightly_Portfolio_15_October_2026.xlsx">x</a>' }], true).map(l => l.url), ['https://x.example/f/Monthly_Portfolio_October_2026.xlsx'], 'the links in what a page shows are chosen by the fund house\'s rule');
  } finally { await s.close(); S.stop(); }
  console.log('all ' + n + ' checks passed');
})().catch(function (e) { console.error(e); process.exitCode = 1; });
