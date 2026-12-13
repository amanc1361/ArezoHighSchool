#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "$0")/../.."
export CANDIDATES=${1:-30}
[[ "$CANDIDATES" =~ ^([2-9]|[1-4][0-9]|50)$ ]] || { echo 'Usage: run-phase8.sh [2..50]' >&2; exit 2; }
export EVIDENCE=$(mktemp -d /tmp/arezo-phase8-XXXXXX)
export RUN_ID="p8${BASHPID}x${RANDOM}"
source_db="arezo_${RUN_ID}"
copy_db="${source_db}_restore"
echo "$source_db -> $copy_db | $EVIDENCE"
dbtool() { docker exec -i arezo-builder-acceptance-db "$@"; }
query() { dbtool psql -X -v ON_ERROR_STOP=1 -At -U postgres -d "$1" -c "$2"; }
url() { printf 'postgres://postgres:builder-isolated@127.0.0.1:15439/%s?sslmode=disable' "$1"; }
export DATABASE_URL=$(url "$source_db")
export NEXT_TELEMETRY_DISABLED=1 GOCACHE=/tmp/arezo-go-cache SESSION_TTL=8h SESSION_CLEANUP_INTERVAL=1m SMS_MASTER_KEY=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA= SMS_ADMIN_USERNAME=manager SMS_LOCAL=true COOKIE_SECURE=false LISTEN_ADDR=127.0.0.1:18108 API_ORIGIN=http://127.0.0.1:18108
stop_process() {
 if [[ -n "$1" ]]; then kill "$1" 2>/dev/null || true; wait "$1" 2>/dev/null || true; fi
}
trap 'stop_process "${worker:-}"; stop_process "${api:-}"; stop_process "${site:-}"' EXIT
start_api() {
 "$EVIDENCE/api" >>"$EVIDENCE/api.log" 2>&1 & api=$!
 for i in {1..60}; do
  kill -0 "$api"
  if curl -s -o /dev/null "$API_ORIGIN/api/session"; then kill -0 "$api"; return; fi
  sleep .2
 done
 return 1
}
start_worker() {
 "$EVIDENCE/worker" >>"$EVIDENCE/worker.log" 2>&1 & worker=$!
 sleep 1.3
 kill -0 "$worker"
}
scenario() { node web/tests/phase8.mts "$1"; }
dbtool createdb -U postgres "$source_db"
go -C backend run ./cmd/migrate -demo
query "$source_db" "UPDATE sms_settings SET provider='local';
WITH added AS (INSERT INTO accounts(username,display_name,password_hash)
 SELECT '${RUN_ID}u'||n,'هنرجوی آزمایشی '||n,password_hash FROM accounts CROSS JOIN generate_series(1,$CANDIDATES) AS n WHERE username='sara' RETURNING id)
 INSERT INTO memberships(account_id,center,role) SELECT id,'school','student' FROM added;"
{
 uname -sm; nproc; grep -m1 'model name' /proc/cpuinfo; grep MemTotal /proc/meminfo
 go version; node --version; /usr/bin/google-chrome --version
 query "$source_db" 'SELECT version(); SHOW max_connections; SELECT max(version) FROM schema_versions;'
 git rev-parse HEAD; git status --short
} >"$EVIDENCE/environment.txt"
go -C backend build -o "$EVIDENCE/api" ./cmd/api
go -C backend build -o "$EVIDENCE/worker" ./cmd/worker
start_api
start_worker
stop_process "$worker"; worker=''
scenario load
assert_pending() {
 [[ $(query "$1" "SELECT count(*) FROM notification_events WHERE kind='exam.submitted' AND NOT expanded") == "$CANDIDATES" ]]
}
assert_pending "$source_db"
npm --prefix web run build >"$EVIDENCE/build.log" 2>&1
node web/node_modules/next/dist/bin/next start web --hostname 127.0.0.1 --port 3128 >"$EVIDENCE/site.log" 2>&1 & site=$!
for i in {1..50}; do
 kill -0 "$site"
 if curl -fsS http://127.0.0.1:3128/login/school >/dev/null 2>&1; then break; fi
 sleep .3
done
kill -0 "$site"
scenario before
stop_process "$api"; api=''
dbtool pg_dump -Fc -U postgres "$source_db" >"$EVIDENCE/backup.dump"
sha256sum "$EVIDENCE/backup.dump" >"$EVIDENCE/backup.sha256"
dbtool createdb -U postgres "$copy_db"
dbtool pg_restore --exit-on-error --single-transaction -U postgres -d "$copy_db" <"$EVIDENCE/backup.dump"
export DATABASE_URL=$(url "$copy_db")
assert_pending "$copy_db"
start_api
scenario verify
start_worker
for i in {1..90}; do
 kill -0 "$worker"
 delivered=$(query "$copy_db" "SELECT count(*)||':'||count(DISTINCT d.account_id) FROM notification_deliveries d JOIN notification_events e ON e.id=d.event_id JOIN exam_attempts a ON a.id=e.entity_id AND a.center=e.center AND a.account_id=d.account_id WHERE e.kind='exam.submitted' AND d.channel='inapp' AND d.state='available'")
 if [[ "$delivered" == "$CANDIDATES:$CANDIDATES" ]]; then break; fi
 sleep 1
done
[[ "$delivered" == "$CANDIDATES:$CANDIDATES" ]]
assert_pending "$source_db"
echo "Worker recovered $delivered deliveries:recipients" | tee "$EVIDENCE/worker-result.txt"
scenario after
echo "PASS $EVIDENCE"
