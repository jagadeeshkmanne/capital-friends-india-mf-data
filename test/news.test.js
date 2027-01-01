// The news of RBI and SEBI (src/news.js), on feeds written in the shape of the real ones
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path');
const N = require('../src/news');
let n = 0;
const eq = (a, b, why) => { assert.deepStrictEqual(a, b, why); n++; };

const R = (id, at, title, body) => '<item><title><![CDATA[' + title + ']]></title><description><![CDATA[<p>' + body + '</p>]]></description><link>https://www.rbi.org.in/scripts/BS_PressReleaseDisplay.aspx?prid=' + id + '</link><pubDate>' + at + '</pubDate></item>';
const S = (place, id, at, title) => '<item><title>' + title + '</title><description>' + title + '</description><link>https://www.sebi.gov.in/' + place + '/oct-2026/some-words_' + id + '.html</link><pubDate>' + at + '</pubDate></item>';
const RBI = '<?xml version="1.0" encoding="utf-8"?><rss version="2.0"><channel><title>PRESS RELEASES FROM RBI</title><link>https://www.rbi.org.in</link><description>This is Feed from RBI for Press Releases.</description>' + [
  R(64305, 'Thu, 31 Dec 2026 18:15:00', 'Final redemption under Sovereign Gold Bond (SGB) Scheme &ndash; Redemption Price for final redemption of SGB 2018-19 Series-IV due on January 01, 2027'.replace('&ndash;', '–'), 'In terms of the notification, the Gold Bonds shall be repayable on the expiration of eight years. 2. Further, the redemption price of SGB shall be based on the simple average of closing price of gold of 999 purity of the previous three business days. Accordingly, the redemption price for the final redemption due on January 01, 2027 shall be ₹13,486/- (Rupees Thirteen Thousand Four Hundred and Eighty Six only) per unit of SGB'),
  R(64304, 'Thu, 31 Dec 2026 18:10:00', 'Reserve Bank of India imposes monetary penalty on Beed District Central Co-operative Bank Ltd., Maharashtra', 'The Reserve Bank of India (RBI) has, by an order dated December 29, 2026, imposed a monetary penalty of ₹1.00 lakh'),
  R(64303, 'Thu, 31 Dec 2026 17:55:00', 'Data on India&#39;s Invisibles for Second Quarter (July-September) of 2026-27', 'Preliminary data'),
  R(64290, 'Wed, 30 Dec 2026 18:00:00', 'RBI imposes monetary penalty on five co-operative banks', 'x'),
  R(64289, 'Wed, 30 Dec 2026 17:50:00', 'RBI imposes monetary penalty on HDFC Bank Limited', 'x'),
  R(64280, 'Tue, 29 Dec 2026 17:50:00', 'Directions under Section 35A read with Section 56 of the Banking Regulation Act, 1949 (As Applicable to Co-operative Societies) – The Sitapur Urban Co-operative Bank Ltd., Sitapur, Uttar Pradesh – Extension of Period', 'x'),
  R(64279, 'Tue, 29 Dec 2026 17:45:00', 'RBI cancels the licence of The Example Mercantile Co-operative Bank Limited, Lucknow (Uttar Pradesh)', 'x'),
  R(64278, 'Tue, 29 Dec 2026 17:40:00', 'Withdrawal of Directions under Section 35A of the Banking Regulation Act, 1949 - Sample Sahakari Bank Ltd., Pune', 'x'),
  R(64201, 'Fri, 04 Dec 2026 10:00:00', 'Monetary Policy Statement, 2026-27 Resolution of the Monetary Policy Committee December 2 to 4, 2026', 'The MPC decided to reduce the policy repo rate under the liquidity adjustment facility (LAF) by 25 basis points to 5.00 per cent with immediate effect.'),
  R(64202, 'Fri, 04 Dec 2026 10:05:00', 'Minutes of the Monetary Policy Committee Meeting', 'policy repo rate'),
  R(64195, 'Thu, 03 Dec 2026 17:00:00', 'Premature redemption under Sovereign Gold Bond (SGB) Scheme - Redemption Price for premature redemption of SGB 2019-20 Series VII and SGB 2020-21 Series III due on December 10, 2026', 'the redemption price for premature redemption shall be Rs. 13,105/- per unit'),
  R(64190, 'Wed, 01 Jul 2026 17:00:00', 'Interest rate on Floating Rate Savings Bonds, 2020 (Taxable) for the period July 01, 2026 to December 31, 2026', 'The rate of interest has been retained at 8.05 per cent'),
].join('') + '</channel></rss>';
const SEBI = '<?xml version="1.0" encoding="UTF-8" standalone="no"?><rss version="2.0"><channel><ttl>60</ttl><title>SEBI RSS Feed</title>' + [
  S('enforcement/orders', 105413, '23 Oct, 2026 +0530', 'Order in the matter of Avadhut Sathe Trading Academy Private Limited'),
  S('enforcement/recovery-proceedings', 105437, '26 Oct, 2026 +0530', 'Completion Order for Recovery Certificate No. 8484 of 2024 in the matter of M/s Austral Coke and Projects Limited'),
  S('enforcement/orders', 105321, '16 Oct, 2026 +0530', 'Appeal No. 7107 of 2026 filed by Deepali Singhal'),
  S('enforcement/orders', 105362, '22 Oct, 2026 +0530', 'Adjudication order in the matter of Rishabh Tanwar Registered Research Analyst &lt;br&gt; &lt;a href="x"&gt;Corrigendum&lt;/a&gt;'),
  S('enforcement/orders', 105399, '23 Oct, 2026 +0530', 'Final Order in the matter of M/s. Kaynes &amp;amp; Sons Technology India Limited - Insider Trading'),
  S('media-and-notifications/press-releases', 105389, '22 Oct, 2026 +0530', 'Caution to Investors against Stock Tips offered through Invitation-only WhatsApp Groups'),
  S('legal/circulars', 105364, '22 Oct, 2026 +0530', 'Margin Waiver on Subsequent Buy/Sell Transactions Post Early Pay-In (EPI) in Cash Segment'),
  S('legal/circulars', 105350, '21 Oct, 2026 +0530', 'Ease of doing investment - nomination for demat accounts and mutual fund folios'),
].join('') + '</channel></rss>';

