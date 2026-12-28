// Eleventy 3 inspects the namespace for getServer. Node 23+ adds another
// export to CommonJS namespaces, so Eleventy may not unwrap the default.
import BrowserSyncServer from '@11ty/eleventy-server-browsersync';

export const getServer = BrowserSyncServer.getServer.bind(BrowserSyncServer);
