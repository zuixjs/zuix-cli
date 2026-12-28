const fs = require('node:fs');
const path = require('node:path');

function relativeName(value) {
  if (typeof value !== 'string' || value.split(/[\\/]/).some(part =>
    !part.trim() || /^\.+$/.test(part.trim()) || /[:\0]/.test(part))) {
    throw new Error('Expected a non-empty relative path: ' + JSON.stringify(value));
  }
  return value;
}

// For writes and removals require a strict descendant and reject linked ancestors.
function inside(parent, target) {
  const relative = path.relative(parent, target);
  if (!relative || path.isAbsolute(relative) || relative === '..' || relative.startsWith('..' + path.sep)) {
    throw new Error('Path outside allowed folder: ' + target);
  }
  let current = path.resolve(parent);
  for (const part of relative.split(path.sep)) {
    current = path.join(current, part);
    if (fs.lstatSync(current, {throwIfNoEntry: false})?.isSymbolicLink()) {
      throw new Error('Refusing linked path: ' + current);
    }
  }
  return current;
}

function contentRoots(input, output, folder) {
  relativeName(folder);
  const roots = [input, output].map(dir => inside('.', dir));
  function contains(parent, child) {
    const rel = path.relative(parent, child);
    return !path.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + path.sep);
  }
  if (contains(roots[0], roots[1]) || contains(roots[1], roots[0])) {
    throw new Error('Input and output must be separate folders');
  }
  return roots.map(root => inside(root, path.join(root, folder)));
}

module.exports = {relativeName, inside, contentRoots};
