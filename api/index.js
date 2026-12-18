/**
 * One serverless entry for the whole API. It loads the bundled Express app, so
 * the host never has to resolve TypeScript across workspace packages.
 */
module.exports = require('../apps/api/dist/server.cjs').default;
