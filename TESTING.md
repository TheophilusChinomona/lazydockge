# TESTING.md — lazydockge v0.1 Manual Acceptance Criteria

Prerequisites: Deploy the `feature-a-git-stacks` branch (or merged result) on the `hosting-test` VM with Traefik + cloudflared running.

---

## Automated Criteria (already verified)

1. ✅ `npm install` succeeds on a clean checkout.
2. ✅ `npm run build` succeeds (no TypeScript or Vue compile errors).
3. ✅ `npm run lint` passes — 0 errors, 76 warnings (all pre-existing upstream).
4. ✅ Unit tests pass:
   - `backend/traefik-labels.test.ts` — 7 test cases
   - `backend/stack-metadata.test.ts` — 6 test cases
   - `backend/webhook-log.test.ts` — 6 test cases
   - `backend/hmac-validation.test.ts` — 7 test cases
5. ✅ Existing Dockge tests still pass (no tests were removed or weakened).
6. ✅ HMAC validation: signed request with correct secret → accepted. One byte flipped → rejected with 401.

---

## Manual Criteria (run on hosting-test VM)

### Criterion 7 — Local stack still works

1. Open the lazydockge UI in a browser.
2. Click "Compose" to create a new stack.
3. Set the stack name to `test-local`.
4. Keep "Source" set to **Local**.
5. Enter a simple compose YAML:
   ```yaml
   services:
     whoami:
       image: traefik/whoami
       restart: unless-stopped
   ```
6. Click "Deploy".
7. **Expected:** Stack deploys successfully, container is running, UI shows status as active.

### Criterion 8 — Git-repo stack clones and deploys

1. Click "Compose" to create a new stack.
2. Set the stack name to `test-git`.
3. Set "Source" to **Git repository**.
4. Enter Repository URL: `https://github.com/TheophilusChinomona/hosting-test-whoami`
5. Set Branch: `main`
6. Click "Deploy".
7. **Expected:** Stack clones the repo, the compose YAML loads in the editor (read-only view), stack deploys successfully, whoami container is running.

### Criterion 9 — Webhook URL + secret visible, webhook triggers redeploy

1. Navigate to the `test-git` stack (view mode, not editing).
2. **Expected:** The Source section shows:
   - Webhook URL: `https://<host>/webhook/git/test-git` with a copy button
   - Webhook Secret: masked with eye/copy buttons
3. Copy the Webhook URL and Webhook Secret.
4. Go to the GitHub repo → Settings → Webhooks → Add webhook.
5. Paste the URL and secret. Set content type to `application/json`. Save.
6. Push a commit to the `main` branch of the test repo.
7. **Expected:** Within 5 seconds, the lazydockge UI shows a new entry in "Recent deliveries" with ✓ Valid and ✓ Deployed. The stack redeploys.

### Criterion 10 — Regenerate secret rejects old secret

1. On the `test-git` stack, click "Regenerate secret".
2. **Expected:** A new secret is displayed. The old secret in GitHub will now fail (401) on the next push.
3. Verify by pushing another commit — the delivery log shows ✗ Valid.
4. Update the webhook in GitHub with the new secret.
5. Push again — delivery log shows ✓ Valid ✓ Deployed.

### Criterion 11 — Traefik mapping generates override file

1. Open the `test-git` stack in edit mode.
2. Enable "Expose via Traefik".
3. Set Subdomain: `whoami`
4. Set Service: `whoami` (from the dropdown)
5. Set Port: `80`
6. Click "Deploy".
7. **Expected:**
   - File `stacks/test-git/compose.override.yaml` exists on disk with correct Traefik labels.
   - Run: `cat stacks/test-git/compose.override.yaml` — verify labels include `Host(\`whoami.<base-domain>\`)`.
   - Run: `curl -H "Host: whoami.<base-domain>" http://localhost` — returns 200 with whoami output.

### Criterion 12 — Toggle off Traefik removes override

1. Edit the `test-git` stack.
2. Uncheck "Expose via Traefik".
3. Click "Deploy".
4. **Expected:** `compose.override.yaml` is deleted. Stack is still running but Traefik no longer routes to it.

### Criterion 13 — Private repo gives clear error

1. Create a new stack with Source set to Git.
2. Enter a private repo URL (e.g., `https://github.com/<private-owner>/<private-repo>.git`).
3. Click "Deploy".
4. **Expected:** A clear toast error: "Private repos are not supported in v0.1. Use a public repo or wait for v0.2." — NOT a raw git clone stacktrace.

### Criterion 14 — Restart clears webhook log, stacks still running

1. Stop the lazydockge process (`Ctrl+C` or `docker compose down`).
2. Restart lazydockge.
3. Open the `test-git` stack.
4. **Expected:**
   - "Recent deliveries" panel is empty (in-memory, lost on restart).
   - The whoami container is still running (state derived from disk, not database).
   - The Source section still shows git config (webhook URL, secret) — read from `.dockge-stack.json`.

---

## Notes for reviewer

- The global "Base domain" setting is found under Settings → General. Set it to your base domain (e.g., `hosting-test-domain.com`) before testing Criterion 11.
- The webhook endpoint is unauthenticated (no JWT required) — GitHub cannot send cookies. HMAC signature is the auth.
- The webhook log shows at most 10 records per stack, newest first. It is cleared on stack delete and on Dockge restart.
- `.dockge-stack.json` is added to `.gitignore` inside cloned repos so the metadata file doesn't get committed upstream.
