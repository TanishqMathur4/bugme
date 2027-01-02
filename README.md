# BugMe

An embeddable widget that turns "it's broken" into a GitHub issue. Early work in progress: a widget on a demo page sends a report with a screenshot, recent errors and browser details, and a worker files it as an issue.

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
docker compose up -d postgres s3
pnpm dev   # stop the other Docker services first; they use the same ports
```

`pnpm lint`, `pnpm typecheck`, `pnpm test` (needs the two services above), `pnpm build` and `pnpm test:e2e` also run in CI. The browser tests need Google Chrome, plus Firefox and WebKit:

```sh
pnpm --filter @bugme/e2e exec playwright install firefox webkit
```

To use one browser only, run `pnpm test:e2e --project chrome`. `pnpm build` fails if `widget.js` is over 15 KB gzipped.

## Closed issues

To update a report when its issue closes, set `GITHUB_WEBHOOK_SECRET` in `apps/api/.env`, restart, and forward GitHub's webhooks to your machine:

```sh
gh extension install cli/gh-webhook
gh webhook forward --repo=OWNER/REPO --events=issues --secret=YOUR_SECRET --url=http://localhost:8787/webhooks/github
```

## Read reports from your server

`@bugme/server` lists a project's reports. It is not published yet. Make a secret key first, and keep it on your server:

```sh
docker compose exec api node apps/api/dist/create-key.js Demo   # or: pnpm --filter @bugme/api key:create Demo
```

```ts
import { BugMe, BugMeError } from "@bugme/server";

const client = new BugMe({ secretKey: process.env.BUGME_SECRET_KEY, apiUrl: "http://localhost:8787" });

const { data, nextCursor } = await client.reports.list({ status: "open" }); // one page, newest first
for await (const report of client.reports.listAll()) console.log(report.message); // every page
```

Busy or failing requests are tried 3 times. After that, or if the API refuses, you get a `BugMeError` with a `code` such as `invalid_key`, and a `requestId` to look up in the API logs.

## Turn the widget off remotely

```sh
docker compose exec postgres psql -U bugme -c "UPDATE projects SET enabled = false WHERE name = 'Demo'"
```

## Screenshots

The form shows a screenshot of the page, which the user can remove before sending. The issue links to it. Form fields are masked, and iframes are left out. To hide anything else, add `data-bugme-hide` to it:

```html
<div data-bugme-hide>Account number: 1234</div>
```

Anyone with the link in the issue can see the screenshot, so send issues to private repos only. To turn screenshots off, pass `screenshots: false` to `BugMe.init`.

Locally, images go to a stand-in for S3. To use a real bucket, fill in the `S3_` and `AWS_` settings in `apps/api/.env`, then run this once. It replaces the bucket's CORS and lifecycle rules, and deletes screenshots after 90 days:

```sh
pnpm --filter @bugme/api s3:setup
```

## Layout

- `apps/api`: Hono API, the worker that files issues, and database migrations. Only the worker uses the GitHub credentials.
- `apps/demo-site`: plain HTML page that breaks on purpose
- `packages/widget`: browser widget: error capture, report form and sending. Builds `widget.js` for script tags, and an npm package that is not published yet
- `packages/server`: Node SDK that reads reports with a secret key
- `packages/shared`: request schema, types and error codes
- `e2e`: browser tests
