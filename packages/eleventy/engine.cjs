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

/**
 * @param eleventyConfig
 */
const path = require('path');
const config = require('config');
const fs = require('fs');
const chokidar = require('chokidar');
const moment = require('moment');
const nunjucks = require('nunjucks');
const {inside, relativeName, contentRoots} = require('./paths.cjs');
const {createSearchFilter} = require('./search.cjs');

const {
  compilePage,
  classNameFromHyphens,
  generateServiceWorker,
  generateAppConfig,
  wrapDom,
  wrapCss,
  generate
} = require('zuix');

const chalk = require('chalk');
const mkdirp = require('mkdirp');
const yesno = require('yesno');
const capcon = require('capture-console');

module.exports = function createEngine(options = {}) {
  const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
  // Read configuration either from './config/{default}.json'
  // or './config/production.json' based on current `NODE_ENV'
  // environment variable value
  let zuixConfig = config.get('zuix');
  const sourceFolder = zuixConfig.get('build.input');
  const buildFolder = zuixConfig.get('build.output');
  const copyFiles = zuixConfig.get('build.copy');
  const ignoreFiles = zuixConfig.get('build.ignore');
  const componentsFolders = zuixConfig.get('build.componentsFolders');
  const contentFolder = zuixConfig.build.contentFolder ?? 'content';
  if (contentFolder) relativeName(contentFolder);
  const checkedRoots = () => contentRoots(sourceFolder, buildFolder, contentFolder);
  const contentSourceFolder = path.join(sourceFolder, contentFolder);
  const contentBuildFolder = path.join(buildFolder, contentFolder)
  const dataFolder = zuixConfig.get('build.dataFolder');
  const includesFolder = zuixConfig.get('build.includesFolder');
  // replace {{variables}} eventually employed in the config
  zuixConfig = JSON.parse(nunjucks.renderString(JSON.stringify(zuixConfig), zuixConfig));

  let wrappedCssIds = [];
  let io = null;

  let copyFilesWatcher = null;
  let allFilesWatcher = null;
  let browserSyncInstance = null;

  let forceRebuildTimeout = null;
  let errorNotifierTimeout = null;
  let isHandlingExit = false;

  function handleExitSignal(signal) {
    if (isHandlingExit) {
      console.log(`Exit already in progress for ${signal}...`);
      return;
    }
    isHandlingExit = true;
    console.log(`\nGot signal: ${signal}. Starting resource cleanup...`);

    const promises = [];

    clearTimeout(forceRebuildTimeout);
    clearTimeout(errorNotifierTimeout);
    capcon.stopCapture(process.stderr);

    if (copyFilesWatcher) {
      promises.push(
        copyFilesWatcher.close()
      );
    }
    if (allFilesWatcher) {
      promises.push(
        allFilesWatcher.close()
      );
    }

    if (browserSyncInstance) {
      try {
        browserSyncInstance.exit();
        promises.push(new Promise(resolve => setTimeout(resolve, 500)));
      } catch (e) {
        promises.push(Promise.resolve());
      }
    }
    if (io) {
      promises.push(new Promise((resolve, reject) => {
        io.close(() => resolve());
      }));
    }

    Promise.allSettled(promises).then(() => {
      console.log('Resource cleanup attempted. Exiting now.');
      process.exit(0);
    }).catch(err => {
      console.error('Unexpected error during cleanup promises:', err);
      process.exit(1);
    });

    setTimeout(() => {
      console.error('Cleanup timeout. Forcing exit.');
      process.exit(1);
    }, 5000);
  }

  const normalizeMarkup = (s) => s.trim().split('\n').filter((l) => {
    if (l.trim().length > 0) {
      return l;
    }
  }).map((l) => l.trim()).join('\n');

  function getZuixConfig() {
    return {
      sourceFolder,
      buildFolder,
      dataFolder,
      includesFolder,
      copyFiles,
      ignoreFiles,
      componentsFolders,
      baseUrl: zuixConfig.app.baseUrl,
      all: zuixConfig
    }
  }

  function startWatcher(eleventyConfig, browserSync) {
    if (!browserSyncInstance) {
      for (const signal of ['SIGINT', 'SIGTERM', 'SIGQUIT']) process.on(signal, () => handleExitSignal(signal));
    }
    browserSyncInstance = browserSync;
    // Watch zuix.js folders and files (`./source/lib`, `./source/app`, zuixConfig.copy), ignored by 11ty
    const watchEvents = {add: true, change: true, unlink: true};
    const watchFiles = [];
    copyFiles.forEach((f) => {
      f = path.resolve(path.join(sourceFolder, f));
      watchFiles.push(f);
    });
    componentsFolders.map(f =>  {
      f = path.resolve(path.join(sourceFolder, f));
      watchFiles.push(f);
    });
    copyFilesWatcher = chokidar.watch(watchFiles).on('all', (event, file, stats) => {
      if (watchEvents[event] && fs.existsSync(file) && !file.split(path.sep).includes('_inc')) {
        const outputFile = path.resolve(buildFolder, path.relative(sourceFolder, file));
        const outputFolder = path.dirname(outputFile);
        if (!fs.existsSync(outputFolder)) {
          fs.mkdirSync(outputFolder, { recursive: true })
        }
        try {
          renderAsset(file, outputFile);
        } catch (error) {
          console.error(error);
          return;
        }
      } else {
        // TODO: maybe remove file from output folder as well if it was unlinked?
        // TODO: >> recompile dependant files if the modified file is inside an `_inc` folder
      }
      if (browserSync) {
        browserSync.reload();
      }
    });
    const includes = path.join(sourceFolder, includesFolder);
    allFilesWatcher = chokidar.watch([sourceFolder]).on('all', (event, file, stats) => {
      if (event.startsWith('unlink')) {
        forceRebuild(200);
      } else if (!file.startsWith(includes) && file.indexOf(path.join('/', '_inc', '/')) !== -1) {
        forceRebuild(200);
      }
    });
    setupSocketApi(browserSync);
  }

  function setupSocketApi(browserSync) {
    // zuix-browser-sync WebSocket API
    if (browserSync && !io) {
      io = browserSync.instance.io;
      io.on('connection', (socket) => {
        socket.on('zuix:loadContent', (request) => {
          cmsLog('zuix:loadContent', request.path);
          try {
            inside(inside('.', sourceFolder), request.path);
          } catch (err) {
            return socket.emit('zuix:loadContent:error', err.message);
          }
          fs.readFile(request.path, (err, content) => {
            if (!err) {
              request.content = content.toString('utf8');
              ioEmit('zuix:loadContent:done', request);
            } else {
              ioEmit('zuix:loadContent:error', err.message);
            }
          });
        });
        socket.on('zuix:saveContent', (request) => {
          cmsLog('zuix:saveContent', request.path);
          try {
            inside(inside('.', sourceFolder), request.path);
          } catch (err) {
            return socket.emit('zuix:saveContent:error', err.message);
          }
          fs.writeFile(request.path, request.content, err => {
            if (err) return socket.emit('zuix:saveContent:error', err.message);
            ioEmit('zuix:saveContent:done', {path: request.path});
            //forceRebuild(2000); // <--- TODO: this is a patch to the fact sometimes 11ty doesn't rebuild
          });
        });
        socket.on('zuix:addPage', (data) => {
          cmsLog('zuix:addPage', data);
          addPage(data).then(() => {
            const redirectUrl = zuixConfig.app.baseUrl + contentFolder + '/' + data.section + '/';
            ioEmit('zuix:addPage:done', redirectUrl);
            //forceRebuild(2000); // <--- TODO: this is a patch to the fact sometimes 11ty doesn't rebuild
          }).catch((err) => {
            ioEmit('zuix:addPage:error', err.message);
          });
        });
        socket.on('zuix:deletePage', (data) => {
          cmsLog('zuix:deletePage', data.page.outputPath, path.resolve(data.page.url, '..'));
          try {
            const [input, output] = checkedRoots();
            const file = inside(input, data.page.inputPath);
            if (data.page.filePathStem.endsWith('/index') && /^index\./.test(path.basename(file))) {
              const from = inside(input, path.dirname(file));
              const to = inside(output, path.dirname(data.page.outputPath));
              if (path.relative(input, from) !== path.relative(output, to)) throw new Error('Unmatched page paths');
              fs.rmSync(from, {recursive: true});
              fs.rmSync(to, {recursive: true, force: true});
            } else {
              fs.rmSync(file);
            }
            const redirectUrl = path.resolve(data.page.url, '..');
            ioEmit('zuix:deletePage:done', redirectUrl);
            forceRebuild();
          } catch (e) {
            ioEmit('zuix:deletePage:error', e);
          }
        });
        socket.on('zuix:addComponent', (data) => {
          try {
            relativeName(data.name);
          } catch (error) {
            return socket.emit('zuix:addComponent:error', error.message);
          }
          browserSync.notify('Adding component...');
          const handlePromise = (promise) => {
            promise.then((res) =>  {
              generateTemplate(res);
              ioEmit('zuix:addComponent:done', res);
            })
              .catch((err) => {
                ioEmit('zuix:addComponent:error', err.message);
              });
          };
          if (data.view && data.ctrl) {
            handlePromise(generate('component', [data.name]));
          } else if (data.view) {
            handlePromise(generate('template', [data.name]));
          } else if (data.ctrl) {
            handlePromise(generate('controller', [data.name]));
          }
        });
        socket.on('zuix:buildAll', (request) => {
          cmsLog('zuix:buildAll');
          forceRebuild(200);
        });
      });
      // Errors notifying
      let errorObject = {
        errors: [],
        message: '',
        debug: false
      }
      // Eleventy console messages handling
      const errorNotifier = function() {
        if (!errorObject.errors[0].startsWith('! ') && !errorObject.errors[0].startsWith(' Benchmark ')) {
          ioEmit('zuix:eleventy:error', errorObject);
        }
        errorObject.errors = [];
        errorObject.message = '';
        errorObject.debug = false;
      }
      // Capture console output to notify errors
      capcon.startCapture(process.stderr, {}, function (stderr) {
        if (stderr && stderr.replace) {
          stderr = stderr
            .replace(/[\u001b\u009b][[()#;?]*(?:[0-9]{1,4}(?:;[0-9]{0,4})*)?[0-9A-ORZcf-nqry=><]/g, '')
            .replace(/ *\([^)]*\) */g, '').replace(/ +$/, '');
          if (stderr.indexOf('\n[11ty] ') !== -1) {
            errorObject.debug = true;
          } else if (stderr.startsWith('[11ty]')) {
            stderr = stderr.substring(6).replace(/ +$/, '');
          }
          errorObject.errors.push(stderr);
          if (!errorObject.debug) {
            errorObject.message += stderr;
          }
          clearTimeout(errorNotifierTimeout);
          errorNotifierTimeout = setTimeout(errorNotifier, 250);
        }
      });
    }
  }
  function ioEmit(message, data) {
    io.emit(message, data);
    // log emitted data
    let info = data ? ` (${JSON.stringify(data)})` : '';
    if (data && data.page) {
      info = ` (${data.page.outputPath} ${path.resolve(data.page.url, '..')})`;
    } else if (data && data.path) {
      info = ` (${data.path})`;
    }
    cmsLog(`${message}${info}`);
  }
  function cmsLog(...args) {
    console.log(`[zuix-cms] ${args.join(' ')}`);
  }

  function forceRebuild(delay) {
    clearTimeout(forceRebuildTimeout);
    forceRebuildTimeout = setTimeout(() => {
      touch('.eleventy.lock');
    }, delay);
  }
  function touch(filename) {
    const time = new Date();
    try {
      fs.utimesSync(filename, time, time);
    } catch (err) {
      fs.closeSync(fs.openSync(filename, 'w'));
    }
  }

  // Eleventy can render the index template before the pages it refers to.
  // Wait for the final rendered content before indexing headings and code.
  let pendingIndex;
  function initEleventyZuix(eleventyConfig) {
    const postProcessFiles = [];
    const changedFiles = [];
    let rebuildAll = true;
    // Copy node_modules dependencies
    fs.mkdirSync(buildFolder, {recursive: true});
    for (const group of zuixConfig.build.dependencies || []) copyDependencies(group);
    // Auto-generated config.js
    generateAppConfig(zuixConfig);
    // zUIx.js specific code and life-cycle hooks
    zuixConfig.app.environment = process.env.NODE_ENV || 'default';
    eleventyConfig.addGlobalData("app", zuixConfig.app);
    eleventyConfig.addWatchTarget('./templates/tags/');
    eleventyConfig.addWatchTarget('./.eleventy.lock');
    // Add zUIx transform
    eleventyConfig.addTransform('zuix-js', function(content) {
      const inputPath = this.inputPath;
      const outputPath = this.outputPath;
      const hasChanged = changedFiles.find(f => path.resolve(f) === path.resolve(inputPath));
      if (!rebuildAll && !hasChanged) return content;
      // populates a list of `.html` files
      // to be post processed after build
      if (outputPath && outputPath.endsWith('.html')) {
        let file = path.resolve(outputPath);
        const baseFolder = path.resolve(zuixConfig.build.output);
        if (file.startsWith(baseFolder)) {
          file = file.substring(baseFolder.length + 1);
        }
        postProcessFiles.push({file, baseFolder: zuixConfig.build.output});
      }
      return content;
    });
    eleventyConfig.on('eleventy.beforeWatch', (cf) => {
      clearTimeout(forceRebuildTimeout);
      // changedFiles is an array of files that changed
      // to trigger the watch/serve build
      changedFiles.length = 0;
      changedFiles.push(...cf);
    });
    eleventyConfig.on("eleventy.before", () => {
      pendingIndex = null;
      postProcessFiles.length = 0;
      wrappedCssIds = [];
    });
    eleventyConfig.on('eleventy.after', async function() {
      const pages = postProcessFiles.splice(0);
      const compiled = await Promise.allSettled(pages.map(({file, baseFolder}) =>
        compilePage(file, file, {...zuixConfig, baseFolder})));
      const failures = compiled.flatMap((result, i) =>
        result.status === 'fulfilled' && result.value === 0 ? [] :
          [pages[i].file + ': ' + (result.reason || 'compiler returned ' + result.value)]);
      if (failures.length) throw new Error('Page compilation failed:\n' + failures.join('\n'));
      if (pendingIndex) {
        const {output, render} = pendingIndex;
        pendingIndex = null;
        fs.writeFileSync(output, JSON.stringify(render()));
      }
      if (zuixConfig.build.serviceWorker) await generateServiceWorker(zuixConfig);
      if (rebuildAll) {
        // reverts to incremental build mode
        rebuildAll = false;
      }
      if (io) {
        ioEmit('zuix:build:done');
      }
    });
    if (process.argv.indexOf('--serve') === -1) {
      // copy files in production mode
      copyFiles.forEach((f) => {
        f = path.join(sourceFolder, f);
        eleventyConfig.addPassthroughCopy(f);
      });
      for (const dir of componentsFolders) copyComponents(path.join(sourceFolder, dir));
    }
    eleventyConfig.setDataDeepMerge(true);
  }

  function renderAsset(file, output) {
    const relative = path.relative(sourceFolder, file).split(path.sep).join('/');
    const raw = options.rawAssets?.some(dir => relative === dir || relative.startsWith(dir + '/'));
    if (!raw && /\.(html|js|css|less|scss|njk)$/.test(file)) {
      const loader = new nunjucks.FileSystemLoader([
        path.dirname(file), ...componentsFolders.map(dir => path.resolve(sourceFolder, dir))
      ]);
      const rendered = new nunjucks.Environment(loader).render(path.resolve(file), {pkg, app: zuixConfig.app});
      fs.writeFileSync(output, rendered);
    } else {
      fs.copyFileSync(file, output);
    }
  }

  function copyComponents(dir) {
    const target = path.join(buildFolder, path.relative(sourceFolder, dir));
    fs.mkdirSync(target, {recursive: true});
    for (const entry of fs.readdirSync(dir, {withFileTypes: true})) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) copyComponents(file);
      else renderAsset(file, path.join(target, entry.name));
    }
  }

  function copyDependencies(group) {
    for (const [source, dest] of Object.entries(group)) {
      const file = path.resolve('node_modules', source);
      const target = path.join(buildFolder, dest);
      fs.mkdirSync(target, {recursive: true});
      if (fs.statSync(file).isDirectory()) fs.cpSync(file, target, {recursive: true, dereference: true});
      else fs.copyFileSync(file, path.join(target, path.basename(file)));
    }
  }

  function rawFileInclude(page, fileName) {
    const inputPath = path.dirname(page.inputPath);
    let rawFile = path.join(inputPath, fileName);
    if (!fs.existsSync(rawFile)) {
      rawFile = path.join(inputPath, page.fileSlug, fileName);
    }
    if (!fs.existsSync(rawFile)) {
      rawFile = path.join(zuixConfig.build.input, fileName);
    }
    if (!fs.existsSync(rawFile)) {
      rawFile = path.join(zuixConfig.build.input, zuixConfig.build.includesFolder, fileName);
    }
    if (fs.existsSync(rawFile)) {
      return normalizeMarkup(fs.readFileSync(rawFile).toString('utf8'));
    } else {
      // TODO: report error
      throw new Error('File not found');
    }
  }

  function renderTemplate(content, template, ...args) {
    const p = path.resolve('templates/tags', relativeName(template) + '.js');
    if (fs.existsSync(p)) {
      delete require.cache[require.resolve(p)];
      return normalizeMarkup(require(p)(nunjucks.renderString, content, ...args));
    }
    return ''; // 'Not implemented! (' + content + ') [' + args + ']';
  }
  function generateTemplate(data) {
    const outputFile = inside('.', path.join('templates/tags', relativeName(data.componentId) + '.js'));
    if (!fs.existsSync(outputFile)) {
      mkdirp.sync(path.dirname(outputFile));
      fs.writeFileSync(outputFile, `const template = '${data.html}';
  module.exports = (render, content, linkUrl) => {
    return render(template, {content, linkUrl});
  };
  `);
    }
    data.liquid = `{% zx '${data.componentId}' %}{% endzx %}`;
  }

  function configure(eleventyConfig) {
    initEleventyZuix(eleventyConfig);

    /*
    || Eleventy plugins
    */
    const syntaxHighlight = require("@11ty/eleventy-plugin-syntaxhighlight");
    eleventyConfig.addPlugin(syntaxHighlight);

    /*
    || Add data collections
    */

    // this is used by the searchFilter
    eleventyConfig.addCollection('posts_searchIndex', (collection) => {
      return collection.getFilteredByGlob(path.join(sourceFolder, contentFolder, '**/*.md').split(path.sep).join('/'));
    });

    /*
    || Add custom data filters
    */

    const search = options.searchFilter || createSearchFilter({
      baseUrl: zuixConfig.app.baseUrl, ...options.search
    });
    eleventyConfig.addFilter('search', function(collection) {
      if (!options.searchFilter && options.search?.mode === 'documentation') {
        pendingIndex = {output: this.page.outputPath, render: () => search.call(this, collection)};
        return {};
      }
      return search.call(this, collection);
    });
    eleventyConfig.addFilter(
      'date',
      (date, format) => moment(date).format(format || 'YYYY-MM-DD')
    );

    /**
     * Filter to transform a relative URL into an absolute URL.
     * Checks if the URL is already absolute before doing anything.
     * @param {string} url - The URL to process (e.g., /images/cover.jpg).
     * @param {string} baseUrl - The base URL of the site (e.g., https://www.yoursite.com).
     */
    eleventyConfig.addFilter("toAbsoluteUrl", (url, baseUrl) => {
      // If the url is not a string or is empty, do nothing.
      if (typeof url !== 'string' || url.trim() === '') {
        return '';
      }
      try {
        // new URL() handles everything: if the url is already absolute, it leaves it as is.
        // If it's relative, it combines it with the baseUrl.
        return new URL(url, baseUrl).href;
      } catch (e) {
        //console.error(`Could not create an absolute URL for: ${url}`, e);
        return url;
      }
    });

    /**
     * Filter to extract the first <img> tag from HTML content.
     * @param {string} content - The HTML content of the page/post.
     */
    eleventyConfig.addFilter("extractFirstImage", (content) => {
      if (!content) {
        return '';
      }
      // Search for the first occurrence of <img src="..."
      const match = content.match(/<img\s+[^>]*?src="([^"]+)"[^>]*?>/);
      // If a match is found, return the src value (the first captured group).
      return match ? match[1] : '';
    });

    /*
    || Add shortcodes
    */

    eleventyConfig.addShortcode('rawFile', function(fileName) {
      return rawFileInclude(this.page, fileName);
    });

    eleventyConfig.addPairedShortcode('unpre', function(content) {
      content = content.substring(content.indexOf('```') + 3);
      content = content.substring(content.indexOf('\n') + 1);
      content = content.substring(0, content.lastIndexOf('```'));
      return normalizeMarkup(content);
    });

    eleventyConfig.addPairedShortcode('layout', function(content, ...args) {
      return `<div layout="${args[0]}" ${args[1]}>${normalizeMarkup(content)}</div>`;
    });

    eleventyConfig.addPairedShortcode('zx', function(content, template, ...args) {
      return renderTemplate(content, template, ...args);
    });

    eleventyConfig.addPairedShortcode('wrapDom', function(content, cssId) {
      return wrapDom(content, cssId);
    });
    eleventyConfig.addPairedShortcode('wrapCss', function(content, cssId, encapsulate) {
      const path = this.page.inputPath;
      const processedCss = wrappedCssIds.find((item) => item.id === cssId && item.path === path);
      if (processedCss == null) {
        wrappedCssIds.push({id: cssId, path});
        content = content.replace(/^\s+|\s+$/g, '');
        let styleTag = false;
        if (content.startsWith('<style')) {
          styleTag = content.substring(0, content.indexOf('>') + 1);
          content = content.substring(content.indexOf('>') + 1);
          content = content.substring(0, content.indexOf('</style>'));
        }
        content = wrapCss(`[${cssId}]`, content, encapsulate);
        return styleTag ? `${styleTag}${content}</style>` : content;
      }
      // cssId already outputted for this page
      return '';
    });
  }

  function addPage(args) {
    return new Promise((resolve, reject) => {
      relativeName(args.name);
      if (args.section) relativeName(args.section);
      const template = relativeName(args.layout);
      const folder = options.templateFolder ?? zuixConfig.build.templateFolder ?? contentFolder;
      if (folder) relativeName(folder);
      const custom = path.join('templates', folder);
      const pageTemplatesPath = path.join(folder && fs.existsSync(custom) ? custom : 'templates/content', '/');
      let outputFile = args.name.toLowerCase();
      const pageName = path.basename(outputFile);
      const pageTitle = classNameFromHyphens(pageName);
      console.log(
        chalk.cyanBright('*') + ' Generating',
        chalk.yellow.bold(template),
        '→',
        outputFile
      );
      let extension = '.liquid';
      let componentTemplate = `${pageTemplatesPath}${template}${extension}`;
      if (!fs.existsSync(componentTemplate)) {
        extension = '.md'
        componentTemplate = `${pageTemplatesPath}${template}${extension}`;
      }
      if (fs.existsSync(componentTemplate)) {
        const input = inside('.', sourceFolder);
        let sectionFolder = contentFolder ? inside(input, path.join(input, relativeName(contentFolder))) : input;
        if (args.section) {
          args.section = args.section.toLowerCase();
          sectionFolder = path.join(sectionFolder, args.section);
        }
        const frontMatter = args.frontMatter && '\n' + args.frontMatter.join('\n') + '\n';
        const date = new moment().format('yyyy-MM-DD hh:mm:ss');
        let pageTemplate = fs.readFileSync(componentTemplate).toString('utf8');
        const env = new nunjucks.Environment(new nunjucks.FileSystemLoader('views'), {
          tags: {
            blockStart: '<%',
            blockEnd: '%>',
            variableStart: '<$',
            variableEnd: '$>',
            commentStart: '<#',
            commentEnd: '#>'
          }
        });
        pageTemplate = env.renderString(pageTemplate, {
          title: pageTitle,
          name: pageName,
          section: args.section,
          frontMatter,
          date
        });
        const outputPath = inside(input, path.join(sectionFolder, outputFile));
        outputFile = path.join(outputPath, 'index' + extension);
        if (!fs.existsSync(outputFile)) {
          mkdirp.sync(outputPath);
          fs.writeFile(outputFile, pageTemplate, {flag: 'wx'}, (err) => {
            if (err) return reject(err);
            console.log(chalk.cyanBright('*') + ' NEW page:', chalk.green.bold(outputFile));
            // Create section if it does not exist
            if (args.section) {
              const sectionFile = path.join(sectionFolder, 'index.liquid');
              if (!fs.existsSync(sectionFile)) {
                addPage({layout: 'section', name: args.section, frontMatter: [
                    `group: ${args.section}`,
                    `title: ${classNameFromHyphens(args.section)}`
                  ]}).then(resolve).catch(reject);
              } else {
  //              forceRebuild(3000);
                resolve();
              }
            } else {
              resolve();
            }
          });
        } else {
          const errorMessage = `"${args.name}" already exists.`;
          console.error(
            chalk.red.bold(errorMessage)
          );
          reject(new Error(errorMessage));
        }
      } else {
        const errorMessage = 'Invalid page template: ' + componentTemplate;
        console.error(
          chalk.red.bold(errorMessage)
        );
        reject(new Error(errorMessage));
      }
    });
  }
  async function wipeContent() {
    checkedRoots();
    const confirm = await yesno({
      question: `All content in "${contentSourceFolder}" will be deleted.\nThis action cannot be undone!\nAre you sure to proceed?`
    });
    if (confirm) {
      for (const dir of checkedRoots()) {
        if (fs.existsSync(dir)) fs.rmSync(dir, {recursive: true});
      }
      forceRebuild();
    }
  }

  return {startWatcher, configure, getZuixConfig, addPage, wipeContent, contentSourceFolder, contentBuildFolder};
};
