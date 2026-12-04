// Checks for the reader (src/core.js): one section for every thing a fund house does differently.
// Run with "npm test". Each section's first line says which fund house or case it is about.
const fs = require('fs'), path = require('path'), assert = require('assert');
const F = require('../src/core'), RT = require('../src/runtime');
const HOUSES = require('../src/houses').load();   // the rules and names in fund-houses.json are part of what is checked
const sample = path.join(__dirname, 'sample.xlsx');
let n = 0;
const eq = (a, b, m) => { assert.deepStrictEqual(JSON.parse(JSON.stringify(a)), JSON.parse(JSON.stringify(b)), m); n++; };
const near = (a, b, m) => { assert.ok(Math.abs(a - b) < 0.011, `${m}: ${a} vs ${b}`); n++; };

// 1. URL format
const oct = { y: 2026, m: 10 }, feb = { y: 2028, m: 2 };
const fmt = 'https://amc.ppfas.com/downloads/portfolio-disclosure/{YYYY}/{CODE}_PPFAS_Monthly_Portfolio_Report_{Month}_{DD}_{YYYY}.xlsx';
eq(F.fhFill_(fmt, oct, 'PPFCF'), 'https://amc.ppfas.com/downloads/portfolio-disclosure/2026/PPFCF_PPFAS_Monthly_Portfolio_Report_October_31_2026.xlsx', 'fill oct');
eq(F.fhFill_('{Mon}-{MON}-{mon}-{MM}-{M}-{YY}-{D}-{MONTH}-{month}-{X}', feb, ''), 'Feb-FEB-feb-02-2-28-29-FEBRUARY-february-{X}', 'fill all (leap Feb)');
eq(F.fhAltExt_('https://x/a/b.xlsx?1'), 'https://x/a/b.xls?1', 'alt ext');
eq(F.fhAltExt_('https://x/a/b.xls'), 'https://x/a/b.xlsx', 'alt ext 2');
eq(F.fhAltExt_('https://x/a/b.pdf'), '', 'alt ext none');
eq(F.fhKey_(F.fhPrevMonth_({ y: 2027, m: 1 })), '2026-12', 'prev month');

// 2. links on the disclosure page (like PPFAS's: absolute, relative, query strings, the consolidated file must not match)
const html = `
<a href="https://amc.ppfas.com/downloads/portfolio-disclosure/2026/PPFAS_Monthly_Portfolio_Report_October_31_2026.xls?09112026">Consolidated</a>
<a href="https://amc.ppfas.com/downloads/portfolio-disclosure/2026/PPFCF_PPFAS_Monthly_Portfolio_Report_October_31_2026.xlsx?09112026" title="Parag Parikh Flexi Cap Fund">PPFCF</a>
<a title="Parag Parikh New Fund" href="/downloads/portfolio-disclosure/2026/PPNEW_PPFAS_Monthly_Portfolio_Report_October_31_2026.xls?x_2">PPNEW</a>
<a href="2026/PPLF_PPFAS_Monthly_Portfolio_Report_October_31_2026.xlsx" title="Parag Parikh Liquid Fund &amp; more">PPLF</a>
<a href="https://amc.ppfas.com/downloads/portfolio-disclosure/2026/PPFCF_PPFAS_Monthly_Portfolio_Report_September_30_2026.xlsx?07102026" title="Parag Parikh Flexi Cap Fund">PPFCF</a>`;
const links = F.fhLinksIn_(html, 'https://amc.ppfas.com/downloads/portfolio-disclosure/', fmt, oct);
eq(links.map(l => l.code), ['PPFCF', 'PPNEW', 'PPLF'], 'page links: codes for October only, no consolidated');
eq(links[1].url, 'https://amc.ppfas.com/downloads/portfolio-disclosure/2026/PPNEW_PPFAS_Monthly_Portfolio_Report_October_31_2026.xls?x_2', 'root-relative link');
eq(links[2].url, 'https://amc.ppfas.com/downloads/portfolio-disclosure/2026/PPLF_PPFAS_Monthly_Portfolio_Report_October_31_2026.xlsx', 'relative link');
eq(links[2].title, 'Parag Parikh Liquid Fund & more', 'title decoded');
eq(F.fhParseCodes_('PPFCF=Parag Parikh Flexi Cap Fund; PPLF ;; X = Y').map(c => c.code + '|' + c.name), ['PPFCF|Parag Parikh Flexi Cap Fund', 'PPLF|', 'X|Y'], 'codes cell');

// 3. the sample workbook
const files = {}; RT.unzip(fs.readFileSync(sample)).forEach(b => { files[b.getName()] = b.getDataAsString(); });
const sheets = F.fhXlsxSheets_(p => (p in files ? files[p] : null), Object.keys(files));
eq(sheets.map(s => s.name), ['PPFCF', 'Notes'], 'sheet names in order');
const p = F.fhParseSheet_(sheets[0].rows);
eq(p.name, 'Parag Parikh Flexi Cap Fund', 'scheme name from the top rows');
eq(F.fhParseSheet_(sheets[1].rows), null, 'no table on the notes sheet');
const names = p.rows.map(r => r.name);
assert.ok(names.includes('Total Transport Systems Ltd'), 'a company called Total... is kept'); n++;
assert.ok(!names.some(x => /^(sub )?total$/i.test(x) || /grand/i.test(x) || /notes/i.test(x)), 'no total / note rows'); n++;
eq(p.rows.length, 16, 'holding rows');
p.rows.forEach(h => { h.asset = F.fhAsset_(h); });
const asset = Object.fromEntries(p.rows.map(h => [h.name, h.asset]));
eq(asset['HDFC Bank Limited'], 'Equity', 'equity');
eq(asset['Alphabet Inc A'], 'Foreign Equity', 'foreign');
eq(asset['7.18% GOI 2033'], 'Debt', 'g-sec');
eq(asset['8.1% Bajaj Finance Limited NCD'], 'Debt', 'ncd');
eq(asset['HDFC Bank Limited CD 12-Jan-27'], 'Money Market', 'cd');
eq(asset['91 Days Tbill (MD 19/12/2026)'], 'Money Market', 't-bill');
eq(asset['Embassy Office Parks REIT'], 'REIT/InvIT', 'reit');
eq(asset['Nippon India ETF Gold BeES'], 'Gold', 'gold etf');
eq(asset['TREPS'], 'Cash', 'treps');
eq(asset['Net Receivables / (Payables)'], 'Cash', 'net receivables');
eq(asset['Hedged Stock Ltd Future 28-Nov-2026'], 'Derivative', 'future');
p.rows.forEach(h => { if (h.asset !== 'Derivative') {} });
let sum = 0; p.rows.forEach(h => { if (h.asset !== 'Derivative') sum += Math.abs(h.w); });
assert.ok(sum < 2.5); p.rows.forEach(h => { h.w *= 100; }); n++;
const mcap = { INE040A01034: 'Large', INE118A01012: 'Large', INE522F01014: 'Large', INE850Z01012: 'Small', INE041025011: 'Mid' };
F.fhHedge_(p.rows);
const b = F.fhBreakdown_(p.rows, mcap);
near(b.eqIn, 19.77, 'equity india net of the hedge'); near(b.arb, 3, 'arbitrage'); near(b.eqAb, 7, 'abroad equity');
near(b.debt, 15, 'debt'); near(b.mm, 15, 'money market'); near(b.reit, 2, 'reit'); near(b.gold, 3, 'gold'); near(b.cash, 35.23, 'cash');
near(b.total, 100, 'total'); near(b.abroad, 7, 'abroad'); near(b.india, 93, 'india');
near(b.large, 19.67, 'large'); near(b.mid, 0, 'mid (the REIT is Real Estate, not one of the scheme\'s stocks)');
near(b.small, 0.1, 'small'); near(b.capNA, 7, 'the foreign stock, which AMFI\'s list does not cover (the hedged stock is in no bucket at all)');
near(b.large + b.mid + b.small + b.capNA, b.eqIn + b.eqAb, 'the cap buckets add up to the scheme\'s equity');
eq(b.stocks, 6, 'stocks (the fully hedged one is not counted)');

// 4. other layouts: percent strings, % to NAV, inline strings, x: prefixes, no r attributes
const xml = `<x:worksheet><x:sheetData>
<x:row><x:c t="inlineStr"><x:is><x:t>Name of Instrument</x:t></x:is></x:c><x:c t="inlineStr"><x:is><x:t>ISIN</x:t></x:is></x:c><x:c t="inlineStr"><x:is><x:t>Rating / Industry</x:t></x:is></x:c><x:c t="inlineStr"><x:is><x:t>% to NAV</x:t></x:is></x:c></x:row>
<x:row><x:c t="inlineStr"><x:is><x:t>EQUITY &amp; EQUITY RELATED</x:t></x:is></x:c></x:row>
<x:row><x:c t="inlineStr"><x:is><x:t>Infosys Ltd</x:t></x:is></x:c><x:c t="inlineStr"><x:is><x:t>INE009A01021</x:t></x:is></x:c><x:c t="inlineStr"><x:is><x:t>IT</x:t></x:is></x:c><x:c t="inlineStr"><x:is><x:t>60.50%</x:t></x:is></x:c></x:row>
<x:row><x:c t="inlineStr"><x:is><x:t>Bharti Airtel Ltd - Partly Paid</x:t></x:is></x:c><x:c t="inlineStr"><x:is><x:t>IN9397D01014</x:t></x:is></x:c><x:c/><x:c><x:v>9.5</x:v></x:c></x:row>
<x:row><x:c t="inlineStr"><x:is><x:t>Tri-party Repo</x:t></x:is></x:c><x:c/><x:c/><x:c t="str"><x:v>30.00</x:v></x:c></x:row>
<x:row><x:c t="inlineStr"><x:is><x:t>GRAND TOTAL</x:t></x:is></x:c><x:c/><x:c/><x:c><x:v>100</x:v></x:c></x:row>
</x:sheetData></x:worksheet>`;
const rows2 = F.fhSheetRows_(xml, []);
const p2 = F.fhParseSheet_(rows2);
eq(p2.rows.map(r => [r.name, r.isin, r.w]), [['Infosys Ltd', 'INE009A01021', 60.5], ['Bharti Airtel Ltd - Partly Paid', 'IN9397D01014', 9.5], ['Tri-party Repo', '', 30]], 'other layout rows');
eq(p2.rows.map(F.fhAsset_), ['Equity', 'Equity', 'Cash'], 'partly paid is equity, tri-party repo is cash');
eq(F.fhSheetRows_('<row r="1"><c r="C1"><v>5</v></c><c r="A1" t="b"><v>1</v></c></row><row r="2"/>', []), [[true, '', 5], []], 'cell refs place values');
eq([F.fhNum_('(1.25)'), F.fhNum_('$0.00%'), F.fhNum_('1,234.5'), F.fhNum_('-'), F.fhNum_('NIL'), F.fhNum_('8.12 %')], [-1.25, 0, 1234.5, null, null, 8.12], 'numbers');
eq(F.fhSharedStrings_('<sst><si><t>a&amp;b</t></si><si><r><t>x</t></r><r><t xml:space="preserve"> y</t></r><rPh><t>ignored</t></rPh></si><si/></sst>'), ['a&b', 'x y', ''], 'shared strings');
eq(F.fhSniff_([0x50, 0x4B, 3, 4]) + F.fhSniff_([-48, -49, 17, -32]) + F.fhSniff_([60, 104, 116, 109]), 'zipxls', 'sniff');

// 5. more asset cases
const A = (name, isin, head) => F.fhAsset_({ name, isin: isin || '', head: (head || '').toLowerCase() });
eq(A('Mindspace Business Parks REIT', 'INE0CCU25019', 'equity'), 'REIT/InvIT', 'reit by isin type');
eq(A('IndiGrid InvIT', 'INE219X23014', ''), 'REIT/InvIT', 'invit by isin type');
eq(A('Bajaj Finance Ltd CP 20-Feb-27', 'INE296A14XX9', 'money market'), 'Money Market', 'cp');
eq(A('7.45% Maharashtra SDL 2034', 'IN2220230123', 'debt instruments | (a) listed'), 'Debt', 'sdl');
eq(A('iShares Core S&P 500 UCITS ETF', 'IE00B5BMR087', 'foreign'), 'Foreign Equity', 'overseas etf');
eq(A('Nippon India Silver ETF', 'INF204KC1402', 'exchange traded funds'), 'Silver', 'silver etf');
eq(A('Motilal Oswal Nifty 50 ETF', 'INF247L01AA1', 'exchange traded funds'), 'Fund Units', 'equity etf held by a FoF');
eq(A('Fixed Deposit - HDFC Bank', '', 'others'), 'Cash', 'fixed deposit');
eq(A('Margin money for derivatives', '', 'derivatives'), 'Cash', 'margin in the derivative section');
eq(A('Infosys Ltd', 'INE009A01021', 'derivatives | stock futures'), 'Derivative', 'future with the stock ISIN');
eq(A('Goldiam International Ltd', 'INE025B01025', 'equity'), 'Equity', 'a company with Gold in its name');
eq(A('Cash Management Bill 2026', 'IN002026Z011', 'money market'), 'Money Market', 'cash management bill');

// 6. matching scheme names to MF_Data
const mf = { byHouse: { 'ppfas mutual fund': [
  'Parag Parikh Flexi Cap Fund - Direct Plan - Growth', 'Parag Parikh Flexi Cap Fund - Regular Plan - Growth',
  'Parag Parikh ELSS Tax Saver Fund- Direct Growth', 'Parag Parikh Liquid Fund- Direct Plan- Daily Reinvestment of Income Distribution cum Capital Withdrawal Option',
  'Parag Parikh Liquid Fund- Regular Plan- Monthly IDCW', 'Parag Parikh Large Cap Fund - Direct Plan - IDCW', 'Parag Parikh Dynamic Asset Allocation Fund - Direct Plan - Growth'
].map((x, i) => ({ code: String(100 + i), norm: F.fhNorm_(x) })) } };
eq(F.fhMatch_(mf, 'PPFAS Mutual Fund', 'Parag Parikh Flexi Cap Fund'), ['100', '101'], 'flexi cap: both plans');
eq(F.fhMatch_(mf, 'PPFAS Mutual Fund', 'PARAG PARIKH ELSS TAX SAVER FUND'), ['102'], 'elss');
eq(F.fhMatch_(mf, 'PPFAS Mutual Fund', 'Parag Parikh Liquid Fund'), ['103', '104'], 'liquid incl. IDCW plans');
eq(F.fhMatch_(mf, 'PPFAS Mutual Fund', 'Parag Parikh Arbitrage Fund'), [], 'not in MF_Data');
eq(F.fhMatch_(mf, 'Other Mutual Fund', 'Parag Parikh Flexi Cap Fund'), [], 'other fund house');

// 8. AMFI market cap list
eq([F.fhMcapPeriod_('https://portal.amfiindia.com/spages/AverageMarketCapitalization30Jun2026.xlsx'),
    F.fhMcapPeriod_('https://www.amfiindia.com/uploads/Average_Market_Capitalization_30_Jun2024_2a1ab4c1d8.xlsx'),
    F.fhMcapPeriod_('https://x/AverageMarketCapitalizationoflistedcompaniesduringthesixmonthsended31Dec2024.xlsx'),
    F.fhMcapPeriod_('https://x/Average%20Market%20Capitalisation%20of%20Listed%20Companies%20during%20Jul%20-%20Dec%202021.xlsx'),
    F.fhMcapPeriod_('https://x/AverageMarketCapitalizationoflistedcompaniesduringthesixmonthsended30June2022.xlsx')],
   ['2026-06', '2024-06', '2024-12', '2021-12', '2022-06'], 'list periods');
eq(F.fhMcapLabel_('https://portal.amfiindia.com/spages/AverageMarketCapitalization30Jun2026.xlsx'), 'Jan-Jun 2026', 'label');
const mrows = [['Average Market Capitalization of listed companies'], ['Sr. No.', 'Company name', 'ISIN', 'BSE Symbol', 'Average of All Exchanges (Rs. Cr.)', 'Categorization as per SEBI Circular dated Oct 6, 2017'],
  [1, 'Reliance Industries Ltd', 'INE002A01018', 'RELIANCE', 1800000, 'Large Cap'], [150, 'Some Mid Ltd', 'INE111A01011', 'X', 50000, 'Mid Cap'],
  [900, 'Some Small Ltd', 'INE222A01011', 'Y', 500, 'Small Cap'], ['', 'Note', '', '', '', '']];
eq(F.fhParseMcap_(mrows).map(x => [x.isin, x.cap, x.rank]), [['INE002A01018', 'Large', 1], ['INE111A01011', 'Mid', 150], ['INE222A01011', 'Small', 900]], 'mcap rows');
eq([F.fhMonthStr_(new Date(2026, 9, 1)), F.fhMonthStr_('2026-10'), F.fhMonthStr_('x')], ['2026-10', '2026-10', ''], 'month cells');
eq(F.fhIsMajor_('(a) Listed / awaiting listing'), false, 'sub-heading');
eq(F.fhIsMajor_('A. Equity & Equity related'), true, 'lettered major heading');
// 9. PPFAS layout: hedged stocks under "Arbitrage", the futures in a Derivatives table below the Grand Total
const dr = [['', 'Name of the Instrument', 'ISIN', 'Industry / Rating', 'Quantity', 'Market value', '% to Net Assets'],
  ['', 'Equity & Equity related'], ['', '(a) Listed / awaiting listing on Stock Exchanges'],
  ['X', 'HDFC Bank Limited', 'INE040A01034', 'Banks', 100, 10, 0.60], ['', 'Arbitrage'],
  ['Y', 'Reliance Industries Limited', 'INE002A01018', 'Petroleum', 100, 10, 0.30], ['', 'Sub Total', '', '', '', '', 0.9],
  ['', 'Reverse Repo / TREPS'], ['', 'TRP_021126', '', '', '', 10, 0.1], ['', 'GRAND TOTAL', '', '', '', 100, 1], [],
  ['', 'Derivatives'], ['', 'Name of the Instrument', 'Long / (Short)', 'Quantity', 'Market value (Rs. in Lakhs)', '% to AUM', 'Notes & Symbols'],
  ['', 'Index / Stock Futures'], ['RELNOV26', 'Reliance Industries Limited November 2026 Future', '(Short)', -100, -10, -0.29],
  ['', 'Sub Total', '', '', -10, -0.29], ['', 'Index / Stock Options'], ['N1', 'NIFTY 21000 Call June 2027 Option', '', 25, 1, '$0.00%'],
  ['', 'Sub Total', '', '', 1, 0.0001], ['', 'Total', '', '', -9, -0.2899], ['', '# Traded'], ['', 'Options', 46295, 46325],
  ['', 'Name of security', 'ISIN Code', '% to NAV'], ['Z', 'Some Future thing', '', -0.5]];
const pd = F.fhParseSheet_(dr);
eq(pd.rows.map(r => [r.name, r.w]), [['HDFC Bank Limited', 0.6], ['Reliance Industries Limited', 0.3], ['TRP_021126', 0.1],
  ['Reliance Industries Limited November 2026 Future', -0.29], ['NIFTY 21000 Call June 2027 Option', 0]], 'derivatives table after the grand total, stops at Total');
pd.rows.forEach(h => { h.asset = F.fhAsset_(h); h.w *= 100; });
eq(pd.rows.map(h => h.asset), ['Equity', 'Equity', 'Cash', 'Derivative', 'Derivative'], 'derivative rows');
F.fhHedge_(pd.rows);
const bdv = F.fhBreakdown_(pd.rows, {});
near(bdv.arb, 29, 'arbitrage = the Reliance future'); near(bdv.eqIn, 61, 'equity net'); near(bdv.total, 100, 'total');
near(pd.rows[1].hedged, 29, 'hedge sits on the Reliance row'); near(pd.rows[0].hedged, 0, 'HDFC not hedged');
// futures named differently / index futures / no futures at all
eq([F.fhFutBase_('Reliance Industries Limited November 2026 Future'), F.fhFutBase_('Hedged Stock Ltd Future 28-Nov-2026'), F.fhFutBase_('INFOSYS LTD FUT 27-NOV-26')],
   ['Reliance Industries Limited', 'Hedged Stock Ltd ', 'INFOSYS LTD '], 'future base names');
