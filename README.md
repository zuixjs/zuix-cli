# [zuix.js](https://zuixjs.org) CLI

[Online Documentation](https://zuixjs.org/pages/documentation/cli/)

## Eleventy projects

The [Eleventy integration](packages/eleventy/README.md) is released separately.
The CLI loads commands from the project's `.zuix.js`. Existing projects keep their
own build scripts until explicitly migrated. For development, run `npm ci && npm test`
here and then in `packages/eleventy`. CLI tags use `v*`, integration tags use
`eleventy-v*`. Release the compatible CLI before the integration and starter.
