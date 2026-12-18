/**
 * The API as one serverless function. The bundle is built by `npm run build:cjs`
 * during the deployment build, so the host only ever loads CommonJS.
 */
module.exports = require('../dist/server.cjs').default;
