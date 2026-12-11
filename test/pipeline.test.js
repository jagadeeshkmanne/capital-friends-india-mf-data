// The whole run on a pretend fund house site: fetch its files, read them, save the month, publish - then do it all again
// and make sure nothing changes. Works on a scratch folder, never on the repo's own data.
const fs = require('fs'), path = require('path'), assert = require('assert');
const S = require('./support/scratch').start();
const F = require('../src/core'), H = require('../src/houses'), A = require('../src/amfi'), AR = require('../src/archive');
const fetcher = require('../src/fetch'), read = require('../src/read'), P = require('../src/publish');
let n = 0;
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const ok = (v, m) => { assert.ok(v, m); n++; };
const m = { y: 2026, m: 10 }, key = '2026-10';
const houses = H.load(), sample = houses.find(h => h.id === 'sample'), byhand = houses.find(h => h.id === 'byhand');
const names = {}; houses.forEach(h => { names[h.id] = h.name; });
const J = f => JSON.parse(fs.readFileSync(path.join(S.root, 'docs', 'v1', f), 'utf8'));

// 1. fetch: the file the rule names, and a scheme the list page adds; September and the fortnightly file stay out
let r = fetcher.fetchHouse(sample, m, {});
eq([r.status, r.files, r.got], ['OK', 2, 2], 'fetch: both October files');
const dir = read.houseDir(key, 'sample'), man = read.readManifest(dir);
eq(man.files.map(f => [f.file, f.code, f.name || '']), [['PPFCF_Sample_Monthly_Portfolio_Report_October_31_2026.xlsx', 'PPFCF', 'Parag Parikh Flexi Cap Fund'], ['PPNEW_Sample_Monthly_Portfolio_Report_October_31_2026.xlsx', 'PPNEW', 'Sample New Fund']], 'fetch: what files.json lists');
ok(man.files.every(f => fs.existsSync(path.join(dir, f.file)) && f.url.indexOf(S.site) === 0), 'fetch: the files are in the folder, with where they came from');
r = fetcher.fetchHouse(sample, m, {});
eq([r.status, r.got], ['SKIPPED', 0], 'fetch again: nothing is downloaded twice');
r = fetcher.fetchHouse(byhand, m, {});
eq(r.status, 'NOT_PUBLISHED', 'a fund house whose page has nothing: not published');
ok(!fs.existsSync(read.houseDir(key, 'byhand')), 'and no empty folder is left behind');

// 2. links.txt: links pasted by hand are fetched when the rule finds nothing; another month's link is left alone
fs.mkdirSync(read.houseDir(key, 'byhand'), { recursive: true });
fs.writeFileSync(path.join(read.houseDir(key, 'byhand'), 'links.txt'), S.site + '/x/By_Hand_Flexi_Cap_October_2026.xlsx\n' + S.site + '/x/By_Hand_Flexi_Cap_September_2026.xlsx\n');
r = fetcher.fetchHouse(byhand, m, {});
eq([r.status, r.files], ['OK', 1], 'links.txt: the October link is fetched, the September one is not');
fs.rmSync(read.houseDir(key, 'byhand'), { recursive: true });

// 3. a workbook put in the folder by hand is read like any other
fs.mkdirSync(read.houseDir(key, 'byhand'), { recursive: true });
fs.copyFileSync(path.join(__dirname, 'sample.xlsx'), path.join(read.houseDir(key, 'byhand'), 'By Hand Flexi Cap October 2026.xlsx'));
fs.writeFileSync(path.join(read.houseDir(key, 'byhand'), 'notes.pdf'), 'not a workbook');
eq(read.housesWithFiles(key).sort(), ['byhand', 'sample'], 'the folders with files');

