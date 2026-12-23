/**
 * The app as a handler, for hosts that run it as a function instead of a
 * long-lived server. index.ts keeps the local server; this file is what the
 * host imports.
 */
import { createApp } from './app.js';

const app = createApp();

export default app;
