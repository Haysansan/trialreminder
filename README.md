# TrialReminder

Track free trials and subscriptions, get email and push reminders before you are
charged, and see your monthly spending. Five Node.js/Express services behind Nginx,
each with its own MySQL database, deployed with GitHub Actions and Docker Compose,
monitored with Prometheus, Loki, Grafana and Alertmanager (Telegram).

| Service | Port | Database | Calls |
|---|---|---|---|
| user-service | 3001 | users_db | none |
| subscription-service | 3002 | subs_db | catalog, notification |
| catalog-service | 3003 | catalog_db | none |
| notification-service | 3004 | notify_db | user |
| analytics-service | 3005 | stats_db | subscription |

The browser only talks to Nginx: `/api/users/*`, `/api/subscriptions*`, `/api/catalog/*`,
`/api/notifications/*`, `/api/analytics/*`, and `/` for the Next.js frontend.

## Run locally

```bash
cp .env.example .env        # then set the change-me values
docker compose up -d --build
```

- App: http://localhost
- Grafana: http://localhost:3000 (user `admin`, password from `GRAFANA_ADMIN_PASSWORD`)
- Prometheus: http://localhost:9090, Alertmanager: http://localhost:9093

cAdvisor and node-exporter are made for a Linux host. On Docker Desktop they may
show fewer metrics.

## Tests

```bash
cd user-service && npm ci && npm test     # same for the other four services
```

The tests use in-memory stand-ins for MySQL and the other services, so no database
is needed. They cover the fallbacks (Notification down, Catalog down, Subscription
down with a stale summary) and the duplicate-safe reminders (two timer runs at the
same time send exactly one email).

## Shared code

`src/lib` (logger, metrics, request ID, JWT, HTTP client, DB) is the same in all
five services, because each image is built from its own folder. Change it in one
service and copy it to the others.

## Failure demos (report section 7)

| Demo | Do this | Undo |
|---|---|---|
| Notification stopped | `docker stop notification-service` | `docker start notification-service` |
| Catalog slow | set `CATALOG_DELAY_MS=1500` in `.env`, `docker compose up -d catalog-service` | set it back to 0 and run the same command |
| Subscription loses its DB | `docker stop subs-db` | `docker start subs-db` |

Follow one request in Grafana: copy the `x-request-id` response header (or the
ID in an error message) into the Request ID box on the dashboard, or use Explore:
`{service="notification"} |= "req-..."`.

## CI/CD

`.github/workflows/ci.yml`: on push to `main`, test all 5 services, build and push 5
images to Docker Hub tagged with the commit SHA (and `latest`), then SSH to the
server and run `./deploy.sh <sha>`. A failing test stops the pipeline.

GitHub repository secrets:

| Secret | Value |
|---|---|
| `DOCKERHUB_USERNAME` | Docker Hub user name |
| `DOCKERHUB_TOKEN` | Docker Hub access token (Read & Write) |
| `SSH_HOST` | server IP or host name (leave unset to skip the deploy step) |
| `SSH_USER` | user on the server, for example `deploy` |
| `SSH_KEY` | private key whose public key is in the server's `~/.ssh/authorized_keys` |
| `SSH_PORT` | optional, default 22 |
| `DEPLOY_PATH` | optional, default `trialreminder` (relative to the user's home) |

Server, once: install Docker, `git clone` this repository to `~/trialreminder`,
create `.env` from `.env.example` (with `DOCKERHUB_USER` set), and run `./deploy.sh`.
The frontend image is built on the server by `deploy.sh`; the five service images
come from Docker Hub.

## Moving the repository

See [docs/MOVING_REPO.md](docs/MOVING_REPO.md) to move this repository to another GitHub account.
