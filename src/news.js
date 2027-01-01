/**
 * News that can matter to a family, from two official feeds: RBI's press releases, and SEBI's orders, circulars and press releases.
 * GitHub runs this six times a day (.github/workflows/news.yml) -> docs/v1/news/latest.json, the last 90 days, the newest first.
 *
 *   gold      a government gold bond (SGB): RBI's price for the final or the early redemption of a series
 *   bank      RBI against a bank or a finance company: fined, limits on taking money out, licence cancelled, limits removed
 *   rate      RBI's rate decision: the repo rate, and whether it went up, down or stayed
 *   savings   the interest of RBI's Floating Rate Savings Bonds
 *   order     a SEBI order that names one or more companies
 *   caution   a SEBI warning to investors
 *   rule      a SEBI circular on mutual funds, demat accounts or nominees
 *
 * Everything else (auctions, statistics, recoveries from persons) is left out. Kept of a release: its title, its day, its link and the
 * few facts above. What it says is read on RBI's or SEBI's own page.
 *
 * read: the last day each feed could be read. On 1 January 2027 RBI's feed began to answer "not found" and its site turned programs
 * away: it is asked again at every run, as what we are and never as a browser, and its news comes back by itself when the feed does.
 *
 *   node src/news.js                                 both
 *   node src/news.js --rbi-file=a.xml --sebi-file=b.xml   from feeds already downloaded
 */
const fs = require('fs'), path = require('path');
const P = require('./paths');
const UA = 'capital-friends-india-mf-data (+https://github.com/jagadeeshkmanne/capital-friends-india-mf-data)';
const FEEDS = { rbi: 'https://rbi.org.in/pressreleases_rss.xml', sebi: 'https://www.sebi.gov.in/sebirss.xml' };
const DAYS = 90;

