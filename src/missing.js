#!/usr/bin/env node
/**
 * The last step of the GitHub run: which fund houses are still on an older month than last month.
 *
 * Fund houses must publish by the 10th. Until then this only lists the ones not in yet. From the 11th it fails when any
 * is still missing, so GitHub emails you: their sites may refuse GitHub's computers (which are in the US), and
 * ./month.sh on your Mac gets round that. A fund house that has never had any data (a new one) is not counted.
 * It reads docs/v1/coverage.json, which every run publishes.
 */
const fs = require('fs'), path = require('path');
const cov = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'docs', 'v1', 'coverage.json'), 'utf8'));
const now = new Date(Date.now() + 330 * 60000);   // the date in India
const y = now.getUTCFullYear(), mo = now.getUTCMonth();   // this month, 0-based: so last month, 1-based, is "mo"
const want = mo === 0 ? (y - 1) + '-12' : y + '-' + ('0' + mo).slice(-2);
const late = cov.fundHouses.filter(function (h) { return h.month && h.month < want; }).map(function (h) { return h.name; });
if (!late.length) { console.log('Every fund house is in for ' + want + '.'); process.exit(0); }
const msg = late.length + ' fund house(s) not in for ' + want + ' yet: ' + late.join(', ') + '.';
if (now.getUTCDate() <= 10) { console.log(msg + ' They have until the 10th.'); process.exit(0); }
console.log('::error title=Run ./month.sh on your Mac::' + msg + ' Their sites may refuse GitHub\'s computers. On your Mac, in Terminal:  cd ~/Desktop/capital-friends-india-mf-data && ./month.sh');
process.exit(1);
