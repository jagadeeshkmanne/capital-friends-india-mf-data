/**
 * Stage 3: the months saved in docs/v1/<month>/ -> the files people and apps read, docs/v1/latest/... and docs/v1/index.json.
 *
 * "Latest" is each fund's most recent month, the way a package's "latest" is its newest version. A fund house's newest
 * month is taken whole; a fund that month does not have (a fund house's files can come in a few at a time, or one was
 * missed) keeps the most recent month that has it, for as long as AMFI still lists the fund - so a month that is not
 * complete yet never takes away what an earlier one had. Fund houses publish on different days in the first ten days
 * of a month, so for a while some are a month ahead of others; every file says which month it is for.
 *
 * Caching: every list carries a short mark ("v") for each thing it points to, and index.json carries the marks of the
 * lists. A mark changes only when that file's content changes, so an app can keep what it has and fetch only what moved.
 * A file whose content did not change is not rewritten at all.
 */
const fs = require('fs'), path = require('path');
const A = require('./amfi'), AR = require('./archive'), H = require('./houses'), F = require('./core');

const SITE = 'https://capitalfriends.in';
const CREDIT = 'Data: Capital Friends (' + SITE + ') - free to use with this credit, CC BY 4.0';
const STOCK_ASSETS = { 'Equity': 1, 'Foreign Equity': 1, 'REIT/InvIT': 1 };

function json(v) { return JSON.stringify(v) + '\n'; }

/** What a list says about a scheme (no holdings). */
function summary(sc) {
  const o = { id: sc.id, name: sc.name, fundHouse: sc.fundHouse, month: sc.month, category: sc.category || '', amfiCodes: sc.amfiCodes, assets: sc.assets, marketCap: sc.marketCap, geography: sc.geography, stocks: sc.stocks, total: sc.total };
  if (sc.lt) o.lookThrough = { assets: sc.lt.assets, marketCap: sc.lt.marketCap, geography: sc.lt.geography, followed: sc.lt.followed };
  return o;
}

/**
 * A fund of funds holds other funds, so its own split says little ("95% fund units"). Its real split is its own holdings
 * plus, for every fund it holds, that fund's split in proportion. find(isin) gives the scheme a held fund belongs to.
 * A fund held is followed into the funds it holds in turn, and never round in a circle.
 * Sets sc.lt = { assets, marketCap, geography, followed: % of the fund units that could be followed, funds: [...] }, or null
 * when the scheme holds no fund that can be followed.
 */
function lookThrough(sc, find, seen) {
  const top = !seen;   // only a scheme's own answer is kept: one worked out on the way to another may have stopped at a circle
  if (top && sc.lt !== undefined) return sc.lt;
  seen = Object.assign({}, seen); seen[sc.id] = 1;
  const a = Object.assign({}, sc.assets), cap = Object.assign({}, sc.marketCap), geo = Object.assign({}, sc.geography), funds = [];
  let followed = 0, units = 0;
  sc.holdings.forEach(function (h) {
    if (h.asset !== 'Fund Units' || !(h.weight > 0)) return;
    units += h.weight;
    const u = find(h.isin);
    if (!u || seen[u.id] || !(u.total > 0)) { funds.push({ name: h.name, isin: h.isin, weight: h.weight }); return; }
    const us = lookThrough(u, find, seen) || u, k = h.weight / u.total;
    Object.keys(a).forEach(function (x) { a[x] += us.assets[x] * k; });
    a.fundUnits -= h.weight;
    Object.keys(cap).forEach(function (x) { cap[x] += us.marketCap[x] * k; });
    geo.india += us.geography.india * k - h.weight;
    geo.abroad += us.geography.abroad * k;
    followed += h.weight;
    funds.push({ name: h.name, isin: h.isin, weight: h.weight, scheme: u.id });
  });
  const tidy = function (o) { Object.keys(o).forEach(function (x) { o[x] = Math.round(o[x] * 100) / 100 + 0; }); return o; };
  const out = followed ? { assets: tidy(a), marketCap: tidy(cap), geography: tidy(geo), followed: Math.round(followed * 1000 / units) / 10, funds: funds } : null;
  if (top) sc.lt = out;
  return out;
}

