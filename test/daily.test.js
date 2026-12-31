// NPS prices and bonds (src/daily.js): reading the two lists, and publishing them without ever replacing a good list by a bad one.
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path');
const D = require('../src/daily');
let n = 0;
const ok = (a, b, what) => { assert.deepStrictEqual(a, b, what); n++; };
const V1 = fs.mkdtempSync(path.join(os.tmpdir(), 'mfdata-daily-'));
const json = f => JSON.parse(fs.readFileSync(path.join(V1, f), 'utf8'));

// NPS: the columns are found by name; a code twice, a price of 0 and other lines are left out
const nps = (day, k) => 'ID\tDATE OF NAV\tPFM NAME\tSCHEME ID\tSCHEME NAME\tNAV VALUE\r\n' + Array.from({ length: 250 }, (_, i) => [i + 1, day, 'Sample Pension Fund', 'SM' + String(1000 + i).padStart(6, '0'), 'SAMPLE  SCHEME ' + i + ' - TIER I', (10 + i + k).toFixed(4)].join('\t')).join('\r\n') + '\r\n';
const list = D.parseNps(nps('2026-12-30', 0) + '999\t2026-12-30\tSample\tSM001000\tTWICE\t5\r\n998\t2026-12-30\tSample\tSM009999\tNO PRICE\t0\r\nfooter\r\n');
ok(list.length, 250); ok(list[0], { id: 'SM001000', fund: 'Sample Pension Fund', name: 'SAMPLE SCHEME 0 - TIER I', nav: 10, on: '2026-12-30' });
assert.throws(() => D.parseNps('A\tB\n1\t2'), /other columns/); n++;
ok(D.publishNps(list, V1), { on: '2026-12-30', schemes: 250, changed: 2 });
ok(D.publishNps(list, V1).changed, 0, 'the same list again changes nothing');
// the next day: one scheme has no price of that day, one is new
const next = D.parseNps(nps('2026-12-31', 1)); next[0].on = '2026-12-30'; next.push({ id: 'SM009000', fund: 'New', name: 'NEW', nav: 10, on: '2026-12-31' });
D.publishNps(next, V1);
ok(json('nps/2026.json').days, ['2026-12-30', '2026-12-31']); ok(json('nps/2026.json').navs.SM001000, [10, null]); ok(json('nps/2026.json').navs.SM001001, [11, 12]); ok(json('nps/2026.json').navs.SM009000, [null, 10]);
ok(json('nps/prices.json').on, '2026-12-31');
assert.throws(() => D.publishNps(list, V1), /older than the one published/); assert.throws(() => D.publishNps(list.slice(0, 50), V1), /only 50/); n += 2;
ok(json('nps/prices.json').on, '2026-12-31', 'the good list stays');

// bonds: words into plain ones
ok(['Once a year', 'Twelve times a year', 'QUARTERLY', 'Twice a year', 'Four times a year', 'On Maturity', 'PAYABLE ON MATURITY.', 'Semi annually on 15th April & 15th October & on maturity', 'ANNUALLY ON 10TH JULY', 'MONTHLY 1ST OF EVERY MONTH AND ON MATURITY', 'HALF YEARLY I.E 30TH SEP', 'NA', 'Irregular Occurence', ''].map(D.payout),
  ['Yearly', 'Monthly', 'Quarterly', 'Half-yearly', 'Quarterly', 'At maturity', 'At maturity', 'Half-yearly', 'Yearly', 'Monthly', 'Half-yearly', '', '', '']);