eq([F.fhCoKey_('The Indian Hotels Company Limited'), F.fhCoKey_('Mahindra & Mahindra Ltd.')], ['indianhotels', 'mahindraandmahindra'], 'company keys');
const mk = (name, w, head, asset, qty) => ({ name, w, head: head || 'equity | (a) listed', asset: asset || 'Equity', qty: qty === undefined ? null : qty, isin: '' });
let hs = [mk('Infosys Limited', 10), mk('TCS Limited', 30), mk('INFOSYS LTD-NOV2026', -4, 'derivatives', 'Derivative'), mk('NIFTY NOV 2026 FUT', -6, 'derivatives', 'Derivative')];
F.fhHedge_(hs);
near(hs[0].hedged, 4 + 6 * 6 / 36, 'prefix match + share of the index hedge'); near(hs[1].hedged, 6 * 30 / 36, 'index hedge in proportion');
hs = [mk('A Limited', 10, 'equity | arbitrage'), mk('B Limited', 20)]; F.fhHedge_(hs);
eq([hs[0].hedged, hs[1].hedged], [10, 0], 'no futures in the file: the Arbitrage heading says it');
hs = [mk('A Limited', 5), mk('A Limited future', 8, 'derivatives', 'Derivative', -100)]; F.fhHedge_(hs);
near(hs[0].hedged, 5, 'a short future (negative quantity) bigger than the stock: capped at the stock');
// 10. ordinal days, spelled-out months, {*} wildcards, links inside JSON, link titles
const sbiF = 'https://www.sbimf.com/docs/default-source/scheme-portfolios/all-schemes-monthly-portfolio---as-on-{Dth}-{month}-{YYYY}.xlsx';
eq(F.fhFill_(sbiF, oct, ''), 'https://www.sbimf.com/docs/default-source/scheme-portfolios/all-schemes-monthly-portfolio---as-on-31st-october-2026.xlsx', 'sbi fill');
eq([F.fhFill_('{Dth}', { y: 2026, m: 11 }, ''), F.fhFill_('{Dth}', { y: 2027, m: 2 }, '')], ['30th', '28th'], 'ordinal days');
const nipF = 'https://mf.nipponindiaim.com/InvestorServices/FactsheetsDocuments/NIMF-MONTHLY-PORTFOLIO-{DD}-{Mon}-{YY}.xls';
eq(F.fhFill_(nipF, oct, ''), 'https://mf.nipponindiaim.com/InvestorServices/FactsheetsDocuments/NIMF-MONTHLY-PORTFOLIO-31-Oct-26.xls', 'nippon fill');
eq(F.fhLinksIn_('<a href="/InvestorServices/FactsheetsDocuments/NIMF-MONTHLY-PORTFOLIO-31-July-26.xls">Download</a>', 'https://mf.nipponindiaim.com/x/y', nipF, { y: 2026, m: 7 }).map(l => [l.url, l.title]),
   [['https://mf.nipponindiaim.com/InvestorServices/FactsheetsDocuments/NIMF-MONTHLY-PORTFOLIO-31-July-26.xls', '']], 'July spelled out, "Download" is no title');
const canF = 'https://www.canararobeco.com/wp-content/uploads/{*}/{CODE}-{*}-{Month}-{YYYY}.xlsx';
const canHtml = '<a href="https://www.canararobeco.com/wp-content/uploads/2026/11/IN-–-Canara-Robeco-Infrastructure-Fund-–-October-2026.xlsx">IN – Canara Robeco Infrastructure Fund – October -2026</a>' +
  '<script>var d={"f":"https:\\/\\/www.canararobeco.com\\/wp-content\\/uploads\\/2026\\/11\\/OF-%E2%80%93-Canara-Robeco-Overnight-Fund-October-2026.xlsx"}</script>' +
  '<a href="https://www.canararobeco.com/wp-content/uploads/2026/10/IN-–-Canara-Robeco-Infrastructure-Fund-–-September-2026.xlsx">old month</a>';
eq(F.fhLinksIn_(canHtml, 'https://www.canararobeco.com/documents/x/', canF, oct).map(l => [l.code, l.title]),
   [['IN', 'Canara Robeco Infrastructure Fund'], ['OF', '']], 'wildcard + code, a link inside JSON, other months left out');
eq(F.fhCleanTitle_('BA – Canara Robeco Balanced Advantage Fund – October -2026'), 'Canara Robeco Balanced Advantage Fund', 'clean title');
// 11. LIC layout: a "Disclosure in Derivatives" table below the Grand Total, futures named like the stock
const lic = [['LIC MF ARBITRAGE FUND', '', '', '', '', 'Index'], [], ['Monthly Portfolio Statement as on October 31,2026'],
  ['Name of the Instrument', 'ISIN', 'Industry / Rating', 'Quantity', 'Market/Fair Value (Rounded, Rs. In Lacs)', 'Rounded, % to Net Assets', 'Yield'],
  ['Equity & Equity related'], ['(a)Listed / Awaiting listing on Stock Exchanges'],
  ['ICICI Bank Ltd.', 'INE090A01021', 'Banks', 166600, 2329.07, 0.0738], ['Reliance Industries Ltd.', 'INE002A01018', 'Petroleum Products', 197000, 2294.85, 0.0727],
  ['Sub Total', '', '', '', 4623.92, 0.1465], ['TREPS', '', '', '', 1, 0.8535], ['GRAND TOTAL', '', '', '', 31564.62, 1], [],
  ['Total outstanding position(as at 31 October 2026 ) in Derivative Instruments(Gross National) 21832.38 lacs.'],
  ['Total percentage of existing assets hedge through futures is 69.16%.'],
  ['Disclosure in Derivatives', 'Quantity', 'Market/Fair Value (Rounded, Rs. In Lacs)', 'Rounded,% TO Net Assets)'],
  ['Reliance Industries Ltd.', -197000, -2306.28, -0.0731], ['ICICI Bank Ltd.', -166600, -2330.73, -0.0738], ['Total', '', -4637, -0.1469],
  ['Plan', 'NAV'], ['Some table', 12.3, 45.6, 7.8]];
const pl = F.fhParseSheet_(lic);
eq(pl.name, 'LIC MF Arbitrage Fund', 'LIC title');
eq(pl.rows.map(r => r.name), ['ICICI Bank Ltd.', 'Reliance Industries Ltd.', 'TREPS', 'Reliance Industries Ltd.', 'ICICI Bank Ltd.'], 'LIC derivative rows read, nothing after Total');
pl.rows.forEach(h => { h.asset = F.fhAsset_(h); h.w *= 100; }); F.fhHedge_(pl.rows);
const bl = F.fhBreakdown_(pl.rows, {});
near(bl.arb, 14.65, 'LIC: both stocks fully hedged'); near(bl.eqIn, 0, 'LIC: no open equity');
eq(F.fhParseSheet_([['Name of the Instrument', 'ISIN', '% to NAV'], ['A Ltd', 'INE111A01011', 1], ['Grand Total', '', 1], ['Name', '% to NAV'], ['NAV table', 5]]).rows.length, 1, 'a % table below the total that is not about derivatives is ignored');
// 12. auto: does a name say this month; a file's name as a scheme code
const nov = { y: 2026, m: 11 };
eq(['NIMF-MONTHLY-PORTFOLIO-31-Oct-26.xls', 'Monthly Portfolio October 2026', 'Portfolio_31102026.xlsx', 'portfolio-2026-10-31.xlsx', "Portfolio Oct'26", 'Portfolio 31st-10-2026']
   .map(t => F.fhMonthHit_(t, oct)), [true, true, true, true, true, true], 'month named');
eq(['Portfolio Sep-2026', 'portfolio-2025-10-31', 'Portfolio 31-10-2025', 'Portfolio October 2025', 'Portfolio 30-11-2026'].map(t => F.fhMonthHit_(t, oct)), [false, false, false, false, false], 'other months');
eq(F.fhMonthHit_('Monthly Portfolio Nov-26', nov), true, 'Nov-26');
eq([F.fhFileCode_('https://x/2026/11/Quantum-Monthly-Portfolio-November-2026.xlsx'), F.fhFileCode_('https://x/a/Monthly_Portfolio_30112026_Scheme%20X.xlsx')],
   ['Quantum-Monthly-Portfolio', 'Monthly Portfolio Scheme X'], 'file codes without the month');
eq([F.fhFileCode_('https://x/all-schemes-monthly-portfolio---as-on-30th-november-2026.xlsx'), F.fhFileCode_('https://x/all-schemes-monthly-portfolio---as-on-31st-october-2026.xlsx')],
   ['all-schemes-monthly-portfolio', 'all-schemes-monthly-portfolio'], 'same code every month');
// 13. auto: a note of what a page holds
const note = F.fhPageNotes_('https://x.com/p', '<title>Downloads &amp; Disclosures</title><a href="/f/Risk-Oct-2026.xls">r</a><script>fetch("/ajax/portfolio-files?y=2026")</script><link href="/a.css">', '<title>Downloads &amp; Disclosures</title><a href="/f/Risk-Oct-2026.xls">r</a><script>fetch("/ajax/portfolio-files?y=2026")</script><link href="/a.css">');
eq(note, 'https://x.com/p | 152 chars | "Downloads & Disclosures" | 1 files, e.g. Risk-Oct-2026.xls | data: /ajax/portfolio-files?y=2026', 'page note');
// 14. ICICI: subtotals on the heading rows, weights as fractions, "^" for under 0.01%, futures below "Total Net Assets"
eq(['June', 'July', 'May', 'October'].map((x, i) => F.fhFill_('{Mon4}', { y: 2026, m: [6, 7, 5, 10][i] }, '')), ['June', 'July', 'May', 'Oct'], 'Mon4');
eq(F.fhFill_('https://www.icicipruamc.com/blob/downloads/Files/Monthly Portfolio Disclosures/{YYYY}/{Mon4}/Monthly-Portfolio-Disclosure-{Month}-{YYYY}.zip', oct, ''),
   'https://www.icicipruamc.com/blob/downloads/Files/Monthly Portfolio Disclosures/2026/Oct/Monthly-Portfolio-Disclosure-October-2026.zip', 'icici fill');
eq(['INE002A01018', 'US0378331005', 'GSECREPO1183', 'ISIN', 'IN002026X206'].map(x => F.fhIsinOk_(x)), [true, true, false, false, true], 'ISIN check digit outside India');
const H = ['Company/Issuer/Instrument Name', 'ISIN', 'Coupon', 'Industry/Rating', 'Quantity', 'Exposure/Market Value(Rs.Lakh)', '% to Nav'];
const ici = [['', 'ICICI Prudential Mutual Fund'], ['', 'ICICI Prudential Equity Savings Fund'], ['', 'Portfolio as on Oct 31,2026'], H,
  ['Equity & Equity Related Instruments', '', '', '', '', 700, 0.7], ['Listed / Awaiting Listing On Stock Exchanges', '', '', '', '', 700, 0.7],
  ['HDFC Bank Ltd.', 'INE040A01034', '', 'Banks', 100, 400, 0.4], ['Reliance Industries Ltd.', 'INE002A01018', '', 'Petroleum Products', 100, 300, 0.3],
  ['Unlisted', '', '', '', '', 'Nil', 'Nil'], ['Debt Instruments', '', '', '', '', 'Nil', 'Nil'],
  ['Money Market Instruments', '', '', '', '', 100.05, 0.10005], ['Treasury Bills', '', '', '', '', 100.05, 0.10005],
  ['91 Days Treasury Bills', 'IN002026X206', '', 'SOV', 1, 100, 0.1], ['364 Days Treasury Bills', 'IN002025Z351', '', 'SOV', 1, 0.05, '^'],
  ['Reverse Repo', '', '', '', '', 80, 0.08], ['REVERSE REPO (11/23/2026)', 'GSECREPO1183', '', '', '', 50, 0.05], ['REVERSE REPO (11/30/2026)', 'GSECREPO1182', '', '', '', 30, 0.03],
  ['Units of Mutual Fund', '', '', '', '', 'Nil', 'Nil'], ['Gold', '', '', '', '', 50, 0.05], ['Gold (995 Purity) ^', '', '', '', 5, 50, 0.05],
  ['TREPS', '', '', '', '', 40, 0.04], ['Others', '', '', '', '', 10, 0.01], ['Cash Margin - Derivatives', '', '', '', '', 10, 0.01],
  ['Net Current Assets', '', '', '', '', 19, 0.019], ['Total Net Assets', '', '', '', '', 1000, 1],
  ['INTEREST RATE SWAPS (At Notional Value)', '', '', '', '', 300, 0.3], ['Interest Rate Swaps- MD -03-Sep-2029 (Pay float/receive fixed)', '', '', '', '', 300, 0.3],
  ['Details of Stock Future / Index Future'], H, ['Stock / Index Futures'],
  ['HDFC Bank Ltd. $$', '', '', 'Banks', -100, -400, -0.4], ['Reliance Industries Ltd. $$', '', '', 'Petroleum Products', -10, -1, '^'],
  ['Nifty 50 Index $$', '', '', 'Index Futures', -10, -100, -0.1], ['Note- 1 : Index/ Stock futures'], ['Notes'], ['1. Details', 'Nil']];
const pi = F.fhParseSheet_(ici);
eq(pi.name, 'ICICI Prudential Equity Savings Fund', 'icici title');
eq(pi.rows.map(r => r.name), ['HDFC Bank Ltd.', 'Reliance Industries Ltd.', '91 Days Treasury Bills', '364 Days Treasury Bills', 'REVERSE REPO (11/23/2026)',
  'REVERSE REPO (11/30/2026)', 'Gold (995 Purity) ^', 'TREPS', 'Cash Margin - Derivatives', 'Net Current Assets', 'HDFC Bank Ltd. $$', 'Reliance Industries Ltd. $$', 'Nifty 50 Index $$'],
  'icici: subtotal headings dropped, swaps and notes not read');
eq(pi.rows[0].head, 'equity & equity related instruments | listed / awaiting listing on stock exchanges', 'icici: a stock is labelled by its headings');
pi.rows.forEach(h => { h.asset = F.fhAsset_(h); h.w *= 100; }); F.fhHedge_(pi.rows);
const sci = { b: F.fhBreakdown_(pi.rows, {}) };
eq([sci.b.total, sci.b.eqIn, sci.b.arb, sci.b.mm, sci.b.cash, sci.b.gold], [99.9, 20, 50, 10, 14.9, 5], 'icici: split adds up; HDFC hedged by its future, the index future hedges part of the rest');
// 15. Aditya Birla: hedges in the notes ("Underlying | Long/Short | ... | % to Net Assets"), a code cell is not a title, links in JSON
const ab = [['BSLEAF', '', 'ADITYA BIRLA SUN LIFE ARBITRAGE FUND'], ['', '', 'An open ended scheme investing in arbitrage opportunities'], ['', '', 'Portfolio Statement as on October 31, 2026'],
  ['', '', 'Name of the Instrument / Issuer', 'ISIN', 'Industry^ / Rating', 'Quantity', 'Market value (Rs. in Lakhs)', '% to AUM'],
  ['', '', 'Equity & Equity Related'], ['', '', 'a) Listed/awaiting listing on Stock Exchanges'],
  ['', '', 'HDFC Bank Ltd.', 'INE040A01034', 'Banks', 100, 600, 0.6], ['', '', 'Total', '', '', '', 600, 0.6],
  ['', '', 'TREPS / Reverse Repo Investments'], [211260100, '', 'TREPS', '', '', '', 400, 0.4], ['', '', 'Total', '', '', '', 400, 0.4],
  ['', '', 'GRAND TOTAL (AUM)', '', '', '', 1000, 1], ['', '', 'Notes:'], ['', '', '(3) Details of derivatives exposure'],
  ['', '', '(a) Hedging Position through Futures as on October 31, 2026'],
  ['', '', 'Underlying', 'Long/Short', 'Futures price when purchased', 'Current price of the contract', 'Margin maintained in Rs. Lakhs', '% to Net Assets'],
  ['', '', 'HDFC Bank Ltd.', 'Short', 1000, 1010, 50, 0.6], ['', '', 'Total percentage of existing assets hedged through futures is 60%']];
const pa = F.fhParseSheet_(ab);
eq(pa.name, 'Aditya Birla Sun Life Arbitrage Fund', 'ABSL title, not the code cell');
pa.rows.forEach(h => { h.asset = F.fhAsset_(h); h.w *= 100; }); F.fhHedge_(pa.rows);
const ba = F.fhBreakdown_(pa.rows, {});
eq([ba.total, ba.eqIn, ba.arb, ba.cash], [100, 0, 60, 40], 'ABSL: a Short in the Long/Short column hedges the stock');
eq(F.fhTitle_([['GOLDETF', '', 'ADITYA BIRLA SUN LIFE GOLD ETF'], ['x']], 1), 'Aditya Birla Sun Life Gold ETF', 'a code like GOLDETF is not a title');
const abJson = '{"AccordionList":[{"ResourceLink":"Monthly Portfolios as on October 31, 2026","pdfUrl":"https://abcscprod.azureedge.net/-/media/bsl/files/resources/monthly-portfolio/2026/31102026_abslmf--monthlydisclosure.zip"},' +
  '{"pdfUrl":"https://abcscprod.azureedge.net/-/media/bsl/files/resources/monthly-portfolio/2026/30092026_abslmf_monthlydisclosure.zip"}]}';
const abF = 'https://abcscprod.azureedge.net/-/media/bsl/files/resources/monthly-portfolio/{YYYY}/{DD}{MM}{YYYY}_abslmf{*}monthlydisclosure.zip';
eq(F.fhLinksIn_(abJson, 'https://mutualfund.adityabirlacapital.com/postlogin/x', abF, oct).map(L => L.url),
   ['https://abcscprod.azureedge.net/-/media/bsl/files/resources/monthly-portfolio/2026/31102026_abslmf--monthlydisclosure.zip'], 'ABSL: this month\'s zip found in the JSON list');
// 16. Baroda BNP: futures inside the table count in its 100% (cash holds the other side); the notes below repeat them
const BH = ['Name of the Instrument', '', 'ISIN', 'Industry / Rating', 'Quantity', 'Market/Fair Value (Rs. in Lacs)', '% to Net Assets'];
const bbArb = [['Baroda BNP Paribas Arbitrage Fund'], ['Monthly Portfolio Statement as on October 31, 2026'], BH,
  ['Equity & Equity related'], ['(a) Listed / awaiting listing on Stock Exchanges'], ['HDFC Bank Limited', '', 'INE040A01034', 'Banks', 100, 600, 0.6],
  ['Sub Total', '', '', '', '', 600, 0.6], ['Total', '', '', '', '', 600, 0.6], ['Derivatives'], ['Index / Stock Futures'],
  ['HDFC Bank Limited November 2026 Future', '', '', '', -100, -606, -0.6], ['Sub Total', '', '', '', '', -606, -0.6], ['Total', '', '', '', '', -606, -0.6],
  ['Reverse Repo / TREPS'], ['Clearing Corporation of India Ltd', '', '', '', '', 50, 0.05], ['Total', '', '', '', '', 50, 0.05],
  ['Net Receivables / (Payables)', '', '', '', '', 956, 0.95], ['GRAND TOTAL', '', '', '', '', 1000, 1], ['Details of Stock Future / Options'],
  ['Long/Short', '', 'Name of the Instrument', 'Industry', 'Quantity.', 'Market/Fair Value (Rs. in Lacs)', '% to NAV.'],
  ['Short', '', 'HDFC Bank Limited_23/11/2026', 'Banks', 100, 606, 0.6], ['Notes & Symbols :-']];
