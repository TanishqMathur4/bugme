# BugMe

An embeddable widget that turns "it's broken" into a GitHub issue. Early work in progress: today a demo page sends a text report to an API, which creates the issue.

**Run it on your own machine only.** The API has no project keys or rate limits yet.

## Setup

You need Node 22.12 or newer, and a private GitHub repo for test issues.

```sh
corepack enable pnpm
pnpm install
cp apps/api/.env.example apps/api/.env   # then fill in the empty values
pnpm dev
```

Open <http://localhost:5173> and send a report.

## Checks

`pnpm lint`, `pnpm typecheck`, `pnpm test` and `pnpm build` also run in CI.

## Layout

- `apps/api`: Hono API; the only part that holds the GitHub token
- `apps/demo-site`: plain HTML page that sends reports
- `packages/shared`: request schema, types and error codes
