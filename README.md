# BugMe

An embeddable widget that turns "it's broken" into a GitHub issue. Early work in progress: a widget on a demo page sends a report with recent errors and browser details, and a worker files it as an issue.

**Run it on your own machine only.** It is not ready to deploy yet.

## Run everything with Docker

You need Docker, and a private GitHub repo for test issues.

```sh
cp apps/api/.env.example apps/api/.env   # then fill in the repo and GitHub access
docker compose up --build
```

Open <http://localhost:5173>, break something and send a report.

## Work on the code

You need Node 22.12 or newer.

```sh
corepack enable pnpm
pnpm install
docker compose up -d postgres
pnpm dev   # stop the other Docker services first; they use the same ports
```

`pnpm lint`, `pnpm typecheck`, `pnpm test` (needs the Postgres above), `pnpm build` and `pnpm test:e2e` (needs Google Chrome) also run in CI.

## Closed issues

To update a report when its issue closes, set `GITHUB_WEBHOOK_SECRET` in `apps/api/.env`, restart, and forward GitHub's webhooks to your machine:

```sh
gh extension install cli/gh-webhook
gh webhook forward --repo=OWNER/REPO --events=issues --secret=YOUR_SECRET --url=http://localhost:8787/webhooks/github
```

## Turn the widget off remotely

```sh
docker compose exec postgres psql -U bugme -c "UPDATE projects SET enabled = false WHERE name = 'Demo'"
```

## Screenshots (preview only)

Open <http://localhost:5173/?screenshots> to see a screenshot in the report form. It is not sent with the report yet, so the `screenshots` option is off by default.

Form fields are masked, and iframes are left out. To hide anything else, add `data-bugme-hide` to it:

```html
<div data-bugme-hide>Account number: 1234</div>
```

## Layout

- `apps/api`: Hono API, the worker that files issues, and database migrations. Only the worker uses the GitHub credentials.
- `apps/demo-site`: plain HTML page that breaks on purpose
- `packages/widget`: browser widget: error capture, report form and sending
- `packages/shared`: request schema, types and error codes
- `e2e`: browser tests