const pb = F.fhParseSheet_(bbArb);
eq(pb.rows.map(r => r.name), ['HDFC Bank Limited', 'HDFC Bank Limited November 2026 Future', 'Clearing Corporation of India Ltd', 'Net Receivables / (Payables)', 'HDFC Bank Limited_23/11/2026'], 'baroda rows');
pb.rows.forEach(h => { h.asset = F.fhAsset_(h); h.w *= 100; }); F.fhHedge_(pb.rows);
const bb1 = F.fhBreakdown_(pb.rows, {});
eq([bb1.total, bb1.eqIn, bb1.arb, bb1.cash], [100, 0, 60, 40], 'baroda: the future in the table nets against cash; the repeat below is not counted twice');
const bbFoc = [['Baroda BNP Paribas Focused Fund'], ['Monthly Portfolio Statement as on October 31, 2026'], BH, ['Equity & Equity related'],
  ['HDFC Bank Limited', '', 'INE040A01034', 'Banks', 100, 900, 0.9], ['Total', '', '', '', '', 900, 0.9], ['Derivatives'], ['Index / Stock Futures'],
  ['Reliance Industries Limited November 2026 Future', '', '', '', 50, 50, 0.05], ['Total', '', '', '', '', 50, 0.05],
  ['Reverse Repo / TREPS'], ['Clearing Corporation of India Ltd', '', '', '', '', 80, 0.08], ['Net Receivables / (Payables)', '', '', '', '', -30, -0.03], ['GRAND TOTAL', '', '', '', '', 1000, 1]];
const pf = F.fhParseSheet_(bbFoc);
pf.rows.forEach(h => { h.asset = F.fhAsset_(h); h.w *= 100; }); F.fhHedge_(pf.rows);
const bb2 = F.fhBreakdown_(pf.rows, {});
eq([bb2.total, bb2.eqIn, bb2.cash, bb2.capNA], [100, 95, 5, 95], 'baroda: a long future counted in the 100% adds to equity');
const bbHtml = '<a href="https://www.barodabnpparibasmf.in/assets/download_documents/BOBBNPMF_Monthly_Portfolio_31-10-2026_20825.xls">Download</a>' +
  '<a href="https://www.barodabnpparibasmf.in/assets/download_documents/YR56_20824.xlsx">Download</a>' +
  '<a href="https://www.barodabnpparibasmf.in/assets/download_documents/BOBBNPMF_Monthly_Portfolio_30-09-2026_20511.xls">Download</a>';
eq(F.fhLinksIn_(bbHtml, 'https://www.barodabnpparibasmf.in/downloads/monthly-portfolio-scheme', 'https://www.barodabnpparibasmf.in/assets/download_documents/BOBBNPMF_Monthly_Portfolio_{DD}-{MM}-{YYYY}_{*}.xls', oct).map(L => L.url),
   ['https://www.barodabnpparibasmf.in/assets/download_documents/BOBBNPMF_Monthly_Portfolio_31-10-2026_20825.xls'], 'baroda: only this month\'s all-schemes file');
eq([F.fhFill_('{FY}', oct, ''), F.fhFill_('{FY}', feb, ''), F.fhFill_('{FY}', { y: 2027, m: 4 }, '')], ['2026-2027', '2027-2028', '2027-2028'], 'financial year');
// 17. Tata: "NET ASSETS" ends the table; shorts sit under the stock's ISIN or as commodities with minus weights; metals by name
const TH = ['NAME OF THE INSTRUMENT', 'YIELD ( IN % )', 'INDUSTRY', 'ISIN CODE', 'QUANTITY', 'MKT VAL(Rs. Lacs)', '% to NAV'];
const ta = [['TATA MULTI ASSET', 'Tata Multi Asset Allocation Fund'], ['Portfolio as on 31-10-26'], TH, ['EQUITY & EQUITY RELATED'], ['A) LISTED/AWAITING LISTING ON STOCK EXCHANGES'],
  ['HDFC BANK LTD', 'NA', 'Banks', 'INE040A01034', 100, 600, 60], ['HDFC BANK LTD^', 'NA', 'Banks', 'INE040A01034', -100, -606, -60.6],
  ['TATA GOLD EXCHANGE TRADED FUND', 'NA', 'Gold', 'INF277KA1976', 1, 50, 5], ['EQUITY & EQUITY RELATED TOTAL', '', '', '', '', 650, 65],
  ['B) INVITS'], ['COMMODITIES & COMMODITIES RELATED'], ['A) Physical Commodities'], ['SILVER (30 KG) COMMODITY', 'NA', 'Precious Metals', '', 1, 40, 4],
  ['B) Listed on Commodities Exchange'], ['COPPER (2500 KGS) COMMODITY^', 'NA', 'Industrial Metals', 'COPPER', 1, 10, 1], ['SILVER (30 KG) COMMODITY^', 'NA', 'Precious Metals', '', -1, -41, -4.1],
  ['DEBT INSTRUMENTS'], ['** 08.83 % LIQUID GOLD SERIES 18 - 20/11/2027 ^^', '8.8', 'CRISIL AAA(SO)', 'INE2R5L15013', 1, 100, 10],
  ['I) REPO', '', '', '', '', 200, 20], ['PORTFOLIO TOTAL', '', '', '', '', 1000, 100], ['NET ASSETS', '', '', '', '', 1000, 100], ['TOTAL BELOW INVESTMENT GRADE', 'NIL']];
const pt = F.fhParseSheet_(ta);
pt.rows.forEach(h => { h.asset = F.fhAsset_(h); }); F.fhHedge_(pt.rows);
eq(pt.rows.map(h => h.asset), ['Equity', 'Derivative', 'Gold', 'Silver', 'Other', 'Derivative', 'Debt', 'Cash'], 'tata assets');
const tb = F.fhBreakdown_(pt.rows, {});
eq([tb.total, tb.eqIn, tb.arb, tb.gold, tb.silver, tb.other, tb.debt, tb.cash], [100, 0, 64.1, 5, -0.1, 1, 10, 20], 'tata split: NET ASSETS not counted; the stock short hedges the stock, the silver short the silver');
const taF = 'https://www.tatamutualfund.com/system/files/{*}/Monthly Portfolio as {*}{Month} {YYYY}{*}.xlsx';
const taHtml = '<a href="/system/files/2026-11/Monthly%20Portfolio%20as%20on%2031st%20October%202026....xlsx">Oct</a>' +
  '<a href="/system/files/2026-10/Monthly%20Portfolio%20as%20on%2030th%20September%202026%20%281%29.xlsx">Sep</a>' +
  '<a href="/system/files/2025-11/Monthly%20Portfolio%20as%2031st%20October%202025.xlsx">Oct 25</a>';
eq(F.fhLinksIn_(taHtml, 'https://www.tatamutualfund.com/schemes-related/portfolio', taF, oct).map(L => L.url),
   ['https://www.tatamutualfund.com/system/files/2026-11/Monthly%20Portfolio%20as%20on%2031st%20October%202026....xlsx'], 'tata: this month\'s file');
eq(F.fhLinksIn_(taHtml, 'https://www.tatamutualfund.com/schemes-related/portfolio', taF, { y: 2026, m: 9 }).length, 1, 'tata: "(1)" in the name is fine');
// 18. UTI: one sheet, schemes one under another; a defaults table with other columns ends a scheme; links from a JSON list
const UH = ['NAME OF THE INSTRUMENT', 'RATING/INDUSTRY', 'QUANTITY', 'MARKET-VALUE', '% TO NAV', '', '', 'ISIN'];
const uti = [['SCHEME CODE002STARTS'], ['UTI MUTUAL FUND'], ['SCHEME: UTI - Unit Linked Insurance Plan'], ['PROVISIONAL AND UNAUDITED PORTFOLIO AS ON 31-OCT-2026'], UH,
  ['EQUITY AND EQUITY RELATED'], ['EQ - ICICI BANK LTD', 'Banks', 10, 600, 60, '', '', 'INE090A01021'], ['TOTAL:', '', '', 600],
  ['DEBT INSTRUMENTS'], UH, ['07.30% GSEC MAT -19/06/2053', 'SOV', 5, 300, 30, '', '', 'IN0020230051'], ['NET CURRENT ASSETS', '', '', 100, 10],
  ['TOTAL : UTI - Unit Linked Insurance Plan', '', '', 1000], ['(a)Details of Default'], ['NAME OF THE SECURITY', 'ISIN NO', 'VALUE AS PER NCA', '%AGE TO NAV', 'Total Amt Due#'],
  ['11.5%URNCD IL&FS TRANNET-20.11.19', 'INE975G08074', 0, 0, 1724.45], ['SCHEME CODE002ENDS'],
  ['SCHEME CODE017STARTS'], ['UTI MUTUAL FUND'], ['SCHEME: UTI Large Cap Fund'], ['PROVISIONAL AND UNAUDITED PORTFOLIO AS ON 31-OCT-2026'], UH,
  ['EQ - HDFC BANK LIMITED', 'Banks', 10, 950, 95, '', '', 'INE040A01034'], ['NET CURRENT ASSETS', '', '', 50, 5], ['TOTAL : UTI Large Cap Fund', '', '', 1000]];
const ub = F.fhBlocks_(uti);
eq(ub.length, 2, 'uti: two schemes in one sheet');
const u1 = F.fhParseSheet_(ub[0]), u2 = F.fhParseSheet_(ub[1]);
eq([u1.name, u1.rows.map(r => r.name), u2.name, u2.rows.length], ['UTI - Unit Linked Insurance Plan', ['EQ - ICICI BANK LTD', '07.30% GSEC MAT -19/06/2053', 'NET CURRENT ASSETS'], 'UTI Large Cap Fund', 2],
   'uti: each scheme read alone; the defaults list below is not');
eq(F.fhBlocks_(ici).length, 1, 'icici: the futures table below is not a new scheme');
const utiJson = '{"rows":[{"doc":"https:\\/\\/d3ce1o48hc5oli.cloudfront.net\\/s3fs-public\\/2026-11\\/uti_mf_scheme_portfolios_31.10.2026_1.zip?VersionId=NvB1"}]}';
eq(F.fhLinksIn_(utiJson, 'https://www.utimf.com/api/get-consolidate-portfolio-disclosure?year=2026&month=October', 'https://d3ce1o48hc5oli.cloudfront.net/s3fs-public/{*}/uti_mf_scheme_portfolios_{DD}.{MM}.{YYYY}{*}.zip', oct).map(L => L.url),
   ['https://d3ce1o48hc5oli.cloudfront.net/s3fs-public/2026-11/uti_mf_scheme_portfolios_31.10.2026_1.zip?VersionId=NvB1'], 'uti: the zip in the JSON list');
// 19. quant: links in a JSON POST answer (\u0027-quoted HTML); a line repeated twice counts once
const qJson = '{"d":"\\u003cul\\u003e\\u003cli\\u003e\\u003ca href=\\u0027/Admin/disclouser/quant_Arbitrage_Fund_30_Oct_2026.xlsx\\u0027 target=\\u0027_blank\\u0027\\u003equant Arbitrage Fund\\u003c/a\\u003e\\u003c/li\\u003e' +
  '\\u003cli\\u003e\\u003ca href=\\u0027/Admin/disclouser/quant_Arbitrage_Fund_30_Sep_2026.xlsx\\u0027\\u003ex\\u003c/a\\u003e\\u003c/li\\u003e\\u003c/ul\\u003e"}';
eq(F.fhLinksIn_(qJson, 'https://quantmutual.com/statutorydisclosures.aspx/displaydisclouser2', 'https://quantmutual.com/Admin/disclouser/quant_{*}_{DD}_{Mon}_{YYYY}.xlsx', oct).map(L => L.url),
   ['https://quantmutual.com/Admin/disclouser/quant_Arbitrage_Fund_30_Oct_2026.xlsx'], 'quant: this month\'s file in the JSON answer');
eq(F.fhFileCode_('https://quantmutual.com/Admin/disclouser/quant_Arbitrage_Fund_30_Oct_2026.xlsx'), F.fhFileCode_('https://quantmutual.com/Admin/disclouser/quant_Arbitrage_Fund_29_Sep_2026.xlsx'), 'quant: same code every month');
const qd = F.fhParseSheet_([['SR', 'ISIN', 'NAME OF THE INSTRUMENT', '', 'INDUSTRY', 'QUANTITY', 'MARKET VALUE(Rs.in Lakhs)', '% to NAV'],
  ['1', 'INE040A01034', 'HDFC Bank Ltd.', '', 'Banks', 10, 90, 90], ['36', 'INCBLO021126', 'TREPS 02-Nov-2026 DEPO 10', '', 'N.A.', 1, 10, 10], ['37', 'INCBLO021126', 'TREPS 02-Nov-2026 DEPO 10', '', 'N.A.', 1, 10, 10],
  ['', '', 'Grand Total', '', '', '', 100, 100]]);
eq(qd.rows.map(r => r.w), [90, 10], 'quant: the repeated TREPS line counts once');
// 20. Sundaram: auto mode over an AjaxPro POST whose answer is HTML inside a JavaScript string
const sunPage = 'POST:https://www.sundarammutual.com/ajax/Modules_Disclosure_Monthly_Fortnightly_Adhoc_Portfolios,App_Web_yzmrzodh.ashx?_method=GetCategory&_session=no?Catid=Monthly';
let sunCall = null;
F.UrlFetchApp = { fetch: (u, o) => { sunCall = [u, o.method, o.payload, o.contentType]; return { getResponseCode: () => 200, getContentText: () =>
  "'<a href=\\'/uploaddir/MonthlyPortfolio/monthlyportfolio_091126174611.xlsx\\' target=\\'_blank\\'>Monthly Portfolio Disclosure Equity & Fund of Funds - Oct 2026</a>" +
  "<a href=\\'/uploaddir/MonthlyPortfolio/monthlyportfolio_091126174648.xlsx\\'>Monthly Portfolio Disclosure Fixed Income - Oct 2026</a>" +
  "<a href=\\'/uploaddir/MonthlyPortfolio/monthlyportfolio_091026155031.xlsx\\'>Monthly Portfolio Disclosure Equity & Fund of Funds - Sep 2026</a>'" }; } };
const sunLinks = F.fhAutoLinks_(sunPage, oct, { log: [] }, 'Sundaram Mutual Fund', []);
eq(sunCall, ['https://www.sundarammutual.com/ajax/Modules_Disclosure_Monthly_Fortnightly_Adhoc_Portfolios,App_Web_yzmrzodh.ashx?_method=GetCategory&_session=no', 'post', 'Catid=Monthly', 'application/x-www-form-urlencoded; charset=UTF-8'], 'sundaram: POST to an address with its own query');
eq(sunLinks.map(L => L.url), ['https://www.sundarammutual.com/uploaddir/MonthlyPortfolio/monthlyportfolio_091126174611.xlsx', 'https://www.sundarammutual.com/uploaddir/MonthlyPortfolio/monthlyportfolio_091126174648.xlsx'], 'sundaram: October\'s two files by their link text');
F.UrlFetchApp = undefined;
// 21. DSP: short futures with no ISIN and no "future" in the name; "Multi Commodity Exchange" is a stock, not a commodity
const dh = [{ name: 'Multi Commodity Exchange Of India Limited', isin: 'INE745G01035', w: 30, head: 'equity | listed' }, { name: 'Reliance Industries Limited', isin: 'INE002A01018', w: 40, head: 'equity | listed' },
  { name: 'Multi Commodity Exchange Of India Limited Nov26', isin: '', w: -30, head: ' | arbitrage' }, { name: 'Reliance Industries Limited', isin: '', w: -40, head: ' | arbitrage' },
  { name: 'TREPS', isin: '', w: 31, head: '' }, { name: 'Net Receivables/Payables', isin: '', w: -1, head: '' }];
dh.forEach(h => { h.qty = null; h.asset = F.fhAsset_(h); });
eq(dh.map(h => h.asset), ['Equity', 'Equity', 'Derivative', 'Derivative', 'Cash', 'Cash'], 'dsp assets');
F.fhHedge_(dh);
const db = F.fhBreakdown_(dh, {});
eq([db.total, db.eqIn, db.arb, db.cash, db.other], [100, 0, 70, 30, 0], 'dsp: both stocks hedged');
eq(['SILVER (30 KG) COMMODITY', 'Gold (995 Purity) ^', 'COPPER (2500 KGS) COMMODITY^', 'Multi Commodity Exchange Of India Limited Nov26', 'GOLD MINI (100 GRAMS) COMMODITY^'].map(x => F.fhMetal_({ name: x, isin: '' })),
   ['silver', 'gold', 'other', '', 'gold'], 'commodity lines');
const dspHtml = '<a href="https://www.dspim.com/media/pages/mandatory-disclosures/portfolio-disclosures/7064cd3e18-1794228730/dsp-monthend-portfolio-as-on-31-october-2026.zip">Portfolio Details as on October 31, 2026</a>' +
  '<a href="https://www.dspim.com/media/pages/mandatory-disclosures/portfolio-disclosures/acd97b0819-1793866155/dsp-isin-debt-portfolio-as-on-31-oct-2026.xlsx">Fortnightly</a>';
eq(F.fhLinksIn_(dspHtml, 'https://www.dspim.com/mandatory-disclosures/portfolio-disclosures', 'https://www.dspim.com/media/pages/mandatory-disclosures/portfolio-disclosures/{*}/dsp-monthend-portfolio-as-on-{D}-{month}-{YYYY}.zip', oct).map(L => L.url),
   ['https://www.dspim.com/media/pages/mandatory-disclosures/portfolio-disclosures/7064cd3e18-1794228730/dsp-monthend-portfolio-as-on-31-october-2026.zip'], 'dsp: the month-end zip only');
// 22. Franklin: each stock's own short future is in a "derivative exposure %" column; the page's links need a "/download" prefix
const frHead = ['ISIN Number', 'Name of the Instrument', 'Industry Classification / Rating', 'Quantity', 'Market Value',
  '% to Net Assets(Hedged & Unhedged)', 'Outstanding position in Derivative Instruments', 'Outstanding derivative exposure as % to net assets', 'YTM'];
const frP = F.fhParseSheet_([['Franklin India Arbitrage Fund'], frHead, ['Equity & Equity related'], ['(a) Listed / awaiting listing on Stock Exchange'],
  ['INE090A01021', 'ICICI Bank Ltd !! ~~', 'Banks', 877100, 11592.63, 6.04, -11657.07, -6.07],
  ['INE040A01034', 'HDFC Bank Ltd', 'Banks', 1569750, 11124.82, 5.79, -5600, -2.9],
  ['INE002A01018', 'Reliance Industries Ltd', 'Petroleum Products', 669000, 7941.03, 4.13, '', ''],
  ['', 'TREPS', '', '', 100, 84.04], ['', 'Net Assets', '', '', '', 100]]);
eq(F.fhHeader_([frHead]).w, 5, 'franklin: the hedged+unhedged column is the weight');
eq(frP.rows.map(h => h.dex), [-6.07, -2.9, null, null], 'franklin: the derivative exposure column is read');
frP.rows.forEach(h => { h.asset = F.fhAsset_(h); });
F.fhHedge_(frP.rows);
const frB = F.fhBreakdown_(frP.rows, {});
eq([frB.total, frB.arb, frB.eqIn, frB.cash], [100, 8.94, 7.02, 84.04], 'franklin: a stock is hedged only up to its own short future');
const frJson = '{"linkdata":[{"dctermsTitle":"ISIN as on 30 October 2026","literatureHref":"/en-in/monthly-portfolio-dsclr/2e3e30ca/Monthly-Portfolio-ISIN-30-Oct-2026.xls"},' +
  '{"literatureHref":"/en-in/monthly-portfolio-dsclr/79c9638b/MF-Monthly-Portfolio-ISIN-30-Sep-2026.xlsx"}]}';
const frF = 'https://www.franklintempletonindia.com/download/en-in/monthly-portfolio-dsclr/{*}/{*}Monthly-Portfolio-ISIN-{DD}-{Mon}-{YYYY}.xlsx';
eq(F.fhLinksIn_(frJson, 'https://www.franklintempletonindia.com/api/literature/v1/responseLitJson?type=report', frF, oct, 'https://www.franklintempletonindia.com/download').map(L => L.url),
   ['https://www.franklintempletonindia.com/download/en-in/monthly-portfolio-dsclr/2e3e30ca/Monthly-Portfolio-ISIN-30-Oct-2026.xls'], 'franklin: BASE: puts the links under /download');
