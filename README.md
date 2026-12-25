# BugMe

An embeddable widget that turns "it's broken" into a GitHub issue. Early work in progress: today a widget on a demo page sends a report with recent errors and browser details to an API, which creates the issue.

**Run it on your own machine only.** The API has no project keys or rate limits yet.

## Setup

You need Node 22.12 or newer, and a private GitHub repo for test issues.

```sh
corepack enable pnpm
pnpm install
cp apps/api/.env.example apps/api/.env   # then fill in the empty values
pnpm dev
```

Open <http://localhost:5173>, break something and send a report.

## Checks

`pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build` and `pnpm test:e2e` also run in CI. The last one needs Google Chrome.

## Layout

- `apps/api`: Hono API; the only part that holds the GitHub token
- `apps/demo-site`: plain HTML page that breaks on purpose
- `packages/widget`: browser widget: error capture, report form and sending
- `packages/shared`: request schema, types and error codes
- `e2e`: browser tests
