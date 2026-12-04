/**
 * Where things are. Everything lives in this repo's folder; MFDATA_ROOT points the whole run at another folder
 * (the tests use it to work on a scratch copy).
 */
const path = require('path');
const ROOT = process.env.MFDATA_ROOT ? path.resolve(process.env.MFDATA_ROOT) : path.join(__dirname, '..');
module.exports = {
  ROOT: ROOT,
  HOUSES: path.join(ROOT, 'fund-houses.json'),   // the rules: where each fund house publishes its files
  DATA: path.join(ROOT, 'data'),                 // AMFI's fund list and market cap list
  RAW: path.join(ROOT, 'raw'),                   // downloaded workbooks (not in git)
  DOCS: path.join(ROOT, 'docs'),                 // what GitHub Pages serves
  V1: path.join(ROOT, 'docs', 'v1')
};
