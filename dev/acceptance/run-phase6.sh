#!/usr/bin/env bash
set -euo pipefail
arezo_repo=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
cd "$arezo_repo"
arezo_phase6_mode=${1:-family}
case "$arezo_phase6_mode" in family|workshop|workshop-live|workshop-reports) ;; *) printf 'Usage: %s [family|workshop|workshop-live|workshop-reports]\n' "$0" >&2; exit 2;; esac
if [[ "$arezo_phase6_mode" == workshop-reports ]]; then export AREZO_WORKSHOP_REPORT_ACCEPTANCE=true; fi
arezo_phase6_db="arezo_phase6_acceptance_${RANDOM}_${BASHPID}"
arezo_phase6_artifacts=$(mktemp -d /tmp/arezo-phase6-XXXXXX)
printf 'Isolated database: %s\nEvidence: %s\n' "$arezo_phase6_db" "$arezo_phase6_artifacts"
export DATABASE_URL="postgres://postgres:builder-isolated@127.0.0.1:15439/${arezo_phase6_db}?sslmode=disable"
export GOCACHE=/tmp/arezo-go-cache
# A newly created database in the existing dedicated acceptance container only.
docker exec arezo-builder-acceptance-db createdb -U postgres "$arezo_phase6_db"
go -C backend run ./cmd/migrate -demo
if [[ "$arezo_phase6_mode" == workshop ]]; then
 export AREZO_WORKSHOP_FIXTURE_FILE=$(mktemp /tmp/arezo-workshop-XXXXXX.json)
 AREZO_TEST_DATABASE_URL="$DATABASE_URL" go -C backend test -race -count=1 -run TestWorkshopEighteenThreeTeachers ./internal/weekly > "$arezo_phase6_artifacts/workshop-domain.log" 2>&1
elif [[ "$arezo_phase6_mode" == workshop-live || "$arezo_phase6_mode" == workshop-reports ]]; then
 export AREZO_WORKSHOP_BROWSER_FIXTURE_FILE=$(mktemp /tmp/arezo-workshop-live-XXXXXX.json)
 AREZO_ISOLATED_TESTS=true AREZO_TEST_DATABASE_URL="$DATABASE_URL" go -C backend test -race -count=1 -run '^TestWorkshopBrowserFixture$' ./internal/weekly > "$arezo_phase6_artifacts/workshop-live-fixture.log" 2>&1
else
 docker exec -i arezo-builder-acceptance-db psql -U postgres -d "$arezo_phase6_db" -v ON_ERROR_STOP=1 < dev/acceptance/phase6-seed.sql > "$arezo_phase6_artifacts/seed.log"
fi
go -C backend build -o "$arezo_phase6_artifacts/api" ./cmd/api
API_ORIGIN=http://127.0.0.1:18102 npm --prefix web run build > "$arezo_phase6_artifacts/build.log" 2>&1
export SESSION_TTL=8h SMS_MASTER_KEY=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA= SMS_ADMIN_USERNAME=manager SMS_LOCAL=true COOKIE_SECURE=false LISTEN_ADDR=127.0.0.1:18102
"$arezo_phase6_artifacts/api" > "$arezo_phase6_artifacts/api.log" 2>&1 &
arezo_phase6_api_pid=$!
cd web
API_ORIGIN=http://127.0.0.1:18102 node node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port 3127 > "$arezo_phase6_artifacts/web.log" 2>&1 &
arezo_phase6_web_pid=$!
trap 'kill "$arezo_phase6_api_pid" "$arezo_phase6_web_pid" 2>/dev/null || true' EXIT
for arezo_phase6_try in {1..40}; do
 kill -0 "$arezo_phase6_api_pid" "$arezo_phase6_web_pid"
 if curl -fsS http://127.0.0.1:3127/login/school >/dev/null 2>&1; then break; fi
 sleep 0.3
done
export AREZO_ISOLATED_TESTS=true AREZO_PHASE6_ACCEPTANCE=true AREZO_TEST_WEB_URL=http://127.0.0.1:3127 CHROME_BIN=/usr/bin/google-chrome
if [[ "$arezo_phase6_mode" == workshop ]]; then
 node --test --test-reporter=tap tests/workshop-attendance.test.mts > "$arezo_phase6_artifacts/browser.log" 2>&1
elif [[ "$arezo_phase6_mode" == workshop-live || "$arezo_phase6_mode" == workshop-reports ]]; then
 node --test --test-reporter=tap tests/workshop-attendance-live.test.mts > "$arezo_phase6_artifacts/browser.log" 2>&1
else
 node --test --test-reporter=tap tests/classroom.test.mts > "$arezo_phase6_artifacts/browser.log" 2>&1
fi