/** A name for a group of AMFI funds that are one scheme: what their names have in common. */
function commonName(names) {
  if (!names.length) return '';
  let p = names[0];
  names.forEach(function (n) { let i = 0; const a = p.toLowerCase(), b = n.toLowerCase(); while (i < a.length && i < b.length && a[i] === b[i]) i++; p = p.slice(0, i); });
  // when the names part in the middle of a word ("... - Di|rect" and "... - Di|vidend"), go back to the end of the last whole word
  if (/[a-z0-9]$/i.test(p) && names.some(function (n) { return /[a-z0-9]/i.test(n.charAt(p.length)); })) p = p.replace(/[^\s]*$/, '');
  return p.replace(/[\s\-\u2013\u2014(:,]+$/, '').replace(/\s+/g, ' ').trim() || names[0];
}

function publish(opt) {
  opt = opt || {};
  const say = opt.say || function () {};
  const houses = H.load(), houseBy = {}, houseNames = {};
  houses.forEach(function (h) { houseBy[h.id] = h; houseNames[h.id] = h.name; });
  const funds = (opt.funds || A.readFunds()).filter(A.isMutualFund), fundBy = {}, isLive = A.liveCheck(funds);
  funds.forEach(function (f) { fundBy[f.code] = f; });
  const mcap = A.readMarketCap();

  // each fund house's newest month
  const months = AR.months(), monthInfo = [], newest = {}, listed = {};
  months.forEach(function (month) {
    const list = JSON.parse(fs.readFileSync(path.join(AR.V1, month, 'schemes.json'), 'utf8')).schemes, hs = {};
    listed[month] = list;
    list.forEach(function (sc) { hs[sc.fundHouse] = 1; newest[sc.fundHouse] = month; });
    monthInfo.push({ month: month, fundHouses: Object.keys(hs).length, schemes: list.length, schemesPath: month + '/schemes.json', holdingsPath: month + '/holdings.csv.gz' });
  });
  // each fund's most recent month: newest month first, a fund house's newest month whole, then from each earlier month
  // only the funds (AMFI codes) no later month has and AMFI still lists. pick[month][scheme id] = the codes it keeps
  // (null: all of its own)
  const liveCode = {}, covered = {}, pick = {};
  funds.forEach(function (f) { if (isLive(f)) liveCode[f.code] = 1; });
  months.slice().reverse().forEach(function (month) {
    listed[month].forEach(function (sc) {
      const p = pick[month] = pick[month] || {};
      if (newest[sc.fundHouse] === month) { p[sc.id] = null; sc.amfiCodes.forEach(function (c) { covered[c] = 1; }); return; }
      const left = sc.amfiCodes.filter(function (c) { return !covered[c] && liveCode[c]; });
      if (!left.length) return;
      left.forEach(function (c) { covered[c] = 1; });
      p[sc.id] = left;
    });
  });
  let schemes = [];
  const byId = {};
  months.slice().reverse().forEach(function (month) {
    if (!Object.keys(pick[month] || {}).length) return;   // nothing from this month: its holdings are not even read
    AR.readMonth(month).forEach(function (sc) {
      if (!(sc.id in pick[month])) return;
      const keep = pick[month][sc.id], same = byId[sc.id];
      if (same) { same.amfiCodes = same.amfiCodes.concat(keep || []); return; }   // the same scheme in a later month: these plans join it
      if (keep) sc.amfiCodes = keep;
      schemes.push(sc); byId[sc.id] = sc;
    });
  });
  schemes.sort(function (a, b) { return a.id < b.id ? -1 : a.id > b.id ? 1 : 0; });
  const earlier = schemes.filter(function (sc) { return sc.month !== newest[sc.fundHouse]; }).length;

  const out = path.join(AR.V1, 'latest'), written = {};
  let changed = 0;
  const put = function (rel, text) { written[rel] = 1; if (AR.writeIfChanged(path.join(out, rel), text)) changed++; return AR.hash(text); };

  // 1. a file per scheme, and which scheme each AMFI code belongs to
  const codeOf = {}, stock = {}, byHouse = {}, isins = {};
  schemes.forEach(function (sc) { sc.amfiCodes.forEach(function (c) { if (!codeOf[c]) codeOf[c] = sc; }); });
  funds.forEach(function (f) { if (f.isin) isins[f.isin] = f.code; if (f.isinReinvest) isins[f.isinReinvest] = f.code; });
  const held = function (isin) { return isins[isin] ? codeOf[isins[isin]] : null; };   // the scheme a fund's ISIN belongs to
  schemes.forEach(function (sc) { lookThrough(sc, held); });
  const top = function (o) { return Object.keys(o).sort(function (a, b) { return o[b] - o[a] || (a < b ? -1 : 1); })[0] || ''; };
  schemes.forEach(function (sc) {
    const h = houseBy[sc.fundHouse] || { id: sc.fundHouse, name: sc.fundHouse }, cats = {};
    sc.amfiCodes.forEach(function (c) { const f = fundBy[c]; if (f && f.category) cats[f.category] = (cats[f.category] || 0) + 1; });
    sc.category = top(cats);   // AMFI's category for the scheme ("Equity Scheme - Large Cap Fund"), from its funds
    const doc = {
      id: sc.id, name: sc.name, fundHouse: { id: h.id, name: h.name }, month: sc.month, category: sc.category,
      funds: sc.amfiCodes.map(function (c) { const f = fundBy[c]; return f ? { amfiCode: c, name: f.name, plan: A.planOf(f.name), isin: f.isin } : { amfiCode: c }; }),
      assets: sc.assets, marketCap: sc.marketCap, geography: sc.geography, stocks: sc.stocks, total: sc.total
    };
    if (sc.lt) doc.lookThrough = sc.lt;
    doc.holdings = sc.holdings; doc.source = sc.source; doc.credit = CREDIT;
    sc.v = put(sc.id + '.json', json(doc));
    (byHouse[sc.fundHouse] = byHouse[sc.fundHouse] || []).push(sc);
    sc.holdings.forEach(function (x) {
      if (!STOCK_ASSETS[x.asset] || !/^[A-Z]{2}[A-Z0-9]{9}\d$/.test(x.isin) || !(x.weight > 0)) return;
      const st = stock[x.isin] = stock[x.isin] || { names: {}, industry: {}, held: [] };
      st.names[x.name] = (st.names[x.name] || 0) + 1;
      if (x.industry) st.industry[x.industry] = (st.industry[x.industry] || 0) + 1;
      const e = { scheme: sc.id, name: sc.name, fundHouse: sc.fundHouse, month: sc.month, weight: x.weight };
      if (x.hedged) e.hedged = x.hedged;
      st.held.push(e);
    });
  });

  // 2. a file per fund house
  const prev = (function () { try { return JSON.parse(fs.readFileSync(path.join(AR.V1, 'index.json'), 'utf8')); } catch (e) { return {}; } })();
  const prevHouse = {};
  (prev.fundHouses || []).forEach(function (h) { prevHouse[h.id] = h; });
  const day = AR.today(), houseList = [];
  Object.keys(byHouse).sort().forEach(function (id) {
    const list = byHouse[id], h = houseBy[id] || { id: id, name: id }, codes = {};
    list.forEach(function (sc) { sc.amfiCodes.forEach(function (c) { codes[c] = 1; }); });
    const v = AR.hash(list.map(function (sc) { return sc.id + ':' + sc.v; }).join('|'));
    const updated = prevHouse[id] && prevHouse[id].v === v ? prevHouse[id].updated : day;
    put(id + '/index.json', json({ id: id, name: h.name, month: newest[id], v: v, updated: updated, schemes: list.map(function (sc) { return Object.assign(summary(sc), { v: sc.v }); }), credit: CREDIT }));
    houseList.push({ id: id, name: h.name, month: newest[id], schemes: list.length, funds: Object.keys(codes).length, v: v, updated: updated, path: 'latest/' + id + '/index.json' });
  });

  // 3. the lists across all fund houses
  const lists = {};
  lists.schemes = { path: 'latest/schemes.json', v: put('schemes.json', '{"schemes":[\n' + schemes.map(function (sc) { return JSON.stringify(Object.assign(summary(sc), { v: sc.v })); }).join(',\n') + '\n],"credit":' + JSON.stringify(CREDIT) + '}\n') };
  const codeKeys = Object.keys(codeOf).map(Number).sort(function (a, b) { return a - b; });
  lists.amfiCodes = { path: 'latest/amfi-codes.json', v: put('amfi-codes.json', '{"codes":{\n' + codeKeys.map(function (c) { return '"' + c + '":' + JSON.stringify(codeOf[c].id); }).join(',\n') + '\n},"credit":' + JSON.stringify(CREDIT) + '}\n') };
  codeKeys.forEach(function (c) {
    const sc = codeOf[c], f = fundBy[c] || { code: c, name: '' }, h = houseBy[sc.fundHouse] || { id: sc.fundHouse, name: sc.fundHouse };
    const doc = { amfiCode: c, name: f.name, plan: A.planOf(f.name), isin: f.isin || '', isinReinvest: f.isinReinvest || '', category: f.category || '', navDate: f.navDate || '',
      fundHouse: { id: h.id, name: h.name }, scheme: { id: sc.id, name: sc.name, month: sc.month, v: sc.v, path: 'latest/' + sc.id + '.json' },
      assets: sc.assets, marketCap: sc.marketCap, geography: sc.geography, stocks: sc.stocks, total: sc.total };
    if (sc.lt) doc.lookThrough = { assets: sc.lt.assets, marketCap: sc.lt.marketCap, geography: sc.lt.geography, followed: sc.lt.followed };
    doc.credit = CREDIT;
    put('funds/' + c + '.json', json(doc));
  });
  const stockList = Object.keys(stock).sort().map(function (isin) {
    const st = stock[isin], hs = {};
    st.held.sort(function (a, b) { return b.weight - a.weight || (a.scheme < b.scheme ? -1 : 1); });
    st.held.forEach(function (e) { hs[e.fundHouse] = 1; });
    const row = { isin: isin, name: mcap.names[isin] || top(st.names), cap: mcap.caps[isin] || '', industry: top(st.industry), schemes: st.held.length, fundHouses: Object.keys(hs).length };
    row.v = put('stocks/' + isin + '.json', json(Object.assign({}, row, { heldBy: st.held, credit: CREDIT })));
    return row;
  }).sort(function (a, b) { return b.schemes - a.schemes || (a.isin < b.isin ? -1 : 1); });
  lists.stocks = { path: 'latest/stocks.json', v: put('stocks.json', '{"stocks":[\n' + stockList.map(function (s) { return JSON.stringify(s); }).join(',\n') + '\n],"credit":' + JSON.stringify(CREDIT) + '}\n') };
  lists.fundIsins = { path: 'latest/fund-isins.json', v: put('fund-isins.json', '{"isins":{\n' + Object.keys(isins).sort().map(function (i) { return '"' + i + '":' + isins[i]; }).join(',\n') + '\n},"credit":' + JSON.stringify(CREDIT) + '}\n') };

  // 4. coverage: per fund house, how many of AMFI's live funds have holdings, and what is missing
  const cover = [], total = { liveFunds: 0, withHoldings: 0 };
  const allHouses = {};
  funds.forEach(function (f) { (allHouses[f.house] = allHouses[f.house] || []).push(f); });
  Object.keys(allHouses).sort().forEach(function (name) {
    const h = houses.filter(function (x) { return x.name.toLowerCase() === name.toLowerCase(); })[0];
    const live = allHouses[name].filter(isLive), groups = {};
    live.forEach(function (f) { const k = F.fhNorm_(A.schemeName(f.name)); (groups[k] = groups[k] || []).push(f); });
    const have = live.filter(function (f) { return !!codeOf[f.code]; }).length;
    const missing = Object.keys(groups).filter(function (k) { return !groups[k].some(function (f) { return !!codeOf[f.code]; }); })
      .map(function (k) { return commonName(groups[k].map(function (f) { return A.schemeName(f.name); })); }).sort();
    const list = (h && byHouse[h.id]) || [];
    total.liveFunds += live.length; total.withHoldings += have;
    cover.push({ id: h ? h.id : '', name: name, month: list.length ? newest[h.id] : '', schemes: list.length, liveFunds: live.length, withHoldings: have,
      percent: live.length ? Math.round(have * 1000 / live.length) / 10 : 0,
      status: !h ? 'Not in fund-houses.json yet' : !h.format ? 'No rule yet' : list.length ? 'OK' : 'No data yet',
      withoutAmfiCode: list.filter(function (sc) { return !sc.amfiCodes.length; }).map(function (sc) { return sc.name; }),
      totalOff: list.filter(function (sc) { return sc.total < 98 || sc.total > 102; }).map(function (sc) { return sc.name + ' (' + sc.total + '%)'; }),
      fromEarlierMonth: list.filter(function (sc) { return sc.month !== newest[h.id]; }).map(function (sc) { return sc.name + ' (' + sc.month + ')'; }),
      missing: missing });
  });
  total.percent = total.liveFunds ? Math.round(total.withHoldings * 1000 / total.liveFunds) / 10 : 0;
  if (AR.writeIfChanged(path.join(AR.V1, 'coverage.json'), '{"total":' + JSON.stringify(total) + ',"marketCapList":' + JSON.stringify(mcap.period) + ',"fundHouses":[\n' + cover.map(function (c) { return JSON.stringify(c); }).join(',\n') + '\n],"credit":' + JSON.stringify(CREDIT) + '}\n')) changed++;

  // 5. files of schemes, funds and stocks that are gone
  let removed = 0;
  (function sweep(dir, rel) {
    if (!fs.existsSync(dir)) return;
    fs.readdirSync(dir).forEach(function (name) {
      const p = path.join(dir, name), r = rel ? rel + '/' + name : name;
      if (fs.statSync(p).isDirectory()) { sweep(p, r); try { fs.rmdirSync(p); } catch (e) { /* not empty */ } }
      else if (!written[r]) { try { fs.unlinkSync(p); removed++; } catch (e) { say('Could not remove ' + r + ': ' + e.message); } }
    });
  })(out, '');

  // 6. the index: what exists and the mark of each part
  const version = AR.hash(houseList.map(function (h) { return h.id + ':' + h.v; }).join('|') + Object.keys(lists).map(function (k) { return lists[k].v; }).join('|'));
  const index = {
    name: 'Capital Friends - India mutual fund data',
    about: 'What every Indian mutual fund holds, read every month from the fund houses\' own portfolio disclosures.',
    site: SITE, docs: 'https://github.com/jagadeeshkmanne/capital-friends-india-mf-data#readme', licence: 'CC BY 4.0', credit: CREDIT,
    version: version, updated: prev.version === version && prev.updated ? prev.updated : day,
    counts: { fundHouses: houseList.length, schemes: schemes.length, funds: codeKeys.length, stocks: stockList.length, liveFundsCovered: total.percent },
    months: monthInfo.reverse(), lists: lists, coverage: 'coverage.json', fundHouses: houseList
  };
  if (AR.writeIfChanged(path.join(AR.V1, 'index.json'), JSON.stringify(index, null, 1) + '\n')) changed++;
  AR.writeIfChanged(path.join(AR.DOCS, '.nojekyll'), '');
  say('Published: ' + houseList.length + ' fund houses, ' + schemes.length + ' schemes' + (earlier ? ' (' + earlier + ' kept from an earlier month)' : '') + ', ' + codeKeys.length + ' AMFI funds, ' + stockList.length + ' stocks - ' + changed + ' file(s) changed, ' + removed + ' removed');
  return { index: index, changed: changed, removed: removed, coverage: { total: total, fundHouses: cover } };
}

module.exports = { publish: publish, commonName: commonName, summary: summary, lookThrough: lookThrough, CREDIT: CREDIT };
