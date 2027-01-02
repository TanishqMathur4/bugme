# BugMe: project plan

Dec 25, 2026 · @Tanishq

BugMe is an embeddable widget that turns “it’s broken” into a GitHub issue with a screenshot, recent console errors and browser details. Site owners install it with one script tag or an npm package.

## Scope

**Target user:** freelancers, small agencies, clubs and solo developers who run a live site and use GitHub.

**Version 1 includes**

- Script-tag and npm installs, both configured with a public project key
- A report form with a description, screenshot preview and submit
- Automatic context: page URL, browser, viewport and the last 20 errors
- A GitHub issue for each report, with status synced back when the issue closes
- Masking of form inputs by default, plus an attribute to hide any element
- A server SDK for reading reports with a secret key

**Version 1 leaves out**

- Dashboard, user accounts, billing and SSO
- Session replay, video and native mobile apps
- Slack, Jira and Linear integrations
- Automatic error alerts with no user report; Sentry already does this. Also outreach, interviews and outside users, until v1 is finished

**Version 1 succeeds when**

- One command starts the full demo environment, and a report goes from a broken page to a GitHub issue
- BugMe runs in two open-source apps you didn’t write, with no app-specific code in the SDK
- A clean install that follows only the quickstart reaches its first issue in under 10 minutes
- The initial widget bundle is under 15 KB gzipped, with screenshot code loaded on click
- p95 latency on `POST /v1/reports` is under 300 ms, excluding the GitHub call
- With the API offline, the host site shows no uncaught errors and works normally

## Architecture

*Diagram: The browser never touches GitHub: every report goes through the API (System architecture)*

+ Customer server · Reads reports through the server SDK
+ Widget · Runs on the customer site, public key only
+ API (highlighted) · Checks keys, limits and duplicates
+ GitHub · Holds the issue in the customer repo
+ S3 · Private screenshots
+ Postgres · Projects, keys, reports and jobs
+ Worker · Files the issue, retries with backoff
+ Customer server → API: secret key
+ Widget → API: report
+ GitHub → API: webhook
+ Widget → S3: signed upload
+ API → Postgres: report + job
+ Postgres → Worker: next job
+ Worker → GitHub: new issue

The API saves the report and a job in one transaction, then responds. A separate worker files the GitHub issue, so a slow or failing GitHub never delays the user.

**Report lifecycle**

1. The widget sends the report with a unique idempotency key.
2. The API validates it and returns a report ID, plus a short-lived upload URL if there is a screenshot.
3. The widget uploads the image straight to S3, then marks the report complete.
4. The worker files the issue. If the widget never marks it complete, the worker files it after 60 seconds without the image.
5. When the issue closes, GitHub’s webhook updates the report’s status.

## Repo structure and stack

One pnpm workspace holds everything, so the API and both SDKs share the same types.

```
bugme/
  apps/
    api/          Hono server, worker, database migrations
    demo-site/    plain HTML page that breaks on purpose
  packages/
    widget/       browser SDK: script-tag and npm builds
    server/       Node SDK: read reports with a secret key
    shared/       request schemas, types, error codes
  integrations/   WordPress and Umami, for install testing
  e2e/            Playwright tests
  docs/           quickstart, CSP guide, troubleshooting
  .changeset/
  .github/workflows/
  docker-compose.yml
```

| Area | Choice | Why |
| --- | --- | --- |
| Widget | TypeScript, no framework | Keeps the bundle small |
| Styling | Shadow DOM | The host site’s CSS mostly can’t leak in |
| Screenshot | html2canvas-pro, loaded on click | No permission prompt, no cost until used. A maintained fork that handles modern CSS colours |
| API | Node + Hono | Small and typed |
| Validation | Zod, in `shared` | One schema for types and runtime checks |
| Data and queue | Postgres | A `jobs` table avoids running a separate queue |
| Files | S3, private bucket | Browser uploads directly with a signed URL |
| Build | tsup | ESM, CommonJS, script-tag file and type definitions |
| Tests | Vitest, Playwright | Logic, then Chromium, Firefox and WebKit |
| Releases | Changesets, GitHub Actions | Versioning and changelogs |
| Monitoring | Sentry, structured logs | Errors and p95 latency |