eq(F.fhLinksIn_(frJson, 'https://www.franklintempletonindia.com/api/literature/v1/responseLitJson?type=report', frF, { y: 2026, m: 9 }, 'https://www.franklintempletonindia.com/download').length, 1, 'franklin: September\'s file has another prefix');
// 23. Kotak: the file list is an API whose paths are relative to another host; an FMP series is a scheme name too
const koJson = '{"subHeaderList":[{"subHeaderTitle":"Fortnightly Portfolio as on October 31, 2026","content":"FormsDownloads/Portfolios/Fortnightly-Portfolio-as-on-October-31,-2026/FortnightlyPortfolioOctober312026.xlsx"},' +
  '{"subHeaderTitle":"Consolidated SEBI Portfolio as on October 31, 2026","content":"FormsDownloads/Portfolios/Consolidated-SEBI-Portfolio-as-on-October-2026/ConsolidatedSEBIPortfolioOctober2026.xlsx"},' +
  '{"subHeaderTitle":"Consolidated Portfolio as on September 30, 2026","content":"FormsDownloads/Portfolios/Consolidated-Portfolio-as-on-September-30,-2026/ConsolidatedSEBIPortfolioSeptember2026.xlsx"}]}';
eq(F.fhLinksIn_(koJson, 'https://www.kotakmf.com/api/kotakapi/forms/user/getsubheaderList/417?option=51', 'https://vatseelabs-s3.kotakmf.com/FormsDownloads/Portfolios/{*}/ConsolidatedSEBIPortfolio{Month}{YYYY}.xlsx', oct,
   'https://vatseelabs-s3.kotakmf.com/FormsDownloads').map(L => L.url),
   ['https://vatseelabs-s3.kotakmf.com/FormsDownloads/Portfolios/Consolidated-SEBI-Portfolio-as-on-October-2026/ConsolidatedSEBIPortfolioOctober2026.xlsx'], 'kotak: October\'s consolidated file, not the fortnightly one');
eq(F.fhTitle_([['Portfolio of Kotak FMP Series 304 as on 31-Oct-2026'], ['Name of Instrument', 'ISIN Code']], 1), 'Kotak FMP Series 304', 'kotak: an FMP series is a scheme name');
// 24. HDFC: a file per scheme; a hedged stock's unhedged part is in its own column, and the rest of its weight is arbitrage
const hdHead = ['ISIN', 'Coupon (%)', 'Name Of the Instrument', 'Industry+ /Rating', 'Quantity', 'Market/ Fair Value (Rs. in Lacs.)',
  '% to NAV', 'Yield', '~YTC (AT1/Tier 2 bonds)', 'Derivative\n% to NAV', 'Unhedged\n% to NAV'];
const hdH = F.fhHeader_([hdHead]);
eq([hdH.w, hdH.unh, hdH.dex], [6, 10, 9], 'hdfc: weight, unhedged and derivative columns');
const hdP = F.fhParseSheet_([['HDFC Equity Savings Fund'], hdHead, ['EQUITY & EQUITY RELATED'],
  ['INE040A01034', '', 'HDFC Bank Ltd.', 'Banks', 5713600, 39583.82, 7.27, '', '', 4.53, 2.73],
  ['INE090A01021', '', 'ICICI Bank Ltd.', 'Banks', 100, 500, 2.73, '', '', 0, 2.73],
  ['', '', 'TREPS', '', '', 100, 90], ['', '', 'Net Assets', '', '', '', 100]]);
hdP.rows.forEach(h => { h.asset = F.fhAsset_(h); });
F.fhHedge_(hdP.rows);
eq(hdP.rows.filter(h => h.asset === 'Equity').map(h => F.fhRound_(h.hedged, 2)), [4.54, 0], 'hdfc: only the hedged part of each stock');
const hdB = F.fhBreakdown_(hdP.rows, {});
eq([hdB.total, hdB.arb, hdB.eqIn, hdB.cash], [100, 4.54, 5.46, 90], 'hdfc: equity savings split');
const hdHtml = '<a href="https://files.hdfcfund.com/s3fs-public/2026-11/Monthly%20HDFC%20Value%20Fund%20-%2031%20October%202026.xlsx?VersionId=v1e7">Monthly HDFC Value Fund - 31 October 2026.xlsx</a>' +
  '<a href="https://files.hdfcfund.com/s3fs-public/2026-11/Fortnightly%20HDFC%20Value%20Fund%20-%2031%20October%202026.xlsx">x</a>' +
  '<a href="https://files.hdfcfund.com/s3fs-public/2026-10/Monthly%20HDFC%20Value%20Fund%20-%2030%20September%202026.xlsx">y</a>';
const hdF = 'https://files.hdfcfund.com/s3fs-public/{*}/Monthly {*} - {DD} {Month} {YYYY}.xlsx';
eq(F.fhLinksIn_(hdHtml, 'https://www.hdfcfund.com/statutory-disclosure/portfolio/monthly-portfolio', hdF, oct).map(L => L.url),
   ['https://files.hdfcfund.com/s3fs-public/2026-11/Monthly%20HDFC%20Value%20Fund%20-%2031%20October%202026.xlsx?VersionId=v1e7'], 'hdfc: October\'s monthly file, keeping its version query');
eq(F.fhFileCode_('https://files.hdfcfund.com/s3fs-public/2026-11/Monthly%20HDFC%20Value%20Fund%20-%2031%20October%202026.xlsx?VersionId=v1e7'),
   F.fhFileCode_('https://files.hdfcfund.com/s3fs-public/2026-10/Monthly%20HDFC%20Value%20Fund%20-%2030%20September%202026.xlsx'), 'hdfc: same code every month');
// 25. HSBC: the fund house, the scheme and its description share one cell; two repo deals of the same size are not one line twice
const hsCell = 'HSBC Mutual Fund\r\nHSBC Banking and PSU Debt Fund\r\n(An open ended debt scheme primarily investing in debt instruments of banks, Public Sector Undertakings, ' +
  'Public Financial Institutions and Municipal Bonds. A relatively high interest rate risk and moderate credit risk.)';
eq(F.fhTitle_([[hsCell], ['Name of the Instrument', 'ISIN']], 1), 'HSBC Banking and PSU Debt Fund', 'hsbc: the scheme line inside a one-cell title block');
eq(F.fhTitle_([['HSBC Mutual Fund'], ['HSBC Banking and PSU Debt '], ['Name', 'ISIN']], 2), 'HSBC Banking and PSU Debt', 'hsbc: a scheme without the word "Fund", under the fund house');
const hsP = F.fhParseSheet_([['HSBC Mutual Fund\r\nHSBC Overnight Fund'], ['Name of the Instrument', 'ISIN', 'Rating/Industries', 'Quantity', 'Market Value', 'Percentage to Net Assets'],
  ['182 Days Treasury Bill 12-Nov-2026', 'IN002026Y063', 'SOVEREIGN', 10000000, 9982.94, 0.0173],
  ['Treps', '', '', '', 93233.9, 0.1613],
  ['Reverse Repos', '', '', '', 266379.06, 0.4608],
  ['Reverse Repos', '', '', '', 100032.23, 0.173],
  ['Reverse Repos', '', '', '', 100031.33, 0.173],
  ['Net Current Assets', '', '', '', 958.07, 0.0017],
  ['Total Net Assets as on 31-October-2026', '', '', '', 578094.05, 1]]);
eq([hsP.name, hsP.rows.length], ['HSBC Overnight Fund', 6], 'hsbc: both repo deals kept');
hsP.rows.forEach(h => { h.asset = F.fhAsset_(h); h.w *= 100; });
F.fhHedge_(hsP.rows);
near(F.fhBreakdown_(hsP.rows, {}).total, 98.71, 'hsbc: both repo weights counted');
const hsHtml = '<a href="-/media/files/attachments/india/mutual-funds/portfolios/document-31102026/hsbc-arbitrage-fund-31-oct-2026">HSBC Arbitrage Fund 31 October 2026</a>' +
  '<a href="-/media/files/attachments/india/mutual-funds/portfolios/document-30092026/hsbc-arbitrage-fund-30-sep-2026">HSBC Arbitrage Fund 30 September 2026</a>';
const hsF = 'https://www.assetmanagement.hsbc.co.in/{*}/media/files/attachments/india/mutual-funds/portfolios/document-{DD}{MM}{YYYY}/{*}-{DD}-{Mon}-{YYYY}';
eq(F.fhLinksIn_(hsHtml, 'https://www.assetmanagement.hsbc.co.in/en/mutual-funds/investor-resources/information-library', hsF, oct).map(L => L.url),
   ['https://www.assetmanagement.hsbc.co.in/en/mutual-funds/investor-resources/-/media/files/attachments/india/mutual-funds/portfolios/document-31102026/hsbc-arbitrage-fund-31-oct-2026'],
   'hsbc: October\'s link, which has no file extension');
eq(F.fhFileCode_('https://x/-/media/files/attachments/india/mutual-funds/portfolios/document-31102026/hsbc-arbitrage-fund-31-oct-2026'), 'hsbc-arbitrage-fund', 'hsbc: same code every month');
// 26. Quantum: one workbook a month behind a guid; the address under the fund house's name is not a scheme
const qt = [['Quantum Mutual Fund'], [''], ['Quantum Asset Management Company Private Ltd'],
  ['Registered Office: 1st Floor, Apeejay House, 3 Dinshaw Vachha Road, Churchgate, Mumbai 400 020'], ['Toll Free Helpline.: 1800 22 3863'], [''],
  ['Quantum Flexi Cap Fund (An open ended dynamic equity scheme investing across large cap, mid cap, small cap stocks)'], [''],
  ['Monthly Portfolio Statement of the Quantum Flexi Cap Fund as on October 31, 2026'], ['Name of Instrument', 'ISIN', '% to Net Assets']];
eq(F.fhTitle_(qt, 9), 'Quantum Flexi Cap Fund', 'quantum: the scheme, not the registered office');
const quHtml = '<a href="https://www.quantumamc.com/FileCDN/FactSheet/6ff21268-af57-4c89-9a67-476a7db6ff50.xlsx">October 2026 - All Funds</a>';
eq(F.fhLinksIn_(quHtml, 'https://www.quantumamc.com/portfolio/combined/-1/1/2026/10', 'https://www.quantumamc.com/FileCDN/FactSheet/{*}.xlsx', oct).map(L => L.url),
   ['https://www.quantumamc.com/FileCDN/FactSheet/6ff21268-af57-4c89-9a67-476a7db6ff50.xlsx'], 'quantum: the month\'s file, found through a page that filters by month');
eq(F.fhFill_('https://www.quantumamc.com/portfolio/combined/-1/1/{YYYY}/{M}', oct, ''), 'https://www.quantumamc.com/portfolio/combined/-1/1/2026/10', 'quantum: the page address for the month');
// 27. Invesco: the month is the JSON field name beside the link, and a gold ETF's bars have no ISIN
const ivJson = '[{"Name":"Invesco India ELSS Tax Saver Fund",' +
  '"SepUrl":"https://www.invescomutualfund.com/docs/default-source/completes-monthly-holding/elss-tax-saver0fbb.xlsx?sfvrsn=18539ac2_0",' +
  '"OctUrl":"https://www.invescomutualfund.com/docs/default-source/completes-monthly-holding/elss-tax-saver8da0.xlsx?sfvrsn=c6ec10cd_1",' +
  '"NovUrl":"https://www.invescomutualfund.com/docs/default-source/completes-monthly-holding/elss-tax-saver9721.xlsx?sfvrsn=80c99dc2_0"}]';
const ivF = 'https://www.invescomutualfund.com/docs/default-source/completes-monthly-holding/{*}.xlsx';
const ivPage = 'https://www.invescomutualfund.com/api/CompleteMonthlyHoldings?year=2026&classification=equity';
eq(F.fhLinksIn_(ivJson, ivPage, ivF, oct, '', true).map(L => L.url),
   ['https://www.invescomutualfund.com/docs/default-source/completes-monthly-holding/elss-tax-saver8da0.xlsx?sfvrsn=c6ec10cd_1'], 'invesco: the month named just before the link');
eq(F.fhLinksIn_(ivJson, ivPage, ivF, oct, '', false).length, 3, 'invesco: without NEAR every month would be taken');
const ivGold = [['RGOLDETF', 'INVESCO MUTUAL FUND'], ['Invesco India Gold Exchange Traded Fund'],
  ['', 'Name of the Instrument', 'Quantity(in Kgs)', 'Market/Fair Value (Rs. in Lakhs)', '% to Net Assets', 'YTM'],
  ['', 'Gold'], ['GOLD100', 'GOLD .995 1KG BAR - Mumbai', 511, 71453.13, 98.19, 0], ['', 'Sub Total', '', 71453.13, 98.19],
  ['', 'TREPS / Reverse Repo'], ['TRP_021126', 'Triparty Repo', '', 53.79, 0.07],
  ['', 'Net Receivables / (Payables)', '', 1263.61, 1.74], ['', 'GRAND TOTAL', '', 72770.53, 100]];
const ivP = F.fhParseSheet_(ivGold);
eq(ivP.name, 'Invesco India Gold Exchange Traded Fund', 'invesco gold: scheme name');
ivP.rows.forEach(h => { h.asset = F.fhAsset_(h); });
eq(ivP.rows.map(h => h.asset), ['Gold', 'Cash', 'Cash'], 'invesco gold: bars with no ISIN are gold');
F.fhHedge_(ivP.rows);
eq([F.fhBreakdown_(ivP.rows, {}).gold, F.fhBreakdown_(ivP.rows, {}).total], [98.19, 100], 'invesco gold: 98.19% gold');
// 28. Mirae: a JSON POST list, the month inside each file's name; a bracket that belongs to the scheme's name is kept
eq(F.fhTitle_([['Mirae Asset BSE LargeMid (60:40) Stable Dividend Yield Index Fund'], ['Name', 'ISIN', '% to Net Assets']], 1),
   'Mirae Asset BSE LargeMid (60:40) Stable Dividend Yield Index Fund', 'mirae: "(60:40)" is part of the name');
eq(F.fhTitle_([['Quantum Flexi Cap Fund (An open ended dynamic equity scheme investing across large cap, mid cap, small cap stocks)'], ['Name', 'ISIN', '% to Net Assets']], 1),
   'Quantum Flexi Cap Fund', 'the scheme description in brackets is still dropped');
const miJson = '{"Data":[{"Title":"Portfolio Details as on 31st October 2026 for Mirae Asset Flexi Cap Fund","URL":"/docs/default-source/portfolios/mafcf_oct2026.xlsx"},' +
  '{"Title":"Portfolio Details as on 30th September 2026 for Mirae Asset Flexi Cap Fund","URL":"/docs/default-source/portfolios/mafcf_sept2026.xlsx"},' +
  '{"Title":"Fortnightly Portfolio Disclosure as on 15th November 2026","URL":"/docs/default-source/portfolios/mabpf_15112026.xlsx"}]}';
eq(F.fhLinksIn_(miJson, 'https://www.miraeassetmf.co.in/AjaxService/GetDownloadsData', 'https://www.miraeassetmf.co.in/docs/default-source/portfolios/{*}_{mon}{YYYY}.xlsx', oct).map(L => L.url),
   ['https://www.miraeassetmf.co.in/docs/default-source/portfolios/mafcf_oct2026.xlsx'], 'mirae: October only, not September or the fortnightly file');
// 29. Edelweiss: "Portfolio statement of X as on" names the scheme even when X has no "Fund" in it
eq(F.fhTitle_([['PORTFOLIO STATEMENT OF EDELWEISS NIFTY PSU BOND PLUS SDL APR 2027 50 50 INDEX AS ON OCTOBER 31, 2026'], ['Name', 'ISIN', '% to Net Assets']], 1),
   'Edelweiss Nifty PSU Bond Plus SDL Apr 2027 50 50 Index', 'edelweiss: an index scheme with no "Fund" in its name');
// 30. Bank of India: a JSON-in-JSON POST answer; the month is spelt in full one month and short the next
const boiJson = '{"d":"{\\"Documents\\":[{\\"DocName\\":\\"MONTHLY-PORTFOLIO - 31-OCTOBER-2026\\",\\"FolderUrl\\":\\"https:\\/\\/www.boimf.in\\/docs\\/default-source\\/investorcorner\\/monthly-portfolio\\/monthly-portfolio---31-october-2026.xlsx?sfvrsn=3af3c327_3\\"},' +
  '{\\"DocName\\":\\"MONTHLY-PORTFOLIO - 30-SEP-2026\\",\\"FolderUrl\\":\\"https:\\/\\/www.boimf.in\\/docs\\/default-source\\/investorcorner\\/monthly-portfolio\\/monthly-portfolio---30-sep-2026.xlsx?sfvrsn=8dbd0a0e_3\\"}]}"}';
const boiF = 'https://www.boimf.in/docs/default-source/investorcorner/monthly-portfolio/monthly-portfolio---{DD}-{mon}-{YYYY}.xlsx';
eq(F.fhLinksIn_(boiJson, 'https://www.boimf.in/AjaxService.asmx/GetDocuments', boiF, oct).map(L => L.url),
   ['https://www.boimf.in/docs/default-source/investorcorner/monthly-portfolio/monthly-portfolio---31-october-2026.xlsx?sfvrsn=3af3c327_3'], 'boi: "october" in full matches {mon}');
eq(F.fhLinksIn_(boiJson, 'https://www.boimf.in/AjaxService.asmx/GetDocuments', boiF, { y: 2026, m: 9 }).map(L => L.url),
   ['https://www.boimf.in/docs/default-source/investorcorner/monthly-portfolio/monthly-portfolio---30-sep-2026.xlsx?sfvrsn=8dbd0a0e_3'], 'boi: "sep" short also matches {mon}');
// 31. PGIM: the file names have spaces, so the links are only found inside their quotes
const pgJson = '{"data":[{"tabName":"Equity","content":[' +
  '{"pdfPath":"https://www.pgimindia.com/api/v1/brochure/about-us/image/PGIM INDIA SMALL CAP FUND Oct 2026.xlsx","dateMonthYear":"31 October 2026"},' +
  '{"pdfPath":"https://www.pgimindia.com/api/v1/brochure/about-us/image/PGIM INDIA SMALL CAP FUND Sep 2026.xlsx","dateMonthYear":"30 September 2026"}]}]}';
const pgF = 'https://www.pgimindia.com/api/v1/brochure/about-us/image/{*} {Mon} {YYYY}.xlsx';
eq(F.fhLinksIn_(pgJson, 'https://www.pgimindia.com/api/v1/brochure/published/disclosure', pgF, oct).map(L => L.url),
   ['https://www.pgimindia.com/api/v1/brochure/about-us/image/PGIM INDIA SMALL CAP FUND Oct 2026.xlsx'], 'pgim: a link with spaces, October only');
eq(F.fhSafeUrl_('https://www.pgimindia.com/api/v1/brochure/about-us/image/PGIM INDIA SMALL CAP FUND Oct 2026.xlsx'),
   'https://www.pgimindia.com/api/v1/brochure/about-us/image/PGIM%20INDIA%20SMALL%20CAP%20FUND%20Oct%202026.xlsx', 'pgim: spaces encoded for the download');
// 32. Motilal Oswal: the file sits in the folder of the month after the one it covers
const mlJson = '{"results":[{"path":"/content/dam/motilal-mf/downloads/mf/month-end-portfolio/2026/nov/Copy of Fortnightly Portfolio Report 31st Oct 2026.xlsx"},' +
  '{"path":"/content/dam/motilal-mf/downloads/mf/month-end-portfolio/2026/nov/Scheme Portfolio Details October 2026.xlsx"},' +
  '{"path":"/content/dam/motilal-mf/downloads/mf/month-end-portfolio/2026/oct/Scheme Portfolio Details September 2026.xlsx"}]}';
