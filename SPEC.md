# lazydockge v0.1 — implementation spec

**Context:** This is a fork of [louislam/dockge](https://github.com/louislam/dockge). Upstream Dockge is a lightweight docker-compose UI where stacks live as plain compose files on disk with no state database. Our fork adds two features that Dokploy-replacement users miss when moving from Dokploy to Dockge: git-repo backed stacks with GitHub webhook auto-redeploy, and a form-driven Traefik domain mapping that generates labels for the user.

The goal of this fork is **additive, not subtractive**. Every existing Dockge feature must keep working. We are not renaming internals, we are not rewriting the stack model, we are not changing the Socket.IO protocol for existing events. We are adding new fields and new endpoints in a way that degrades gracefully to "local stack" (current Dockge behavior) when they aren't used.

---

## Codebase survey (do not re-investigate)

The following was confirmed by live inspection of the upstream Dockge main branch. Use these as your starting points.

### Tech stack
- **Backend:** Node.js 22.14+, Express.js ~4.21, Socket.IO ~4.8, TypeScript (compiled via `tsx`). Single-process, no external dependencies.
- **Frontend:** Vue 3 ~3.5, Vite ~5.4, Bootstrap Vue Next ~0.14. Compiled to `frontend-dist/`.
- **Storage:** SQLite (via Redbean-node ORM) for user accounts, sessions, settings, agents. Knex migrations in `backend/migrations/`. **There is no `stack` table — stack state is derived from disk at request time.**
- **Size:** ~1,245 LOC backend, ~5,270 LOC frontend. Small enough to read end-to-end.

### Key files and functions

| What | Where | Notes |
|---|---|---|
| Stack class | `backend/stack.ts` | Lines 23–52 define fields, `toJSON()` at line 54, `save(isAdd)` at line 178, `deploy(socket)` at line 207. |
| Stack discovery | `backend/stack.ts` | `Stack.getStackList()` around line 263. Scans `stacksDir` synchronously. |
| Compose file loading | `backend/stack.ts` | Detection of `compose.yaml` / `docker-compose.yaml` / `.yml` around lines 44–50. |
| Socket handler for stack ops | `backend/agent-socket-handlers/docker-socket-handler.ts` | `saveStack` at line 28, `deployStack` at line 11, plus `startStack`, `stopStack`, `deleteStack`, `getStack` etc. Pattern: `agentSocket.on("eventName", async (args, callback) => { checkLogin(socket); ... })`. |
| HTTP router registration | `backend/dockge-server.ts` | Routers registered in `routerList` around line 52. To add a new HTTP endpoint, create a new Router subclass and add it to this list. |
| Router base class | `backend/router.ts` | Line 4. `create(app, server)` returns an Express `Router`. |
| Auth check | `backend/util-server.ts` | `checkLogin(socket)` at line 42. JWT-based, stored in localStorage on frontend. |
| Frontend compose page | `frontend/src/pages/Compose.vue` | Form lives here. Form submit around lines 609–641 via `this.$root.emitAgent(endpoint, "eventName", ...args, callback)`. Extend this file with the new sections. |
| Existing socket emit example | `frontend/src/pages/Compose.vue` | Search for `emitAgent` calls to find the pattern for wiring a new button to a new backend event. |

### Gotchas found during survey

1. **All stack state is derived from disk.** If Dockge is down, stacks keep running. If a stack is deleted outside Dockge, it vanishes from the UI next refresh. **Preserve this property.** Per-stack metadata (webhook secret, git source, traefik config) must be written to files in the stack directory, not into Dockge's SQLite.
2. **Socket.IO only, no REST.** Existing operations use Socket.IO. The webhook endpoint is the first HTTP route — it must be an HTTP POST because GitHub doesn't speak Socket.IO. Add a new Router class for it.
3. **No form schema.** Forms in Vue are hand-written with `v-model`. There's no JSON schema validator. Adding new form sections means hand-writing the HTML and the save path.
4. **Multi-agent support exists** (Dockge can manage remote hosts via agents) but v0.1 targets the local endpoint only. Do not break agent support; do not exercise it either. Stack operations should continue to flow through the `agentSocket` abstraction so remote agents keep working.

---

## Scope — v0.1 features

### Feature A — Git-repo backed stacks with webhook auto-redeploy

#### Data model

Per-stack metadata is stored in a **sidecar JSON file** at `<stackDir>/.dockge-stack.json`. Schema:

```jsonc
{
  "source": "local" | "git",
  "git": {
    "url": "https://github.com/owner/repo.git",
    "branch": "main",
    "webhookSecret": "64-char hex string"
  },
  "traefik": {
    "enabled": false,
    "subdomain": "",
    "service": "",
    "port": 0,
    "baseDomainOverride": null
  }
}
```

If the file doesn't exist, treat the stack as local-only (current Dockge behavior). Reading and writing this file is centralized in a new module.

- **New module:** `backend/stack-metadata.ts`
- **Exports:**
  - `loadMetadata(stackDir: string): StackMetadata` — returns a default shape if missing
  - `saveMetadata(stackDir: string, metadata: StackMetadata): void`
  - `generateWebhookSecret(): string` — uses `crypto.randomBytes(32).toString('hex')`

#### Create flow

Extend `Stack.save()` in `backend/stack.ts`:

1. When a new stack is created with `source: "git"`, before writing `compose.yaml`, `git clone --depth 1 --branch <branch> <url> <stackDir>`.
2. Append `.dockge-stack.json` to `.gitignore` inside the cloned repo (create `.gitignore` if it doesn't exist).
3. Generate a webhook secret and write `.dockge-stack.json`.
4. Validate the cloned repo contains a `compose.yaml` (or `.yml`, matching existing detection logic). If not, fail with a clear error and `rm -rf` the clone.
5. Load the compose into Dockge's UI as it would for a local stack.

Extend the `saveStack` Socket.IO event payload to accept `source` and `git` fields. Existing payloads (no `source` field) continue to create local stacks.

#### Webhook endpoint

- **New router:** `backend/routers/webhook-router.ts`
- **Route:** `POST /webhook/git/:stackName`
- **Request validation:**
  1. Read `.dockge-stack.json` for the named stack. If stack doesn't exist or isn't git-backed, return 404.
  2. Verify `X-Hub-Signature-256` header against the stored secret using `crypto.timingSafeEqual` (not string equality — prevents timing attacks).
  3. Parse JSON body. Verify `payload.ref === "refs/heads/" + branch`. Ignore other refs.
  4. If `payload.deleted === true`, ignore (branch deletion event).
- **On success:** shell out to `git fetch origin && git reset --hard origin/<branch>`. Then invoke the existing `Stack.deploy()` code path (do not duplicate the deploy logic — reuse it).
- **Response:** 200 with `{status: "redeployed", commit: "<sha>"}` on success, 401 on bad signature, 400 on wrong ref, 500 on deploy failure. Include a brief JSON error message body on non-200s.
- **Register:** Add `WebhookRouter` to `routerList` in `backend/dockge-server.ts`.
- **Expose the route without auth:** GitHub won't send a JWT. The HMAC signature is the auth. Make sure Dockge's existing middleware doesn't require a session cookie on this path.

#### UI changes (Compose.vue)

Add a new collapsible section **"Source"** at the top of the form, above the existing compose YAML editor. Radio buttons:

- **Local** (default) — current behavior, shows the existing compose editor.
- **Git repository** — shows input fields:
  - Repository URL (text, required)
  - Branch (text, default "main")
  - Once saved and deployed, this section **also displays**:
    - Webhook URL (read-only, copy button): `https://<current host>/webhook/git/<stackName>`
    - Webhook secret (masked, eye-icon to reveal, copy button)
    - "Regenerate secret" button (calls new socket event `regenerateStackWebhookSecret`)
    - "Test webhook" button (calls new socket event `testStackWebhook` which fires a valid signed POST against the endpoint and displays the result)
    - Recent deliveries panel: last 10 webhook deliveries (timestamp, source IP, signature-valid?, ref, deployed?, duration). **In-memory ring buffer, lost on Dockge restart.** See `backend/webhook-log.ts` below.

#### In-memory webhook log

- **New module:** `backend/webhook-log.ts`
- **State:** `Map<stackName, Array<DeliveryRecord>>` with max 10 records per stack. Push new records to the front, truncate at 10.
- **Getter:** exposed via a new socket event `getWebhookLog` that returns the array for the requested stack.
- **Cleared** on stack delete and on Dockge restart.

#### New Socket.IO events (backend/agent-socket-handlers/docker-socket-handler.ts)

Follow the existing `saveStack` pattern (checkLogin, try/catch, `callbackResult`/`callbackError`):

- `regenerateStackWebhookSecret(stackName, callback)` — rewrites secret, returns new value.
- `testStackWebhook(stackName, callback)` — generates a signed POST to the webhook URL, returns `{status, body}`.
- `getWebhookLog(stackName, callback)` — returns the last 10 deliveries.

### Feature B — Traefik mapping on deploy

#### Global setting

Add a new row to Dockge's Settings page: **`Base domain`**. Stored in the existing settings table (use existing `setSetting`/`getSetting` pattern — grep for an existing setting key to find it). Empty by default. Used as the default suffix for Traefik hostnames.

#### Per-stack form (Compose.vue)

Add a second new section **"Traefik exposure"**. Toggle "Expose via Traefik" (default off). When on, shows:

- **Subdomain** (text). Preview label renders: `<subdomain>.<baseDomain>` using the resolved base domain.
- **Base domain override** (text, optional). If set, overrides the global setting for this stack only.
- **Service** (dropdown, populated from the parsed `services:` keys of the current compose YAML). Required.
- **Port** (number, 1–65535). Required.

Validation on save:
- Subdomain must match `^[a-z0-9][a-z0-9-]*$` (single-level only — no dots — to match the CF Universal SSL one-level wildcard limit).
- Service must exist in the compose.
- Resolved base domain (override or global) must be non-empty.

Save stores to `.dockge-stack.json` under `traefik`.

#### Generator module

- **New module:** `backend/traefik-labels.ts`
- **Pure function:** `generateOverrideCompose(stackName: string, config: TraefikConfig, resolvedBaseDomain: string): string`
- Returns a compose YAML string of the shape:

```yaml
services:
  <service>:
    networks:
      - traefik-public
    labels:
      traefik.enable: "true"
      traefik.docker.network: traefik-public
      traefik.http.routers.<stackName>-<service>.rule: Host(`<subdomain>.<resolvedBaseDomain>`)
      traefik.http.routers.<stackName>-<service>.entrypoints: web
      traefik.http.services.<stackName>-<service>.loadbalancer.server.port: "<port>"
networks:
  traefik-public:
    external: true
```

- Router/service name includes the stack name to avoid collisions when multiple stacks route the same service name.
- Uses the `web` entrypoint only (HTTP). TLS is terminated at the cloudflared edge in our deployment.
- **No side effects.** Pure function, trivially unit-testable. Add tests in `backend/traefik-labels.test.ts`.

#### Deploy integration

In `Stack.deploy()` (`backend/stack.ts` line 207):

1. Before invoking `docker compose up -d`, load `.dockge-stack.json` for this stack.
2. If `traefik.enabled === true`:
   - Resolve base domain: `config.traefik.baseDomainOverride ?? globalBaseDomain`. If empty, log a warning and skip.
   - Call `generateOverrideCompose(...)` and write to `<stackDir>/compose.override.yaml`.
3. If `traefik.enabled === false` (or was previously true but is now false):
   - Delete `<stackDir>/compose.override.yaml` if it exists.
4. Run the existing `docker compose up -d --remove-orphans` command. Compose picks up `compose.override.yaml` automatically (it's a default filename).

### Shared scaffolding

- **New module:** `backend/stack-metadata.ts` — file I/O for `.dockge-stack.json`.
- **New module:** `backend/traefik-labels.ts` — pure generator + unit tests.
- **New module:** `backend/webhook-log.ts` — ring buffer for delivery history.
- **New router:** `backend/routers/webhook-router.ts` — HMAC-gated POST endpoint.
- **Edit:** `backend/stack.ts` — new fields on class, extend `save()`, extend `deploy()`, extend `toJSON()`.
- **Edit:** `backend/agent-socket-handlers/docker-socket-handler.ts` — new events for secret regenerate, test, get-log.
- **Edit:** `backend/dockge-server.ts` — register new router.
- **Edit:** `frontend/src/pages/Compose.vue` — two new collapsible sections, new buttons, new state.
- **Edit:** `frontend/src/pages/Settings.vue` — new Base Domain field.

### Rebrand tasks (one commit, first)

- `package.json`: `"name": "lazydockge"`, update description and repository URL.
- `README.md`: replace header and top section. Keep attribution to louislam/Dockge upstream.
- UI header / title bar: replace "Dockge" with "lazydockge" wherever it appears in `frontend/src/layouts/` and `frontend/src/pages/`.
- Keep internal variable names, class names, and comments as "Dockge" — do NOT rename internals. This is a surface-level rebrand only.
- Docker image name in docker-compose examples: `lazydockge/lazydockge:latest` (note: we don't actually publish this image as part of v0.1; just update references).

---

## Non-goals (explicitly NOT in v0.1)

These are parked. Do not implement them. If you see a TODO that touches them, leave it as a TODO comment with `// v0.2` prefix.

1. ❌ **Dockge creating the GitHub webhook automatically via GitHub App / OAuth.** User adds the webhook manually in GitHub's UI by pasting the URL and secret.
2. ❌ **Private-repo authentication** (SSH deploy keys, PATs in URLs, GitHub App tokens). v0.1 supports **public repos only**. If user gives a private repo URL, clone will fail — return a clear error: "Private repos are not supported in v0.1. Use a public repo or wait for v0.2."
3. ❌ **Multiple Traefik routers per service.** One hostname per service.
4. ❌ **Middlewares** (basicauth, ratelimit, forwardauth, headers). None in v0.1. User can add them by hand in their compose.yaml — the override file only adds routing.
5. ❌ **HTTPS entrypoint / ACME / cert resolvers.** HTTP only. TLS is cloudflared's job.
6. ❌ **TCP/UDP/WebSocket Traefik routers.** HTTP only.
7. ❌ **Remote agents** (Dockge's multi-host feature). Preserved but not tested in v0.1.
8. ❌ **Webhook delivery history longer than 10 or persistent across restart.**
9. ❌ **Template marketplace / one-click installs.**
10. ❌ **GitOps reconciliation loop.** Dockge only redeploys when the webhook fires. No polling, no drift detection, no "desired state" reconciliation.
11. ❌ **Renaming anything internal.** Rebrand is surface-only (package name, UI strings, README). All TypeScript classes, variables, test names stay "Dockge" / "dockge". Minimizes merge conflicts when pulling upstream fixes.
12. ❌ **Dockge's existing tests — DO NOT delete or weaken them.** Add new tests; don't remove old ones.

---

## Acceptance criteria

All of these must pass before the PR is mergeable. Run them in order.

### Automated (you run these yourself)

1. `npm install` succeeds on a clean checkout.
2. `npm run build` succeeds. No TypeScript errors. No Vue compile errors.
3. `npm run lint` passes (ESLint — warnings OK, errors not).
4. New unit tests pass:
   - `backend/traefik-labels.test.ts` — at least 5 test cases covering: happy path, custom port, special characters in stack name, missing base domain, service-with-dash.
   - `backend/stack-metadata.test.ts` — round-trip save/load, default shape for missing file, secret generation is 64 hex chars.
   - `backend/webhook-log.test.ts` — ring buffer maxes at 10, FIFO order.
5. Existing Dockge tests still pass (`npm test` or equivalent — check `package.json` scripts).
6. HMAC validation test: signed request with correct secret → accepted. Same request with one byte flipped → rejected with 401.

### Manual (human verifies on the hosting-test VM)

These will be run by the human reviewer. Document the exact steps needed in a new file `TESTING.md` at the repo root:

7. Create a local stack (existing Dockge flow) — still works, UI unchanged.
8. Create a git-repo stack pointing at `https://github.com/TheophilusChinomona/hosting-test-whoami` (public), branch `main`. Dockge clones, compose loads in editor, deploy succeeds.
9. Webhook URL and secret are visible in the Source section. Pasted into GitHub's webhook settings + pushed a commit → Dockge redeploys within 5 seconds, delivery appears in the log panel.
10. Regenerate secret → old secret rejected (401), new secret accepted.
11. Toggle "Expose via Traefik" on the whoami stack, set subdomain `whoami`, service `whoami`, port `80`, save & deploy. `compose.override.yaml` exists on disk with the right labels. `curl -H "Host: whoami.<base-domain>" http://localhost` returns 200.
12. Toggle off and redeploy. `compose.override.yaml` is deleted. Stack still running but Traefik no longer routes it.
13. Private-repo URL gives a clear "not supported in v0.1" error (not a stacktrace).
14. Dockge restart: webhook log empty (in-memory), stacks still running (disk state).

---

## Development workflow

1. **Work in a git worktree**, one per logical chunk. Do not touch `main` directly.
2. Commit messages: imperative, scoped. Example: `feat(backend): add stack-metadata module for .dockge-stack.json`. Keep commits small enough to bisect.
3. First commit is the rebrand (package.json + README + UI strings). Push immediately. Second commit starts Feature A.
4. Push each logical chunk to its own branch: `rebrand`, `feature-a-git-stacks`, `feature-b-traefik-labels`, `tests`, `docs`. Open PRs against main as each is done.
5. **Do NOT merge to main yourself.** Open PRs; a human reviews.
6. If you hit a design decision not covered here, **STOP** and open a draft PR with a question in the description. Do not guess.
7. Match the existing code style. Read 3–5 existing files in each area (backend, frontend) before writing new code. TypeScript conventions, import order, error handling shape, log format — mirror what's there.
8. Security-critical code (HMAC, secret generation, webhook validation) must use `crypto.timingSafeEqual` for comparisons and `crypto.randomBytes` for secret generation. Do not roll your own.
9. If upstream Dockge's `main` moves during your work, **rebase**, don't merge. Keep history linear.

---

## Test environment

A test VM named `hosting-test` exists with Traefik + cloudflared + adnanh/webhook already deployed, wired to `*.theochinomona.tech` via a Cloudflare tunnel. The base domain for integration tests is whatever the human sets in the Base Domain global setting (likely `hosting-test-domain-you-set` — don't hardcode).

The human reviewer is responsible for:
- Deploying your branch into the VM
- Running the manual acceptance criteria
- Reviewing PRs

You (the agent team) are responsible for:
- Making the automated criteria pass before pushing any branch
- Making the code read like the rest of Dockge
- Flagging design-level questions instead of guessing

---

## Upstream attribution

This is a fork of [louislam/dockge](https://github.com/louislam/dockge). The README must credit louislam prominently. All original Dockge license terms carry through. We are adding features, not rewriting — don't relicense, don't remove copyright notices.
