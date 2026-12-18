/**
 * The host calls this file. It hands the request to the bundled Express app,
 * which owns every route, permission check and error shape.
 *
 * The function sits behind the platform's proxy, so the app is told to read the
 * client address from the forwarded headers. Without this every request looks
 * like it comes from the proxy and all callers share one rate-limit bucket.
 */
const app = require('../bundle/server.js').default;

app.set('trust proxy', 1);

module.exports = app;