// 4. read
const funds = A.readFunds(), ctx = { mf: A.matchModel(funds), caps: A.readMarketCap().caps };
eq(Object.keys(ctx.mf.houses).sort(), ['By Hand Mutual Fund', 'Sample Mutual Fund'], 'AMFI funds: the SIF is left out');
let got = read.readHouse(sample, key, ctx);
eq(got.schemes.map(s => [s.id, s.amfiCodes]), [['sample/parag-parikh-flexi-cap-fund', [111111, 111112]], ['sample/sample-new-fund', []]], 'read: two schemes, the new one without AMFI codes');
eq(got.unmatched, ['Sample New Fund'], 'read: the unmatched one is reported');
const sc = got.schemes[0];
eq([sc.assets.equityIndia, sc.assets.equityAbroad, sc.assets.arbitrage, sc.assets.debt, sc.assets.moneyMarket, sc.assets.cash, sc.assets.reit, sc.assets.gold], [19.77, 7, 3, 15, 15, 35.23, 2, 3], 'read: the split');
eq(sc.marketCap, { large: 8.12, mid: 6.55, small: 0.1, others: 12 }, 'read: large / mid / small from the market cap list, the rest under others (the 7% abroad included: AMFI\'s list is Indian companies)');
ok(Math.abs(sc.marketCap.large + sc.marketCap.mid + sc.marketCap.small + sc.marketCap.others - (sc.assets.equityIndia + sc.assets.equityAbroad)) < 0.011, 'read: the cap buckets add up to the scheme\'s equity, with no REIT among them');
eq([sc.geography, sc.stocks, sc.total], [{ india: 93, abroad: 7 }, 6, 100], 'read: India and abroad, stocks, total');
eq(sc.holdings[0], { name: 'TREPS', isin: '', industry: '', asset: 'Cash', weight: 30.23 }, 'read: biggest holding first');
eq(sc.holdings.find(h => h.isin === 'INE040A01034'), { name: 'HDFC Bank Limited', isin: 'INE040A01034', industry: 'Banks', asset: 'Equity', weight: 8.12, cap: 'Large' }, 'read: a stock');
ok(sc.holdings.some(h => h.hedged === 3) && sc.holdings.some(h => h.asset === 'Derivative' && h.weight === -3), 'read: the hedged stock and its future');
ok(sc.source.indexOf(S.site + '/files/2026/PPFCF_') === 0, 'read: the source is the file\'s own address');
const hand = read.readHouse(byhand, key, ctx);
eq(hand.schemes.map(s => [s.id, s.amfiCodes, s.source]), [['byhand/parag-parikh-flexi-cap-fund', [222221], S.site + '/nowhere.html']], 'read: the hand-added workbook; its source is the fund house\'s page');

// 5. save the month and publish
const all = AR.readMonth(key);
eq([AR.putHouse(all, 'sample', got.schemes).saved, AR.putHouse(all, 'byhand', hand.schemes).saved], [true, true], 'save: both fund houses');
ok(AR.writeMonth(key, all, names), 'save: the month is written');
eq(AR.readMonth(key).map(s => [s.id, s.holdings.length]), [['byhand/parag-parikh-flexi-cap-fund', 16], ['sample/parag-parikh-flexi-cap-fund', 16], ['sample/sample-new-fund', 16]], 'save: read back as saved');
eq(JSON.stringify(AR.readMonth(key).find(s => s.id === sc.id).holdings), JSON.stringify(sc.holdings), 'save: every holding comes back the same');
let pub = P.publish({});
eq(pub.index.counts, { fundHouses: 2, schemes: 3, funds: 3, stocks: 8, liveFundsCovered: 75 }, 'publish: the counts');
const index = J('index.json');
eq(index.fundHouses.map(h => [h.id, h.month, h.schemes, h.funds]), [['byhand', key, 1, 1], ['sample', key, 2, 2]], 'publish: the fund houses in the index');
const fund = J('latest/funds/111111.json');
eq([fund.name, fund.plan, fund.isin, fund.category, fund.scheme.id, fund.scheme.month, fund.assets.equityIndia, fund.marketCap.large], ['Parag Parikh Flexi Cap Fund - Direct Plan - Growth', 'direct', 'INF879O01027', 'Equity Scheme - Flexi Cap Fund', 'sample/parag-parikh-flexi-cap-fund', key, 19.77, 8.12], 'publish: a fund by its AMFI code');
const doc = J('latest/' + fund.scheme.id + '.json');
eq(doc.category, 'Equity Scheme - Flexi Cap Fund', 'publish: AMFI\'s category for the scheme, from its funds');
eq([doc.name, doc.fundHouse, doc.funds.map(f => f.amfiCode), doc.holdings.length, AR.hash(fs.readFileSync(path.join(S.root, 'docs', 'v1', fund.scheme.path)).toString())], ['Parag Parikh Flexi Cap Fund', { id: 'sample', name: 'Sample Mutual Fund' }, [111111, 111112], 16, fund.scheme.v], 'publish: the scheme file, and its mark is the mark of its content');
eq(J('latest/amfi-codes.json').codes, { 111111: 'sample/parag-parikh-flexi-cap-fund', 111112: 'sample/parag-parikh-flexi-cap-fund', 222221: 'byhand/parag-parikh-flexi-cap-fund' }, 'publish: AMFI code -> scheme');
const stock = J('latest/stocks/INE040A01034.json');
eq([stock.name, stock.cap, stock.schemes, stock.fundHouses, stock.heldBy.map(x => x.scheme + ' ' + x.weight)], ['HDFC Bank Ltd.', 'Large', 3, 2, ['byhand/parag-parikh-flexi-cap-fund 8.12', 'sample/parag-parikh-flexi-cap-fund 8.12', 'sample/sample-new-fund 8.12']], 'publish: who holds a stock');
ok(!fs.existsSync(path.join(S.root, 'docs', 'v1', 'latest', 'stocks', 'INE296A07RV7.json')), 'publish: a bond is not a stock');
eq(J('latest/fund-isins.json').isins.INF879O01027, 111111, 'publish: a fund\'s ISIN -> its AMFI code');
const cov = J('coverage.json').fundHouses.find(c => c.id === 'sample');
eq([cov.liveFunds, cov.withHoldings, cov.missing, cov.withoutAmfiCode], [3, 2, ['Sample Liquid Fund - Direct Plan - Growth'], ['Sample New Fund']], 'publish: coverage says what is missing (a fund with no NAV for years is not counted)');
eq(J('coverage.json').fundHouses.find(c => c.name === 'No Rule Mutual Fund'), undefined, 'coverage lists AMFI\'s fund houses only');
ok(fs.existsSync(path.join(S.root, 'docs', '.nojekyll')), 'publish: GitHub Pages is told to serve the files as they are');

