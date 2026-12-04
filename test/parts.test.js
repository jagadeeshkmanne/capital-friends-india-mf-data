// Checks for the parts around the reader: web requests, zip and .xls files, AMFI's lists, names and ids, and the rules file.
const fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');
const S = require('./support/scratch').start();
const F = require('../src/core'), RT = require('../src/runtime'), H = require('../src/houses'), A = require('../src/amfi'), AR = require('../src/archive');
const fetcher = require('../src/fetch'), P = require('../src/publish'), B = require('../src/browser');
let n = 0;
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const ok = (v, m) => { assert.ok(v, m); n++; };
const throws = (fn, re, m) => { assert.throws(fn, re, m); n++; };

// 1. web requests
let res = RT.UrlFetchApp.fetch(S.site + '/list.html');
eq([res.getResponseCode(), /Monthly portfolios/.test(res.getContentText())], [200, true], 'a page');
eq(RT.UrlFetchApp.fetch(S.site + '/nothing-here').getResponseCode(), 404, 'a missing page is an answer, not a failure');
eq(/Monthly portfolios/.test(RT.UrlFetchApp.fetch(S.site + '/redirect').getContentText()), true, 'a redirect is followed');
res = RT.UrlFetchApp.fetch(S.site + '/echo', { method: 'post', payload: '{"id":"10","note":"a b & c=d"}', contentType: 'application/json; charset=utf-8', headers: { 'User-Agent': F.FH_UA } });
eq(JSON.parse(res.getContentText()), { method: 'POST', type: 'application/json; charset=utf-8', agent: F.FH_UA, body: '{"id":"10","note":"a b & c=d"}' }, 'a POST arrives as it was sent');
eq(JSON.parse(F.fhGetPage_('POST:' + S.site + '/echo?{"a":1,"b":"x%20y"}').text), { method: 'POST', type: 'application/json; charset=utf-8', agent: F.FH_UA, body: '{"a":1,"b":"x y"}' }, 'the reader\'s own "POST:<address>?{json}" form');
eq(JSON.parse(F.fhGetPage_('POST:' + S.site + '/echo?id=639&month=10').text).body, 'id=639&month=10', 'and "POST:<address>?<form fields>"');
eq(JSON.parse(RT.UrlFetchApp.fetch(S.site + '/echo?x=[1]&y={2}').getContentText()).method, 'GET', 'brackets and braces in an address are sent as they are');
const file = F.fhDownload_(S.site + '/files/a b, c.xlsx');   // some fund houses have spaces and commas in their file names
eq([file.ok, file.http, file.kind, file.blob.getName()], [true, 200, 'zip', 'a b, c.xlsx'], 'a workbook, with its name');
throws(() => RT.UrlFetchApp.fetch('file:///etc/hosts'), /Not a web address/, 'only web addresses are fetched');
throws(() => RT.UrlFetchApp.fetch('http://127.0.0.1:9/'), /./, 'a request that cannot be made throws');
const dl = F.fhDownload_(S.site + '/files/missing.xls');
eq([dl.ok, dl.missing], [false, true], 'a missing file: .xls and .xlsx are both tried, then it is missing');

// 2. zip files
const book = fs.readFileSync(path.join(__dirname, 'sample.xlsx')), parts = RT.unzip(book);
ok(parts.some(p => p.getName() === 'xl/workbook.xml') && parts.every(p => p.getBytes().length > 0), 'an .xlsx is a zip of its parts');
throws(() => RT.unzip(Buffer.from('this is not a zip file at all, just some text')), /Not a zip/, 'not a zip');

