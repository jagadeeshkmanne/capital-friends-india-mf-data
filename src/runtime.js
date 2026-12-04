/**
 * What the reader (core.js) needs from the machine it runs on: web requests, zip files and old-format .xls workbooks.
 * Nothing here knows anything about mutual funds.
 *
 * Web requests go through curl, which every Mac, Linux and Windows 10+ machine has. That keeps the reader's code simple
 * (one request after another, no callbacks) and means there is nothing to install for it.
 */
const { execFileSync } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path'), zlib = require('zlib');

const RT = module.exports = {
  timeoutSec: 180,     // one request may take this long (a zip of a whole fund house's files can be 30 MB)
  delayMs: 250,        // a short pause after every request, so no site is hit in a burst
  trace: null          // set to [] to collect { url, code, ms } for every request (src/fetch.js prints it with --verbose)
};

/** A file in memory, with the handful of methods core.js calls on it. */
class Blob {
  constructor(buf, name, type) { this.buf = Buffer.isBuffer(buf) ? buf : Buffer.from(buf); this.name = name || ''; this.type = type || ''; }
  getBytes() { return this.buf; }
  getDataAsString() { return this.buf.toString('utf8'); }
  setContentType(t) { this.type = t; return this; }
  getName() { return this.name; }
}
RT.Blob = Blob;

/** The files inside a zip (an .xlsx is one too): [Blob]. Read from the directory at the end of the zip, so files written
 *  with their sizes after the data are read correctly. */
RT.unzip = function (buf) {
  let e = buf.length - 22;
  const stop = Math.max(0, buf.length - 22 - 65535);
  while (e >= stop && buf.readUInt32LE(e) !== 0x06054b50) e--;
  if (e < stop) throw new Error('Not a zip file (no end record)');
  const count = buf.readUInt16LE(e + 10), out = [];
  let p = buf.readUInt32LE(e + 16);
  if (count === 0xFFFF || p === 0xFFFFFFFF) throw new Error('Zip64 files are not supported');
  for (let i = 0; i < count; i++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) throw new Error('Damaged zip (directory entry ' + (i + 1) + ')');
    const flags = buf.readUInt16LE(p + 8), method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28), extraLen = buf.readUInt16LE(p + 30), commentLen = buf.readUInt16LE(p + 32), at = buf.readUInt32LE(p + 42);
    const name = buf.slice(p + 46, p + 46 + nameLen).toString(flags & 0x800 ? 'utf8' : 'latin1');
    p += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith('/')) continue;
    const start = at + 30 + buf.readUInt16LE(at + 26) + buf.readUInt16LE(at + 28), data = buf.slice(start, start + csize);
    if (method !== 0 && method !== 8) throw new Error('Zip entry "' + name + '" uses a compression this reader does not know (' + method + ')');
    out.push(new Blob(method === 8 ? zlib.inflateRawSync(data) : data, name));
  }
  return out;
};

/** An old-format .xls workbook -> [{ name, rows }], every sheet from cell A1, values as stored (a date is its day number,
 *  as in an .xlsx read by core.js). Needs the "xlsx" package (npm install). */
RT.readXls = function (buf) {
  let XLSX;
  try { XLSX = require('xlsx'); } catch (e) { throw new Error('This is an old-format .xls file: run "npm install" once so it can be read'); }
  const wb = XLSX.read(Buffer.isBuffer(buf) ? buf : Buffer.from(buf), { type: 'buffer', cellFormula: false, cellHTML: false, cellText: false, cellStyles: false });
  return wb.SheetNames.map(function (name) {
    const ws = wb.Sheets[name], rows = [];
    if (!ws || !ws['!ref']) return { name: name, rows: rows };
    const end = XLSX.utils.decode_range(ws['!ref']).e, dense = ws['!data'];
    for (let r = 0; r <= end.r; r++) {
      const row = [];
      for (let c = 0; c <= end.c; c++) {
        const cell = dense ? (dense[r] || [])[c] : ws[XLSX.utils.encode_cell({ r: r, c: c })];
        const v = !cell || cell.t === 'e' || cell.t === 'z' || cell.v === undefined || cell.v === null ? '' : cell.v;
        row.push(v instanceof Date ? Math.round((v.getTime() - Date.UTC(1899, 11, 30)) / 86400000) : v);
      }
      rows.push(row);
    }
    return { name: name, rows: rows };
  });
};

