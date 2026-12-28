const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const {contentRoots, inside} = require('../paths.cjs');
const {createSearchFilter} = require('../search.cjs');

function fixture(t) {
  const dir = fs.mkdtempSync(path.resolve('fixture-'));
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  return dir;
}

test('destructive operations require disjoint, bounded content directories', t => {
  const root = fixture(t);
  const a = path.join(root, 'source');
  const b = path.join(root, 'docs');
  for (const dir of ['', '.', '..', ' ', 'a/../b', '/tmp', '..\\outside', 'C:\\']) {
    assert.throws(() => contentRoots(a, b, dir));
  }
  assert.throws(() => contentRoots(a, a, 'content'));
  assert.throws(() => contentRoots(a, path.join(a, 'docs'), 'content'));
  assert.throws(() => inside(a, a));
  assert.deepEqual(contentRoots(a, b, 'posts'), [a, b].map(dir => path.join(dir, 'posts')));
  fs.mkdirSync(a);
  fs.mkdirSync(b);
  fs.symlinkSync(b, path.join(a, 'posts'), 'junction');
  assert.throws(() => contentRoots(a, b, 'posts'), /linked/);
});

for (const mode of ['standard', 'documentation']) {
  test(mode + ' search preserves paths and filters non-public pages', t => {
    const dir = fixture(t);
    const page = {url: '/guide/', data: {title: 'Guide', description: 'Introduction', coverPreview: './cover.png'},
      templateContent: '<p>intro</p><h2 id="api">API</h2><pre><code>getSensor()</code></pre><script>hidden</script>'};
    const filter = createSearchFilter({baseUrl: '/HomeGenie/dev/', mode});
    const result = filter.call({page: {outputPath: path.join(dir, 'search-index.json')}},
      [page, ...[{draft:true}, {noindex:true}, {wip:true}, {robots:'noindex,follow'}].map(data => ({...page, data})),
        {url: '/HomeGenie/dev/other/', data: {title: 'Other'}}]);
    const list = JSON.parse(fs.readFileSync(path.join(dir, 'search-list.json')));
    assert.equal(result.records.length, list.length);
    assert.equal(list.length, mode === 'standard' ? 2 : 3);
    assert.equal(list[0].url, '/HomeGenie/dev/guide/');
    assert.equal(list[0].image, '/HomeGenie/dev/guide/cover.png');
    assert.equal(list.at(-1).url, '/HomeGenie/dev/other/');
    if (mode === 'documentation') {
      assert.equal(list[1].url, '/HomeGenie/dev/guide/#api');
      assert.match(list[1].content, /getSensor/);
      assert.doesNotMatch(list[1].content, /hidden/);
    } else assert.equal(list[0].content, 'Introduction');
  });
}