// 3. old-format .xls workbooks (needs "npm install")
let XLSX = null;
try { XLSX = require('xlsx'); } catch (e) { console.log('  (the .xls checks are skipped: run "npm install" first)'); }
if (XLSX) {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([['Sample Old Format Fund'], [], ['Name of the Instrument', 'ISIN', 'Industry', 'Quantity', 'Market value', '% to Net Assets'],
    ['HDFC Bank Limited', 'INE040A01034', 'Banks', 100, 1500.5, 0.6], ['TREPS', '', '', '', 1000, 0.4], ['Grand Total', '', '', '', 2500.5, 1]]);
  ws.B8 = { t: 'n', v: 46326, z: 'dd-mmm-yyyy' };   // a date cell, in the second column of row 8
  ws['!ref'] = 'A1:F8';
  XLSX.utils.book_append_sheet(wb, ws, 'SOFF');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['notes']]), 'Notes');
  const xls = XLSX.write(wb, { bookType: 'biff8', type: 'buffer' });
  eq(F.fhSniff_(xls), 'xls', 'an .xls is known by its first bytes');
  const sheets = RT.readXls(xls);
  eq(sheets.map(s => s.name), ['SOFF', 'Notes'], '.xls: the sheets in order');
  eq([sheets[0].rows[0][0], sheets[0].rows[3].slice(0, 2), sheets[0].rows[3][5], sheets[0].rows[1].join(''), sheets[0].rows[7][1]], ['Sample Old Format Fund', ['HDFC Bank Limited', 'INE040A01034'], 0.6, '', 46326], '.xls: cells from A1, blanks as "", a date as its day number');
  const R = { log: [], problems: [], resume: false };
  const got = F.fhFileBlob_(new RT.Blob(xls, 'x.xls'), 'xls', 'Sample_Old_Format_Fund_October_2026.xls', { name: 'Old Mutual Fund', codes: [] }, '2026-10', R, { code: '', name: '' }, 200);
  eq([got.ok, got.schemes.length, got.schemes[0].fileName, got.schemes[0].rows.length], [true, 1, 'Sample Old Format Fund', 2], '.xls: read into a scheme like any other workbook');
}

// 4. AMFI's NAV file
const nav = ['Scheme Code;ISIN Div Payout/ ISIN Growth;ISIN Div Reinvestment;Scheme Name;Net Asset Value;Date', '',
  'Open Ended Schemes(Equity Scheme - Large Cap Fund)', '', 'Axis Mutual Fund', '',
  '112277;INF846K01164;-;Axis Large Cap Fund - Regular Plan - Growth;61.23;03-Dec-2026',
  '120465;INF846K01DP8;INF846K01DQ6;Axis Large Cap Fund - Direct Plan - IDCW;28.1;03-Dec-2026', '',
  'IL&FS Mutual Fund (IDF)', '', '131111;-;-;IL&FS  Infrastructure Debt Fund - Series 1;N.A.;01-Mar-2019', '',
  'Close Ended Schemes ( Income )', '', 'Axis Mutual Fund', '', '149999;INF846K01ZZ9;;Axis Fixed Term Plan - Series 99; with a semicolon;10.5;02-Dec-2026',
  'Open Ended Schemes(Growth)', '', 'qsif SIF', '', '900000001;INF966L30019;-;qsif Equity Long Short Fund - Growth;11.28;03-Dec-2026'].join('\r\n');
const list = A.parseNavAll(nav);
eq(list.map(f => [f.code, f.house, f.category]), [[112277, 'Axis Mutual Fund', 'Equity Scheme - Large Cap Fund'], [120465, 'Axis Mutual Fund', 'Equity Scheme - Large Cap Fund'],
  [131111, 'IL&FS Mutual Fund (IDF)', 'Equity Scheme - Large Cap Fund'], [149999, 'Axis Mutual Fund', 'Income'], [900000001, 'qsif SIF', 'Growth']], 'NAV file: a heading with "Schemes(" is a category, any other is a fund house');
eq([list[0].isin, list[0].isinReinvest, list[0].navDate, list[1].isinReinvest, list[2].name, list[2].navDate, list[3].name], ['INF846K01164', '', '2026-12-03', 'INF846K01DQ6', 'IL&FS Infrastructure Debt Fund - Series 1', '2019-03-01', 'Axis Fixed Term Plan - Series 99; with a semicolon'], 'NAV file: ISINs, dates and names');
eq(list.filter(A.isMutualFund).length, 4, 'a special investment fund (SIF) is not a mutual fund');
const live = A.liveCheck(list);
eq(list.map(live), [true, true, false, true, true], 'live: a NAV in the 45 days before the newest one');
eq(['Axis Large Cap Fund - Direct Plan - Growth', 'X Fund - Regular Growth', 'X Regular Savings Fund - Direct', 'Nippon India ETF Gold BeES'].map(A.planOf), ['direct', 'regular', 'direct', ''], 'direct or regular, from the name');
// AMFI puts the scheme, the plan and the option in one field, separated by ";": only the scheme names the fund house's file
eq(['JM Arbitrage Fund;Direct Plan;Annual IDCW Option', 'UTI - Credit Risk Fund (Segregated - 06032020);;', 'Quantum Gold ETF', ''].map(A.schemeName),
  ['JM Arbitrage Fund', 'UTI - Credit Risk Fund (Segregated - 06032020)', 'Quantum Gold ETF', ''], 'the scheme is what comes before the first ";"');
