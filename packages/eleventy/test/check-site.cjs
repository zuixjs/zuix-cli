// Run from a starter checkout after building (also works on pre-migration output).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const dir = process.argv[2] || 'docs';
const read = name => fs.readFileSync(path.join(dir, name), 'utf8');
for (const name of ['index.html', 'search/index.html', 'config.js', 'js/fuse/fuse.min.js', 'sitemap.xml']) {
  assert.ok(read(name).length > 20, name);
}
assert.match(read('index.html'), /<html/i);
assert.doesNotMatch(read('index.html'), /{%\s*zx\b/);
const list = JSON.parse(read('search-list.json'));
const index = JSON.parse(read('search-index.json'));
assert.equal(index.records.length, list.length);
if (!process.argv.includes('--legacy')) {
  assert.ok(list.length > 0);
  for (const {url} of list) assert.doesNotMatch(url, /\/\/|\\/);
}
console.log(dir, list.length, 'indexed pages');