eq(F.fhLinksIn_(mlJson, 'https://www.motilaloswalmf.com/content/aem-cloud-dept-backend-motilal-oswal/api/search-documents.json?year=&category=month%20end%20portfolio',
   'https://www.motilaloswalmf.com/content/dam/motilal-mf/downloads/mf/month-end-portfolio/{*}/Scheme Portfolio Details {Month} {YYYY}.xlsx', oct).map(L => L.url),
   ['https://www.motilaloswalmf.com/content/dam/motilal-mf/downloads/mf/month-end-portfolio/2026/nov/Scheme Portfolio Details October 2026.xlsx'],
   'motilal: October\'s month-end file, not the fortnightly one beside it');
// 33. 360 ONE: the month is in the file name, which ends in a hash; older years must not match
const oneHtml = ['IN_MF_MONTHLY_PORTFOLIO_Oct2026_Final_fd3f005584.xlsx', 'IN_MF_MONTHLY_PORTFOLIO_Sep2026_Final_fc91906e39.xls',
  'IN_MF_MONTHLY_PORTFOLIO_Oct2025_0cdb896b7c.xls', 'IR_360_ONE_Mutual_Fund_01122026_4cf2ebc2f9.xlsx'].map(f => '"https://x-docket.360.one/' + f + '"').join(',');
eq(F.fhLinksIn_(oneHtml, 'https://www.360.one/asset/mutual-funds/downloads/', 'https://x-docket.360.one/IN_MF_MONTHLY_PORTFOLIO_{Mon}{YYYY}{*}.xlsx', oct).map(L => L.url),
   ['https://x-docket.360.one/IN_MF_MONTHLY_PORTFOLIO_Oct2026_Final_fd3f005584.xlsx'], '360 one: this October, not last October');
// 34. Union: a file per scheme in a folder named for the month
const unHtml = ['https://www.unionmf.com/docs/default-source/funddetail-downloads/fund-portfolio/october-2026/monthly-portfolio-report-union-liquid-fund-31-10-2026.xlsx',
  'https://www.unionmf.com/docs/default-source/funddetail-downloads/fund-portfolio/september-2026/monthly-portfolio-report-union-liquid-fund-30-09-2026.xlsx'].map(u => '"' + u + '"').join(',');
eq(F.fhLinksIn_(unHtml, 'https://www.unionmf.com/about-us/downloads/monthly-portfolio',
   'https://www.unionmf.com/docs/default-source/{*}/{month}-{YYYY}/monthly-portfolio-report-{*}-{DD}-{MM}-{YYYY}.xlsx', oct).length, 1, 'union: October only');
// 35. Groww: the fund house's own code sits in front of the scheme name, and some schemes are called "Index", not "Fund"
eq(F.fhTitle_([['IB19-Groww Banking & Financial Services Fund'], ['ISIN', 'Name of Instrument', '% To Net Assets']], 1),
   'Groww Banking & Financial Services Fund', 'groww: the "IB19-" code is dropped');
eq(F.fhTitle_([['IB31-Groww Nifty India Railways PSU Index'], ['ISIN', 'Name of Instrument', '% To Net Assets']], 1),
   'Groww Nifty India Railways PSU Index', 'groww: an index scheme with no "Fund" in its name');
const grHtml = ['https://assets-netstorage.growwmf.in/compliance_docs/Statutory%20Disclosure/Portfolio/2026%20-2027/Monthly%20Portfolio-%20Oct%2031%202026.xlsx',
  'https://assets-netstorage.growwmf.in/compliance_docs/Statutory%20Disclosure/Portfolio/2026%20-2027/Monthly%20Portfolio-%20Sep%2030%202026.xlsx'].map(u => '"' + u + '"').join(',');
eq(F.fhLinksIn_(grHtml, 'https://growwmf.in/statutory-disclosure/portfolio',
   'https://assets-netstorage.growwmf.in/compliance_docs/Statutory Disclosure/Portfolio/{*}/Monthly Portfolio- {Mon} {DD}{*}{YYYY}.xlsx', oct).length, 1, 'groww: October only');
// 36. Bandhan: a file per scheme in the news feed; the fortnightly file of the same month is dated the 15th, so "EOM" keeps it out
const bdOct = 'https://storage.googleapis.com/nonprod-static-assets-121to59kaawfgfi7bol/2026/11/85020673-bandhan-nifty-50-index-fund_b5895636-0a0b-4792-8f10-dfb7f4e84973_31-october-2026.xlsx';
const bdFort = 'https://storage.googleapis.com/nonprod-static-assets-121to59kaawfgfi7bol/2026/11/d_b782be9e-65ae-4778-8968-5c414670581d_15-october-2026.xlsx';
const bdSep = 'https://storage.googleapis.com/nonprod-static-assets-121to59kaawfgfi7bol/2026/10/22afdf36-bandhan-elss-tax-saver-fund_52c4e_30-september-2026.xlsx';
const bdJson = JSON.stringify({ data: [{ url: bdOct }, { url: bdFort }, { url: bdSep }] });
const bdF = 'https://storage.googleapis.com/nonprod-static-assets-121to59kaawfgfi7bol/{*}/{*}{DD}-{month}-{YYYY}.xlsx';
const bdPage = 'https://cmsnew.bandhanmutual.com/wp-json/finance-api/v1/posts/monthly-portfolios?page=1';
eq(F.fhLinksIn_(bdJson, bdPage, bdF, oct, '', false, true).map(L => L.url), [bdOct], 'bandhan: October month-end only, not the 15th and not September');
eq(F.fhLinksIn_(bdJson, bdPage, bdF, oct).map(L => L.url).length, 2, 'bandhan: without EOM the fortnightly file would come too');
eq(F.fhLinksIn_(bdJson, bdPage, bdF, { y: 2026, m: 9 }, '', false, true).map(L => L.url), [bdSep], 'bandhan: September picks its own month-end file');
const bdSeed = HOUSES.filter(h => h.id === 'bandhan')[0];
eq(!!bdSeed && / EOM$/.test(bdSeed.page), true, 'bandhan: the seed asks for EOM');
eq(bdSeed.page.split(/\s+/).length, 31, 'bandhan: 30 feed pages are read, enough to reach the month-end batch');
// 37. Helios: monthly and fortnightly files sit side by side in the same folder, told apart by the word in the name
const heHtml = ['https://www.heliosmf.in/wp-content/uploads/2026/11/helios-small-cap-fund-monthly-portfolio-as-on-31st-october-2026.xlsx',
  'https://www.heliosmf.in/wp-content/uploads/2026/11/helios-overnight-fund-fortnightly-portfolio-as-on-31st-october-2026.xls',
  'https://www.heliosmf.in/wp-content/uploads/2026/11/helios-flexi-cap-fund-monthly-portfolio-as-on-30th-september-2026.xlsx'].map(u => '"' + u + '"').join(',');
const heF = 'https://www.heliosmf.in/wp-content/uploads/{*}/{*}monthly-portfolio-as-on-{Dth}-{month}-{YYYY}.xlsx';
eq(F.fhLinksIn_(heHtml, 'https://www.heliosmf.in/portfolio-disclosure/', heF, oct).map(L => L.url),
   ['https://www.heliosmf.in/wp-content/uploads/2026/11/helios-small-cap-fund-monthly-portfolio-as-on-31st-october-2026.xlsx'],
   'helios: October\'s monthly file, not the fortnightly one or September\'s');
eq(F.fhLinksIn_(heHtml, 'https://www.heliosmf.in/portfolio-disclosure/', heF, { y: 2026, m: 9 }).length, 1, 'helios: September picks its own file');
// 38. Samco: two file names for one fund house, written as "A | B"; the fortnightly files must stay out of both
const saB = 'https://media.samcomf.com/scomamc/amc_documents/';
const saHtml = ['IN_MF_MONTHLY_PORTFOLIO_October_2026_Samco_Flexicap_Fund_1794226836.xlsx',
  'IN_MF_Portfolio_Monthly_Fortnightly_OvernightFund_31102026_1793705979.xlsx',
  'IN_MF_Portfolio_Fortnightly_OvernightFund_15112026_1794993275.xlsx',
  'IN_MF_FORTNIGHTLY_Portfolio_Overnight_15102026_1792406384.xlsx',
  'IN_MF_MONTHLY_PORTFOLIO_September_2026_SamcoLargeCapFund_1791.xlsx'].map(f => '"' + saB + f + '"').join(',');
const saF = saB + 'IN_MF_MONTHLY_PORTFOLIO_{Month}_{YYYY}_{*}.xlsx | ' + saB + 'IN_MF_Portfolio_Monthly_Fortnightly_{*}_{DD}{MM}{YYYY}_{*}.xlsx';
eq(F.fhLinksIn_(saHtml, 'https://www.samcomf.com/StatutoryDisclosure', saF, oct).map(L => L.url.split('/').pop()),
   ['IN_MF_MONTHLY_PORTFOLIO_October_2026_Samco_Flexicap_Fund_1794226836.xlsx',
    'IN_MF_Portfolio_Monthly_Fortnightly_OvernightFund_31102026_1793705979.xlsx'], 'samco: both file names for October, no fortnightly ones');
eq(F.fhLinksIn_(saHtml, 'https://www.samcomf.com/StatutoryDisclosure', saF, { y: 2026, m: 9 }).length, 1, 'samco: September has only the one file here');
// 39. Unifi: "MP-" is the monthly file, "FN-" the fortnightly one, both in the same folder
const unB = 'https://unifimf.com/wp-content/uploads/fund-sheets/';
const unHtml2 = ['MP-Unifi-Flexi-Cap-Fund-31102026.xlsx', 'FN-Unifi-Liquid-Fund-31102026.xlsx',
  'FN-Unifi-Liquid-Fund-15102026.xls', 'MP-Unifi-Flexi-Cap-Fund-30092026.xlsx'].map(f => '"' + unB + f + '"').join(',');
eq(F.fhLinksIn_(unHtml2, 'https://unifimf.com/statutorydocuments/', unB + 'MP-{*}-{DD}{MM}{YYYY}.xlsx', oct).map(L => L.url.split('/').pop()),
   ['MP-Unifi-Flexi-Cap-Fund-31102026.xlsx'], 'unifi: October\'s monthly file only');
// 40. Zerodha: the sheet names the scheme as "...STATEMENT OF <scheme> FOR <month>", and the file names carry spaces
eq(F.fhTitle_([['', '', 'ZERODHA CASE MUTUAL FUND (FORMERLY KNOWN AS ZERODHA MUTUAL FUND)'],
  ['', '', 'MONTHLY PORTFOLIO STATEMENT OF ZERODHA CASE NIFTY 50 INDEX FUND FOR OCTOBER 2026'],
  ['', '', 'Name of the Instrument', 'ISIN']], 3), 'Zerodha Case Nifty 50 Index Fund', 'zerodha: "statement of X for October" names the scheme');
eq(F.fhTitle_([['Portfolio statement of Edelweiss Liquid Fund as on October 31, 2026'], ['ISIN', '% to Net Assets']], 1),
   'Edelweiss Liquid Fund', 'the older "as on" wording still works');
const zeB = 'https://assets.zerodhafundhouse.com/statutory-reports/portfolio-disclosures/';
const zeHtml = ['ZNFTY - Monthly Portfolio October 2026.xlsx', 'ZE100- Monthly Portfolio October 2026.xlsx',
  'ZNFTY - Monthly Portfolio September 2026.xlsx'].map(f => '"' + zeB + encodeURI(f) + '"').join(',');
eq(F.fhLinksIn_(zeHtml, 'https://www.zerodhacasefunds.com/resources/disclosures/portfolio-disclosures',
   zeB + '{*}Monthly Portfolio {Month} {YYYY}.xlsx', oct).length, 2, 'zerodha: both October files, spaced dash or not');
// 41. Capitalmind: some months put the day in the file name as well, and the fortnightly files must stay out
const cmHtml = ['/uploads/CMFLEXI_Monthly_Portfolio_Disclosure_October_2026_d02f06206d.xlsx',
  '/uploads/CMARB_Monthly_Portfolio_Disclosure_August_31_2026_305f4f8af1.xlsx',
  '/uploads/CMLIQ_Monthly_Portfolio_Disclosure_September_2026_2b33248f98.xlsx',
  '/uploads/CMFLEXI_Fortnightly_Portfolio_Disclosure_October_15_2026_aaa.xlsx'].map(u => '"' + u + '"').join(',');
const cmF = 'https://capitalmindmf.com/uploads/{*}Monthly_Portfolio_Disclosure_{Month}_{*}{YYYY}_{*}.xlsx';
eq(F.fhLinksIn_(cmHtml, 'https://capitalmindmf.com/statutory-disclosures.html', cmF, oct).map(L => L.url.split('/').pop()),
   ['CMFLEXI_Monthly_Portfolio_Disclosure_October_2026_d02f06206d.xlsx'], 'capitalmind: October\'s monthly file only');
eq(F.fhLinksIn_(cmHtml, 'https://capitalmindmf.com/statutory-disclosures.html', cmF, { y: 2026, m: 8 }).map(L => L.url.split('/').pop()),
   ['CMARB_Monthly_Portfolio_Disclosure_August_31_2026_305f4f8af1.xlsx'], 'capitalmind: a month that carries the day too');
// 42. Trust: the file name is only an upload stamp, so the month comes from "as on 31.10.2026" in the record before it
const trJson = '{"resultSetObject":null,"resultSetArray":[' +
  '{"title":"TRUSTMF Monthly Portfolio Report as on 31.10.2026","uploaddate":"11/9/2026 12:00:00 AM","slug":"trustmf-monthly-portfolio-report-as-on-31102026","fileurl":"https://trustmf.com/Content/2026/11/Monthly Port_20261109132549.xlsx","disclosuretypes":"35"},' +
  '{"title":"TRUSTMF Monthly Portfolio Report as on 30.09.2026","uploaddate":"10/9/2026 12:00:00 AM","slug":"trustmf-monthly-portfolio-report-as-on-30092026","fileurl":"https://trustmf.com/Content/2026/10/Monthly Port_20261009132916.xlsx","disclosuretypes":"35"}]}';
const trF = 'https://trustmf.com/Content/{*}/Monthly Port_{*}.xlsx';
const trPage = 'https://www.trustmf.com/api/api/Trust/GetData';
eq(F.fhLinksIn_(trJson, trPage, trF, oct, '', 200).map(L => L.url.split('/').pop()),
   ['Monthly Port_20261109132549.xlsx'], 'trust: October from the dotted date in the title');
eq(F.fhLinksIn_(trJson, trPage, trF, { y: 2026, m: 9 }, '', 200).map(L => L.url.split('/').pop()),
   ['Monthly Port_20261009132916.xlsx'], 'trust: September picks its own record');
eq(F.fhLinksIn_(trJson, trPage, trF, { y: 2026, m: 11 }, '', 200).length, 0, 'trust: November is not published, and the upload date must not pass for it');
eq(F.fhLinksIn_(trJson, trPage, trF, oct, '', 40).length, 0, 'trust: the default 40-character window is too short to reach the title');
// 43. NJ: the file name is in the link's query string, so it must not be stripped before matching
const njHtml = ['NJ-MF-Monthly-Portfolio-NJOVERFD-October-2026-20261109050849.XLS',
  'NJ-MF-Monthly-Portfolio-NJFCP-October-2026-20261109050759.XLS',
  'NJ-MF-Monthly-Portfolio-NJFCP-September-2026-20261009050759.xlsx']
  .map(f => '<a href="viewfile.php?file=' + f + '">x</a>').join('');
const njF = 'https://downloads.njmutualfund.com/viewfile.php?file=NJ-MF-Monthly-Portfolio-{*}-{Month}-{YYYY}-{*}.xlsx';
const njLinks = F.fhLinksIn_(njHtml, 'https://downloads.njmutualfund.com/njmf_download.php?nme=127', njF, oct);
eq(njLinks.length, 2, 'nj: both October files, kept apart although their paths are identical');
eq(/NJOVERFD/.test(njLinks[0].url) && /NJFCP/.test(njLinks[1].url), true, 'nj: each scheme keeps its own link');
eq(F.fhLinksIn_(njHtml, 'https://downloads.njmutualfund.com/njmf_download.php?nme=127', njF, { y: 2026, m: 9 }).length, 1, 'nj: September has one');
eq(F.fhLinksIn_('"https://www.unionmf.com/docs/x/october-2026/monthly-portfolio-report-a-31-10-2026.xlsx?sfvrsn=1"',
   'https://www.unionmf.com/about-us/downloads/monthly-portfolio',
   'https://www.unionmf.com/docs/{*}/{month}-{YYYY}/monthly-portfolio-report-{*}-{DD}-{MM}-{YYYY}.xlsx', oct).length, 1,
   'a query after a real .xlsx path is still ignored');
// 44. Old Bridge: "Sept" for September, and the half-yearly financials in the same folder must stay out
const obHtml = ['/uploads/OBMF_Flexi_Cap_Portfolio_Oct_26_394d44fbd0.xlsx', '/uploads/OBMF_Arbitrage_Portfolio_Oct_26_d1c0c846d3.xlsx',
  '/uploads/OBMF_Flexi_Cap_Portfolio_Sept_26_0cfdd46aac.xlsx', '/uploads/OBMF_Half_Yearly_Financials_Sept_26_d321798b04.xlsx',
  '/uploads/HY_OBMF_Portfolio_March26_4d69f7c64f.xlsx'].map(u => '"' + u + '"').join(',');
const obF = 'https://www.oldbridgemf.com/uploads/OBMF_{*}_Portfolio_{Mon}_{YY}_{*}.xlsx';
eq(F.fhLinksIn_(obHtml, 'https://www.oldbridgemf.com/statutory-disclosures.html', obF, oct).length, 2, 'old bridge: both October files');
eq(F.fhLinksIn_(obHtml, 'https://www.oldbridgemf.com/statutory-disclosures.html', obF, { y: 2026, m: 9 }).map(L => L.url.split('/').pop()),
   ['OBMF_Flexi_Cap_Portfolio_Sept_26_0cfdd46aac.xlsx'], 'old bridge: "Sept" matches September, the financials do not');
// 45. The Wealth Company: the file name carries no month, so it comes from the record about 255 characters before it
const wcRec = (scheme, when, file) => '{"uploadDate":"2026-11-09","createdAt":"2026-11-09T12:21:51.367Z","id":3383,"documentId":"emmltilx5p31b5wiozjgavyw",' +
  '"name":"Monthly - The Wealth Company ' + scheme + ' Fund - ' + when + '\\n","download_category_level_2_picker":"48","updatedAt":"2026-11-09T12:21:52.627Z",' +
  '"publishedAt":"2026-11-09T12:21:52.653Z","email_trigger":null,"attachment":{"id":6765,"documentId":"jsv3oyrfprjb2zryonnsbrpr","url":"/uploads/Monthly_Portfolio_' + file + '.xlsx"}}';
const wcHtml = '[' + [wcRec('Arbitrage', 'Oct 31, 2026', 'Arbitrage_dea36043d0'), wcRec('Liquid', 'Oct 31, 2026', 'Liquid_5c86f73dd8'),
  wcRec('Arbitrage', 'Sep 30, 2026', 'Arbitrage_49f61aa67c')].join(',') + ']';
const wcF = 'https://www.wealthcompanyamc.in/uploads/Monthly_Portfolio_{*}.xlsx';
const wcPage = 'https://www.wealthcompanyamc.in/literature-forms/portfolio-documents/monthly/';
eq(F.fhLinksIn_(wcHtml, wcPage, wcF, oct, '', 300).map(L => L.url.split('_').pop()), ['dea36043d0.xlsx', '5c86f73dd8.xlsx'], 'wealth company: October\'s two files');
eq(F.fhLinksIn_(wcHtml, wcPage, wcF, { y: 2026, m: 9 }, '', 300).map(L => L.url.split('_').pop()), ['49f61aa67c.xlsx'], 'wealth company: September picks its own');
eq(F.fhTitle_([['THE WEALTH COMPANY MUTUAL FUND'], ['THE WEALTH COMPANY BALANCED ADVT FUND'],
  ['Monthly Portfolio Statement for the period ended 31.October.2026'], ['ISIN', 'Name of Instrument']], 3),
  'The Wealth Company Balanced Advt Fund', 'wealth company: the scheme is the line under the fund house');
