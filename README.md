# Trace26

Trace defects from reproduction through verification and record test outcomes.

**ALK26** · Quiet ambition. Meaningful innovation.

![Desktop dashboard using labeled sample data](docs/dashboard.png)

[Mobile dashboard](docs/mobile.png)

## Run locally

Requires Node.js 24 or newer. The app uses native HTTP, SQLite and browser JavaScript. It has no npm dependencies.

1. Copy `.env.example` to `.env` and configure any project-specific settings.
2. Temporarily set the `APP_PASSWORD` environment variable to a unique password of at least 12 characters. Run `node --env-file-if-exists=.env server.mjs user workspace-admin admin`. Remove the password from your shell environment afterward. To provision a reader or standard account, use a different username and the `member` role.
3. Run `npm start`. Open [http://127.0.0.1:3000](http://127.0.0.1:3000) and sign in.
4. Select **Load sample data** to populate a labeled sample dashboard. Use **Workspace** in the overview data selector to view live and manually entered records.

## Workflow

Log expected and actual behavior with severity and reproduction steps, then move defects through QA verification. Record each test case’s latest result to update the reporting dashboard.

## Architecture and deployment

The browser interface calls a same-origin JSON API. The server validates requests and keeps sessions and account-scoped records in a local SQLite database. SQLite uses WAL mode. Back up the database consistently using SQLite's backup facilities or stop the process before copying the database and its companion files.

Deploy each repository separately under a dedicated non-root service account. Attach persistent storage for `DB_PATH`. Use one Node process per database, a reverse proxy with HTTPS and its public HTTPS origin in `APP_ORIGIN`. Set `COOKIE_SECURE=1` and keep the app bound to loopback when the proxy is on the same host. Enforce proxy request limits and use edge rate limits for Internet-facing deployment. Application login throttling is per Node process and socket peer.

Run `npm test` for the included HTTP regression suite. The optional browser smoke test under `docs/` was run using Playwright and Chromium against an isolated local instance.

Engineered by ALK26.
