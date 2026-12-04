/**
 * Stage 1: gets each fund house's files for a month into raw/<month>/<fund house>/ and lists them in files.json there.
 *
 * Three ways, tried in this order until the month is complete:
 *   1. the fund house's rule in fund-houses.json, with plain web requests;
 *   2. links.txt in that folder: links you pasted there yourself, one per line;
 *   3. the site opened in Chrome on this machine (src/browser.js), for the sites that only answer a browser.
 * A workbook you put in the folder yourself needs none of them: src/read.js reads whatever is there.
 *
 * A file that is already there is never downloaded again, so a run can be repeated as often as you like.
 */
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const F = require('./core'), RT = require('./runtime');
const { houseDir, readManifest } = require('./read');

function writeManifest(dir, man) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'files.json'), JSON.stringify(man, null, 1) + '\n');
}

/** A safe, readable file name for a download. NJ keeps the name in the link's query (viewfile.php?file=....xlsx), and
 *  HSBC's links have no extension at all, so it is added from what the file turned out to be. */
function fileNameFor(url, kind, buf, man) {
  const noHash = String(url).replace(/#.*$/, ''), bare = noHash.replace(/\?.*$/, '');
  let base = F.fhDecode_(/\.(xlsx|xls|zip)$/i.test(bare) || !/\.(xlsx|xls|zip)$/i.test(noHash) ? bare : noHash);
  base = base.replace(/^.*[\/=]/, '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(-140) || 'file';
  if (!/\.(xlsx|xls|zip)$/i.test(base)) {
    let isBook = false;
    try { isBook = kind === 'zip' && RT.unzip(buf).some(function (p) { return p.getName() === 'xl/workbook.xml'; }); } catch (e) { isBook = false; }
    base += kind === 'xls' ? '.xls' : isBook ? '.xlsx' : '.zip';
  }
  if (man.files.some(function (f) { return f.file === base && f.url !== url; })) {   // the same name from two folders of the site
    base = base.replace(/(\.[a-z]+)$/i, '-' + crypto.createHash('sha1').update(String(url)).digest('hex').slice(0, 6) + '$1');
  }
  return base;
}

/** Saves one downloaded file in the fund house's folder and lists it. f: { url, name, kind, buf, k: { code, name, title, asOn }, via, page }.
 *  A file that came from a download button has no address of its own: it is kept under the name the site gave it. */
function keep(dir, man, f) {
  const k = f.k || {}, name = fileNameFor(f.url || f.name || 'file', f.kind, f.buf, man);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, name), f.buf);
  man.files = man.files.filter(function (x) { return x.file !== name; });
  const entry = { file: name };
  if (f.url) entry.url = f.url;
  if (f.page) entry.page = f.page;
  if (k.code) entry.code = k.code;
  if (k.name) entry.name = k.name;
  if (k.title) entry.title = k.title;
  if (k.asOn) entry.asOn = true;
  if (f.via) entry.via = f.via;
  man.files.push(entry);
  return name;
}

function linksFile(dir) { try { return fs.readFileSync(path.join(dir, 'links.txt'), 'utf8'); } catch (e) { return ''; } }

/** One fund house, one month, without a browser. Returns { status: OK | PARTIAL | NOT_PUBLISHED | ERROR | SKIPPED, detail, files, got, log }. */
function fetchHouse(h, m, opt) {
  opt = opt || {};
  const key = F.fhKey_(m), dir = houseDir(key, h.id);
  let man = readManifest(dir) || { fundHouse: h.name, month: key, status: '', detail: '', files: [] };
  man.files = (man.files || []).filter(function (f) { return fs.existsSync(path.join(dir, f.file)); });
  if (opt.refetch) man.files = [];
  else if (man.status === 'OK' && man.files.length) return { status: 'SKIPPED', detail: man.detail, files: man.files.length, got: 0, log: [], man: man, dir: dir };
  const R = { log: [], problems: [], rows: 0, target: key, resume: true, have: {} };
  const had = { ids: {}, src: {}, nums: {}, codes: {}, lost: 0 };
  man.files.forEach(function (f) { if (f.url) had.src[F.fhSrcKey_(f.url)] = 1; });
  R.have[h.name.toLowerCase() + '\u0001' + key] = had;
  const s = Object.assign({}, h, { notes: linksFile(dir) });
  let got = 0;
  R.onFile = function (d, k) {
    if (k.asOn) {   // the link names no month: the sheet says which month the file is for, so it is read here to find out
      const probe = F.fhFileBlob_(d.blob, d.kind, d.url, s, key, R, k, d.http);
      if (probe.other || !probe.ok) return probe;
    }
    keep(dir, man, { url: d.url, kind: d.kind, buf: d.blob.getBytes(), k: k });
    got++;
    return { ok: true, schemes: [{}], had: 0 };
  };
  let res;
  try {
    res = F.fhTryMonth_(s, m, R);
    if (res.status !== 'OK') res = F.fhPasted_(s, m, res, R);
  } catch (e) { res = { status: 'ERROR', detail: String(e && e.message || e).slice(0, 200) }; }
  man.status = res.status;
  man.detail = res.status === 'OK' || res.status === 'PARTIAL' ? man.files.length + ' file(s)' + (res.status === 'PARTIAL' ? ' - ' + String(res.detail || '').replace(/^\d+ schemes?,?\s*/, '') : '') : res.detail || '';
  man.checked = new Date().toISOString();
  if (man.files.length || fs.existsSync(dir)) writeManifest(dir, man);
  return { status: res.status, detail: man.detail, files: man.files.length, got: got, man: man, dir: dir,
    log: R.log.filter(function (l) { return l[4] !== 'OK'; }).map(function (l) { return l[4] + ': ' + l[7] + (l[6] ? ' [' + String(l[6]).slice(0, 160) + ']' : ''); }) };
}

module.exports = { fetchHouse: fetchHouse, keep: keep, fileNameFor: fileNameFor, writeManifest: writeManifest, linksFile: linksFile };
