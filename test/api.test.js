// The published files against their description (docs/openapi.json): every file under docs/v1 belongs to a described
// endpoint and has the fields the description promises, with the right kinds of values - and nothing the description
// does not mention. If you add a field in src/publish.js, describe it in docs/openapi.json and this passes again.
const fs = require('fs'), path = require('path'), assert = require('assert');
const DOCS = path.join(__dirname, '..', 'docs'), V1 = path.join(DOCS, 'v1');
if (!fs.existsSync(path.join(V1, 'index.json'))) { console.log('no published data yet - nothing to check'); process.exit(0); }
const spec = JSON.parse(fs.readFileSync(path.join(DOCS, 'openapi.json'), 'utf8'));
let n = 0;

// just enough of JSON Schema for what the description uses
function check(v, s, at) {
  if (s.$ref) return check(v, spec.components.schemas[s.$ref.replace('#/components/schemas/', '')], at);
  const kind = Array.isArray(v) ? 'array' : v === null ? 'null' : Number.isInteger(v) ? 'integer' : typeof v;
  const types = [].concat(s.type || []);   // one, or a list such as ["number", "null"]
  if (types.length && !types.some(t => t === kind || (t === 'number' && kind === 'integer'))) return at + ': is ' + kind + ', described as ' + types.join(' or ');
  if (s.enum && s.enum.indexOf(v) < 0) return at + ': "' + v + '" is not one of ' + s.enum.join(', ');
  if (s.pattern && !new RegExp(s.pattern).test(v)) return at + ': "' + v + '" does not look like ' + s.pattern;
  if (kind === 'array' && s.items) { for (let i = 0; i < v.length; i++) { const e = check(v[i], s.items, at + '[' + i + ']'); if (e) return e; } }
  if (kind === 'object') {
    const props = s.properties || {};
    for (const k of s.required || []) if (!(k in v)) return at + ': "' + k + '" is missing';
    for (const k of Object.keys(v)) {
      const sub = props[k] || (typeof s.additionalProperties === 'object' ? s.additionalProperties : null);
      if (!sub) return at + ': "' + k + '" is not in the description';
      const e = check(v[k], sub, at + '.' + k);
      if (e) return e;
    }
  }
  return '';
}

const walk = d => fs.readdirSync(d).flatMap(x => { const p = path.join(d, x); return fs.statSync(p).isDirectory() ? walk(p) : [p]; });
const files = walk(V1).map(f => '/' + path.relative(V1, f).split(path.sep).join('/'));
const paths = Object.keys(spec.paths).map(tpl => ({ tpl: tpl, vars: tpl.split('{').length - 1,
  re: new RegExp('^' + tpl.replace(/\./g, '\\.').replace(/\{month\}/g, '\\d{4}-\\d{2}').replace(/\{[A-Za-z]+\}/g, '[^/]+') + '$') }));
const seen = {};
files.forEach(f => {
  // the most exact description wins: /latest/funds/122639.json is a fund, not a scheme of a fund house called "funds"
  const p = paths.filter(x => x.re.test(f)).sort((a, b) => a.vars - b.vars)[0];
  assert.ok(p, f + ' is published but no endpoint in docs/openapi.json describes it');
  seen[p.tpl] = (seen[p.tpl] || 0) + 1;
  const json = spec.paths[p.tpl].get.responses['200'].content['application/json'];
  if (json) { const e = check(JSON.parse(fs.readFileSync(path.join(V1, f), 'utf8')), json.schema, f); assert.strictEqual(e, '', e); }
  n++;
});
// every endpoint exists, and the example in its description is a real file
Object.keys(spec.paths).forEach(tpl => {
  assert.ok(seen[tpl], 'docs/openapi.json describes ' + tpl + ' but no such file is published');
  let f = tpl;
  (spec.paths[tpl].get.parameters || []).forEach(p => { f = f.replace('{' + p.name + '}', p.example); });
  assert.ok(fs.existsSync(path.join(V1, f)), 'the example for ' + tpl + ' (' + f + ') is not a published file');
  n++;
});
// the marks: a list's "v" for a scheme is the scheme file's own mark, and the index knows each list's
const { hash } = require('../src/archive');
const index = JSON.parse(fs.readFileSync(path.join(V1, 'index.json'), 'utf8'));
Object.keys(index.lists).forEach(k => { assert.strictEqual(index.lists[k].v, hash(fs.readFileSync(path.join(V1, index.lists[k].path), 'utf8')), 'index.json has the wrong mark for ' + k); n++; });
const house = JSON.parse(fs.readFileSync(path.join(V1, index.fundHouses[0].path), 'utf8'));
assert.strictEqual(house.v, index.fundHouses[0].v, 'a fund house\'s mark is the same in the index and in its own file'); n++;
house.schemes.slice(0, 5).forEach(s => { assert.strictEqual(s.v, hash(fs.readFileSync(path.join(V1, 'latest', s.id + '.json'), 'utf8')), 'wrong mark for ' + s.id); n++; });
console.log('all ' + n + ' checks passed (' + files.length + ' published files)');