eq([F.fhNorm_('HDFC Short Term Fund'), F.fhNorm_(A.schemeName('HDFC Short Term Fund;Direct Plan;Normal IDCW')), F.fhNorm_(A.schemeName('HDFC Short Duration Fund'))].filter((v, i, a) => a.indexOf(v) === i).length,
  1, 'a plan or option of a scheme is that same scheme');
// a bracket that counts side pockets belongs to the main scheme; one that names a side pocket does not
eq(F.fhNorm_('Baroda BNP Paribas Short Term Fund (the scheme has 2 segregated portfolios)'), F.fhNorm_('Baroda BNP Paribas Short Term Fund'), 'a count of side pockets is not part of the name');
eq(F.fhNorm_('Franklin India Credit Risk Fund (No. of segregated portfolios-3)'), F.fhNorm_('Franklin India Credit Risk Fund'), 'nor is "No. of segregated portfolios"');
assert.notStrictEqual(F.fhNorm_('UTI - Credit Risk Fund (Segregated - 06032020)'), F.fhNorm_('UTI - Credit Risk Fund')); n++;
assert.notStrictEqual(F.fhNorm_('UTI - Credit Risk Fund (Segregated - 06032020)'), F.fhNorm_('UTI - Credit Risk Fund (Segregated - 07072020)')); n++;
eq(F.fhNorm_('ICICI Prudential Money Market Fund - Cash Option'), F.fhNorm_('ICICI Prudential Money Market Fund'), 'a scheme\'s cash option is that scheme');
eq(F.fhNorm_('Franklin India Liquid Fund- Institution'), F.fhNorm_('Franklin India Liquid Fund'), 'and so is its institutional plan');

// matching the saved months again, without downloading: a scheme is found by its pinned name, its own name, or its code
const R = require('../src/relink');
const mfR = A.matchModel([{ code: 1, name: 'Sample Flexi Cap Fund;Direct Plan;Growth', house: 'Sample Mutual Fund' }, { code: 2, name: 'Sample Flexi Cap Fund;Regular Plan;IDCW', house: 'Sample Mutual Fund' },
  { code: 3, name: 'Sample Value Fund;Direct Plan;Growth', house: 'Sample Mutual Fund' }]);
F.FH_PINS['Sample Mutual Fund'] = { SVF: 'Sample Value Fund' };
const kept = { id: 'sample/a', key: 'SFCF', name: 'Sample Flexi Cap Fund', amfiCodes: [] }, pinned = { id: 'sample/b', key: 'SVF', name: 'Smpl Val Fd', amfiCodes: [] };
const twin = { id: 'sample/c', key: 'SFCF2', name: 'Sample Flexi Cap Fund', amfiCodes: [] }, gone = { id: 'sample/d', key: 'X', name: 'Sample Closed Fund', amfiCodes: [9] };
const ch = R.relinkHouse({ id: 'sample', name: 'Sample Mutual Fund' }, [kept, pinned, twin, gone], mfR);
eq([kept.amfiCodes, pinned.amfiCodes, twin.amfiCodes, gone.amfiCodes], [[1, 2], [3], [], [9]], 'relink: by name, by pinned name; a second scheme does not take the first\'s funds; a scheme that matches nothing keeps what it had');
eq(ch.map(c => c.scheme.id + ' by ' + c.by), ['sample/a by Sample Flexi Cap Fund', 'sample/b by Sample Value Fund'], 'relink: what changed and which name found it');
delete F.FH_PINS['Sample Mutual Fund'];

const named = A.sameHouses([{ house: 'SAMPLE MUTUAL FUND' }, { house: 'By Hand Mutual Fund' }, { house: 'By Hand Asset Management Company Ltd' }, { house: 'Dropdowns' }, { house: 'Brand New Mutual Fund' }]).map(f => f.house);
eq(named, ['Sample Mutual Fund', 'By Hand Mutual Fund', 'By Hand Mutual Fund', 'Dropdowns Mutual Fund', 'Brand New Mutual Fund'], 'a fund house is known by its name however AMFI writes it; a new one keeps AMFI\'s name');
eq(A.parseCsv('a,b\n"x, y","say ""hi"""\n1,\n'), [['a', 'b'], ['x, y', 'say "hi"'], ['1', '']], 'csv: quotes and commas');
eq(A.parseCsv(A.csvLine(['a,b', 'c"d', '', 5]) + '\n'), [['a,b', 'c"d', '', '5']], 'csv: what is written is read back');

