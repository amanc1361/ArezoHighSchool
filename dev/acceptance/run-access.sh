#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "$0")/../.."
export EVIDENCE=$(mktemp -d /tmp/arezo-access-XXXXXX)
export ACCESS_DB="arezo_access_${BASHPID}_${RANDOM}"
export DATABASE_URL="postgres://postgres:builder-isolated@127.0.0.1:15439/$ACCESS_DB?sslmode=disable"
export NEXT_TELEMETRY_DISABLED=1 GOCACHE=/tmp/arezo-go-cache SESSION_TTL=8h SMS_MASTER_KEY=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA= SMS_ADMIN_USERNAME=manager SMS_LOCAL=true COOKIE_SECURE=false LISTEN_ADDR=127.0.0.1:18109 API_ORIGIN=http://127.0.0.1:18109
echo "$ACCESS_DB | $EVIDENCE"
docker exec arezo-builder-acceptance-db createdb -U postgres "$ACCESS_DB"
go -C backend run ./cmd/migrate -demo
docker exec -i arezo-builder-acceptance-db psql -X -v ON_ERROR_STOP=1 -U postgres -d "$ACCESS_DB" <<'SQL'
INSERT INTO education_years(center,id,title,starts_on,ends_on,unit_minutes) SELECT slug,'00000000-0000-4000-8000-000000000001','سال آزمایشی','2030-01-01','2030-12-31',45 FROM centers;
INSERT INTO roles(code,title,center) VALUES ('accessfinance','مالی آزمایشی','school');
INSERT INTO role_permissions VALUES ('accessfinance','finance.view');
INSERT INTO accounts(username,display_name,password_hash)
 SELECT name,name,password_hash FROM accounts CROSS JOIN unnest(ARRAY['accessparent','accessdeputy','accessfinance']) AS name WHERE username='sara';
INSERT INTO memberships(account_id,center,role)
 SELECT id,'school',CASE username WHEN 'accessparent' THEN 'guardian' WHEN 'accessdeputy' THEN 'deputy' ELSE 'accessfinance' END
 FROM accounts WHERE username IN ('accessparent','accessdeputy','accessfinance');
INSERT INTO guardian_links(center,guardian_id,student_id,kind,starts_on,ends_on,view_learning)
 SELECT 'school',a.id,b.id,'other',current_date-15,current_date-4,true FROM accounts a,accounts b WHERE a.username='roya' AND b.username='sara';
SQL
go -C backend build -o "$EVIDENCE/api" ./cmd/api
trap 'kill ${api:-} ${site:-} 2>/dev/null || true' EXIT
"$EVIDENCE/api" >"$EVIDENCE/api.log" 2>&1 & api=$!
for i in {1..50}; do
 kill -0 "$api"
 if curl -fsS "$API_ORIGIN/api/centers" >/dev/null 2>&1; then break; fi
 sleep .2
done
kill -0 "$api"
node web/tests/access.mts api
if [[ "${1:-}" == api ]]; then exit 0; fi
npm --prefix web run build >"$EVIDENCE/build.log" 2>&1
node web/node_modules/next/dist/bin/next start web --hostname 127.0.0.1 --port 3129 >"$EVIDENCE/web.log" 2>&1 & site=$!
for i in {1..50}; do
 kill -0 "$site"
 if curl -fsS http://127.0.0.1:3129/login/school >/dev/null 2>&1; then break; fi
 sleep .3
done
kill -0 "$site"
node web/tests/access.mts browser