ok([['10.03', ''], ['9.43%', ''], ['', '9.43% SECURED RATED LISTED'], ['', 'ZERO COUPON UNSECURED'], ['NIFTY 50', '9% X'], ['', 'UNSECURED UNRATED'], ['45', '']].map(x => D.rateOf(x[0], x[1])), [10.03, 9.43, 9.43, 0, null, null, null]);
ok(['9 November 2030', '09-Nov-2030', '2030-11-09', 'soon', ''].map(D.isoDate), ['2030-11-09', '2030-11-09', '2030-11-09', '', '']);
const HEAD = 'COMPANY\tISIN\tNAME_OF_THE_INSTRUMENT\tDESCRIPTION_IN_NSDL\tISSUE_PRICE\tFACE_VALUE\tDATE_OF_ALLOTMENT\tREDEMPTION\tCOUPON_RATE\tFREQUENCY_OF_THE_INTEREST_PAYMENT\tPUT_CALL_OPTION\tCERTIFICATE_NOS\tTOTAL_ISSUE_SIZE\tREGISTRAR_WITH_BP_ID_NO\tADDRESS\tDEFAULTED_IN_REDEMPTION\tNAME_OF_DEBENTURE\tCREDIT\tREMARKS';
const row = (name, isin, what, face, issued, ends, rate, pays) => [name, isin, what, '', '100.0000', face, issued, ends, rate, pays, '', '', '', '', '', 'No', '', '', ''].join('\t');
const some = [row('SAMPLE FINANCE  LIMITED', 'INE148I07QX7', '10.03% SECURED', '571.420', '9 November 2023', '9 November 2030', '10.03', 'Twelve times a year'), row('SAMPLE FINANCE LIMITED', 'INE148I07QX7', 'a second allotment', '571.420', '1 December 2023', '9 November 2030', '10.03', ''),
  row('SAMPLE BANK LIMITED', 'INE028A08349', 'PERPETUAL', '10000000.000', '1 July 2026', '31 December 9999', '7.98', 'Once a year'), row('OLD LIMITED', 'INE000A07011', 'ENDED', '1000.000', '1 July 2019', '1 July 2024', '9', ''), row('LAST YEAR LIMITED', 'INE000A07029', 'ENDED', '1000.000', '1 July 2019', '1 July 2025', '9', ''),
  row('LINKED LIMITED', 'INE999A07013', 'MARKET LINKED', '100000.000', '1 July 2026', '1 July 2028', 'NIFTY 50', 'On Maturity'), row('NO DATE', 'INE999A07021', '', '1', '', '', '', ''), 'a line that is not a bond'];
const bonds = D.parseBonds([HEAD, ...some].join('\r\n'), '2026-12-30');
ok(Object.keys(bonds), ['INE148I07QX7', 'INE028A08349', 'INE000A07029', 'INE999A07013'], 'one entry an ISIN; long gone and undated ones left out');
ok(bonds.INE148I07QX7, { name: 'SAMPLE FINANCE LIMITED', rate: 10.03, pays: 'Monthly', matures: '2030-11-09', face: 571.42, issued: '2023-11-09' });
ok(bonds.INE028A08349, { name: 'SAMPLE BANK LIMITED', rate: 7.98, pays: 'Yearly', perpetual: true, face: 10000000, issued: '2026-07-01' });
ok(bonds.INE999A07013, { name: 'LINKED LIMITED', pays: 'At maturity', matures: '2028-07-01', face: 100000, issued: '2026-07-01' });
assert.throws(() => D.parseBonds('A\tB\n', '2026-12-30'), /other columns/); n++;

// publishing: a file for each two characters; a short or older list changes nothing
const many = Object.assign({}, bonds); for (let i = 0; i < 20500; i++) many['INE' + String(i).padStart(5, '0') + '071'] = { name: 'X', matures: '2030-01-01' };
const all = {}; Object.keys(many).forEach(k => { all[k.length === 12 ? k : k + '0'] = many[k]; });
ok(D.publishBonds(all, '2026-12-30', V1).bonds, 20504); ok(json('bonds/14.json').bonds.INE148I07QX7.rate, 10.03); ok(json('bonds/index.json').on, '2026-12-30');
ok(json('bonds/index.json').files.reduce((s, f) => s + f.bonds, 0), 20504);
const more = Object.assign({}, all, { INE148I07QY5: { name: 'OLD NAME LIMITED', matures: '2031-01-01', issued: '2020-01-01' } }), r = D.publishBonds(more, '2026-12-31', V1);
ok([r.bonds, r.changed], [20505, 3], 'one new bond changes its file, its company\'s count and the index only');
ok(json('bonds/companies.json').companies.filter(c => c[1] === 'INE148I' || c[1] === 'INE000A'), [['SAMPLE FINANCE LIMITED', 'INE148I', 2]], 'a company, by its newest name; one whose bonds have all ended is not there');
assert.throws(() => D.publishBonds(all, '2026-12-30', V1), /older/); assert.throws(() => D.publishBonds(bonds, '2027-01-01', V1), /only 4 bonds/); n += 2;
ok(json('bonds/index.json').bonds, 20505);

// the link on NSDL's page, as plain HTML and inside a script
const name = 'Download_the_entire_list_of_Debt_Instruments_%28including_Redeemed%29_as_on_30.12.2026.xls', want = { url: 'https://nsdl.com/nsdl/2026-12/' + name, on: '2026-12-30' };
ok(D.bondLink('<a href="https://nsdl.com/nsdl/2026-12/Debt_Redeemed_as_on_30.12.2026.xls">x</a><a href="https://nsdl.com/nsdl/2026-12/' + name + '">Download</a>'), want);
ok(D.bondLink('{\\"url\\":\\"\\/nsdl\\/2026-12\\/' + name + '\\"}'), want); ok(D.bondLink('<p>nothing</p>'), null);

fs.rmSync(V1, { recursive: true, force: true });
console.log('all ' + n + ' daily checks passed');
