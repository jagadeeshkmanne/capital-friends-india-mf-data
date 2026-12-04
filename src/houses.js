/**
 * The fund houses and their rules (fund-houses.json at the top of the repo), in the form the reader uses.
 */
const fs = require('fs'), path = require('path');
const F = require('./core');
const FILE = require('./paths').HOUSES;

/** [{ id, name, enabled, site, format, page, codes: [{code, name}], browser, note }] - and the reader learns each fund house's "names". */
function load(file) {
  const doc = JSON.parse(fs.readFileSync(file || FILE, 'utf8')), seen = {};
  Object.keys(F.FH_PINS).forEach(function (k) { delete F.FH_PINS[k]; });
  return doc.fundHouses.map(function (h) {
    if (!h.id || !h.name) throw new Error('fund-houses.json: every fund house needs an "id" and a "name"');
    if (seen[h.id]) throw new Error('fund-houses.json: the id "' + h.id + '" is used twice');
    seen[h.id] = 1;
    if (h.names) F.FH_PINS[h.name] = h.names;
    return {
      id: h.id, name: h.name, enabled: h.enabled !== false && !!h.format, site: h.site || '', format: h.format || '', page: h.page || '',
      codes: Object.keys(h.codes || {}).map(function (code) { return { code: code, name: h.codes[code] || '' }; }),
      codesRaw: '', browser: h.browser || '', note: h.note || '', notes: '', lastMonth: '', saved: ''
    };
  });
}

module.exports = { load: load, FILE: FILE };
