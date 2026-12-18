# SAHL API host

One serverless function around the Express app. The function loads
`bundle/server.cjs`, which is produced by `npm run build:host` in the repo root
and committed on purpose: the host installs only `@prisma/client` and generates
the client from `prisma/schema.prisma`, so nothing has to compile TypeScript on
the platform.

Rebuild after any API change:

    npm run build:host

That runs `tsup apps/api/src/server.ts --format cjs` with everything bundled
except `@prisma/client`, and writes `deploy/api/bundle/server.cjs`.