// 6. the same again changes nothing
eq(AR.putHouse(AR.readMonth(key), 'sample', read.readHouse(sample, key, ctx).schemes).why, 'no change', 'again: the same read is no change');
const before = index.version;
pub = P.publish({});
eq([pub.changed, pub.removed, pub.index.version, pub.index.updated], [0, 0, before, index.updated], 'again: no file is rewritten and the marks stay');

// 7. a read that lost a file is not allowed to replace what is saved
fs.renameSync(path.join(dir, 'PPNEW_Sample_Monthly_Portfolio_Report_October_31_2026.xlsx'), path.join(S.root, 'kept.xlsx'));
const less = read.readHouse(sample, key, ctx), kept = AR.readMonth(key), put = AR.putHouse(kept, 'sample', less.schemes);
eq([less.schemes.length, put.saved, /kept what was saved/.test(put.why), kept.filter(s => s.fundHouse === 'sample').length], [1, false, true, 2], 'a smaller read is refused');
eq(AR.putHouse(kept, 'sample', less.schemes, true).saved, true, 'unless it is forced');
fs.renameSync(path.join(S.root, 'kept.xlsx'), path.join(dir, 'PPNEW_Sample_Monthly_Portfolio_Report_October_31_2026.xlsx'));

// 8. a scheme that goes away takes its files with it; a change moves only the marks it touches
const two = AR.readMonth(key).filter(s => s.id !== 'sample/sample-new-fund');
two.find(s => s.id === 'byhand/parag-parikh-flexi-cap-fund').holdings[0].weight = 30.24;
AR.writeMonth(key, two, names);
pub = P.publish({});
const after = J('index.json');
ok(!fs.existsSync(path.join(S.root, 'docs', 'v1', 'latest', 'sample', 'sample-new-fund.json')) && pub.removed === 1, 'a scheme that is gone: its file is removed');
ok(after.version !== before && after.fundHouses[0].v !== index.fundHouses[0].v, 'a changed fund house gets a new mark');
eq(J('latest/funds/111111.json').scheme.v, fund.scheme.v, 'a scheme that did not change keeps its mark');