// 5. names, ids and marks
eq(['HDFC Flexi Cap Fund', 'Axis ELSS- Tax Saver Fund', 'L&T Fund (Sr. 1)', 'Nippon India ETF Nifty 50 BeES', '  ', "Kotak Children's Fund"].map(AR.slug), ['hdfc-flexi-cap-fund', 'axis-elss-tax-saver-fund', 'l-and-t-fund-sr-1', 'nippon-india-etf-nifty-50-bees', 'scheme', 'kotak-childrens-fund'], 'a name as part of an address');
const ids = AR.giveIds('x', [{ key: 'B', name: 'Same Fund' }, { key: 'A', name: 'Same Fund' }, { key: 'C', name: 'Other Fund' }]).map(s => s.key + '=' + s.id).sort();
eq(ids, ['A=x/same-fund', 'B=x/same-fund-b', 'C=x/other-fund'], 'two schemes with one name are told apart, the same way every time');
eq(AR.splitOf({ eqIn: 1, eqAb: 2, arb: 3, debt: 4, mm: 5, cash: 6, reit: 7, gold: 8, silver: 9, units: 10, other: 11, large: 12, mid: 13, small: 14, capNA: 15, india: 16, abroad: 17, stocks: 18, total: 19 }),
  { assets: { equityIndia: 1, equityAbroad: 2, arbitrage: 3, debt: 4, moneyMarket: 5, cash: 6, reit: 7, gold: 8, silver: 9, fundUnits: 10, other: 11 }, marketCap: { large: 12, mid: 13, small: 14, others: 15 }, geography: { india: 16, abroad: 17 }, stocks: 18, total: 19 }, 'the reader\'s split under its published names');
eq([P.commonName(['Axis Large Cap Fund - Regular Plan - Growth', 'Axis Large Cap Fund - Direct Plan - IDCW']), P.commonName(['SBI BLUE CHIP FUND-REGULAR PLAN GROWTH', 'SBI Blue Chip Fund - Direct Plan']), P.commonName(['Nippon India ETF Gold BeES']), P.commonName(['HDFC Dividend Yield Fund - Growth Plan', 'HDFC Dividend Yield Fund - IDCW Plan']), P.commonName(['X Fund - Direct Plan', 'X Fund - Dividend'])],
  ['Axis Large Cap Fund', 'SBI BLUE CHIP FUND', 'Nippon India ETF Gold BeES', 'HDFC Dividend Yield Fund', 'X Fund'], 'a scheme\'s name from its funds\' names');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mfdata-w-')), f = path.join(tmp, 'a', 'b.json');
eq([AR.writeIfChanged(f, 'x'), AR.writeIfChanged(f, 'x'), AR.writeIfChanged(f, 'y'), fs.readFileSync(f, 'utf8')], [true, false, true, 'y'], 'a file is written only when its content is new');

// 6. names for downloaded files; a scheme's code from a file's name
const man = { files: [] };
eq([fetcher.fileNameFor('https://downloads.njmutualfund.com/viewfile.php?file=NJ-MF-Monthly-Portfolio-NJFCP-October-2026-20261109050759.xlsx', 'zip', book, man),
  fetcher.fileNameFor('https://files.hdfcfund.com/s3fs-public/2026-11/Monthly%20HDFC%20Flexi%20Cap%20Fund%20-%2031%20October%202026.xlsx?VersionId=abc', 'zip', book, man),
  fetcher.fileNameFor('https://www.assetmanagement.hsbc.co.in/-/media/portfolios/document-31102026/hsbc-flexi-cap-fund-31-oct-2026', 'zip', book, man),
  fetcher.fileNameFor('https://x.example/old/portfolio-31-oct-2026', 'xls', Buffer.from([0xD0, 0xCF, 0x11, 0xE0]), man)],
  ['NJ-MF-Monthly-Portfolio-NJFCP-October-2026-20261109050759.xlsx', 'Monthly HDFC Flexi Cap Fund - 31 October 2026.xlsx', 'hsbc-flexi-cap-fund-31-oct-2026.xlsx', 'portfolio-31-oct-2026.xls'], 'a readable file name for a download (NJ: in the query; HSBC: no extension)');
