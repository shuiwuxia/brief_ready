#!/usr/bin/env bash
# Starts a throw-away database and a fake AI, builds and starts the app, runs every browser journey, then cleans up.
# The fake AI means no API key is used and the run is repeatable. Needs Python 3 with:  pip install playwright && playwright install chromium
set -u
cd "$(dirname "$0")/.."
PORT=${E2E_PORT:-3111}
export BASE_URL="http://localhost:$PORT"
export AUTH_SECRET=e2e-test-secret-0123456789abcdef
mkdir -p e2e/out
pids=()
cleanup() { for p in "${pids[@]}"; do kill "$p" 2>/dev/null; done; pkill -f "next start -p $PORT" 2>/dev/null; true; }
trap cleanup EXIT
npx tsx scripts/dev-db.ts > e2e/out/db.log 2>&1 & pids+=($!)
npx tsx scripts/fake-llm.ts > e2e/out/llm.log 2>&1 & pids+=($!)
npm run build:extension > e2e/out/ext-build.log 2>&1 || { echo "extension build failed"; exit 1; }
[ -d .next ] || npx next build > e2e/out/build.log 2>&1 || { echo "app build failed"; exit 1; }
sleep 3
DATABASE_URL=postgres://postgres:postgres@127.0.0.1:5433/postgres LLM_PROVIDER=gemini LLM_API_KEY=fake LLM_MODEL=fake AUTH_SECRET=e2e-test-secret-0123456789abcdef \
  LLM_BASE_URL=http://127.0.0.1:5555/v1beta npx next start -p "$PORT" > e2e/out/app.log 2>&1 & pids+=($!)
for i in $(seq 1 30); do curl -sf -o /dev/null "$BASE_URL/api/health" && break; sleep 1; done
fail=0
for f in e2e/0*.py; do
  echo "=== $f"; if python3 "$f"; then echo "--- finished"; else echo "--- FAILED"; fail=1; fi
done
exit $fail
