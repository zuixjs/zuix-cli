const fs = require('node:fs');
const path = require('node:path');
const Fuse = require('fuse.js');
const {JSDOM} = require('jsdom');

function prefix(base, url) {
  if (/^(?:[a-z][\w+.-]*:|\/\/)/i.test(url)) return url;
  const root = base.replace(/\/+$/, '');
  const suffix = '/' + url.replace(/^\/+/, '');
  return root && (suffix === root || suffix.startsWith(root + '/')) ? suffix : root + suffix;
}

function records(page, base, full) {
  const data = page.data;
  if (!page.url || data.noindex || data.wip || data.draft || data.search === false ||
      /\bnoindex\b/i.test(data.robots || '')) return [];
  let image = data.coverPreview;
  if (image?.startsWith('./')) {
    image = path.posix.join(page.url.endsWith('/') ? page.url : path.posix.dirname(page.url), image);
  }
  const item = {url: prefix(base, page.url), date: data.pubDate, title: data.title,
    description: data.description, image: image ? prefix(base, image) : image};
  const fragment = JSDOM.fragment((full && page.templateContent) || data.description || data.content || '');
  fragment.querySelectorAll('script,style,noscript').forEach(el => el.remove());
  const clean = text => text.replace(/\s+/g, ' ').trim();
  if (!full) return [{...item, content: clean(fragment.textContent).slice(0, 600)}];

  const result = [{...item, content: ''}];
  function visit(node) {
    if (node.nodeType === 3) result.at(-1).content += node.textContent + ' ';
    if (/^H[2-6]$/.test(node.nodeName) && node.id) {
      result.push({...item, url: item.url + '#' + encodeURIComponent(node.id),
        title: [item.title, clean(node.textContent)].filter(Boolean).join(' · '), content: ''});
    }
    for (const child of node.childNodes) visit(child);
  }
  visit(fragment);
  for (const record of result) record.content = clean(record.content);
  return result;
}

function createSearchFilter({mode = 'standard', baseUrl, include = () => true} = {}) {
  if (!['standard', 'documentation'].includes(mode)) throw new Error('Unknown search mode: ' + mode);
  return function(collection) {
    const base = baseUrl ?? this.ctx?.app?.baseUrl ?? '';
    const pages = collection.filter(include).flatMap(page => records(page, base, mode === 'documentation'));
    const output = this.page?.outputPath;
    const dir = output ? path.dirname(output) : this.eleventy?.directories?.output || '_site';
    const name = output && path.basename(output).includes('-index.')
      ? path.basename(output).replace('-index.', '-list.') : 'search-list.json';
    fs.mkdirSync(dir, {recursive: true});
    fs.writeFileSync(path.join(dir, name), JSON.stringify(pages));
    return Fuse.createIndex(['title', 'description', 'content'], pages).toJSON();
  };
}

module.exports = {createSearchFilter};
