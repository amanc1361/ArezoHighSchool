#!/usr/bin/env bash
set -euo pipefail
arezo_register_repo=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
cd "$arezo_register_repo"
arezo_register_artifacts=$(mktemp -d /tmp/arezo-register-acceptance-XXXXXX)
arezo_register_container="arezo-register-acceptance-${BASHPID}"
arezo_register_api_pid=""
arezo_register_web_pid=""
arezo_register_created=false
cleanup() {
  if [[ -n "$arezo_register_web_pid" ]]; then kill "$arezo_register_web_pid" 2>/dev/null || true; fi
  if [[ -n "$arezo_register_api_pid" ]]; then kill "$arezo_register_api_pid" 2>/dev/null || true; fi
  if [[ "$arezo_register_created" == true ]]; then docker stop "$arezo_register_container" >/dev/null 2>&1 || true; fi
}
trap cleanup EXIT
printf 'Evidence: %s\n' "$arezo_register_artifacts"
# An occupied port fails closed; existing containers and databases are untouched.
docker run --rm --name "$arezo_register_container" -e POSTGRES_PASSWORD=register-isolated -p 127.0.0.1:15449:5432 --tmpfs /var/lib/postgresql/data -d postgres:16-alpine > "$arezo_register_artifacts/container-id"
arezo_register_created=true
for arezo_register_try in {1..60}; do
  if docker exec "$arezo_register_container" pg_isready -U postgres >/dev/null 2>&1; then break; fi
  sleep 0.2
done
docker exec "$arezo_register_container" createdb -U postgres arezo_register_acceptance
export DATABASE_URL='postgres://postgres:register-isolated@127.0.0.1:15449/arezo_register_acceptance?sslmode=disable'
export AREZO_TEST_DATABASE_URL="$DATABASE_URL" GOCACHE=/tmp/arezo-go-cache AREZO_ISOLATED_TESTS=true
go -C backend test -race -count=1 ./internal/classroom ./internal/attendance ./internal/httpapi > "$arezo_register_artifacts/domain.log" 2>&1
AREZO_REGISTER_FIXTURE_FILE=/tmp/arezo-register-fixture.json go -C backend test -count=1 -run '^TestClassRegisterBrowserFixture$' -v ./internal/weekly > "$arezo_register_artifacts/fixture.log" 2>&1
go -C backend build -o "$arezo_register_artifacts/api" ./cmd/api
API_ORIGIN=http://127.0.0.1:18119 npm --prefix web run build > "$arezo_register_artifacts/build.log" 2>&1
export SESSION_TTL=8h SMS_MASTER_KEY=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA= SMS_ADMIN_USERNAME=manager SMS_LOCAL=true COOKIE_SECURE=false LISTEN_ADDR=127.0.0.1:18119
"$arezo_register_artifacts/api" > "$arezo_register_artifacts/api.log" 2>&1 &
arezo_register_api_pid=$!
cd web
API_ORIGIN=http://127.0.0.1:18119 node node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port 3139 > "$arezo_register_artifacts/web.log" 2>&1 &
arezo_register_web_pid=$!
for arezo_register_try in {1..60}; do
  kill -0 "$arezo_register_api_pid" "$arezo_register_web_pid"
  if curl -fsS http://127.0.0.1:3139/login/school >/dev/null 2>&1; then break; fi
  sleep 0.3
done
export AREZO_TEST_WEB_URL=http://127.0.0.1:3139 CHROME_BIN="${CHROME_BIN:-/opt/google/chrome/chrome}"
node --test tests/class-register.test.mts tests/classroom.test.mts > "$arezo_register_artifacts/browser.log" 2>&1
cp /tmp/arezo-class-register/result.json "$arezo_register_artifacts/result.json"
printf 'Passed: isolated domain tests, production build and 36-learner browser acceptance.\nEvidence: %s\nScreenshots: /tmp/arezo-class-register\n' "$arezo_register_artifacts"