## API and SDK contract

The browser can only submit reports. Reading them needs a secret key with the right scope.

**Browser SDK**

```ts
import { init } from "@bugme/widget";

const widget = init({ projectKey: "pk_live_..." });
widget.open();      // open the form from your own button
widget.destroy();   // remove the UI and all listeners
```

**Server SDK**

```ts
const client = new BugMe({ secretKey: process.env.BUGME_SECRET_KEY, apiUrl: "https://api.example.com" });
const { data, nextCursor } = await client.reports.list({ status: "open" });
for await (const report of client.reports.listAll()) { /* every page */ }
```

**Endpoints**

| Endpoint | Auth | Purpose |
| --- | --- | --- |
| `GET /v1/config` | Public key | Is the widget enabled? Also the remote off switch |
| `POST /v1/reports` | Public key | Create a report; needs an `Idempotency-Key` header |
| `POST /v1/reports/:id/complete` | Public key | Mark the screenshot as uploaded |
| `GET /v1/reports` | Secret key, `reports:read` | List reports, paginated by cursor |
| `GET /v1/screenshots/:token` | Unguessable token | Redirect to a fresh signed S3 URL |
| `POST /webhooks/github` | GitHub signature | Sync issue status |

**Tables**

| Table | Key columns |
| --- | --- |
| `projects` | name, allowed origins, GitHub installation and repo, enabled |
| `api_keys` | project, type, scopes, secret hash, revoked at |
| `reports` | project, idempotency key, message, context (JSON), status, issue number |
| `jobs` | report, attempts, run at, last error |
| `webhook_deliveries` | GitHub delivery ID (unique) |

A unique constraint on project + idempotency key makes a retried request return the original report.

**Errors**

Every error returns `code`, `message`, `docsUrl` and `requestId`. The message says what to fix.

| Code | HTTP | SDK behaviour |
| --- | --- | --- |
| `invalid_key` | 401 | Stop, warn in the console |
| `origin_not_allowed` | 403 | Stop, name the origin to add |
| `missing_scope` | 403 | Stop, name the scope the key needs |
| `invalid_request` | 422 | Stop, name the bad field |
| `rate_limited` | 429 | Wait for `Retry-After`, then retry |
| `internal_error` | 500 | Retry with backoff, 3 attempts at most |

## Phases

Each phase ends with something that works. Don’t start the next one until its “done when” test passes. A ticked box means built, not yet tried by hand.

### Phase 0: Set up

**Concepts:** discovery, scoping

- [ ] Read the docs for Marker.io and Sentry’s feedback widget, and note what is clumsy to install or use
- [x] Check that the `@bugme` npm scope is free; if not, pick another scope and update the examples above
- [x] Create the pnpm workspace with strict TypeScript, linting and Vitest
- [x] Add a GitHub Actions workflow that type-checks, tests and builds every pull request

**Done when:** the scope above is final, and CI passes on an empty build.

### Phase 1: Text-only report

**Concepts:** API design, client vs server, CORS

- [x] Build the demo page with a button, a text box and a submit call
- [x] Build `POST /v1/reports` with Zod validation
- [x] Create the issue with a GitHub token stored in a server environment variable
- [x] Handle CORS, including the preflight request

**Done when:** clicking submit on the demo page creates a GitHub issue, and the token appears nowhere in the browser.

### Phase 2: Context and local environment

**Concepts:** browser limits, fail open

- [x] Capture `error` and `unhandledrejection` events and `console.error` in a 20-item buffer
- [x] Add URL, browser and viewport; strip query strings, which can hold tokens
- [x] Move the UI into a Shadow DOM
- [x] Wrap every entry point so widget failures never reach the host page
- [x] Add Postgres, project keys, allowed origins and `GET /v1/config`
- [x] Run the API, Postgres and demo site together with Docker Compose, sending issues to a private test repo

**Done when:** an error on the demo site arrives in GitHub with full context, and stopping the API leaves the site working normally.

### Phase 3: Reliability and auth

**Concepts:** idempotency, retries, rate limits, scopes, webhooks, observability

