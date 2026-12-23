import { defineConfig } from 'tsup';

/**
 * The API as one function file.
 *
 * The workspace package is bundled in rather than left as a dependency: the
 * function is deployed from `apps/api`, where the monorepo's other packages are
 * not installed, and `@sahl/shared` points at TypeScript sources that Node
 * cannot load at runtime. Prisma stays external because the client is generated
 * on the host.
 */
export default defineConfig({
  entry: ['src/server.ts'],
  format: ['cjs'],
  target: 'node20',
  outDir: 'dist',
  clean: true,
  noExternal: ['@sahl/shared'],
  external: ['@prisma/client', '.prisma', '@prisma/engines'],
});