const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const p2 = n => String(n).padStart(2, '0');
/** the first day in a text: "Thu, 31 Dec 2026 18:15:00", "26 Oct, 2026 +0530", "January 01, 2027" -> "2026-12-31"; '' when there is none */
function dayIn(s) {
  const t = String(s || ''), a = t.match(/\b(\d{1,2})\s+([A-Za-z]{3,9}),?\s+(\d{4})\b/), b = t.match(/\b([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})\b/);
  const of = (y, m, d) => (MON[m.slice(0, 3).toLowerCase()] && +d >= 1 && +d <= 31 ? y + '-' + p2(MON[m.slice(0, 3).toLowerCase()]) + '-' + p2(+d) : '');
  return (a && of(a[3], a[2], a[1])) || (b && of(b[3], b[1], b[2])) || '';
}
const unxml = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&nbsp;|&#160;/g, ' ').replace(/&#(\d+);/g, (m, d) => String.fromCodePoint(+d)).replace(/&#x([0-9a-f]+);/gi, (m, d) => String.fromCodePoint(parseInt(d, 16))).replace(/&amp;/g, '&');
/** a tag's text, without CDATA marks, tags or double spaces */
function text(item, tag) {
  const m = item.match(new RegExp('<' + tag + '\\b[^>]*>([\\s\\S]*?)</' + tag + '>', 'i'));
  if (!m) return '';
  const cd = m[1].match(/<!\[CDATA\[([\s\S]*?)\]\]>/), raw = cd ? cd[1] : unxml(m[1]);
  return unxml(raw.replace(/<(br|\/p|\/div|\/tr|\/td|\/li)\b[^>]*>/gi, ' ').replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
}
/** the releases of a feed: [{ title, url, on, body }] */
const itemsOf = xml => (String(xml).match(/<item\b[\s\S]*?<\/item>/gi) || []).map(x => ({ title: text(x, 'title'), url: text(x, 'link'), on: dayIn(text(x, 'pubDate')), body: text(x, 'description') })).filter(x => x.title && /^https?:\/\//.test(x.url) && x.on);

/** "2018-19 Series-IV and SGB 2019-20 Series VII" -> ["2018-19 IV", "2019-20 VII"] */
function seriesIn(s) {
  const out = [];
  for (const m of String(s).matchAll(/\b(\d{4}-\d{2})(?:\d{2})?\s*[,–-]?\s*\(?\s*Series\s*[-–]?\s*([IVX]{1,5})\b/gi)) { const k = m[1] + ' ' + m[2].toUpperCase(); if (out.indexOf(k) < 0) out.push(k); }
  return out;
}
const tidy = s => String(s).replace(/^[\s,:;–-]+|[\s,:;–-]+$/g, '').replace(/\s+/g, ' ');
/** the bank or the company a release is about; '' when it is about several without naming them */
function nameIn(title) {
  const t = title.replace(/Reserve Bank of India/gi, 'RBI').replace(/Banking Regulation Act[^–-]*?(?:\)|1949)/gi, 'the Act');
  let m = t.match(/(?:penalty on|licen[cs]e of|directions? to|directions? on)\s+(.+)$/i);
  if (!m || /\bsection\b/i.test(m[1])) m = [0, t.split(/\s[–-]\s|:\s/).reverse().find(x => /\bbank\b|\bltd\b|\blimited\b/i.test(x) && !/\bsection\b|\bRBI\b/i.test(x)) || ''];
  const n = tidy(m[1].split(/\s[–-]\s/)[0]);
  // "five co-operative banks", "two NBFCs": nobody is named
  if (!n || /^(one|two|three|four|five|six|seven|eight|nine|ten|\d+|certain|several|various)\b/i.test(n) || /\bbanks\b|\bNBFCs\b/i.test(n)) return '';
  return tidy(n.replace(/\s*\((?:[^()]*)\)\s*$/, ''));
}

/** an RBI release -> what is kept of it, or null */
function rbi(x) {
  const t = x.title, id = (x.url.match(/prid=(\d+)/i) || [])[1];
  if (!id) return null;
  const keep = (kind, more) => Object.assign({ id: 'rbi-' + id, by: 'RBI', on: x.on, kind: kind, title: t, url: x.url }, more);
  if (/sovereign gold bond|\bSGB\b/i.test(t)) {
    const series = seriesIn(t).length ? seriesIn(t) : seriesIn(x.body.slice(0, 1500)), what = /premature/i.test(t) ? 'early' : /final|redemption/i.test(t) ? 'final' : '';
    if (!series.length || !what) return null;
    const m = x.body.match(/redemption price[\s\S]{0,700}?(?:₹|Rs\.?|INR)\s*([\d,]{4,9})/i), price = m ? +m[1].replace(/,/g, '') : 0, due = dayIn((t.match(/due on[^;]*/i) || x.body.match(/due (?:on|date)[^.;]{0,60}/i) || [''])[0]);
    return keep('gold', Object.assign({ series: series, what: what }, price > 2000 && price < 100000 ? { price: price } : {}, due ? { due: due } : {}));
  }
  if (/monetary policy committee/i.test(t) && /resolution|monetary policy statement/i.test(t) && !/minutes/i.test(t)) {
    const at = x.body.search(/policy repo rate/i), near = at < 0 ? '' : x.body.slice(Math.max(0, at - 120), at + 320), m = near.match(/(?:to|at)\s+(\d{1,2}\.\d{1,2})\s*(?:per\s?cent|%)/i);
    const move = /unchanged|keep the policy|maintain/i.test(near) ? 'same' : /reduc|lower|\bcut\b/i.test(near) ? 'down' : /increas|rais|hike/i.test(near) ? 'up' : '';
    return keep('rate', Object.assign({}, m ? { repo: +m[1] } : {}, move ? { move: move } : {}));
  }
  if (/floating rate savings bond|\bFRSB\b/i.test(t)) { const m = x.body.match(/(\d{1,2}\.\d{1,2})\s*(?:per\s?cent|%)(?![^.]{0,60}basis)/i); return keep('savings', m ? { rate: +m[1] } : {}); }
  const act = /cancel[^,]{0,40}licen[cs]e|licen[cs]e[^,]{0,20}cancel/i.test(t) ? 'closed' : /monetary penalty/i.test(t) ? 'fined' : /withdraw[^,]*directions|directions[^,]*withdraw|removal of directions/i.test(t) ? 'lifted' : /section 35 ?-?A|all[ -]inclusive directions|imposes? (?:restrictions|business restrictions)|supersession/i.test(t) ? 'limits' : '';
  const name = act ? nameIn(t) : '';
  return name ? keep('bank', { act: act, name: name }) : null;
}

/** every company a title names: "... in respect of JHP Securities Private Limited in the matter of trading in the scrip of Kaynes Technology India Ltd" */
function companiesIn(t) {
  const out = [];
  t.split(/\b(?:in the matter of|in respect of|against|scrips? of|shares of|by|into|involving|relating to|and its|noticees?)\b|;|\(|\)|\s[–-]\s/i).forEach(part => {
    part.split(/,\s+(?=(?:M\/s|[A-Z]))|\s+and\s+(?=[A-Z][^,]*\b(?:ltd|limited|llp)\b)/i).forEach(x => {
      const n = tidy(x.replace(/^\s*(M\/s\.?|Messrs\.?)\s*/i, '').replace(/^(and|the|order|final|of)\s+/i, ''));
      if (/\b(ltd|limited|llp|bank|mutual fund|asset management|trust|reit|invit)\b/i.test(n) && /^[A-Z0-9]/.test(n) && n.split(' ').length <= 10 && out.indexOf(n) < 0) out.push(n);
    });
  });
  return out.slice(0, 6);
}

/** a SEBI release -> what is kept of it, or null */
function sebi(x) {
  const t = tidy(x.title.replace(/<[^>]+>/g, ' ')), id = (x.url.match(/_(\d+)\.html?$/i) || [])[1], at = (x.url.match(/sebi\.gov\.in\/([a-z-]+\/[a-z-]+)\//i) || [])[1] || '';
  if (!id) return null;
  const keep = (kind, more) => Object.assign({ id: 'sebi-' + id, by: 'SEBI', on: x.on, kind: kind, title: t, url: x.url }, more);
  if (/^enforcement\/orders$/i.test(at)) {
    const names = /^appeal\b/i.test(t) ? [] : companiesIn(t);
    return names.length ? keep('order', { names: names }) : null;
  }
  if (/press-releases$/i.test(at) && /caution|beware|fraud|unregistered|stock tips|fake/i.test(t)) return keep('caution', {});
  if (/circulars$/i.test(at) && /mutual fund|nominat|demat account|folio|investor/i.test(t)) return keep('rule', {});
  return null;
}

/** the releases kept, old and new together: the newest first, each once, none older than 90 days */
function merge(old, fresh, today) {
  const by = {}, from = new Date(Date.parse(today) - DAYS * 864e5).toISOString().slice(0, 10);
  old.concat(fresh).forEach(x => { if (x.on >= from && x.on <= new Date(Date.parse(today) + 864e5).toISOString().slice(0, 10)) by[x.id] = x; });
  return Object.keys(by).map(k => by[k]).sort((a, b) => (a.on !== b.on ? (a.on < b.on ? 1 : -1) : (+b.id.split('-')[1]) - (+a.id.split('-')[1]) || (a.id < b.id ? 1 : -1)));
}
/** Writes the file when there is something new. ok: the feeds read today (['rbi', 'sebi']). Returns { kept, added, changed } */
function publish(fresh, today, V1, ok) {
  const file = path.join(V1, 'news', 'latest.json');
  let old = [], read = {};
  try { const was = JSON.parse(fs.readFileSync(file, 'utf8')); old = was.items; read = was.read || {}; } catch (e) { /* the first time */ }
  (ok || []).forEach(k => { read[k] = today; });
  const had = {}; old.forEach(x => { had[x.id] = 1; });
  const items = merge(old, fresh, today), added = items.filter(x => !had[x.id]);
  const out = '{"days":' + DAYS + ',"read":' + JSON.stringify({ rbi: read.rbi || '', sebi: read.sebi || '' }) + ',"items":[\n' + items.map(x => JSON.stringify(x)).join(',\n') + '\n],"note":"Titles and links of RBI\'s and SEBI\'s own releases. What they say is on their pages.","sources":' + JSON.stringify([FEEDS.rbi, FEEDS.sebi]) + '}\n';
  let was = ''; try { was = fs.readFileSync(file, 'utf8'); } catch (e) { /* the first time */ }
  if (was !== out) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, out); }
  return { kept: items.length, added: added, changed: was !== out };
}

async function get(url) {
  for (let n = 1; ; n++) {
    try { const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/rss+xml, application/xml, text/xml' }, signal: AbortSignal.timeout(60000) }); if (!r.ok) throw new Error('HTTP ' + r.status); return await r.text(); } catch (e) {
      if (n >= 3 || /HTTP 4/.test(e.message)) throw new Error(url + ': ' + (e.cause && e.cause.code || e.message));
      await new Promise(ok => setTimeout(ok, n * 4000));
    }
  }
}
const indiaToday = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);

async function main(args) {
  const opt = k => { const a = args.find(x => x.startsWith('--' + k + '=')); return a ? a.slice(k.length + 3) : ''; }, fresh = [], ok = [];
  let failed = 0;
  // one that cannot be read never stops the other; only SEBI's counts as a failure for now (see above)
  for (const [k, of] of [['rbi', rbi], ['sebi', sebi]]) {
    try {
      const all = itemsOf(opt(k + '-file') ? fs.readFileSync(opt(k + '-file'), 'utf8') : await get(FEEDS[k]));
      if (!all.length) throw new Error('no releases in the feed');
      const kept = all.map(of).filter(Boolean); fresh.push(...kept); ok.push(k);
      console.log(k.toUpperCase() + ': ' + all.length + ' releases from ' + all[all.length - 1].on + ' to ' + all[0].on + ', ' + kept.length + ' can matter to a family');
    } catch (e) { if (k !== 'rbi') failed++; console.error(k.toUpperCase() + ' NOT read: ' + e.message); }
  }
  const r = publish(fresh, opt('today') || indiaToday(), P.V1, ok);
  r.added.forEach(x => console.log('  + ' + x.on + ' ' + x.kind + ': ' + x.title));
  console.log('News: ' + r.kept + ' kept, ' + r.added.length + ' new');
  return failed;
}
if (require.main === module) main(process.argv.slice(2)).then(f => { process.exitCode = f ? 1 : 0; });

module.exports = { dayIn, itemsOf, seriesIn, nameIn, companiesIn, rbi, sebi, merge, publish, main };