// 9. a newer month for one fund house: "latest" takes each fund house's newest month
const nov = JSON.parse(JSON.stringify(two.filter(s => s.fundHouse === 'sample')));
nov.forEach(s => { s.month = '2026-11'; });
AR.writeMonth('2026-11', nov, names);
pub = P.publish({});
eq(J('index.json').fundHouses.map(h => h.id + ' ' + h.month), ['byhand 2026-10', 'sample 2026-11'], 'latest: each fund house\'s newest month');
eq(J('index.json').months.map(x => [x.month, x.schemes]), [['2026-11', 1], ['2026-10', 2]], 'the index lists the months, newest first');

// 10. a fund of funds: its own split says "fund units"; the look-through split goes inside the funds it holds
const base = AR.readMonth(key), flexi = base.find(s => s.id === 'byhand/parag-parikh-flexi-cap-fund');
const zero = { equityIndia: 0, equityAbroad: 0, arbitrage: 0, debt: 0, moneyMarket: 0, cash: 0, reit: 0, gold: 0, silver: 0, fundUnits: 0, other: 0 };
const fof = (id, codes, holdings) => ({ id: 'byhand/' + id, key: id, name: id, fundHouse: 'byhand', month: key, amfiCodes: codes,
  assets: Object.assign({}, zero, { fundUnits: holdings.filter(h => h.asset === 'Fund Units').reduce((a, h) => a + h.weight, 0), gold: holdings.filter(h => h.asset === 'Gold').reduce((a, h) => a + h.weight, 0), cash: holdings.filter(h => h.asset === 'Cash').reduce((a, h) => a + h.weight, 0) }),
  marketCap: { large: 0, mid: 0, small: 0, others: 0 }, geography: { india: 100, abroad: 0 }, stocks: 0, total: 100, source: 'x', read: '2026-12-04', holdings: holdings });
const unit = (isin, weight) => ({ name: 'Units of ' + isin, isin: isin, industry: '', asset: 'Fund Units', weight: weight });
fs.appendFileSync(path.join(S.root, 'data', 'amfi-funds.csv'), '333331,Sample FoF - Direct Plan - Growth,By Hand Mutual Fund,,INF000X01029,,2026-12-03\n333332,Loop A - Growth,By Hand Mutual Fund,,INF000X01037,,2026-12-03\n333333,Loop B - Growth,By Hand Mutual Fund,,INF000X01045,,2026-12-03\n');
base.push(fof('sample-fof', [333331], [unit('INF000X01011', 60), { name: 'Gold ETF', isin: 'INF000G01010', industry: '', asset: 'Gold', weight: 30 }, { name: 'TREPS', isin: '', industry: '', asset: 'Cash', weight: 6 }, unit('LU0000000001', 4)]));
base.push(fof('loop-a', [333332], [unit('INF000X01045', 50), { name: 'TREPS', isin: '', industry: '', asset: 'Cash', weight: 50 }]));   // holds B, which holds A
base.push(fof('loop-b', [333333], [unit('INF000X01037', 50), { name: 'TREPS', isin: '', industry: '', asset: 'Cash', weight: 50 }]));
AR.writeMonth(key, base, names);
pub = P.publish({});
const ff = J('latest/byhand/sample-fof.json'), w = flexi.assets, c = v => Math.round(v * 100) / 100;
eq(ff.assets.fundUnits, 64, 'fund of funds: as reported, it is fund units');
eq([ff.lookThrough.assets.equityIndia, ff.lookThrough.assets.gold, ff.lookThrough.assets.cash, ff.lookThrough.assets.fundUnits, ff.lookThrough.followed], [c(w.equityIndia * 0.6), c(30 + w.gold * 0.6), c(6 + w.cash * 0.6), 4, 93.8], 'look-through: the held fund\'s split in proportion; a fund that cannot be followed stays as fund units');
eq([ff.lookThrough.marketCap.large, ff.lookThrough.geography], [c(flexi.marketCap.large * 0.6), { india: c(100 - flexi.geography.abroad * 0.6), abroad: c(flexi.geography.abroad * 0.6) }], 'look-through: company size and India / abroad too');
eq(ff.lookThrough.funds.map(x => [x.weight, x.scheme || '']), [[60, 'byhand/parag-parikh-flexi-cap-fund'], [4, '']], 'look-through: the funds it holds, and which could be followed');
eq(c(Object.values(ff.lookThrough.assets).reduce((a, b) => a + b, 0)), 100, 'look-through: the parts still add up to the whole');
eq([J('latest/funds/333331.json').lookThrough.assets.equityIndia, J('latest/schemes.json').schemes.find(s => s.id === 'byhand/sample-fof').lookThrough.followed, J('latest/funds/222221.json').lookThrough], [c(w.equityIndia * 0.6), 93.8, undefined], 'look-through is on the fund and in the lists; a scheme that holds no funds has none');
const la = J('latest/byhand/loop-a.json').lookThrough, lb = J('latest/byhand/loop-b.json').lookThrough;
eq([la.assets.cash, la.assets.fundUnits, la.followed, lb.assets], [75, 25, 100, la.assets], 'two funds that hold each other: each is followed into the other once, never round and round');


