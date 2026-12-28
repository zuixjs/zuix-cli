/*
 * Copyright 2020-2025 G-Labs. All Rights Reserved.
 *         https://zuixjs.github.io/zuix
 *
 * Licensed under the MIT license. See LICENSE file.
 *
 */

/*
 *
 *  This file is part of
 *  zUIx, Javascript library for component-based development.
 *        https://zuixjs.github.io/zuix
 *
 * @author Generoso Martello - https://github.com/genemars
 * @version 1.0
 *
 */

const child_process = require('node:child_process');
const createEngine = require('./engine.cjs');

function collect(value, previous) {
  return previous.concat([value]);
}

exports.registerCommands = (program, options = {}) => {
  const {addPage, wipeContent, contentSourceFolder, contentBuildFolder} = createEngine(options);
  program
    .command('build')
    .alias('b')
    .description('Build web application')
    .action(() => {
      // todo: should check if it's a zuix.js project
      child_process.execSync('npm run build',{
        stdio:[0, 1, 2]
      });
    });
  program
    .command('add')
    .alias('a')
    .description('Add new page')
    .requiredOption('-s, --section <section_name>', 'Page section')
    .requiredOption('-n, --name <page_name>', 'Page name')
    .option('-l, --layout <layout_template>', 'Layout template name', 'article')
    .option('-f, --front-matter "<field>: <value>"', 'Set a front matter field value', collect, [])
    .action(addPage);
  program
    .command('wipe-content')
    .alias('wc')
    .description(`Delete all content in "${contentSourceFolder}" and "${contentBuildFolder}" folders.`)
    .action(wipeContent);
};

exports.createEngine = createEngine;
