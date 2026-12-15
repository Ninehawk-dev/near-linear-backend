# Deployment (Ninehawk AWS)

One EC2 instance runs both apps. GitHub Actions on the **Ninehawk-dev** forks builds and deploys.

| | |
|---|---|
| Repos | `Ninehawk-dev/near-linear-backend`, `Ninehawk-dev/near-linear-frontend` |
| AWS | Ninehawk account, region `ap-south-1`, instance `near-linear` (t3.micro, Ubuntu 24.04) |
| Public address | Elastic IP `13.235.230.6` |
| Database | MongoDB Atlas, cluster `cluster0.vydrie0`, db `near_linear` (EIP must be in Atlas Network Access) |

## Branch flow and CI/CD

```
YatharthKaushal/<repo> (main)
        │  git pull (manual, into the Ninehawk clone)
        ▼
Ninehawk-dev/<repo>  main ──── PR ────►  deployment ──► AWS
   (mirror, never deploys)               (the ONLY deploying branch)
```

Everything reaches the server through `deployment` - there is no other path, so what is live is always exactly what is on `deployment`. A direct commit to `main` deploys nothing (it just makes `main` ahead of `deployment` until the next PR). Commits made directly on `deployment` are fine too and deploy immediately.

Workflow `.github/workflows/deploy.yml` in each repo:

| Event | What happens |
|---|---|
| push (direct commit or merged PR) to `deployment` **only** | install → typecheck → build → package → upload to S3 → deploy on EC2 via SSM → health check (auto rollback on failure) |
| pull request targeting `deployment` | install → typecheck → build only. **Never deploys**, no AWS access |
| manual (`Run workflow`) | same as a push, on the branch you pick. Only `deployment` can assume the AWS role, so run it there |

Deploys of one app are serialized, so back-to-back pushes to `deployment` queue rather than collide.

There are no GitHub secrets. Actions authenticates to AWS with OIDC (role `nl-github-deploy`), which is only trusted for the `deployment` branch of these two repos. The role ARN and bucket name in the workflow are not secrets.

### Server layout

```
/opt/near-linear/bin/deploy.sh                 # run by SSM: fetch from S3, switch symlink, restart, health check, roll back
/opt/near-linear/backend/{releases,shared,current}   # shared/.env = runtime config + secrets (server only)
/opt/near-linear/frontend/{releases,current}
systemd: near-linear-backend (:4000), near-linear-frontend (:3000, Next standalone)
nginx :80   → /auth /admin /api/sync /api/invites → backend, everything else → frontend
nginx :8080 → backend only (direct API clients: /api/mcp, /api/integrations, /health)
```

Admin: `ssh -i ~/.ssh/near-linear-admin.pem ubuntu@13.235.230.6` (only from the IP in security group `nl-admin`).
Logs: `sudo journalctl -u near-linear-backend -f` (or `-frontend`). The last 3 releases are kept for manual rollback.

---

## TEMPORARY: plain HTTP on the bare Elastic IP (current mode)

**Why:** CloudFront needs account verification from AWS Support, and a real domain and certificate are waiting on the client. This mode lets the app be used and tested now at `http://13.235.230.6`.

**It is not for real users or real data.** Everything, including passwords and session cookies, crosses the network unencrypted. Use it for functional testing with throwaway accounts only.

### What is configured for it