// 46. Angel One: some file names run the month and year together, and the AAUM files share the "Monthly-" prefix
const aoB = 'https://cms.angelonemf.com/amc-cms/wp-content/uploads/formidable/20/';
const aoHtml = ['Monthly-Portfolio-October-2026-Angel-One-Gold-ETF.xlsx', 'Monthly-Portfolio-October2026-Angel-One-Silver-ETF-FOF.xlsx',
  'Monthly-AAUM-October-2026.xlsx', 'Monthly-Portfolio-September-2026-Angel-One-Gold-ETF.xlsx'].map(f => '"' + aoB + f + '"').join(',');
const aoF = aoB + 'Monthly-Portfolio-{Month}{*}{YYYY}-{*}.xlsx';
eq(F.fhLinksIn_(aoHtml, 'https://www.angelonemf.com/downloads', aoF, oct).length, 2, 'angel one: both October files, spaced or not; no AAUM');
eq(F.fhLinksIn_(aoHtml, 'https://www.angelonemf.com/downloads', aoF, { y: 2026, m: 9 }).length, 1, 'angel one: September has one');
eq(F.fhTitle_([['ANGEL ONE MUTUAL FUND'], ['Angel One Nifty 50 Index Fund'],
  ['Monthly Portfolio Statement for the period ended 31 October 2026'], ['ISIN', 'Name of Instrument']], 3),
  'Angel One Nifty 50 Index Fund', 'angel one: the scheme is the line under the fund house');
// 47. Choice: the list gives a bare path ("portfolio-reports/....xlsx"), which BASE turns into a full address
const chJson = '{"message":"ok","body":{"data":[{"scheme_name":"Choice Nifty 50 Index Fund","reports":[' +
  '{"report_date":"2026-10-31","file_path":"portfolio-reports/1794039966-Choice_Mutual_Fund_Monthly_Portfolio_Report_October_2026_Nifty-50.xlsx"},' +
  '{"report_date":"2026-09-30","file_path":"portfolio-reports/1791355027-Choice_Mutual_Fund_Monthly_Portfolio_Report_September_2026_Nifty-50.xlsx"}]}]}}';
const chF = 'https://doc.choicemf.com/portfolio-reports/{*}Monthly_Portfolio_Report_{Month}_{YYYY}{*}.xlsx';
eq(F.fhLinksIn_(chJson, 'https://choicemf.com/api/monthly-portfolio-report/portfolio-website-list', chF, oct, 'https://doc.choicemf.com').map(L => L.url),
   ['https://doc.choicemf.com/portfolio-reports/1794039966-Choice_Mutual_Fund_Monthly_Portfolio_Report_October_2026_Nifty-50.xlsx'],
   'choice: October only, with the site put back in front');
eq(F.fhLinksIn_(chJson, 'https://choicemf.com/api/monthly-portfolio-report/portfolio-website-list', chF, oct).length, 0,
   'choice: without BASE a bare path is not treated as a link');
eq(F.fhTitle_([[], ['Choice Mutual Fund', 'CH002', 'Back to Index'], ['SCHEME NAME :', 'Choice Nifty 50 Index Fund'],
  ['MONTHLY PORTFOLIO STATEMENT AS ON :', '46326'], [], ['Name of the Instrument / Issuer', 'ISIN']], 5),
  'Choice Nifty 50 Index Fund', 'choice: "Back to Index" is a navigation label, not the scheme');
// 48. Bajaj: the media search is asked for the month, and the file names end in all sorts of ways
const bjB = 'https://media.bajajamc.com/wp-content/uploads/2026/11/';
const bjHtml = ['Bajaj-Finserv-Large-Cap-Fund_Monthly-Portfolio-as-on-31-Oct-2026_R.xlsx',
  'Bajaj-Finserv-Mutual-Fund_Monthly-Portfolio-as-on-31-Oct-2026-1.xls',
  'Bajaj-Finserv-Large-Mid-Cap-Fund_Monthly-Portfolio-as-on-31-Oct-2026.xls-1.xlsx',
  'Bajaj-Finserv-Large-Cap-Fund_Monthly-Portfolio-as-on-30-Sep-2026.xlsx'].map(f => '"' + bjB + f + '"').join(',');
const bjF = 'https://media.bajajamc.com/wp-content/uploads/{*}/{*}Monthly-Portfolio-as-on-{DD}-{Mon}-{YYYY}{*}.xlsx';
eq(F.fhLinksIn_(bjHtml, 'https://www.bajajamc.com/wp-json/wp/v2/media', bjF, oct).length, 3, 'bajaj: all three October spellings');
eq(F.fhLinksIn_(bjHtml, 'https://www.bajajamc.com/wp-json/wp/v2/media', bjF, { y: 2026, m: 9 }).length, 1, 'bajaj: September has one');
eq(F.fhFill_('https://www.bajajamc.com/wp-json/wp/v2/media?search=monthly-portfolio-as-on-{DD}-{mon}-{YYYY}&per_page=100', oct, ''),
   'https://www.bajajamc.com/wp-json/wp/v2/media?search=monthly-portfolio-as-on-31-oct-2026&per_page=100', 'bajaj: the search asks for this month');
eq(F.fhTitle_([['BFLARGE', 'Bajaj Finserv Large Cap Fund'], [], ['Monthly Portfolio Statement as on October 31, 2026'],
  ['Name of the Instrument', 'ISIN']], 3), 'Bajaj Finserv Large Cap Fund', 'bajaj: the scheme sits beside its code');
// 49. Trust's arbitrage sheets put the shorts in a separate table that gives the underlying and a quantity, but no %
const trH = ['Name of the Instrument', 'ISIN', 'Industry', 'Quantity', 'Market Value', '% to NAV'];
const trSheet = [['TMFARB'], ['TRUSTMF Arbitrage Fund'], ['Monthly Portfolio Statement as on October 31, 2026'], trH,
  ['Equity & Equity related'], ['(a) Listed / awaiting listing on Stock Exchanges'],
  ['Canara Bank', 'INE476A01022', 'Banks', 10000, 864.8, 0.6], ['Astral Limited', 'INE006I01046', 'Industrial Products', 2000, 300, 0.2],
  ['Sub Total', '', '', '', 1164.8, 0.8], ['TREPS', '', '', '', 200, 0.15],
  ['Net Receivables / (Payables)', '', '', '', 70, 0.05], ['GRAND TOTAL', '', '', '', 1434.8, 1],
  ['Hedging Positions through futures As on October 31, 2026:'],
  ['Underlying', 'Long / Short', 'Quantity', 'Futures price when purchased (Rs.)', 'Current  price of the Contract (Rs.)'],
  ['Canara Bank_23/11/2026', 'Short', -10000, 870, 866], ['Astral Limited_23/11/2026', 'Short', -1000, 1373, 1340]];
const tp = F.fhParseSheet_(trSheet);
eq(tp.name, 'TRUSTMF Arbitrage Fund', 'trust: scheme name');
eq(tp.rows.map(r => r.name), ['Canara Bank', 'Astral Limited', 'TREPS', 'Net Receivables / (Payables)',
  'Canara Bank_23/11/2026', 'Astral Limited_23/11/2026'], 'trust: the hedging table is read as well');
tp.rows.forEach(h => { h.asset = F.fhAsset_(h); h.w *= 100; });
F.fhHedge_(tp.rows);
const tbArb = F.fhBreakdown_(tp.rows, {});
eq([tbArb.total, tbArb.eqIn, tbArb.arb, tbArb.cash], [100, 10, 70, 20],
   'trust: Canara fully short, Astral half short, so 60 + 10 of 20 is arbitrage and 10 stays equity');
// the same sheet without the hedging table must be plain equity, so the new reading cannot fire on its own
const tp2 = F.fhParseSheet_(trSheet.slice(0, 12));
tp2.rows.forEach(h => { h.asset = F.fhAsset_(h); h.w *= 100; });
F.fhHedge_(tp2.rows);
eq([F.fhBreakdown_(tp2.rows, {}).eqIn, F.fhBreakdown_(tp2.rows, {}).arb], [80, 0], 'trust: no hedging table, no arbitrage');
eq(F.fhFutBase_('Astral Limited_23/11/2026'), 'Astral Limited', 'the future\'s expiry date is dropped from its name');
// 50. Aditya Birla: the list still names a file server that no longer resolves, so HOST: moves the links to the live one
const ab2Json = ['https://abcscprod.azureedge.net/-/media/bsl/files/resources/monthly-portfolio/2026/31102026_abslmf--monthlydisclosure.zip',
  'https://abcscprod.azureedge.net/-/media/bsl/files/resources/monthly-portfolio/2026/30092026_abslmf_monthlydisclosure.zip'].map(u => '"' + u + '"').join(',');
const ab2F = 'https://mutualfund.adityabirlacapital.com/-/media/bsl/files/resources/monthly-portfolio/{YYYY}/{*}{DD}{MM}{YYYY}{*}.zip';
const ab2Seed = HOUSES.filter(h => h.id === 'aditya-birla-sun-life')[0];
eq(/ HOST:https:\/\/mutualfund\.adityabirlacapital\.com$/.test(ab2Seed.page), true, 'aditya birla: the seed moves the links to the live server');
eq(ab2Seed.format, ab2F, 'aditya birla: the format points at the live server too');
eq(F.fhLinksIn_(ab2Json, 'https://mutualfund.adityabirlacapital.com/postlogin/CustomApi/Resources/FactsheetAccordionById', ab2F, oct).map(L => L.url),
   ['https://abcscprod.azureedge.net/-/media/bsl/files/resources/monthly-portfolio/2026/31102026_abslmf--monthlydisclosure.zip'],
   'aditya birla: October only (the host is not part of the match)');

// 52. the month end written between the month and the year, and a fortnightly file of the same month still rejected
eq(F.fhMonthHit_('Monthly Portfolio - JM Small Cap Fund - Oct 31, 2026.xlsx', oct), true, 'month: "Oct 31, 2026"');
eq(F.fhMonthHit_('Portfolio October 31 2026', oct), true, 'month: "October 31 2026"');
eq(F.fhMonthHit_('Portfolio - Oct 15, 2026.xlsx', oct), false, 'month: the 15th of the month is not the monthly file');
eq(F.fhMonthHit_('Monthly Portfolio - Sep 30, 2026.xlsx', oct), false, 'month: another month with a day in it');
eq(F.fhMonthHit_('Monthly Portfolio - Oct 31, 2025.xlsx', oct), false, 'month: the same month of another year');


// 54. the month a sheet says it is for (real title lines)
const asOn = (lines, h) => F.fhAsOn_(lines, h === undefined ? lines.length : h);
eq(asOn([['JM Financial Mutual Fund'], ['JM Value Fund (An open ended equity scheme following a value investment strategy.)'], ['Monthly Portfolio Statement for the period ended 31.08.2026']]), '2026-08', 'as on: JM "ended 31.08.2026"');
eq(asOn([['NAVI MUTUAL FUND'], ['Monthly Portfolio Statement for the month ended 31 Aug 2026']]), '2026-08', 'as on: Navi "ended 31 Aug 2026"');
eq(asOn([['Monthly Portfolio Statement as on October 31, 2026']]), '2026-10', 'as on: "as on October 31, 2026"');
eq(asOn([['MONTHLY PORTFOLIO STATEMENT OF ZERODHA CASE ARBITRAGE FUND FOR OCTOBER 2026']]), '2026-10', 'as on: Zerodha "FOR OCTOBER 2026"');
eq(asOn([['SBI Mutual Fund', 114, 'Back to Index'], ['SCHEME NAME :', 'SBI Arbitrage Fund'], ['PORTFOLIO STATEMENT AS ON :', 46265]]), '2026-08', 'as on: SBI, the date in the next cell as a day number');
eq(asOn([['Mirae Asset Nifty 1D Rate Liquid ETF - Growth', 'MI068', 46265], ['Monthly Portfolio Statement as on August 31, 2026']]), '2026-08', 'as on: a day number beside a name is not taken for the date');
eq(asOn([['Portfolio as on 31-Oct-26']]), '2026-10', 'as on: two-digit year');
eq(asOn([['Portfolio as on 2026-10-31']]), '2026-10', 'as on: year first');
eq(asOn([['Bandhan CRISIL IBX 90:10 SDL Plus Gilt November 2026 Index Fund'], ['An open-ended Target Maturity Index fund']]), '', 'as on: a month in the scheme\'s own name is not the statement date');
eq(asOn([['Bandhan CRISIL IBX 90:10 SDL Plus Gilt November 2026 Index Fund'], ['Portfolio as on 31 October 2026']]), '2026-10', 'as on: the statement date, not the name\'s month');
eq(asOn([['PGIM INDIA AGGRESSIVE HYBRID EQUITY FUND'], ['Riskometer of the Scheme']]), '', 'as on: no date, no answer');
eq(asOn([['Monthly Portfolio Statement as on October 31, 2026'], ['x']], 0), '', 'as on: only the lines above the table are read');

// 55. a saved file's address still matches next time
eq(F.fhSrcKey_('https://a.com/x/File%20One.XLSX?v=3'), 'https://a.com/x/file one', 'src key: no query, no extension, decoded, lower case');
eq(F.fhSrcKey_('https://a.com/x/File One.xls'), F.fhSrcKey_('https://a.com/x/File%20One.xlsx'), 'src key: .xls and .xlsx are the same file');
eq(F.fhSrcKey_('https://d.nj.com/viewfile.php?file=NJ-A-October-2026-1.xlsx') === F.fhSrcKey_('https://d.nj.com/viewfile.php?file=NJ-B-October-2026-2.xlsx'), false, 'src key: a name kept in the query stays in the key (NJ)');
eq(F.fhSrcKey_('https://a.com/all.zip#Alpha Fund.xlsx'), 'https://a.com/all#alpha fund.xlsx', 'src key: a workbook inside a zip');
eq(F.fhSrcKey_('https://a.com/all.zip#Alpha Fund.xlsx') === F.fhSrcKey_('https://a.com/all.zip#Beta Fund.xlsx'), false, 'src key: two workbooks of one zip differ');

// 56. a segregated portfolio never takes the main scheme's fund codes
const mfSeg = { byHouse: { 'x mutual fund': [{ code: '1', norm: F.fhNorm_('X Low Duration Fund - Direct Plan - Growth') }, { code: '2', norm: F.fhNorm_('X Low Duration Fund - Regular Plan - Growth') }] } };
eq(F.fhMatch_(mfSeg, 'X Mutual Fund', 'X Low Duration Fund'), ['1', '2'], 'match: the main scheme');
eq(F.fhMatch_(mfSeg, 'X Mutual Fund', 'X Low Duration Fund - Segregated Portfolio 1'), [], 'match: its segregated portfolio is not the main scheme');

// 58. a scheme's code from its file name: the month being read goes, a month that is part of the name stays
const aug = { y: 2026, m: 8 };
eq(F.fhFileCode_('ICICI Prudential Nifty SDL Sep 2027 Index Fund.xlsx', aug), 'ICICI Prudential Nifty SDL Sep 2027 Index Fund', 'code: a maturity month is part of the name');
eq(F.fhFileCode_('ICICI Prudential Nifty SDL Dec 2028 Index Fund.xlsx', aug) === F.fhFileCode_('ICICI Prudential Nifty SDL Sep 2027 Index Fund.xlsx', aug), false, 'code: two such funds no longer share one code');
eq(F.fhFileCode_('Monthly-Portfolio-Disclosure-August-2026.zip', aug), 'Monthly-Portfolio-Disclosure', 'code: the month being read is taken out');
eq(F.fhFileCode_('sbi-crisil-ibx-gilt-index--august-2029-fund-monthly-portfolio---august-2026.xlsx', aug), 'sbi-crisil-ibx-gilt-index--august-2029-fund-monthly-portfolio', 'code: both months in one name, only the one being read goes');
eq(F.fhFileCode_('Navi_Nifty_50_Index_Fund_1st_31st_October_2026_20261109185554.xlsx', oct), 'Navi Nifty 50 Index Fund', 'code: an upload stamp is not part of the code (Navi)');
eq(F.fhFileCode_('Navi_Nifty_50_Index_Fund_1st_30th_November_2026_20261208101112.xlsx', { y: 2026, m: 11 }), 'Navi Nifty 50 Index Fund', 'code: the same next month');
eq(F.fhFileCode_('Monthly  Portfolio - JM Value Fund - Oct 31, 2026.xlsx', oct), 'Monthly Portfolio - JM Value Fund', 'code: "Oct 31, 2026" (JM)');
eq(F.fhFileCode_('1794219275-ITIMF_Monthly_Portfolio_October_2026.xlsx', oct), 'ITIMF Monthly Portfolio', 'code: a number in front (ITI)');
eq(F.fhFileCode_('Bajaj-Finserv-Flexi-Cap-Fund_Monthly-Portfolio-as-on-31-Oct-2026.xlsx', oct), 'Bajaj-Finserv-Flexi-Cap-Fund Monthly-Portfolio', 'code: unchanged for an ordinary name');


// 59. a scheme's name from the rows above its table: a footnote, an address or a line in brackets is not one
const T = (rows, loose) => F.fhTitle_(rows, rows.length, loose);
const utiTop = [['(d) AUM figures includes inter scheme investments of Rs. 127.45 Crs'], ['(e)Total investments in foreign securities/Overseas ETFs as on 31/08/2026 is Rs. 12.3 Lakhs'],
  ['(f)Average Portfolio Maturity of the scheme is 1.2 years'], ['This scheme has exposure to floating rate instruments'], ['SCHEME CODE002ENDS'], ['SCHEME CODE017STARTS'],
  ['UTI MUTUAL FUND'], ['SCHEME: UTI - Large Cap Fund'], ['PROVISIONAL AND UNAUDITED PORTFOLIO DISCLOSURE AS OF 31/08/2026']];
eq(T(utiTop), 'UTI - Large Cap Fund', 'title: UTI, the scheme and not the last scheme\'s footnotes');
eq(!!T(utiTop.slice(0, 4), true), true, 'title: for cutting a sheet into schemes a footnote still counts as text above a table');
eq(T(utiTop.slice(0, 4)), '', 'title: footnotes alone name nothing');
eq(T([['Back to Index'], ['Motilal Oswal Asset Management Company Limited'], ['(Investment Manager for Motilal Oswal Mutual Fund)'],
  ['Registered Office: 10th Floor, Motilal Oswal Tower, Rahimtullah Sayani Road, Opp. Parel ST Depot, Prabhadevi, Mumbai - 400025'],
  ['● CIN: U67120MH2008PLC188186 ● Email: amc@motilaloswal.com ● Visit us at www.motilaloswalmf.com'], ['MONTHLY PORTFOLIO STATEMENT AS ON OCTOBER 31, 2026'],
  ['Motilal Oswal Midcap Fund'], ['(An open ended equity scheme predominantly investing in mid cap stocks)']]), 'Motilal Oswal Midcap Fund', 'title: Motilal Oswal, not "(Investment Manager for ...)"');
eq(T([['RLMF857', 'Nippon India Nifty Auto\nIndex Fund\n(An open-ended scheme replicating/tracking Nifty Auto Index)', 'Index'], ['Monthly Portfolio Statement as on October 31,2026']]),
  'Nippon India Nifty Auto Index Fund', 'title: a name wrapped over two lines of one cell (Nippon)');
eq(T([['RLMF901', 'NIPPON INDIA NIFTY 500 LOW\nVOLATILITY 50 INDEX FUND (An open ended scheme replicating/tracking Nifty 500 Low Volatility 50 Index)']]),
  'Nippon India Nifty 500 Low Volatility 50 Index Fund', 'title: the same in capitals');
