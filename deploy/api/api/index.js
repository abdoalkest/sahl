/**
 * The host calls this file. It hands the request to the bundled Express app,
 * which owns every route, permission check and error shape.
 */
module.exports = require('../bundle/server.js').default;