| Where | Setting | Why |
|---|---|---|
| Server `backend/shared/.env` | `APP_ORIGIN=http://13.235.230.6`, `COOKIE_DOMAIN=13.235.230.6` | CORS origin and invite links |
| Server `.env` | `COOKIE_SECURE=false` | Browsers refuse to store a `Secure` cookie received over http, so login would silently fail. Unset, the flag is on in production (`src/config/env.ts`, `src/modules/auth/cookies.ts`) |
| Server `.env` | `TRUST_PROXY=1` | One proxy hop (nginx). Use `2` when CloudFront is in front again, otherwise `X-Forwarded-For` can be spoofed |
| Frontend `src/lib/polyfills.ts` | `crypto.randomUUID` fallback | The browser only provides it on https/localhost. Create issue, comments and project updates call it directly. It is a no-op on https, so it stays permanently |
| AWS security group `nl-http-temp` | TCP 80 and 8080 from **one IP only** (the tester's `/32`) | Plain HTTP must not be open to the world. Ports 80/8080 were otherwise reachable only from CloudFront |

### Known limits

- No encryption, no HSTS. Anyone on the path can read traffic.
- Only IPs listed in `nl-http-temp` can reach the site. To let someone else in:
  ```bash
  aws ec2 authorize-security-group-ingress --region ap-south-1 --group-id <nl-http-temp id> \
    --ip-permissions 'IpProtocol=tcp,FromPort=80,ToPort=80,IpRanges=[{CidrIp=<their-ip>/32,Description=who}]'
  ```
  (repeat for port 8080 if they need the direct API). Dynamic home IPs change, so expect to re-add.
- MCP/webhook integrations that require HTTPS callbacks will not work in this mode.
- Browser features limited to secure contexts (clipboard API, service workers, etc.) are unavailable. None are used today.

### Switching to HTTPS (when CloudFront or a domain is ready)

Either path ends the same way: the app is served over https on one hostname, then:

1. **CloudFront (no domain):** create two distributions whose origin is the instance's public DNS. The frontend one uses port 80 and caches `/_next/static/*`. The backend one uses port 8080. Both use `CachingDisabled` + `AllViewerExceptHostHeader` and a 60 s origin read timeout (SSE heartbeat is 25 s). The https URL is `https://<id>.cloudfront.net`.
   **Domain:** put the domain (or CloudFront with an alias + ACM cert in `us-east-1`) in front the same way.
2. Edit the server `.env` (`sudo nano /opt/near-linear/backend/shared/.env`):
   ```
   APP_ORIGIN=https://<frontend hostname>
   COOKIE_DOMAIN=<frontend hostname>
   TRUST_PROXY=2          # CloudFront + nginx
   # delete the COOKIE_SECURE line (defaults to on in production)
   ```
   then `sudo systemctl restart near-linear-backend`.
3. Delete the temporary exposure: remove `nl-http-temp` from the instance, then delete the group. The instance should again be reachable on 80/8080 only through CloudFront's prefix list (`nl-cf-80`, `nl-cf-8080`).
4. Clear cookies in your browser (the old http session cookie does not apply to the new origin).

---

## First-time data: bootstrap an empty workspace

A fresh database has no workspace, and `POST /auth/signup` returns 500 ("Expected at least one workspace to exist") until one does. Either `npm run seed` (80-row demo dataset) or the no-demo-data script below fixes that. It is idempotent: existing slug/email/team are reused or skipped, and an existing user's password is never reset.

```bash
# on the server, as root; creds are passed at run time and never committed
cd /opt/near-linear/backend/current
sudo -u nearlinear env $(grep -v '^#' /opt/near-linear/backend/shared/.env | xargs) \
  BOOTSTRAP_WORKSPACE_NAME='NineHawk' \
  BOOTSTRAP_TEAM_NAME='Dev Team' \
  BOOTSTRAP_USERS='[{"email":"admin@example.com","password":"<pw>","role":"admin"},{"email":"dev@example.com","password":"<pw>","role":"member"}]' \
  node dist/seed/bootstrapWorkspace.js
```

Roles are `admin`, `member` (create/update issues, comment), `guest` (comment only). After bootstrap, anyone who signs up joins this workspace as `member`. Passwords set this way skip the 8-character check that signup enforces, so use real ones for anything beyond testing.

---

## Operations cheat sheet

| Task | How |
|---|---|
| Deploy | push/merge to `deployment` on Ninehawk-dev |
| Re-run a deploy | Actions tab → the run → *Re-run*, or `gh workflow run deploy.yml -R Ninehawk-dev/<repo> --ref deployment` |
| Roll back | `sudo ln -sfn /opt/near-linear/<app>/releases/<older-sha> /opt/near-linear/<app>/current && sudo systemctl restart near-linear-<app>` |
| Change runtime config/secrets | edit `/opt/near-linear/backend/shared/.env`, restart the backend. CI never touches it |
| Rotate Atlas password | update `MONGODB_URI` in that `.env`, restart the backend |
| Cost | about $14/mo: t3.micro, public IPv4, 20 GB gp3. CloudFront/S3/SSM are about $0 at this scale |

## MCP service credential

For legacy clients the optional Ninehawk backend Actions secret `MCP_LEGACY_SERVICE_SHA256` holds the lowercase SHA-256 hex digest of the original 48-character alphanumeric key. Either service credential grants all MCP permissions across every workspace. Delete that secret and redeploy to disable legacy access independently. Never assign this setting to a user key.

On the single EC2 deployment, the backend workflow runs `scripts/provision-mcp.py` as root over SSM. It creates a random global credential once in `/root/.ninehawk/mcp-service` (0600), stores only its SHA-256 verifier in the shared backend environment and removes the legacy MCP variables. Redeployments reuse the same credential. Keep the file private. Never print it in Actions, SSM logs, agent prompts or browser settings.

To rotate, move the private file to a root-only backup on the host and redeploy the backend. After verifying the new credential privately, retire the backup. To disable global access remove the verifier, restart the backend and disable the provisioning step before the next deployment. The dedicated service identity is `ninehawk:mcp-service`. It can use every MCP action across workspaces and must select a workspace if multiple exist. Personal keys always use their owner's live permissions.
