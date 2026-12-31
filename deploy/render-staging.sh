#!/usr/bin/env bash
# Render staging only. Expose Next.js on Render's port and keep Nest private.
set -euo pipefail
export FRONTEND_URL="${RENDER_EXTERNAL_URL:?Missing Render public URL}"
export PUBLIC_WEB_URL="$FRONTEND_URL"
export DATABASE_URL="$(node -e '
  const url = new URL(process.env.DATABASE_URL);
  url.searchParams.set("sslmode", "require");
  url.searchParams.set("uselibpqcompat", "true");
  process.stdout.write(url.href);
')"
: "${DATABASE_URL:?Invalid database URL}"
npm run prisma:deploy -w @inviteflow/api

pids=()
cleanup() {
  if (( ${#pids[@]} )); then
    kill "${pids[@]}" 2>/dev/null || true
    wait || true
  fi
}
trap cleanup EXIT
trap 'exit 0' TERM INT

(cd apps/api && PORT=8001 API_LOOPBACK_ONLY=true exec node dist/main.js) &
pids+=("$!")
unset DATABASE_URL INVITATION_LINK_SECRET ACCOUNT_ACTION_SECRET
unset GMAIL_CLIENT_ID GMAIL_CLIENT_SECRET GMAIL_REFRESH_TOKEN GMAIL_SENDER GMAIL_TEST_RECIPIENTS
exec_web() {
  exec node node_modules/next/dist/bin/next start apps/web --hostname 0.0.0.0 --port "${PORT:-10000}"
}
exec_web &
pids+=("$!")
# Restart the whole service if either process stops.
wait -n
exit 1