let seq = 0;
function sleep(ms) { if (ms > 0) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); }

/** One web request, done before the function returns. opt: { method: 'post', payload, contentType, headers }.
 *  An HTTP error (404, 500...) is an answer, not a failure; only a request that could not be made at all throws. */
function fetchSync(url, opt) {
  opt = opt || {};
  url = String(url);
  if (!/^https?:\/\//i.test(url)) throw new Error('Not a web address: ' + url.slice(0, 80));
  const tmp = path.join(os.tmpdir(), 'mfdata-' + process.pid + '-' + (++seq)), body = tmp + '.body', post = tmp + '.post';
  const args = ['-sS', '-g', '-L', '--compressed', '--proto', '=http,https', '--proto-redir', '=http,https',
    '--connect-timeout', '30', '--max-time', String(RT.timeoutSec), '-o', body, '-w', '%{http_code}'];
  const headers = Object.assign({}, opt.headers || {});
  if (opt.contentType) headers['Content-Type'] = opt.contentType;
  Object.keys(headers).forEach(function (k) { args.push('-H', k + ': ' + String(headers[k]).replace(/[\r\n]+/g, ' ')); });
  const t0 = Date.now();
  let code = 0, buf = Buffer.alloc(0);
  try {
    if (String(opt.method || '').toLowerCase() === 'post') {
      fs.writeFileSync(post, opt.payload === undefined || opt.payload === null ? '' : String(opt.payload));
      args.push('-X', 'POST', '--data-binary', '@' + post);
    }
    args.push('--url', url);
    let outText;
    try { outText = execFileSync('curl', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 20 }); }
    catch (e) {
      if (e.code === 'ENOENT') throw new Error('curl was not found on this machine');
      throw new Error(String(e.stderr || e.message || e).trim().split('\n').pop().replace(/^curl:\s*/, '').slice(0, 200));
    }
    code = Number(String(outText).trim().slice(-3)) || 0;
    buf = fs.existsSync(body) ? fs.readFileSync(body) : Buffer.alloc(0);
  } finally {
    [body, post].forEach(function (f) { try { fs.unlinkSync(f); } catch (e) { /* was never written */ } });
    if (RT.trace) RT.trace.push({ url: url, code: code, bytes: buf.length, ms: Date.now() - t0 });
    sleep(RT.delayMs);
  }
  const name = decodeURIComponentSafe(url.replace(/[?#].*$/, '').replace(/^.*\//, ''));
  return { getResponseCode: function () { return code; }, getBlob: function () { return new Blob(buf, name); }, getContentText: function () { return buf.toString('utf8'); } };
}
function decodeURIComponentSafe(s) { try { return decodeURIComponent(s); } catch (e) { return s; } }

RT.UrlFetchApp = { fetch: fetchSync };

RT.Utilities = {
  sleep: sleep,
  unzip: function (blob) { return RT.unzip(blob.getBytes()); },
  /** Only what core.js asks for: 'yyyy-MM', 'yyyy-MM-dd' and 'd', in Indian time. */
  formatDate: function (d, tz, fmt) {
    const t = new Date(d.getTime() + (tz === 'Asia/Kolkata' ? 5.5 * 3600e3 : 0)), p = function (x) { return ('0' + x).slice(-2); };
    return String(fmt).replace('yyyy', t.getUTCFullYear()).replace('MM', p(t.getUTCMonth() + 1)).replace('dd', p(t.getUTCDate())).replace(/^d$/, String(t.getUTCDate()));
  }
};

RT.Logger = { log: function (x) { if (process.env.MFDATA_DEBUG) console.error(String(x)); } };
