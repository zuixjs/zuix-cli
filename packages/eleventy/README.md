# @zuixjs/eleventy

Shared build and authoring tools for zuix.js sites built with Eleventy 3.

## Install from npm

Use Node.js 24 and run this command from the root of your zuix.js site.

```sh
npm install --save-dev @zuixjs/eleventy@^0.1.1 zuix@^0.6.0 @11ty/eleventy@^3.1.5 @11ty/eleventy-server-browsersync@^1.0.2
```

Keep the browser assets listed in `zuix.build.dependencies` in your site's
`package.json`. Commit the updated `package.json` and `package-lock.json` so
other contributors can install the same versions with `npm ci`.

## Migrating a starter

Keep config/default.json, config/production.json, .lessrc.json, .eslintrc.json,
templates, source, layouts and content in the site. Replace the build entry points.

`.eleventy.mjs`

```js
import { configure } from '@zuixjs/eleventy';
export default function (eleventyConfig) {
  // Register site-specific plugins here.
  return configure(eleventyConfig);
}
```

`.zuix.js`

```js
const { registerCommands } = require('@zuixjs/eleventy/cli');
module.exports = program => registerCommands(program);
```

The previous local .eleventy-zuix.js and search filter are no longer required.
Pass a custom filter explicitly via searchFilter. The starter retains forwarding
modules for existing imports. NODE_ENV=production selects production settings.
Keep the existing npm build, start and incremental scripts. No project is migrated by the CLI.

## Run the site

Run `npx zuix start` to start the development server and open the local URL
printed in the terminal. The command uses the CLI installed in your project.
Run `npx zuix build` to invoke your site's `npm run build` script. For a
standard starter, the build script runs `eleventy --config=.eleventy.mjs`.
Compare the production output before deploying a migrated site.

## Options

- rawAssets is a list of source-relative component paths copied without Nunjucks.
- search defaults to standard mode. Use `search: {mode: 'documentation'}`
  to index rendered Markdown including code and sections marked by h2–h6 IDs.
  Keep a standalone search-index.njk template with the search filter. This mode
  finalizes search-index.json and search-list.json after rendering to disk.
  The include(page) predicate can narrow the collection. Mark private pages
  with noindex, draft, wip or search: false. Search exclusions do not prevent publication.
- templateFolder selects a directory under templates for add. Configure it under
  zuix.build.templateFolder or pass it to both entry points. Defaults to the
  configured content folder with a templates/content fallback. Empty contentFolder
  supports root-level pages and disables wipe-content.

## Testing before publication

Run npm ci and npm test in the CLI root, then in this directory. Run npm pack
in each directory. In a separate starter checkout install both archives together
using npm install --no-save with the two archive paths, then run npm test.
From that checkout run node with the path to test/integration.cjs in this
directory. It creates a disposable site. Run test/check-site.cjs against existing
output with the arguments docs --legacy to check a pre-migration build.

The integration has its own release workflow. The tag must match the package
version, for example `eleventy-v0.1.1` for `0.1.1`. Configure npm trusted
publishing on `@zuixjs/eleventy` for `zuixjs/zuix-cli` and
`publish-eleventy.yml` with direct publishing enabled. Refresh the starter
lockfile against the published packages before releasing the template.
