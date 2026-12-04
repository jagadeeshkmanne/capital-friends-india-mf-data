/**
 * Correcting the market cap split of the months already saved, without downloading anything.
 *
 * The market cap buckets describe a scheme's stocks. Two things used to be wrong about them:
 *
 *   - a REIT or InvIT was put in a bucket, because it is on AMFI's list like any listed company. But it is already
 *     counted as Real Estate, so it was being counted twice and the buckets came out bigger than the scheme's equity.
 *   - a foreign stock was in no bucket at all, because AMFI's list covers Indian companies only. A fund holding
 *     nothing but US stocks therefore had no market cap split whatsoever.
 *
 * src/core.js now gets this right when a month is read. This fixes the months already saved, exactly, from the
 * holdings saved beside them: the REIT weight comes out of the bucket it was put in, and the foreign stock weight
 * goes into "others" with the rest of the equity AMFI has not placed. The buckets then add up to the scheme's own
 * equity, which is the check this makes before changing anything.
 *
 * It is safe to run again: a scheme whose buckets already add up to its equity is left alone, and so is one whose
 * figures cannot be made to add up, which is reported instead.
 */
const AR = require('./archive');

const round = (v) => Math.round((Number(v) || 0) * 100) / 100;

/**
 * One scheme's corrected buckets, or null when there is nothing to do.
 * Returns { from, to } on a correction, or { skip: 'why' } when the figures do not add up afterwards.
 */
function recapScheme(sc) {
  const m = sc.marketCap || {}, a = sc.assets || {};
  const equity = round((a.equityIndia || 0) + (a.equityAbroad || 0));
  const sum = round((m.large || 0) + (m.mid || 0) + (m.small || 0) + (m.others || 0));
  if (Math.abs(sum - equity) < 0.02) return null;          // already the split of this scheme's stocks

  const reit = { Large: 0, Mid: 0, Small: 0 };
  let abroad = 0;
  (sc.holdings || []).forEach(function (h) {
    if (h.asset === 'REIT/InvIT' && reit[h.cap] !== undefined) reit[h.cap] += Number(h.weight) || 0;
    else if (h.asset === 'Foreign Equity') abroad += Number(h.weight) || 0;
  });

  const to = {
    large: round(Math.max(0, (m.large || 0) - reit.Large)),
    mid: round(Math.max(0, (m.mid || 0) - reit.Mid)),
    small: round(Math.max(0, (m.small || 0) - reit.Small)),
    others: round((m.others || 0) + abroad)
  };
  const after = round(to.large + to.mid + to.small + to.others);
  // a scheme whose buckets still do not add up to its equity is left exactly as it was: something else is going on,
  // and the next read of that fund house's file will work it out from the file itself
  if (Math.abs(after - equity) > 0.05) return { skip: 'buckets add to ' + after + ', equity is ' + equity };
  return { from: { large: m.large || 0, mid: m.mid || 0, small: m.small || 0, others: m.others || 0 }, to: to };
}

/** Every saved month corrected. Returns { months: [{ month, fixed, skipped }], fixed, skipped }. */
function recap(houseNames, say) {
  say = say || function () {};
  const out = { months: [], fixed: 0, skipped: 0 };
  AR.months().forEach(function (month) {
    const all = AR.readMonth(month);
    let fixed = 0, skipped = [];
    all.forEach(function (sc) {
      const r = recapScheme(sc);
      if (!r) return;
      if (r.skip) { skipped.push(sc.id + ': ' + r.skip); return; }
      sc.marketCap = r.to;
      fixed++;
    });
    out.fixed += fixed;
    out.skipped += skipped.length;
    out.months.push({ month: month, fixed: fixed, skipped: skipped });
    if (fixed) AR.writeMonth(month, all, houseNames);
    say('  ' + month + ': ' + fixed + ' scheme(s) market cap corrected' + (skipped.length ? ', ' + skipped.length + ' left alone' : ''));
    skipped.slice(0, 8).forEach(function (s) { say('      ' + s); });
  });
  return out;
}

module.exports = { recap: recap, recapScheme: recapScheme };