man.files.push({ file: 'Monthly Portfolio.xlsx', url: 'https://x.example/a/Monthly%20Portfolio.xlsx' });
ok(/^Monthly Portfolio-[0-9a-f]{6}\.xlsx$/.test(fetcher.fileNameFor('https://x.example/b/Monthly%20Portfolio.xlsx', 'zip', book, man)), 'the same name from two folders: both are kept');
const oct = { y: 2026, m: 10 };
eq([F.fhFileCode_('https://downloads.njmutualfund.com/viewfile.php?file=NJ-MF-Monthly-Portfolio-NJFCP-October-2026-20261109050759.xlsx', oct), F.fhFileCode_('https://downloads.njmutualfund.com/viewfile.php?file=NJ-MF-Monthly-Portfolio-NBAF-October-2026-20261109050704.xlsx', oct),
  F.fhFileCode_('https://www.assetmanagement.hsbc.co.in/x/document-31102026/hsbc-flexi-cap-fund-31-oct-2026', oct)], ['NJ-MF-Monthly-Portfolio-NJFCP', 'NJ-MF-Monthly-Portfolio-NBAF', 'hsbc-flexi-cap-fund'], 'NJ: each file gives its own scheme code, though the name is in the link\'s query');

// 7. the rules file itself (the real fund-houses.json): what a wrong edit would break
const real = H.load(path.join(__dirname, '..', 'fund-houses.json'));
ok(real.length > 50 && real.every(h => /^[a-z0-9]+(-[a-z0-9]+)*$/.test(h.id)), 'every fund house has an id that can be part of an address');
eq(real.filter(h => h.enabled && !/^auto$/i.test(h.format) && /\{\*\}/.test(h.format) && !h.page).map(h => h.id), [], 'a format with {*} needs a page to find the links on');
eq(real.filter(h => h.enabled && /^auto$/i.test(h.format) && !h.page).map(h => h.id), [], '"auto" needs a page');
eq(real.filter(h => /\{CODE\}/.test(h.format) && !h.codes.length).map(h => h.id), [], 'a format with {CODE} needs codes');
eq(real.filter(h => h.browser && !B.RECIPES[h.browser]).map(h => h.id), [], 'every browser recipe named in the file exists');
eq(real.filter(h => h.enabled && !h.site).map(h => h.id), [], 'every fund house that is fetched says where a person would find its files');
ok(real.filter(h => h.enabled).every(h => { try { String(h.format).split(/\s+\|\s+/).forEach(x => { if (!/^auto$/i.test(x)) F.fhFormatRegex_(x, oct); }); return true; } catch (e) { return false; } }), 'every format can be turned into a pattern');
const bad = path.join(tmp, 'bad.json');
fs.writeFileSync(bad, JSON.stringify({ fundHouses: [{ id: 'a', name: 'A' }, { id: 'a', name: 'B' }] }));
throws(() => H.load(bad), /used twice/, 'the same id twice is refused');
H.load();

S.stop();

// ── recap: correcting the market cap of a saved month (src/recap.js) ──
{
  const R = require('../src/recap');
  // a hybrid whose buckets were counted the old way: a mid-cap REIT inside them, its foreign stock outside
  const sc = {
    id: 'x/y', assets: { equityIndia: 50, equityAbroad: 10, reit: 5 },
    marketCap: { large: 30, mid: 20, small: 5, others: 0 },
    holdings: [
      { asset: 'Equity', cap: 'Large', weight: 30 }, { asset: 'Equity', cap: 'Mid', weight: 15 },
      { asset: 'Equity', cap: 'Small', weight: 5 }, { asset: 'REIT/InvIT', cap: 'Mid', weight: 5 },
      { asset: 'Foreign Equity', weight: 10 },
    ],
  };
  const r = R.recapScheme(sc);
  eq(r.to, { large: 30, mid: 15, small: 5, others: 10 }, 'recap: the REIT comes out of mid, the foreign stock goes into others');
  sc.marketCap = r.to;
  eq(R.recapScheme(sc), null, 'recap: a scheme whose buckets add up to its equity is left alone (safe to run again)');
  // a scheme that cannot be made to add up is not touched at all
  const odd = { id: 'x/z', assets: { equityIndia: 90, equityAbroad: 0 }, marketCap: { large: 10, mid: 0, small: 0, others: 0 }, holdings: [] };
  ok(R.recapScheme(odd).skip, 'recap: a scheme whose figures do not add up afterwards is reported, not changed');
}

console.log('all ' + n + ' checks passed');
