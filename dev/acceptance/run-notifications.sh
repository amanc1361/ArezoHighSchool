#!/usr/bin/env bash
set -euo pipefail
arezo_repo=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
cd "$arezo_repo"
arezo_notice_db="arezo_phase6_notifications_${RANDOM}_${BASHPID}"
arezo_notice_artifacts=$(mktemp -d /tmp/arezo-notifications-XXXXXX)
printf 'Isolated database: %s\nEvidence: %s\n' "$arezo_notice_db" "$arezo_notice_artifacts"
export DATABASE_URL="postgres://postgres:builder-isolated@127.0.0.1:15439/${arezo_notice_db}?sslmode=disable" GOCACHE=/tmp/arezo-go-cache
export AREZO_TEST_DATABASE_URL="$DATABASE_URL" AREZO_ISOLATED_TESTS=true AREZO_NOTIFICATION_ACCEPTANCE=true AREZO_TUITION_ACCEPTANCE=true AREZO_WORKSHOP_REPORT_ACCEPTANCE=true
export AREZO_WORKSHOP_BROWSER_FIXTURE_FILE=$(mktemp /tmp/arezo-notification-fixture-XXXXXX.json)
docker exec arezo-builder-acceptance-db createdb -U postgres "$arezo_notice_db"
go -C backend run ./cmd/migrate -demo
go -C backend test -race -count=1 -run '^TestSharedNotificationLine$' ./internal/mobile > "$arezo_notice_artifacts/shared-line.log" 2>&1
go -C backend test -race -count=1 ./internal/notifications > "$arezo_notice_artifacts/notifications-race.log" 2>&1
go -C backend test -race -count=1 -run '^TestWorkshopBrowserFixture$' ./internal/weekly > "$arezo_notice_artifacts/fixture.log" 2>&1
docker exec arezo-builder-acceptance-db psql -U postgres -d "$arezo_notice_db" -v ON_ERROR_STOP=1 -c "UPDATE sms_settings SET provider='local'" > "$arezo_notice_artifacts/local-provider.log"
go -C backend build -o "$arezo_notice_artifacts/api" ./cmd/api
go -C backend build -o "$arezo_notice_artifacts/worker" ./cmd/worker
API_ORIGIN=http://127.0.0.1:18102 npm --prefix web run build > "$arezo_notice_artifacts/build.log" 2>&1
export SESSION_TTL=8h SESSION_CLEANUP_INTERVAL=1m SMS_MASTER_KEY=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA= SMS_ADMIN_USERNAME=manager SMS_LOCAL=true COOKIE_SECURE=false LISTEN_ADDR=127.0.0.1:18102
arezo_notice_api_pid='';arezo_notice_worker_pid='';arezo_notice_web_pid=''
trap 'kill ${arezo_notice_api_pid:-} ${arezo_notice_worker_pid:-} ${arezo_notice_web_pid:-} 2>/dev/null || true' EXIT
"$arezo_notice_artifacts/api" > "$arezo_notice_artifacts/api.log" 2>&1 & arezo_notice_api_pid=$!
"$arezo_notice_artifacts/worker" > "$arezo_notice_artifacts/worker.log" 2>&1 & arezo_notice_worker_pid=$!
cd web
API_ORIGIN=http://127.0.0.1:18102 node node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port 3127 > "$arezo_notice_artifacts/web.log" 2>&1 & arezo_notice_web_pid=$!
for arezo_notice_try in {1..50}; do
 kill -0 "$arezo_notice_api_pid" "$arezo_notice_worker_pid" "$arezo_notice_web_pid"
 if curl -fsS http://127.0.0.1:3127/login/school >/dev/null 2>&1; then break; fi
 sleep .3
done
export AREZO_TEST_WEB_URL=http://127.0.0.1:3127 CHROME_BIN=/usr/bin/google-chrome
node --test --test-reporter=tap tests/tasks.test.mts > "$arezo_notice_artifacts/tasks.log" 2>&1
node --test --test-reporter=tap tests/notifications.test.mts > "$arezo_notice_artifacts/browser.log" 2>&1
node --test --test-reporter=tap tests/tuition.test.mts > "$arezo_notice_artifacts/tuition.log" 2>&1
printf 'PASS: notification center acceptance\n'
