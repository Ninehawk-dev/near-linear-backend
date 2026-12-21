#!/usr/bin/env bash
# Runs ON the server, as root, over SSM (see .github/workflows/server-config.yml).
# ACTION=inspect prints the nginx config and the names of the backend .env keys (never values).
# ACTION=apply   upserts settings into the backend .env and restarts the backend.
set -euo pipefail
ENV_FILE=/opt/near-linear/backend/shared/.env

names() { grep -E '^[A-Z0-9_]+=' "$ENV_FILE" | cut -d= -f1 | sort | tr '\n' ' '; echo; }

if [ "$ACTION" = inspect ]; then
  echo "== backend .env keys =="; names
  echo "== nginx -T (effective config) =="; nginx -T 2>/dev/null | sed -e 's/\(ssl_certificate_key\).*/\1 [hidden];/'
  echo "== disk =="; df -h /opt/near-linear | tail -1
  echo "== uploads dir =="; ls -ld /opt/near-linear/backend/shared/uploads 2>&1 || true
  exit 0
fi

# ---- apply
upsert() { # KEY VALUE
  local key="$1" value="$2" tmp
  tmp=$(mktemp)
  grep -v "^${key}=" "$ENV_FILE" > "$tmp" || true
  printf '%s=%s\n' "$key" "$value" >> "$tmp"
  cat "$tmp" > "$ENV_FILE"; rm -f "$tmp"
}

# Fixed settings: uploads live in the shared folder (not in a release, which a deploy replaces).
install -d -o nearlinear -g nearlinear -m 750 /opt/near-linear/backend/shared/uploads
upsert UPLOADS_DIR /opt/near-linear/backend/shared/uploads
grep -q '^UPLOADS_MAX_FILE_MB=' "$ENV_FILE" || upsert UPLOADS_MAX_FILE_MB 50
# Generated here, once, and never shown anywhere: it encrypts project secrets at rest.
grep -q '^SECRETS_ENCRYPTION_KEY=' "$ENV_FILE" || upsert SECRETS_ENCRYPTION_KEY "$(head -c 48 /dev/urandom | base64 | tr -d '\n=+/' | head -c 48)"

# nginx: uploads can be larger than the 10 MB default, and are streamed straight to the backend.
# Idempotent (marker comment), validated with `nginx -t` before reload, and restored if invalid.
SNIPPET=/etc/nginx/snippets/near-linear-proxy.conf
if ! grep -q 'near-linear:uploads' "$SNIPPET"; then
  cp "$SNIPPET" "$SNIPPET.bak"
  python3 - "$SNIPPET" <<'PY'
import sys
path = sys.argv[1]
text = open(path).read()
block = """# near-linear:uploads
location ~ ^/api/projects/[^/]+/files(/|$) {
    client_max_body_size 60m;
    rewrite ^/api/projects/(.*)$ /projects/$1 break;
    proxy_pass http://127.0.0.1:4000;
    proxy_request_buffering off;
    proxy_read_timeout 600s;
    proxy_send_timeout 600s;
}
location ^~ /api/uploads {
    client_max_body_size 60m;
    rewrite ^/api/uploads(.*)$ /uploads$1 break;
    proxy_pass http://127.0.0.1:4000;
    proxy_request_buffering off;
    proxy_read_timeout 600s;
    proxy_send_timeout 600s;
}
"""
marker = "location / {"
i = text.rindex(marker)
open(path, "w").write(text[:i] + block + text[i:])
PY
  if nginx -t 2>/dev/null; then systemctl reload nginx; echo "nginx: upload routes added"; else cp "$SNIPPET.bak" "$SNIPPET"; nginx -t; echo "nginx config invalid; restored" >&2; exit 1; fi
fi

# Settings from repository secrets, staged in S3 by the workflow.
STAGED=$(mktemp)
aws s3 cp "s3://${BUCKET}/config/${RUN_ID}.env" "$STAGED" --only-show-errors
while IFS= read -r line; do
  [ -z "$line" ] && continue
  key="${line%%=*}"; value="${line#*=}"
  case "$key" in SMTP_*|FIREBASE_*|AI_GATEWAY_*|GITHUB_*|MSTEAMS_*) upsert "$key" "$value"; echo "set $key";; *) echo "ignored $key";; esac
done < "$STAGED"
rm -f "$STAGED"
chown nearlinear:nearlinear "$ENV_FILE"; chmod 600 "$ENV_FILE"

systemctl restart near-linear-backend
for i in $(seq 1 30); do
  curl -fsS http://127.0.0.1:4000/health >/dev/null && { echo "backend healthy"; exit 0; }
  sleep 2
done
echo "backend did not become healthy" >&2; journalctl -u near-linear-backend -n 30 --no-pager >&2; exit 1