// reading
const a = N.itemsOf(RBI), b = N.itemsOf(SEBI);
eq([a.length, b.length], [12, 8]); eq([a[0].on, b[0].on, N.dayIn('January 01, 2027'), N.dayIn('no day')], ['2026-12-31', '2026-10-23', '2027-01-01', '']);
eq(a[2].title, 'Data on India\'s Invisibles for Second Quarter (July-September) of 2026-27', 'marks in a title');
const k = a.map(N.rbi), by = id => k.find(x => x && x.id === 'rbi-' + id);
// gold bonds: which series, final or early, the price and the day
eq([by(64305).kind, by(64305).series, by(64305).what, by(64305).price, by(64305).due], ['gold', ['2018-19 IV'], 'final', 13486, '2027-01-01']);
eq([by(64195).series, by(64195).what, by(64195).price, by(64195).due], [['2019-20 VII', '2020-21 III'], 'early', 13105, '2026-12-10']);
// banks: fined, limits, closed, limits removed; "five banks" names nobody
eq(k.filter(x => x && x.kind === 'bank').map(x => [x.act, x.name]), [['fined', 'Beed District Central Co-operative Bank Ltd., Maharashtra'], ['fined', 'HDFC Bank Limited'], ['limits', 'The Sitapur Urban Co-operative Bank Ltd., Sitapur, Uttar Pradesh'], ['closed', 'The Example Mercantile Co-operative Bank Limited, Lucknow'], ['lifted', 'Sample Sahakari Bank Ltd., Pune']]);
// the rate decision, not its minutes; the savings bonds
eq([by(64201).kind, by(64201).repo, by(64201).move, by(64202)], ['rate', 5, 'down', undefined]); eq([by(64190).kind, by(64190).rate], ['savings', 8.05]); eq(k.filter(x => !x).length, 3, 'statistics, minutes and unnamed banks are left out');
const keep = N.rbi({ title: 'Monetary Policy Statement, 2026-27 Resolution of the Monetary Policy Committee', url: 'https://www.rbi.org.in/x?prid=9', on: '2027-02-05', body: 'to keep the policy repo rate under the LAF unchanged at 5.25 per cent' }); eq([keep.repo, keep.move], [5.25, 'same']);
// SEBI: orders that name a company, warnings, and rules on funds and nominees
eq(b.map(N.sebi).filter(Boolean).map(x => [x.kind, (x.names || []).join(' + ')]), [['order', 'Avadhut Sathe Trading Academy Private Limited'], ['order', 'Kaynes & Sons Technology India Limited'], ['caution', ''], ['rule', '']]);
// as SEBI really writes them
eq(N.companiesIn('Adjudication Order in the matter of investigation into front running by Mr. Navnit Gadoya, Ms. Surbhi Aggarwal and Mr. Sudhanshu Aggarwal in respect of JHP Securities Private Limited'), ['JHP Securities Private Limited']);
eq(N.companiesIn('Final Order in respect of Alpha Broking LLP and Beta Shares Ltd in the matter of trading in the scrip of Kaynes Technology India Limited'), ['Alpha Broking LLP', 'Beta Shares Ltd', 'Kaynes Technology India Limited']);
eq(N.companiesIn('Order in the matter of Mr. A. B. Shah, Proprietor of Good Tips'), []);
// together: each once, the newest first, none older than 90 days
const m = N.merge(k.filter(Boolean), k.filter(Boolean).concat(b.map(N.sebi).filter(Boolean)), '2027-01-01'); eq(new Set(m.map(x => x.id)).size, m.length); eq([m[0].id, m[1].id], ['rbi-64305', 'rbi-64304']); eq(m.some(x => x.on < '2026-10-03'), false, 'the July one is gone');
// published only when there is something new
const V1 = fs.mkdtempSync(path.join(os.tmpdir(), 'news-')); const one = N.publish(m, '2027-01-01', V1), two = N.publish(m.slice(0, 2), '2027-01-01', V1); eq([one.changed, one.added.length, two.changed, two.kept, two.added.length], [true, m.length, false, m.length, 0]);
const file = JSON.parse(fs.readFileSync(path.join(V1, 'news', 'latest.json'), 'utf8')); eq([file.days, file.items.length, Object.keys(file).join(), file.read], [90, m.length, 'days,read,items,note,sources', { rbi: '', sebi: '' }]);
N.publish([], '2027-01-02', V1, ['sebi']); N.publish([], '2027-01-03', V1, ['rbi']); eq(JSON.parse(fs.readFileSync(path.join(V1, 'news', 'latest.json'), 'utf8')).read, { rbi: '2027-01-03', sebi: '2027-01-02' }, 'the last day each could be read'); eq(JSON.stringify(file).includes('Rupees Thirteen'), false, 'nothing of the text itself is kept');
console.log('all ' + n + ' news checks passed');
