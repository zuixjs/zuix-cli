const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {compilePage, generateAppConfig} = require('../index.js');
const defaults = require('../common/default-config');

test('concurrent compilation isolates paths, defaults and errors', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'zuix-test-'));
  const previous = process.exitCode;
  t.after(() => {
    process.exitCode = previous;
    fs.rmSync(root, {recursive:true, force:true});
  });
  const before = JSON.stringify(defaults);
  const dirs = ['one','two'].map(name => path.join(root, name));
  const jobs = dirs.map((dir, index) => {
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, 'in.html'), '<html><body>sample ' + index + '</body></html>');
    const options = {baseFolder: dir, app: {baseUrl:'/'}, build: {...defaults.build, output:dir, minify:{collapseWhitespace:true}}};
    generateAppConfig(options);
    return compilePage('in.html', 'out.html', options);
  });
  assert.deepEqual(await Promise.all(jobs), [0,0]);
  dirs.forEach((dir, i) => assert.match(fs.readFileSync(path.join(dir,'out.html'),'utf8'), new RegExp('sample ' + i)));
  assert.equal(JSON.stringify(defaults), before);
  assert.notEqual(await compilePage('missing.html', null, {baseFolder:root}), 0);
  assert.equal(await compilePage('in.html', null, {baseFolder:dirs[0]}), 0);
  assert.equal(process.exitCode, 1);
});
