# State after the 00:52–00:58 run

Remote main is ahead of the local clone: several commits were made through the GitHub
web editor because deploy keys came out read-only. Local `b4dcd82` is superseded by the
remote `vercel.json`. Before any further work: add a deploy key (write access), then
`git fetch && git reset --hard origin/main`.

Live:
- Web: https://sahl-ashen.vercel.app  (framework Vite, root vercel.json proxies /api/v1 to the API)
- API: https://sahl-api-v2.vercel.app  (root directory deploy/api, CORS_ORIGINS=https://sahl-ashen.vercel.app)
- Neon project `sahl`, database `sahl_app`; connection string only in the gitignored env file.

Done in that run: header active state is a thin underline (apps/web/src/styles/nav-underline.css,
imported last in index.css); .day overflow clipped; test data purged and owners renamed to @sahl.eg.