// 11. "latest" is each fund's most recent month: a fund the newer month does not have keeps the month before (a fund
//     house's files can come in a few at a time), for as long as AMFI lists it; where the newer month has the fund, it wins
const oct = AR.readMonth(key), flexiOct = oct.find(s => s.id === 'sample/parag-parikh-flexi-cap-fund');
const like = (id, name, codes) => Object.assign(JSON.parse(JSON.stringify(flexiOct)), { id: 'sample/' + id, key: id, name: name, amfiCodes: codes });
AR.writeMonth(key, oct.concat([
  like('sample-liquid-fund', 'Sample Liquid Fund', [111113]),          // November does not have it yet
  like('sample-old-fund', 'Sample Old Fund', [111114]),                // AMFI has had no NAV for it for years
  like('flexi-cap-old-name', 'Flexi Cap (old name)', [111111]),        // the same fund under the name it had before
]), names);
const novNow = AR.readMonth('2026-11');
novNow.find(s => s.id === 'sample/parag-parikh-flexi-cap-fund').amfiCodes = [111111];   // November's read found only the direct plan
AR.writeMonth('2026-11', novNow, names);
pub = P.publish({});
eq([111111, 111112, 111113].map(c => J('latest/funds/' + c + '.json').scheme.month), ['2026-11', '2026-11', '2026-10'], 'latest per fund: November where it has the scheme (its other plan joins it), October for the fund November does not have');
eq(J('latest/amfi-codes.json').codes[111113], 'sample/sample-liquid-fund', 'the fund from October is published under its own scheme');
ok(!fs.existsSync(path.join(S.root, 'docs', 'v1', 'latest', 'funds', '111114.json')), 'a fund AMFI no longer lists does not come back from an earlier month');
ok(!fs.existsSync(path.join(S.root, 'docs', 'v1', 'latest', 'sample', 'flexi-cap-old-name.json')), 'an earlier copy of a fund that the newer month has (under another name) is left out');
eq(J('index.json').fundHouses.find(h => h.id === 'sample').month, '2026-11', 'the fund house still says its newest month');
const covNov = J('coverage.json').fundHouses.find(c => c.id === 'sample');
eq([covNov.month, covNov.withHoldings, covNov.missing, covNov.fromEarlierMonth], ['2026-11', 3, [], ['Sample Liquid Fund (2026-10)']], 'coverage counts it, and says which schemes come from an earlier month');
eq(P.publish({}).changed, 0, 'and publishing again changes nothing');

// 12. a saved month with clearly fewer funds than the month before was read while the fund house's files were still
//     coming in: the run downloads it again. Only AMFI's live funds count, and a month that has them all is left alone.
const fundsNow = A.readFunds(), isLiveNow = A.liveCheck(fundsNow), liveSet = {};
fundsNow.forEach(f => { if (isLiveNow(f)) liveSet[f.code] = 1; });
const liveNow = c => !!liveSet[c];
eq(AR.thinHouses('2026-11', key, liveNow), { sample: { got: 1, had: 3 } }, 'thin: November has 1 of the 3 live funds October had (the old fund AMFI dropped does not count)');
const novFull = AR.readMonth('2026-11');
novFull.find(s => s.id === 'sample/parag-parikh-flexi-cap-fund').amfiCodes = [111111, 111112];
novFull.push(Object.assign(JSON.parse(JSON.stringify(novFull[0])), { id: 'sample/sample-liquid-fund', key: 'sample-liquid-fund', name: 'Sample Liquid Fund', amfiCodes: [111113] }));
AR.writeMonth('2026-11', novFull, names);
eq(AR.thinHouses('2026-11', key, liveNow), {}, 'not thin once November has them all');

S.stop();
console.log('all ' + n + ' checks passed');
