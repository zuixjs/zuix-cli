// Run from a starter with both packages installed. All mutations stay in a disposable project.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const {spawnSync} = require('node:child_process');
const cwd = fs.mkdtempSync(path.resolve('integration-'));
const file = name => path.join(cwd, name);
function run(args, expected = 0, config = {}) {
  const result = spawnSync(process.execPath, args, {cwd, encoding:'utf8', input:'n\n', timeout:45000,
    env:{...process.env, NODE_ENV:'development', NODE_CONFIG:JSON.stringify({zuix:{build:config}})}});
  assert.equal(result.status, expected, result.stderr + result.stdout);
  return result.stderr + result.stdout;
}
const cli = ['../node_modules/zuix/zuix.js'];
const build = ['../node_modules/@11ty/eleventy/cmd.cjs','--config=.eleventy.mjs'];
try {
  for (const name of ['package.json','.zuix.js','.eslintrc.json','.lessrc.json','templates','config']) {
    fs.cpSync(name, file(name), {recursive:true});
  }
  fs.mkdirSync(file('source/app'), {recursive:true});
  fs.writeFileSync(file('.eleventy.mjs'), "import {configure} from '@zuixjs/eleventy'; export default c => configure(c,{search:{mode:'documentation'},rawAssets:['app/raw.js']});");
  fs.writeFileSync(file('source/app/raw.js'), '{{ untouched }}');
  fs.writeFileSync(file('source/app/title.js'), '{{ app.title }}');
  assert.match(run([...cli,'--help']), /wipe-content/);
  assert.match(run([...cli,'wipe-content'],1,{contentFolder:''}), /relative path/);
  assert.match(run([...cli,'add','-s','../outside','-n','bad'],1), /relative path/);
  const add = [...cli,'add','-s','guide','-n','hello'];
  run(add,0,{contentFolder:'pages'});
  assert.ok(fs.existsSync(file('source/pages/guide/hello/index.md')));
  assert.match(run(add,1,{contentFolder:'pages'}), /already exists/);
  run([...cli,'generate','component','hello']);
  assert.ok(fs.existsSync(file('source/app/components/hello.js')));
  fs.writeFileSync(file('source/pages/guide/index.liquid'), 'Guide');
  fs.writeFileSync(file('source/pages/guide/hello/index.md'), '---\ntitle: Hello\n---\n<h2 id="api">API</h2>\n\n~~~js\ngetSensor()\n~~~');
  fs.writeFileSync(file('source/search-index.njk'), '---\npermalink: search-index.json\n---\n{{ collections.posts_searchIndex | search | dump | safe }}');
  const config = {dependencies:[{}], contentFolder:'pages',copy:[]};
  run(build,0,config);
  assert.equal(fs.readFileSync(file('docs/app/raw.js'),'utf8'), '{{ untouched }}');
  assert.ok(!fs.readFileSync(file('docs/app/title.js'),'utf8').includes('{{'));
  const list = JSON.parse(fs.readFileSync(file('docs/search-list.json')));
  assert.ok(list.some(item => item.url.endsWith('#api') && item.content.includes('getSensor')));
  run(build,0,{...config, serviceWorker:true});
  assert.ok(fs.statSync(file('docs/service-worker.js')).size > 0);
  fs.writeFileSync(file('source/failure.html'), '<html><head><link rel="stylesheet" href="missing.css"></head><body></body></html>');
  assert.match(run(build,1,{...config, bundle:{css:true}}), /Page compilation failed/);
  fs.unlinkSync(file('source/failure.html'));
  fs.writeFileSync(file('source/bad.less'), '.invalid { color: @missing; }');
  assert.match(run(build,1,config), /LESS compilation error in .*bad.less/);
  console.log('CLI, templates, raw files, documentation search and LESS checks passed');
} finally {
  fs.rmSync(cwd, {recursive:true, force:true});
}