eq(T([['RLMF756', 'NIPPON INDIA ETF NIFTY 1D RATE LIQUID BEES (An open ended liquid scheme, listed on the Exchange in the form of an ETF, investing in Tri-Party Repo on Government Securities or treasury bills / Repo & Reverse Repo with daily Dividend and compulsory reinvestment of Dividend. A relatively low interest rate risk and relatively low credit risk scheme, for investors who want to park money for a day or more)']]),
  'Nippon India ETF Nifty 1d Rate Liquid Bees', 'title: a very long description in brackets does not hide the name');
eq(T([['HSBC Mutual Fund\nHSBC Large Cap Fund\n(An open ended equity scheme predominantly investing in large cap stocks)']]), 'HSBC Large Cap Fund', 'title: HSBC\'s three lines in one cell, as before');
eq(T([['Quantum Mutual Fund'], ['Quantum Asset Management Company Private Ltd'], ['Registered Office: 1st Floor, Apeejay House, 3 Dinshaw Vachha Road, Backbay Reclamation, Churchgate, Mumbai - 400020'],
  ['Toll Free Helpline.: 1800 22 3863 | Tel No.: 91-22-61447800 | E-mail: CustomerCare@QuantumAMC.com |'],
  ['Quantum Multi Asset Active FOF (An Open Ended Fund of Funds Scheme investing in Equity-oriented schemes, Debt-oriented schemes and Gold based schemes)']]), 'Quantum Multi Asset Active FOF', 'title: Quantum');
eq(T([['LIC MF LARGE CAP FUND', 'Index'], ['Monthly Portfolio Statement as on October 31,2026']]), 'LIC MF Large Cap Fund', 'title: LIC');
eq(T([['IB01-Groww Large Cap Fund'], ['Portfolio as on 31-OCT-2026']]), 'Groww Large Cap Fund', 'title: Groww, without its own code in front');
eq(T([['Call options written as percentage of total market value of equity shares of the scheme : 1.25%']]), '', 'title: a note about call options is not a scheme (Nippon)');

// 60. a file's code keeps the short code in front only when nothing else names the scheme
eq(F.fhFileCode_('ZARBI - Monthly Portfolio October 2026.xlsx', oct), 'ZARBI - Monthly Portfolio', 'code: Zerodha, the short code is all that tells two files apart');
eq(F.fhFileCode_('ZSFOF - Monthly Portfolio October 2026.xlsx', oct), 'ZSFOF - Monthly Portfolio', 'code: Zerodha, the next file');
const canara = 'https://www.canararobeco.com/wp-content/uploads/2026/11/IN-–-Canara-Robeco-Infrastructure-Fund-–-October-2026.xlsx';
eq(F.fhFileCode_(canara, oct), F.fhFileCodeOf_(canara, oct, false), 'code: a name that says the scheme is unchanged (Canara)');
eq(F.fhFileCode_('IN - Canara Robeco Infrastructure Fund - October 2026.xlsx', oct), 'Canara Robeco Infrastructure Fund', 'code: and a short code in front of a real name is still dropped');

// 61. a scheme its first name does not place is tried under its other names, for a fund nobody else has
const mfP = { byHouse: { 'h mutual fund': [{ code: '1', norm: F.fhNorm_('H Large Cap Fund - Direct - Growth') }, { code: '2', norm: F.fhNorm_('H Gilt June 2027 Index Fund - Direct') }] } };
const mkS = (id, name, alt, codes) => ({ id: id, name: name, alt: alt, fundCodes: codes, rows: [], b: { eqIn: 0, eqAb: 0, total: 100 }, code: id, url: '' });
const resP = { month: '2026-10', schemes: [mkS('H|a', 'H Large Cap Fund', [], ['1']), mkS('H|b', 'H Lg Cp Fd 31 (XLS, 327KB)', ['H Large Cap Fund'], []), mkS('H|c', 'H CRL IBX Gilt Fund 31 (XLS, 333KB)', ['Nothing', 'H Gilt June 2027 Index Fund'], [])] };
const RP = { log: [], problems: [], have: {}, resume: true };
F.fhPlace_({ name: 'H Mutual Fund' }, resP, mfP, RP);
eq(resP.schemes.map(x => x.fundCodes.join()), ['1', '', '2'], 'place: a free fund is taken under the sheet\'s own name, one that another scheme has is not');
eq(resP.schemes[2].name, 'H Gilt June 2027 Index Fund', 'place: the name that matched is the one saved');
eq(RP.log.filter(l => l[4] === 'NO_MATCH').length, 1, 'place: one scheme left without a fund');
const resQ = { month: '2026-10', schemes: [mkS('H|c', 'H CRL IBX Gilt Fund', ['H Gilt June 2027 Index Fund'], [])] };
F.fhPlace_({ name: 'H Mutual Fund' }, resQ, mfP, { log: [], problems: [], resume: true, have: { 'h mutual fund\u00012026-10': { ids: {}, src: {}, nums: {}, codes: { '2': 'H|z' }, lost: 0 } } });
eq(resQ.schemes[0].fundCodes, [], 'place: a fund a scheme saved earlier already has is not taken either');

// 63. an ETF and the fund of funds that holds it are two schemes, however "fund of funds" is written
eq(F.fhNorm_('HSBC Gold ETF') === F.fhNorm_('HSBC Gold ETF Fund of Fund - Direct Plan - Growth'), false, 'norm: an ETF is not its fund of funds');
eq(F.fhNorm_('Motilal Oswal Diversified Equity Flexicap Passive FOF'), F.fhNorm_('Motilal Oswal Diversified Equity Flexicap Passive Fund of Funds - Direct Growth'), 'norm: FOF = Fund of Funds');
eq(F.fhNorm_('ICICI Prudential Passive Multi-Asset Fund of Fund'), F.fhNorm_('ICICI Prudential Passive Multi-Asset Fund of Funds - Direct Plan - Growth'), 'norm: Fund of Fund = Fund of Funds');
eq(F.fhNorm_('UTI Silver Exchange Traded Fund'), F.fhNorm_('UTI Silver ETF'), 'norm: Exchange Traded Fund = ETF');
eq(F.fhNorm_('Groww Nifty Smallcap 250Mom Qlty100 Indx'), F.fhNorm_('Groww Nifty Smallcap 250 Momentum Quality 100 Index Fund - Direct Plan - Growth'), 'norm: a fund house\'s short forms (Groww)');
eq(F.fhNorm_('DSP Nifty Midcap 150 Qlty 50 Index Fund'), F.fhNorm_('DSP Nifty Midcap 150 Quality 50 Index Fund - Direct - Growth'), 'norm: Qlty = Quality (DSP)');
eq(F.fhNorm_('Parag Parikh Flexi Cap Fund - Direct Plan - Growth'), 'paragparikhflexicap', 'norm: an ordinary name is as before');
const mfE = { byHouse: { 'h mutual fund': [{ code: '1', norm: F.fhNorm_('H Gold ETF') }, { code: '2', norm: F.fhNorm_('H Gold ETF Fund of Fund - Direct Plan - Growth') }, { code: '3', norm: F.fhNorm_('H Gold ETF Fund of Fund - Regular Plan - Growth') },
  { code: '4', norm: F.fhNorm_('H Silver ETF Fund of Fund - Direct Plan') }, { code: '5', norm: F.fhNorm_('H Nifty 50 Index Fund - Direct Plan') }] } };
eq(F.fhMatch_(mfE, 'H Mutual Fund', 'H Gold ETF'), ['1'], 'match: the ETF gets the ETF\'s code only');
eq(F.fhMatch_(mfE, 'H Mutual Fund', 'H Gold ETF FOF'), ['2', '3'], 'match: its fund of funds gets its own');
eq(F.fhMatch_(mfE, 'H Mutual Fund', 'H Silver ETF'), [], 'match: an ETF AMFI does not list is not given its fund of funds\' codes');
eq(F.fhMatch_(mfE, 'H Mutual Fund', 'H Nifty 50 Index Fund 31'), ['5'], 'match: a name that only begins like the fund\'s still counts, within one kind');

// 64. Groww's arbitrage fund: stocks as fractions, their futures in percent, the futures' cash as a receivable - it adds to 100
const GH = ['', 'ISIN', 'Name of Instrument', 'Rating/Industry', 'Quantity', 'Market Value (In Rs. lakh)', '% To Net Assets'];
const grArb = [['', 'IB67-Groww Arbitrage Fund'], ['', 'Portfolio as on 31-OCT-2026'], GH,
  ['', '', 'EQUITY & EQUITY RELATED'], ['', '', '(a) Listed / awaiting listing on the stock exchanges'],
  ['', 'INE002A01018', 'Reliance Industries Limited', 'Petroleum Products', 40500, 471.78, 0.0742],
  ['', 'INE040A01034', 'HDFC Bank Limited', 'Banks', 99502, 3874.62, 0.609],
  ['', '', 'Sub Total', '', '', 4346.4, 0.6832], ['', '', 'Total', '', '', 4346.4, 0.6832],
  ['', '', 'DERIVATIVES'],
  ['', '', 'Reliance Industries Limited 23/11/2026', '', -40500, -474.13, -7.4525],
  ['', '', 'HDFC Bank Limited 23/11/2026', '', -99502, -3888.21, -61.1157],
  ['', '', 'Total', '', '', -4362.34, -68.5682],
  ['', '', 'Mutual Fund Units'], ['', 'INF666M01FD3', 'Groww Liquid Fund - Direct Plan - Growth', '', 1000, 1853.39, 0.2913], ['', '', 'Total', '', '', 1853.39, 0.2913],
  ['', '', 'TREPS / Reverse Repo Investments / Corporate Debt Repo'], ['', 'INTREP021126', 'TREPS 02-NOV-2026', '', 1640, 163.97, 0.0258], ['', '', 'Total', '', '', 163.97, 0.0258],
  ['', '', 'Cash & Cash Equivalents'], ['', '', 'Net Receivable/Payable', '', '', 4360.62, 0.6854], ['', '', 'Total', '', '', 4360.62, 0.6854],
  ['', '', 'GRAND TOTAL (AUM)', '', '', 6362.05, 1]];
const pg = F.fhParseSheet_(grArb);
eq(pg.name, 'Groww Arbitrage Fund', 'groww arbitrage: name');
const scG = { code: 'AR', codeName: '', fileName: pg.name, linkTitle: '', rows: pg.rows, url: 'u' };
F.fhFinishScheme_({ name: 'Groww Mutual Fund' }, scG, '2026-10', { byHouse: {} }, {}, { log: [], problems: [] });
eq(!!scG.bad, false, 'groww arbitrage: saved, not refused: ' + scG.bad);
near(scG.b.total, 100, 'groww arbitrage: total'); near(scG.b.arb, 68.32, 'groww arbitrage: the hedged stocks are arbitrage'); near(scG.b.eqIn, 0, 'groww arbitrage: no open equity'); near(scG.b.units, 29.13, 'groww arbitrage: fund units');

// 66. a maturity month however it is written, "Fixed Maturity Plan" = FMP, and words that only look like a month are left alone
eq(F.fhNorm_('Bandhan CRISIL IBX 90:10 SDL Plus Gilt November 2026 Index Fund'), F.fhNorm_('BANDHAN CRISIL IBX 90:10 SDL PLUS GILT - NOV 2026 INDEX FUND - Direct Plan'), 'norm: November 2026 = NOV 2026');
eq(F.fhNorm_('Bandhan CRISIL IBX 90:10 SDL Plus Gilt September 2027 Index Fund'), F.fhNorm_('BANDHAN CRISIL IBX 90:10 SDL PLUS GILT SEP27 INDEX FUND'), 'norm: September 2027 = SEP27');
eq(F.fhNorm_('SBI CRISIL IBX Gilt Index - Sept 2027 Fund'), F.fhNorm_('SBI CRISIL IBX Gilt Index - September 2027 Fund'), 'norm: Sept = September');
eq(F.fhNorm_('SBI CRISIL IBX Gilt Index - Apr 2029 Fund') === F.fhNorm_('SBI CRISIL IBX Gilt Index - April 2032 Fund'), false, 'norm: another year is another fund');
eq(F.fhNorm_('SBI Fixed Maturity Plan (FMP) - Series 34 (3682 Days)'), F.fhNorm_('SBI FMP - Series 34'), 'norm: Fixed Maturity Plan = FMP');
eq(F.fhNorm_('The Wealth Company Balanced Advt Fund'), F.fhNorm_('The Wealth Company Balanced Advantage Fund - Direct Plan - Growth'), 'norm: Advt = Advantage');
eq([F.fhNorm_('X Money Market Fund'), F.fhNorm_('X Marathon Decade Fund'), F.fhNorm_('X Nifty Junior Fund')], ['xmoneymarket', 'xmarathondecade', 'xniftyjunior'], 'norm: Market, Marathon, Decade and Junior are not months');

// 67. a name pinned in the code, by fund house and scheme code
eq(F.fhPinName_('SBI Mutual Fund', 'sehf'), 'SBI Aggresive Hybrid Fund', 'pin: found whatever the case of the code');
eq(F.fhPinName_('Zerodha CASE Mutual Fund', 'ZEN50- Monthly Portfolio'), 'Zerodha CASE Nifty 50 ETF', 'pin: Zerodha');
eq(F.fhPinName_('quant Mutual Fund', 'BF'), '', 'pin: a code of another fund house is not this one\'s');


// 68. Union heads every sheet with its registration number: the scheme is in the "statement of ..." line
eq(T([['', '', 'UNION MUTUAL FUND', 'YK01'], ['', '', 'Union Mutual Fund - Registration No. MF/066/11/01'], ['', '', 'Registered Office: Unit 503, 5th Floor, Leela Business Park, Andheri Kurla Road, Andheri (East), Mumbai - 400059'],
  ['', '', 'Toll Free No.: 18002002268 I Non Toll Free.: 022-67483333'], ['', '', 'MONTHLY PORTFOLIO STATEMENT OF UNION FLEXI CAP FUND AS ON OCTOBER 31, 2026'], ['', '', '(An open-ended dynamic equity scheme investing across large cap, mid cap, small cap stocks)']]),
  'Union Flexi Cap Fund', 'title: Union, not its registration number');
eq(T([['PGIM INDIA SMALL CAP FUND'], ['(An open ended equity scheme predominantly investing in small cap stocks)']]), 'PGIM India Small Cap Fund', 'title: PGIM stays in capitals');

// 69. Mahindra Manulife's arbitrage fund: the cash total is written under the last item's own name and is not counted again
const MH = ['', 'Name of the Instrument', 'ISIN', 'Industry* / Rating', 'Quantity', 'Market/Fair Value (Rs. in Lakhs)', '% to Net Assets'];
const mmArb = [['MMF15', 'MAHINDRA MANULIFE MUTUAL FUND'], ['', 'Monthly Portfolio Statement as on October 31, 2026'], ['', 'Mahindra Manulife Arbitrage Fund'], MH,
  ['', 'Equity & Equity related'], ['', '(a) Listed / awaiting listing on Stock Exchanges'], ['IBCL05', 'ICICI Bank Limited', 'INE090A01021', 'Banks', 62300, 870.95, 67.53],
  ['', 'Sub Total', '', '', '', 870.95, 67.53], ['', 'Total', '', '', '', 870.95, 67.53], ['', 'Derivatives'], ['', 'Index / Stock Futures'],
  ['IBCLNOV26', 'ICICI Bank Limited November 2026 Future', '', 'Banks', -62300, -871.58, -67.74], ['', 'Sub Total', '', '', '', -871.58, -67.74], ['', 'Total', '', '', '', -871.58, -67.74],
  ['', 'Money Market Instruments'], ['', 'TREPS'], ['', 'Clearing Corporation of India Ltd', '', '', '', 58, 4.21], ['', 'Total', '', '', '', 58, 4.21],
  ['', 'Mutual Fund Units'], ['', 'Mahindra Manulife Liquid Fund - Direct Plan - Growth', 'INF174V01077', '', 100, 378, 27.45], ['', 'Total', '', '', '', 378, 27.45],
  ['', 'Margin placed with CCIL & ARCL', '', '', '', 7, 0.0508], ['', 'Net Receivables / (Payables)', '', '', '', 9441.05, 68.4896], ['', 'Net Receivables / (Payables)', '', '', '', 9448.05, 68.55],
  ['', 'GRAND TOTAL', '', '', '', 13784.66, 100]];
const pmm = F.fhParseSheet_(mmArb);
eq(pmm.rows.filter(r => /Net Receivables/.test(r.name)).length, 1, 'mahindra: the total under the item\'s own name is left out');
const scM = { code: 'MMF15', codeName: '', fileName: pmm.name, linkTitle: '', rows: pmm.rows, url: 'u' };
F.fhFinishScheme_({ name: 'Mahindra Manulife Mutual Fund' }, scM, '2026-10', { byHouse: {} }, {}, { log: [], problems: [] });
eq([pmm.name, !!scM.bad], ['Mahindra Manulife Arbitrage Fund', false], 'mahindra: read and not refused');
near(scM.b.total, 100, 'mahindra: total'); near(scM.b.arb, 67.53, 'mahindra: arbitrage');
// two real lines with the same name that are not a total stay (two repo deals)
const twoRepo = [['X Liquid Fund'], MH, ['', 'Money Market'], ['', 'Reverse Repo', '', '', '', 10, 30], ['', 'Reverse Repo', '', '', '', 10, 30], ['', 'Reverse Repo', '', '', '', 20, 40], ['', 'GRAND TOTAL', '', '', '', 40, 100]];
eq(F.fhParseSheet_(twoRepo).rows.length, 3, 'same-name lines that do not add up to a total are all kept');

// 70. the 2026 names of the debt categories and the ones before them are the same scheme, whichever side has switched
const sameN = (a, b, m) => eq(F.fhNorm_(a), F.fhNorm_(b), 'norm: ' + m), differN = (a, b, m) => eq(F.fhNorm_(a) === F.fhNorm_(b), false, 'norm: ' + m);
sameN('Axis Short Term Fund', 'Axis Short Duration Fund - Regular Plan - Growth Option', 'Short Term = Short Duration');
sameN('Axis Ultra Short Term fund', 'Axis Ultra Short Duration Fund - Direct Plan - Daily IDCW', 'Ultra Short Term = Ultra Short Duration');
sameN('Axis Long Term Fund', 'Axis Long Duration Fund - Direct Plan -Daily IDCW', 'Long Term = Long Duration');
sameN('Franklin India Ultra Short to Short Term Fund', 'Franklin India Low Duration Fund', 'Ultra Short to Short Term = Low Duration');
sameN('JM Medium to Long Term Fund (Regular) - Bonus Option', 'JM Medium to Long Duration Fund (Direct) - Bonus Option', 'Medium to Long Term = Medium to Long Duration');
sameN('Axis Dynamic Term Fund', 'Axis Dynamic Bond Fund - Regular Plan - Growth Option', 'Dynamic Term = Dynamic Bond');
sameN('Axis Floating Interest Rates Fund', 'Axis Floater Fund - Regular Plan - Quarterly IDCW', 'Floating Interest Rates = Floater');
sameN('Tata Floating Interest Rates Fund', 'Tata Floating Rate Fund-Direct Plan-IDCW Periodic Payout', 'Floating Interest Rates = Floating Rate, and "Periodic" is a payout word');
sameN('ICICI Prudential Floating Interest Rates Fund', 'ICICI Prudential Floating Interest Fund - Fortnightly IDCW', 'Floating Interest Rates = Floating Interest');
differN('X Ultra Short Term Fund', 'X Ultra Short to Short Term Fund', 'Ultra Short Term is not Ultra Short to Short Term');
differN('X Short Term Fund', 'X Ultra Short Term Fund', 'Short Term is not Ultra Short Term');
differN('X Medium Term Fund', 'X Medium to Long Term Fund', 'Medium Term is not Medium to Long Term');
differN('X Long Term Fund', 'X Medium to Long Term Fund', 'Long Term is not Medium to Long Term');
differN('HDFC Income Plus Arbitrage Active FOF', 'HDFC Income Plus Arbitrage Omni FOF', 'HDFC has both an Active and an Omni fund of funds');
// other ways one scheme is written
sameN('Tata BSE Sensex Index Fund', 'Tata S&P BSE Sensex Index Fund -Regular Plan', 'S&P BSE = BSE');
differN('Motilal Oswal S&P 500 Index Fund', 'Motilal Oswal 500 Index Fund', 'S&P stays where it is not in front of BSE');
sameN('HDFC Charity Fund for Cancer Cure', 'HDFC Charity Fund for Cancer Cure - IDCW Option - Direct Plan - 50% IDCW Donation Option', 'the charity fund\'s 50% donation option');
sameN('HDFC Charity Fund for Cancer Cure', 'HDFC Charity Fund for Cancer Cure - IDCW Option - 75% IDCW Donation Option', 'and its 75% one');
sameN('Axis Children’s Fund', 'Axis Children\'s Fund - Lock in - Regular Growth', 'Lock in');
sameN('Axis Children’s Fund', 'Axis Children\'s Fund - No Lock in - Regular Plan - IDCW', 'No Lock in');
sameN('Edel Nifty Alpha Low Volatility 30 Index Fund', 'Edelweiss Nifty Alpha Low Volatility 30 Index Fund - Direct Plan - Growth', 'Edel = Edelweiss');
// a side pocket is never the main scheme, also when AMFI writes it in brackets
differN('UTI - Credit Risk Fund (Segregated - 06032020) - Direct Plan - Growth Option', 'UTI Credit Risk Fund - Direct Plan - Growth Option', 'a segregated portfolio in brackets is its own scheme');
const mfSide = { byHouse: { 'uti mutual fund': [{ code: '1', norm: F.fhNorm_('UTI Credit Risk Fund - Direct Plan - Growth Option') }, { code: '2', norm: F.fhNorm_('UTI - Credit Risk Fund (Segregated - 06032020) - Direct Plan - Growth Option') },
  { code: '3', norm: F.fhNorm_('UTI Short Duration Fund - Regular Plan') }, { code: '4', norm: F.fhNorm_('UTI Short Term Income Fund - Institutional') }] } };
