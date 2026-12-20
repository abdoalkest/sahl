/**
 * The API as one serverless function. The bundle is built by `npm run build:cjs`
 * during the deployment build, so the host only ever loads CommonJS.
 *
 * The package is `"type": "module"`, so this file is ESM: `module.exports` does
 * not exist here. Node's interop hands back the whole CommonJS exports object as
 * the default, so the app is its `.default`.
 */
import bundle from '../dist/server.cjs';

export default bundle.default ?? bundle;
