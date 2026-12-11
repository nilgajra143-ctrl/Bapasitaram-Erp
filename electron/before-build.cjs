'use strict';

/**
 * The Electron desktop shell (electron/*.cjs) uses only Node.js built-ins and
 * Electron's runtime APIs, serving the pre-bundled Vite dist/ output.
 * Returning false instructs electron-builder to skip rebuilding and bundling
 * unrelated web-server / Capacitor production node_modules into app.asar.
 */
module.exports = async function beforeBuild() {
  return false;
};