eq(F.fhMatch_(mfSide, 'UTI Mutual Fund', 'UTI - Credit Risk Fund.'), ['1'], 'match: the main scheme gets its own codes, not the side pocket\'s');
eq(F.fhMatch_(mfSide, 'UTI Mutual Fund', 'UTI Short Term Fund'), ['3'], 'match: the renamed scheme finds the fund under its old name, not one that only starts the same');

// 71. a name pinned by the name the file gives, for a fund house whose scheme codes change every month
eq(F.fhPinName_('Axis Mutual Fund', 'AXISTAA', 'Axis Ultra Short to Short Term Fund'), 'Axis Treasury Advantage Fund', 'pin: by code');
eq(F.fhPinName_('WhiteOak Capital Mutual Fund', 'WOC Pharma and Healthcare Fund babe9c6233', 'WhiteOak Capital Pharma and Healthcare Fund'), 'WhiteOak Capital Pharma and Heathcare Fund', 'pin: by the file\'s name when the code is not listed');
eq(F.fhPinName_('WhiteOak Capital Mutual Fund', 'WOC Flexi Cap Fund 0a1b2c3d4e', 'WhiteOak Capital Flexi Cap Fund'), '', 'pin: none for a scheme that needs none');
eq(F.fhPinName_('PGIM India Mutual Fund', 'PGIM INDIA GLOBAL SELECT REAL ESTATE SEC. FOF', ''), 'PGIM India Global Select Real Estate Securities Fund of Fund', 'pin: PGIM, whatever the case');
Object.keys(F.FH_PINS).forEach(h => Object.keys(F.FH_PINS[h]).forEach(k => { if (!F.fhNorm_(F.FH_PINS[h][k])) throw new Error('empty pin ' + h + ' ' + k); })); n++;

// 72. Tata repeats the header row for the debt part of a sheet: it is one scheme, not two
const TH1 = ['', 'NAME OF THE INSTRUMENT', 'YIELD ( IN % )', 'INDUSTRY', 'ISIN CODE', 'QUANTITY', 'MKT VAL(Rs. Lacs)', '% to NAV'], TH2 = TH1.map(x => (x === 'INDUSTRY' ? 'RATINGS' : x));
const NIL = ['', 'Nil', 'Nil', 'Nil', 'Nil', 'Nil', 'Nil', 'Nil'];
const tataFof = [['Index', 'TATA SILVER ETF FUND OF FUND'], ['', 'TATA SILVER ETF FUND OF FUND'], ['', '(An Open-Ended Fund of Fund Scheme investing in Tata Silver Exchange Traded Fund)'], ['', 'Portfolio as on 31-10-26'], TH1,
  ['', 'EQUITY & EQUITY RELATED'], ['', 'A) LISTED/AWAITING LISTING ON STOCK EXCHANGES'], ['', 'TATA SILVER EXCHANGE TRADED FUND', 'NA', 'CAPITAL MARKETS', 'INF277KA1984', 502333258, 88661.82, 99.78],
  ['', 'B) UNLISTED'], NIL, ['', 'EQUITY & EQUITY RELATED TOTAL', '', '', '', '', 88661.82, 99.78], TH2, ['', 'DEBT INSTRUMENTS'], ['', '(I) GOVERNMENT SECURITIES'], NIL,
  ['', 'I) REPO', '', '', '', '', 300, 0.34], ['', 'NET CURRENT LIABILITIES', '', '', '', '', -106.6, -0.12], ['', 'NET ASSETS', '', '', '', '', 88855.22, 100]];
eq(F.fhBlocks_(tataFof).length, 1, 'tata: a holding called "... EXCHANGE TRADED FUND" above the second header starts no new scheme');
const pTF = F.fhParseSheet_(tataFof);
eq([pTF.name, pTF.rows.length], ['Tata Silver ETF Fund Of Fund', 3], 'tata: the fund of funds, with the ETF it holds and its cash');
const tataDebt = [['Index', 'TATA SHORT TERM FUND (The scheme has 1 segregated portfolio)'], ['', 'Tata Short Term Fund'], ['', 'Portfolio as on 31-10-26'], TH1, ['', 'EQUITY & EQUITY RELATED'], NIL, ['', 'EQUITY & EQUITY RELATED TOTAL', '', '', '', '', 0, 0],
  ['', 'C) MUTUAL FUND UNITS'], ['', 'TATA NIFTY SDL PLUS AAA PSU BOND DEC 2027 60 40 INDEX FUND', 'NA', 'CAPITAL MARKETS', 'INF277KA1372', 4962038.519, 665.21, 0.23], ['', 'MUTUAL FUND UNITS TOTAL', '', '', '', '', 665.21, 0.23],
  TH2, ['', 'DEBT INSTRUMENTS'], ['', '(I) GOVERNMENT SECURITIES'], ['', 'GOI - 7.06% (27/07/2041)', 7.6, 'SOV', 'IN0020260041', 11037000, 10510.51, 95.66], ['', 'I) REPO', '', '', '', '', 300, 4.11], ['', 'NET ASSETS', '', '', '', '', 11475.72, 100]];
eq(F.fhBlocks_(tataDebt).length, 1, 'tata: nor does the section "C) MUTUAL FUND UNITS"');
eq([F.fhParseSheet_(tataDebt).name, F.fhParseSheet_(tataDebt).rows.length], ['Tata Short Term Fund', 3], 'tata: the scheme keeps its own name and all its rows');
// a real second scheme under the first still starts a new one
const twoSch = [['', 'ZENITH ALPHA FUND'], TH1, ['', 'RELIANCE INDUSTRIES LTD', 'NA', 'PETROLEUM', 'INE002A01018', 10, 100, 100], ['', 'NET ASSETS', '', '', '', '', 100, 100], [], ['', 'ZENITH BETA FUND'], TH1,
  ['', 'HDFC BANK LTD', 'NA', 'BANKS', 'INE040A01034', 10, 100, 100], ['', 'NET ASSETS', '', '', '', '', 100, 100]];
eq(F.fhBlocks_(twoSch).map(b => F.fhParseSheet_(b).name), ['Zenith Alpha Fund', 'Zenith Beta Fund'], 'two schemes one under the other are still two');
eq([F.fhTableRow_(['', 'TATA SILVER EXCHANGE TRADED FUND', 'NA', 'CAPITAL MARKETS', 'INF277KA1984', 5, 6, 7]), F.fhTableRow_(['', 'C) MUTUAL FUND UNITS']), F.fhTableRow_(['', '(I) GOVERNMENT SECURITIES']), F.fhTableRow_(['', 'MUTUAL FUND UNITS TOTAL', '', '', '', '', 665.21, 0.23]),
  F.fhTableRow_(['', 'ZENITH BETA FUND']), F.fhTableRow_(['', 'Zenith Beta Fund', '', 'as on', 46326])], [true, true, true, true, false, false], 'table rows and section headings are told from a scheme\'s title');

// 73. a scheme's name: an apostrophe is not a new word, footnote marks are not part of it, plan words alone are not a name
eq(T([['', 'UNION CHILDREN\'S FUND'], ['', '(An open ended fund for investment for children)']]), 'Union Children\'s Fund', 'title: Children\'s, not Children\'S');
eq(T([['', 'Union Overnight Fund^^'], ['', '(An open ended debt scheme investing in overnight securities)']]), 'Union Overnight Fund', 'title: footnote marks after the name are dropped');
eq(T([['', 'PGIM India Money Market Fund - Segregated Portfoilio ##']]), 'PGIM India Money Market Fund - Segregated Portfoilio', 'title: and so are "##"');
eq(T([['', 'Direct Plan - IDCW'], ['', 'Record Date', 'Rate per unit']]), '', 'title: plan and option words alone name no scheme');

// 74. a REIT's or InvIT's bonds are debt; its units are not
eq([F.fhAsset_({ name: '** 07.54 % MINDSPACE BUSINESS PARKS REIT - 18/02/2028', isin: 'INE0CCU07132', head: 'non-convertible debentures/bonds', w: 4.31 }),
  F.fhAsset_({ name: 'Mindspace Business Parks REIT', isin: 'INE0CCU25019', head: 'units of real estate investment trust', w: 2 }),
  F.fhAsset_({ name: 'India Grid Trust InvIT Fund 7.85% 2028', isin: 'INE219X07132', head: 'debt instruments', w: 1 }),
  F.fhAsset_({ name: 'Embassy Office Parks REIT', isin: '', head: 'reit', w: 1 }),
  F.fhAsset_({ name: 'Embassy Office Parks REIT', isin: 'INE041014016', head: 'commercial paper', w: 1 })],
  ['Debt', 'REIT/InvIT', 'Debt', 'REIT/InvIT', 'Money Market'], 'asset: a REIT\'s bonds are debt, its units REIT/InvIT, its commercial paper money market');

// 75. Mahindra: the cash total under the item's own name is whatever makes the sheet add up to 100, so it can be 0.05 away from
//     the two lines it totals - and when the margin is nil it is the one line again
const mmTail = (margin, nr, tot) => [['MMF24', 'MAHINDRA MANULIFE MUTUAL FUND'], ['', 'Mahindra Manulife Manufacturing Fund'], MH, ['', 'Equity & Equity related'],
  ['RIND01', 'Reliance Industries Limited', 'INE002A01018', 'Petroleum Products', 10, 96.24, 96.24], ['', 'Total', '', '', '', 96.24, 96.24], ['', 'TREPS'], ['TRP', 'Triparty Repo', '', '', '', 3.14, 3.14], ['', 'Total', '', '', '', 3.14, 3.14],
  ['', 'Margin placed with CCIL & ARCL', '', '', '', margin, margin], ['', 'Net Receivables / (Payables)', '', '', '', nr, nr], ['', 'Net Receivables / (Payables)', '', '', '', tot, tot], ['', 'GRAND TOTAL', '', '', '', 100, 100]];
const nrRows = rows => F.fhParseSheet_(rows).rows.filter(r => /Net Receivables/.test(r.name)).map(r => r.w);
eq(nrRows(mmTail(0.0391, 0.5308, 0.62)), [0.5308], 'mahindra: a total 0.05 away from its two lines is still their total');
eq(nrRows(mmTail(0, -2.0358, -2.03)), [-2.0358], 'mahindra: with no margin the total repeats the one line');
eq(nrRows(mmTail(0.0391, 0.5308, 3.4)), [0.5308, 3.4], 'a second line that is no total of the ones above stays');
// the same sheet with its weights as fractions: 0.05 of a percent is 0.0005 there, and a line 0.3% away is not a total
const frac = rows => rows.map(r => r.map((v, c) => (c === 6 && typeof v === 'number' ? v / 100 : v)));
eq(nrRows(frac(mmTail(0.0391, 0.5308, 0.62))), [0.005308], 'mahindra: also when the weights are fractions');
eq(nrRows(frac(mmTail(0.0391, 0.5308, 0.9))).length, 2, 'fractions: a line 0.3% away from the ones above is not their total');

// 76. NJ writes its totals with an underscore ("GRAND_TOTAL") and its weights as fractions
const njSheet = [['', 'NJ Mutual Fund'], ['', 'NJ Flexi Cap Fund'], MH, ['', 'Equity & Equity related'], ['', 'ICICI Bank Limited', 'INE090A01021', 'Banks', 948107, 13254.53, 0.5877], ['', 'Marico Limited', 'INE196A01026', 'Food', 1482112, 11856.89, 0.4],
  ['', 'SUB_TOTAL', '', '', '', 25111.42, 0.9877], ['', 'Reverse Repo / TREPS'], ['', 'Clearing Corporation of India Ltd', '', '', '', 3069.5, 0.0138], ['', 'Net Receivables / (Payables)', '', '', '', -392.7, -0.0015],
  ['', 'GRAND_TOTAL', '', '', '', 258183.49, 1], ['', 'Notes:'], ['', ' Direct Plan - Growth Option', 13.01]];
const pNJ = F.fhParseSheet_(njSheet), scNJ = { code: 'NJFCP', codeName: '', fileName: pNJ.name, linkTitle: '', rows: pNJ.rows, url: 'u' };
F.fhFinishScheme_({ name: 'NJ Mutual Fund' }, scNJ, '2026-10', { byHouse: {} }, {}, { log: [], problems: [] });
eq([pNJ.name, pNJ.rows.length, !!scNJ.bad], ['NJ Flexi Cap Fund', 4, false], 'nj: "GRAND_TOTAL" and "SUB_TOTAL" are totals, not holdings');
near(scNJ.b.total, 100, 'nj: total'); near(scNJ.b.eqIn, 98.77, 'nj: equity');

// 77. Jio BlackRock prints the equity total once more on the next section's heading row
const jbSheet = [['', 'JioBlackRock Arbitrage Fund'], MH, ['', 'Equity & Equity related'], ['', '(a) Listed / awaiting listing on Stock Exchanges'], ['', 'HDFC Bank Ltd', 'INE040A01034', 'Banks', 601250, 4165.46, 40.03], ['', 'Reliance Industries Ltd', 'INE002A01018', 'Petroleum Products', 290000, 3378.21, 32],
  ['', 'Sub Total', '', '', '', 7543.67, 72.03], ['', '(b) Unlisted', '', '', '', 'NIL', 'NIL'], ['', 'Sub Total', '', '', '', 'NIL', 'NIL'], ['', 'Money Market Instruments', '', '', '', 7543.67, 72.03], ['', 'Certificate of Deposit'],
  ['', 'Canara Bank (28-Jan-2027)', 'INE476A16G28', 'CRISIL A1+', 500, 2455.24, 8.36], ['', 'Sub Total', '', '', '', 2455.24, 8.36], ['', 'Total', '', '', '', 2455.24, 8.36], ['', 'TREPS', '', '', '', 2184.37, 17.06], ['', 'Net Receivables / (Payables)', '', '', '', 1500.54, 2.55], ['', 'Grand Total', '', '', '', 58777.55, 100]];
const pJB = F.fhParseSheet_(jbSheet), scJB = { code: 'JBARB', codeName: '', fileName: pJB.name, linkTitle: '', rows: pJB.rows, url: 'u' };
F.fhFinishScheme_({ name: 'Jio BlackRock Mutual Fund' }, scJB, '2026-10', { byHouse: {} }, {}, { log: [], problems: [] });
eq([pJB.rows.some(r => /Money Market Instruments/.test(r.name)), !!scJB.bad], [false, false], 'jio: a heading carrying the total above it is not a holding');
near(scJB.b.total, 100, 'jio: total'); near(scJB.b.mm, 8.36, 'jio: the certificate of deposit is money market, under its own heading');
// a real holding without an ISIN whose figure happens to equal the last total stays when a holding or a plain heading came between
const jbCash = [['', 'X Hybrid Fund'], MH, ['', 'Debt Instruments'], ['', '7.1% GOI 2034', 'IN0020240019', 'SOV', 10, 50, 50], ['', 'Total', '', '', '', 50, 50], ['', 'Others'], ['', 'Gold', '', '', 5, 50, 50], ['', 'Grand Total', '', '', '', 100, 100]];
eq(F.fhParseSheet_(jbCash).rows.map(r => r.name), ['7.1% GOI 2034', 'Gold'], 'a holding as large as the total before it, under its own heading, is kept');
const jbGold = [['', 'X Multi Asset Fund'], MH, ['', 'Debt Instruments'], ['', '7.1% GOI 2034', 'IN0020240019', 'SOV', 10, 50, 50], ['', 'Total', '', '', '', 50, 50], ['', 'Gold', '', '', 5, 50, 50], ['', 'Grand Total', '', '', '', 100, 100]];
eq(F.fhParseSheet_(jbGold).rows.map(r => r.name), ['7.1% GOI 2034', 'Gold'], 'and so is one with a quantity, right under the total');
const jbCash2 = [['', 'X Debt Fund'], MH, ['', 'Debt Instruments'], ['', '7.1% GOI 2034', 'IN0020240019', 'SOV', 10, 50, 50], ['', 'Total', '', '', '', 50, 50], ['', 'Cash & Cash Equivalents', '', '', '', 50, 50], ['', 'Grand Total', '', '', '', 100, 100]];
eq(F.fhParseSheet_(jbCash2).rows.length, 2, 'a cash line as large as the total before it is a holding, never a heading');

// 78. a scheme's code that is itself a name is the last name tried for a fund
eq([F.fhCodeName_('Navi Total Stock Market US Specific Equity Passive FoF'), F.fhCodeName_('YO27'), F.fhCodeName_('ZARBI - Monthly Portfolio'), F.fhCodeName_('AXISTAA'), F.fhCodeName_('Monthly Portfolio Fund')],
  ['Navi Total Stock Market US Specific Equity Passive FoF', '', '', '', 'Monthly Portfolio Fund'], 'code as a name: only when it reads like one');
const mfNavi = { byHouse: { 'navi mutual fund': [{ code: '7', norm: F.fhNorm_('Navi Total Stock Market US Specific Equity Passive FoF- Direct Plan- Growth') }, { code: '8', norm: F.fhNorm_('Navi Nifty Smallcap 250 Momentum quality index fund- Direct Plan') }] } };
const scNv = { code: 'Navi Total Stock Market US Specific Equity Passive FoF', codeName: '', pinName: '', fileName: 'Navi Ttl Stk Mkt US Specific Eq Pass FoF', linkTitle: '', rows: [{ name: 'Vanguard Total Stock Market ETF', isin: 'US9229087690', w: 99, head: '' }, { name: 'TREPS', isin: '', w: 1, head: '' }], url: 'u' };
F.fhFinishScheme_({ name: 'Navi Mutual Fund' }, scNv, '2026-10', mfNavi, {}, { log: [], problems: [] });
eq([scNv.name, scNv.fundCodes.length, scNv.alt], ['Navi Ttl Stk Mkt US Specific Eq Pass FoF', 0, ['Navi Total Stock Market US Specific Equity Passive FoF']], 'code as a name: kept as the last other name');
eq(F.fhMatch_(mfNavi, 'Navi Mutual Fund', F.fhPinName_('Navi Mutual Fund', 'Navi Nifty SmallCap250 Momentum Qlty 100', '')), ['8'], 'pin: Navi\'s momentum quality index fund');

console.log('all ' + n + ' checks passed');

