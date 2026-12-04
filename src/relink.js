/**
 * Matching the saved months to AMFI's funds again, without downloading anything.
 *
 * A scheme is matched to its AMFI fund codes by name, and names move: AMFI renames a scheme, a fund house changes how it
 * writes one, or the matching itself is improved here. Rather than fetch every fund house's files again to pick that up,
 * "npm run month -- --only=relink" reads the months already saved in docs/v1/<month>/ and matches them again.
 *
 * It only ever improves a scheme's codes: when no fund matches a scheme's names, whatever was saved stays.
 */
const F = require('./core'), A = require('./amfi'), AR = require('./archive');

/** The names a saved scheme can be found by, best first: the name pinned for it in fund-houses.json, its own name, and
 *  the code its file gave it when that reads like a name ("Navi Total Stock Market US Specific Equity Passive FoF"). */
function namesOf(house, sc) {
  return [F.fhPinName_(house.name, sc.key, sc.name), sc.name, F.fhCodeName_(sc.key), sc.key]
    .filter(function (n, i, a) { return n && a.indexOf(n) === i; });
}

/**
 * One fund house's schemes for one month, matched again. Two schemes of a fund house never end up with the same funds:
 * a scheme keeps the codes it has, and a name that would take another scheme's funds is passed over.
 * Returns [{ scheme, from, to, by }] for the schemes whose codes changed.
 */
function relinkHouse(house, schemes, mf) {
  const taken = {}, changed = [];
  schemes.forEach(function (sc) { if (sc.amfiCodes.length) taken[sc.amfiCodes.join(',')] = sc.id; });
  schemes.forEach(function (sc) {
    const names = namesOf(house, sc);
    for (let i = 0; i < names.length; i++) {
      const codes = F.fhMatch_(mf, house.name, names[i]).map(Number).sort(function (a, b) { return a - b; });
      if (!codes.length) continue;
      const key = codes.join(',');
      if (taken[key] && taken[key] !== sc.id) continue;      // another scheme of this fund house already has those funds
      if (key === sc.amfiCodes.join(',')) return;            // no change
      changed.push({ scheme: sc, from: sc.amfiCodes, to: codes, by: names[i] });
      delete taken[sc.amfiCodes.join(',')];
      sc.amfiCodes = codes;
      taken[key] = sc.id;
      return;
    }
  });
  return changed;
}

/** Every saved month matched again. Returns { months: [{ month, changed, schemes }], changed }. */
function relink(houses, funds, say) {
  say = say || function () {};
  const mf = A.matchModel(funds), byId = {}, names = {};
  houses.forEach(function (h) { byId[h.id] = h; names[h.id] = h.name; });
  const out = { months: [], changed: 0, gained: 0, lost: 0 };
  AR.months().forEach(function (month) {
    const all = AR.readMonth(month), byHouse = {};
    all.forEach(function (sc) { (byHouse[sc.fundHouse] = byHouse[sc.fundHouse] || []).push(sc); });
    let changed = [];
    Object.keys(byHouse).forEach(function (id) {
      const h = byId[id];
      if (!h) return;   // a fund house that is no longer in fund-houses.json: left exactly as saved
      changed = changed.concat(relinkHouse(h, byHouse[id], mf));
    });
    changed.forEach(function (c) { out.gained += Math.max(0, c.to.length - c.from.length); out.lost += Math.max(0, c.from.length - c.to.length); });
    out.changed += changed.length;
    out.months.push({ month: month, changed: changed });
    if (changed.length) AR.writeMonth(month, all, names);
    say('  ' + month + ': ' + changed.length + ' scheme(s) matched differently' + (changed.length ? ' (' + out.gained + ' fund codes gained, ' + out.lost + ' dropped)' : ''));
    changed.slice(0, 12).forEach(function (c) { say('      ' + c.scheme.id + ': ' + c.from.length + ' -> ' + c.to.length + ' funds, by "' + c.by + '"'); });
  });
  return out;
}

module.exports = { relink: relink, relinkHouse: relinkHouse, namesOf: namesOf };
