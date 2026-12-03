# Dependency audit exceptions

CI's Security Scan runs `pnpm audit --audit-level=high` and fails the build on
any high or critical advisory. The advisories below are ignored on purpose via
`pnpm.auditConfig.ignoreGhsas` in the root `package.json` (JSON has no comments,
so the reasons live here). Each one has no fix that can be applied without
breaking the build or the app, and none is reachable with attacker-controlled
input in this project.

Re-check this list whenever the blocking dependency is upgraded: once the fix
can be installed, remove the id from `ignoreGhsas` and this file.

| Advisory                                                                 | Package                                                                       | Why it is ignored                                                                                                                                                                                                                                                                                                                                   | Remove when                               |
| ------------------------------------------------------------------------ | ----------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| [GHSA-ggr8-5vv4-36mx](https://github.com/advisories/GHSA-ggr8-5vv4-36mx) | `deepmerge-ts` < 8 (via `prisma` CLI)                                         | The fix is a major version `@prisma/config` doesn't support. It only merges Prisma's own config file at build time (`prisma generate`); no request data ever reaches it.                                                                                                                                                                            | Prisma ships with `deepmerge-ts` 8.       |
| [GHSA-mrhx-c7xc-m3w5](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5) | `zod` < 4.6.6                                                                 | The fix is zod 4, a breaking migration of every schema in `@repo/shared`. The risk is memory exhaustion on oversized input: every API route reads its body through `readJson` (`apps/web/lib/read-json.ts`), which rejects anything over 64 KB before zod sees it. The mobile copy is pulled in by unused web3 dependencies of `@clerk/clerk-expo`. | The monorepo moves to zod 4.              |
| [GHSA-qr28-fpjm-wq7f](https://github.com/advisories/GHSA-qr28-fpjm-wq7f) | `decode-uri-component` ≤ 0.5.0 (mobile, via `expo-router` → `query-string` 7) | The fixed 0.5.1 is ESM-only, and `query-string` 7 loads it with `require()`, so overriding it would crash the app at startup. expo-router decodes incoming deep links with it: the worst case is a crafted link that hangs the app on the phone that opens it, until it is relaunched — no data is exposed.                                         | `expo-router` moves off `query-string` 7. |

Fixed rather than ignored (root `package.json` `pnpm.overrides`, all within
their current major): `cross-spawn` 7.1 (critical, via eslint), `effect` 3.22
(via the Prisma CLI), and `ws` 7.5.14 / 8.23 (dev tooling). The mobile native
fingerprint was unchanged by these overrides, so they don't force a new App
Store build.

Moderate and low advisories don't fail CI. Most sit in dev tooling (vitest,
eslint, lint-staged, turbo, commitlint) or the mobile build chain; upgrade them
with the tools themselves.