- [x] Add timeouts and retries with exponential backoff and jitter to the widget
- [x] Enforce idempotency keys and rate limits per project and per IP
- [x] Move issue creation into the worker, claiming jobs with `FOR UPDATE SKIP LOCKED`
- [x] Replace the personal token with a GitHub App, so each customer grants access to one repo
- [x] Verify the GitHub webhook signature and ignore delivery IDs already seen
- [x] Add Sentry, request IDs and p95 latency logging

**Done when:** automated tests show that 10 identical requests create one issue, a forged webhook is rejected, and a GitHub outage only delays the issue.

### Phase 4: Screenshots and privacy

**Concepts:** main thread, bundle size, short-lived credentials

- [x] Load the screenshot code only when the form opens
- [x] Mask all form inputs, and hide anything marked `data-bugme-hide`
- [x] Show a preview and let the user remove the image
- [x] Upload to S3 with a presigned POST that expires in 5 minutes and limits size and type (a presigned PUT can’t enforce a maximum size)
- [x] Delete screenshots after 90 days with an S3 lifecycle rule

**Done when:** Playwright confirms that a typed password and a hidden element are both missing from the captured image.

### Phase 5: Package and release

**Concepts:** ESM vs CommonJS, type definitions, semantic versioning, error design

- [x] Build the script-tag file, ESM, CommonJS and type definitions with tsup
- [x] Build the server SDK with typed errors and automatic pagination
- [x] Fail the build if the initial widget bundle passes 15 KB gzipped
- [x] Run Playwright in Chromium, Firefox and WebKit, including a page with a strict CSP
- [ ] Publish to npm through Changesets, and host the script at a versioned URL such as `/v1/widget.js`
- [ ] Write the quickstart, CSP guide, troubleshooting page and deprecation policy

**Done when:** in an empty project outside the repo, following only the quickstart gets you to a first issue in under 10 minutes.

### Phase 6: Demo environment and integrations

**Concepts:** integration, debugging in code you didn’t write, gradual release, rollback

- [ ] Run two open-source apps in Docker: WordPress, and Umami, which is built with Next.js
- [ ] Install BugMe in each using only your public docs, for admins first and then for everyone
- [ ] Break it on purpose: wrong key, blocked origin, strict CSP, API down and expired upload. Find each cause using only logs and request IDs
- [ ] Practise a rollback with the remote off switch
- [ ] Keep an integration log: what broke, the cause, the time lost and the fix
- [ ] Make one command start everything, with sample data and pages that fail on demand
- [ ] Optional: deploy the same setup so the demo has a public link

**Done when:** on a clean checkout, one command starts the demo, and a report from each app becomes a GitHub issue.

### Phase 7: Fix, polish and demo

**Concepts:** turning integration problems into product features

- [ ] Rank the integration log by how often each problem came up and how much time it cost
- [ ] Fix the top problem in the SDK itself, not only in the docs
- [ ] Release it with a changelog entry, then reinstall in both apps to confirm the fix
- [ ] Record a 2-minute demo and write a one-page case study with measured numbers

**Done when:** v1 meets every success criterion in the scope, and the demo is recorded. Outreach is a separate decision after this.

## Risks and decisions

Private data leaking into a screenshot is the most serious risk, so masking ships with the first screenshot, not after it.

| Risk | Decision |
| --- | --- |
| Reports expose private data | Mask by default, show a preview, and send issues to private repos only |
| Someone copies the public key | Check the origin and rate limit. A script can fake the origin, so the limits are the real protection |
| GitHub creates an issue but the response is lost | Put the report ID in the issue body, and check recent issues for it before retrying |
| Screenshots look wrong | Accept it in v1; the errors and URL are still useful, and users can remove the image |
| A strict CSP blocks the widget | Document the exact rules for scripts, API calls and S3 uploads |
| Errors show only as “Script error.” | Browsers hide details from scripts on other domains; document the `crossorigin` fix |
| A bad widget release breaks many sites | Offer pinned versions, test in three browsers and keep the remote off switch |
| Scope grows | Anything on the “leaves out” list waits until v1 is finished |

**If you run short on time,** stop after Phase 3 and add the npm release from Phase 5. That is still a complete, usable product without screenshots.
