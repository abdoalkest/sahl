# @sahl/shared, copied for the deploy

This is a copy of `packages/shared`, the workspace package that holds the
types and helpers both apps import. It exists because the API is deployed from
`apps/api` on its own: the host installs that directory without the monorepo
root, so a workspace reference to `@sahl/shared` cannot be resolved there.

`packages/shared` is the source of truth. When it changes, copy it again:

    cp -r packages/shared/src packages/shared/package.json packages/shared/tsconfig.json apps/api/shared/

The API's `package.json` points at this copy with `"file:./shared"`.
