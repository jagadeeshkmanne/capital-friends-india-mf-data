// A tiny pretend fund house site for the tests:  node test/support/site.js <port>
// It serves the sample workbook under a few names, a list page, and three pages that behave like the sites that
// need a browser (dropdowns, a list shown a page at a time, a download button with no link).
const http = require('http'), fs = require('fs'), path = require('path');
const book = fs.readFileSync(path.join(__dirname, '..', 'sample.xlsx'));
const port = Number(process.argv[2]);
const page = function (body) { return '<!doctype html><html><head><meta charset="utf-8"><title>Pretend Mutual Fund</title></head><body>' + body + '</body></html>'; };
const PAGES = {
  '/list.html': page('<h1>Monthly portfolios</h1>' +
    '<a href="/files/2026/PPFCF_Sample_Monthly_Portfolio_Report_October_31_2026.xlsx" title="Parag Parikh Flexi Cap Fund">PPFCF</a> ' +
    '<a href="/files/2026/PPNEW_Sample_Monthly_Portfolio_Report_October_31_2026.xlsx" title="Sample New Fund">PPNEW</a> ' +
    '<a href="/files/2026/PPFCF_Sample_Monthly_Portfolio_Report_September_30_2026.xlsx" title="Parag Parikh Flexi Cap Fund">PPFCF</a> ' +
    '<a href="/files/2026/Sample_Fortnightly_Portfolio_October_15_2026.xlsx">Fortnightly</a>'),
  // two dropdowns; the links appear only when both are chosen (like Navi)
  '/dropdowns.html': page('<select id="financial_year"><option value="">Select</option><option>2025-2026</option><option>2026-2027</option></select>' +
    '<select id="duration"><option value="">Select Month</option><option>September</option><option>October</option></select><div id="list">No report available for selected date.</div>' +
    '<script>var show=function(){var y=document.getElementById("financial_year").value,m=document.getElementById("duration").value;' +
    'document.getElementById("list").innerHTML=y==="2026-2027"&&m==="October"?"<a href=\\"/docs/Sample_Flexi_Cap_Fund_1st_31st_October_2026_20261109191534.xlsx\\">Download</a>":"No report available for selected date.";};' +
    'document.getElementById("financial_year").addEventListener("change",show);document.getElementById("duration").addEventListener("change",show);</script>'),
  // a list shown one file at a time, with numbered pages (like JM)
  '/paged.html': page('<select><option>All</option></select><select><option>Other</option><option>Monthly Portfolio of Schemes</option></select><select><option>2025 - 2026</option><option>2026 - 2027</option></select>' +
    '<div id="list"></div><ul class="pagination"><li><a href="#" data-p="1">1</a></li><li><a href="#" data-p="2">2</a></li><li><a href="#" data-p="3">3</a></li></ul>' +
    '<script>var files=["Monthly Portfolio - Sample One Fund - Oct 31, 2026.xlsx","Monthly   Portfolio- Sample Two Fund - Oct 31, 2026.xlsx","Monthly Portfolio - Sample One Fund - Sep 30, 2026.xlsx"];' +
    'var draw=function(p){var s=document.querySelectorAll("select");document.getElementById("list").innerHTML=s[1].value==="Monthly Portfolio of Schemes"&&s[2].value==="2026 - 2027"?"<a href=\\"/CMS/downloads/Portfolio Disclosure/"+files[p-1]+"\\">Download</a>":"";};' +
    'document.querySelectorAll("select").forEach(function(s){s.addEventListener("change",function(){draw(1);});});' +
    'document.querySelectorAll("[data-p]").forEach(function(a){a.addEventListener("click",function(e){e.preventDefault();draw(Number(a.getAttribute("data-p")));});});</script>'),
  // a row with a download icon and no link (like ITI)
  '/button.html': page('<div class="file-list-section">Monthly Portfolio - September 2026 <a href="javascript:void(0)" onclick="location.href=\'/download?name=Sep\'"><img src="/icon_download.png" alt="download" width="16" height="16"></a></div>' +
    '<div class="file-list-section">Monthly Portfolio - October 2026 <a href="javascript:void(0)" onclick="location.href=\'/download?name=Oct\'"><img src="/icon_download.png" alt="download" width="16" height="16"></a></div>')
};
http.createServer(function (req, res) {
  const url = decodeURIComponent(req.url.replace(/#.*$/, '')), bare = url.replace(/\?.*$/, '');
  // a site that answers a browser and refuses anything else (told apart, as real ones do, by what the request says of itself)
  if (bare.indexOf('/guarded') === 0 && !req.headers['sec-fetch-dest'] && !req.headers['sec-fetch-mode']) { res.writeHead(403, { 'Content-Type': 'text/plain' }); res.end('Forbidden'); return; }
  if (bare === '/guarded.html') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(page('<a href="/guarded/files/Guarded_Flexi_Cap_Fund_October_2026.xlsx">October</a> <a href="/guarded/files/Guarded_Flexi_Cap_Fund_September_2026.xlsx">September</a>')); return; }
  if (bare === '/guarded/list' && req.method === 'POST') { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ files: [{ path: '/guarded/files/Posted_Liquid_Fund_October_2026.xlsx' }] })); return; }
  if (PAGES[bare]) { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(PAGES[bare]); return; }
  if (bare === '/icon_download.png') {   // a one-pixel picture for the download icon
    res.writeHead(200, { 'Content-Type': 'image/png' });
    res.end(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64'));
    return;
  }
  if (bare === '/redirect') { res.writeHead(302, { Location: '/list.html' }); res.end(); return; }
  if (bare === '/echo') {   // says back what was sent, for checking a POST
    let body = '';
    req.on('data', function (d) { body += d; });
    req.on('end', function () { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ method: req.method, type: req.headers['content-type'] || '', agent: req.headers['user-agent'] || '', body: body })); });
    return;
  }
  if (bare === '/download') { res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Disposition': 'attachment; filename="Sample Monthly Portfolio ' + url.replace(/^.*name=/, '') + ' 2026.xlsx"' }); res.end(book); return; }
  if (/\.xlsx$/.test(bare) && !/missing/i.test(bare)) { res.writeHead(200, { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }); res.end(book); return; }
  res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('Not found');
}).listen(port, '127.0.0.1');
