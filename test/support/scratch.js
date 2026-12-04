// A scratch copy of the repo's layout in a temporary folder, a pretend fund house site on this machine, and the run
// pointed at both. Used by the tests that go all the way from a site to the published files.
const fs = require('fs'), os = require('os'), path = require('path'), { spawn } = require('child_process');

function start() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mfdata-test-')), port = 20000 + Math.floor(Math.random() * 30000);
  process.env.MFDATA_ROOT = root;
  process.env.NO_PROXY = process.env.no_proxy = '127.0.0.1,localhost';   // the pretend site is on this machine
  const site = 'http://127.0.0.1:' + port;
  fs.mkdirSync(path.join(root, 'data'), { recursive: true });
  fs.writeFileSync(path.join(root, 'fund-houses.json'), JSON.stringify({ fundHouses: [
    { id: 'sample', name: 'Sample Mutual Fund', enabled: true, site: site + '/list.html',
      format: site + '/files/{YYYY}/{CODE}_Sample_Monthly_Portfolio_Report_{Month}_{DD}_{YYYY}.xlsx', page: site + '/list.html',
      codes: { PPFCF: 'Parag Parikh Flexi Cap Fund' }, names: { PPNEW: 'Sample New Fund' } },
    { id: 'byhand', name: 'By Hand Mutual Fund', enabled: true, site: site + '/nowhere.html', format: 'auto', page: site + '/nowhere.html' },
    { id: 'dropdowns', name: 'Dropdowns Mutual Fund', enabled: true, site: site + '/dropdowns.html', format: site + '/docs/Sample_{*}_1st_{Dth}_{Month}_{YYYY}_{*}.xlsx', page: site + '/dropdowns.html', browser: 'navi' },
    { id: 'paged', name: 'Paged Mutual Fund', enabled: true, site: site + '/paged.html', format: site + '/CMS/downloads/{*}/Monthly{*}Portfolio{*}{Mon} {DD}, {YYYY}.xlsx', page: site + '/paged.html', browser: 'jm' },
    { id: 'button', name: 'Button Mutual Fund', enabled: true, site: site + '/button.html', format: 'auto', page: site + '/button.html', browser: 'iti' },
    { id: 'guarded', name: 'Guarded Mutual Fund', enabled: true, site: site + '/guarded.html', format: site + '/guarded/files/Guarded_{*}_{Month}_{YYYY}.xlsx', page: site + '/guarded.html' },
    { id: 'posted', name: 'Posted Mutual Fund', enabled: true, site: site + '/guarded.html', format: site + '/guarded/files/Posted_{*}_{Month}_{YYYY}.xlsx', page: 'POST:' + site + '/guarded/list?{"year":{YYYY}}' },
    { id: 'norule', name: 'No Rule Mutual Fund', enabled: false }
  ] }, null, 1));
  fs.writeFileSync(path.join(root, 'data', 'amfi-funds.csv'), ['code,name,fund_house,category,isin,isin_reinvest,nav_date',
    '111111,Parag Parikh Flexi Cap Fund - Direct Plan - Growth,Sample Mutual Fund,Equity Scheme - Flexi Cap Fund,INF879O01027,,2026-12-03',
    '111112,Parag Parikh Flexi Cap Fund - Regular Plan - Growth,Sample Mutual Fund,Equity Scheme - Flexi Cap Fund,INF879O01019,,2026-12-03',
    '111113,Sample Liquid Fund - Direct Plan - Growth,Sample Mutual Fund,Debt Scheme - Liquid Fund,INF879O01035,,2026-12-03',
    '111114,Sample Old Fund - Growth,Sample Mutual Fund,,INF879O01043,,2019-01-01',
    '222221,Parag Parikh Flexi Cap Fund - Direct Plan - Growth,By Hand Mutual Fund,,INF000X01011,,2026-12-03',
    '900000001,Some SIF - Growth,Some SIF,,INF000S01011,,2026-12-03'].join('\n') + '\n');
  fs.writeFileSync(path.join(root, 'data', 'market-cap.json'), JSON.stringify({ source: 'test', period: 'Jan-Jun 2026', stocks: {
    INE040A01034: ['HDFC Bank Ltd.', 'Large', 2], INE118A01012: ['Bajaj Holdings & Investment Ltd.', 'Mid', 120], INE850Z01012: ['Total Transport Systems Ltd.', 'Small', 2500] } }));
  const child = spawn(process.execPath, [path.join(__dirname, 'site.js'), String(port)], { stdio: 'ignore' });
  const stop = function () { try { child.kill(); } catch (e) { /* already gone */ } try { fs.rmSync(root, { recursive: true, force: true }); } catch (e) { /* leave it */ } };
  process.on('exit', stop);
  // wait until the site answers
  const RT = require('../../src/runtime');
  RT.delayMs = 0;
  for (let i = 0; i < 50; i++) {
    try { if (RT.UrlFetchApp.fetch(site + '/list.html').getResponseCode() === 200) return { root: root, site: site, stop: stop }; } catch (e) { /* not up yet */ }
    RT.Utilities.sleep(100);
  }
  throw new Error('The pretend site did not start');
}
module.exports = { start: start };
