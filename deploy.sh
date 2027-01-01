#!/usr/bin/env bash
# Run from your computer: ./deploy.sh [deploy|status|backup|logs|prepare]
set -Eeuo pipefail
umask 077
SERVER=${AREZO_SERVER:-root@87.107.152.19}
DOMAIN=${AREZO_DOMAIN:-arezoo-art-academy.ir}
BASE=/opt/arezo
ACTION=${1:-deploy}
SCRIPT_DIR=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
fail() { printf 'ERROR: %s\n' "$*" >&2; exit 1; }
log() { printf '\n[arezo] %s\n' "$*"; }
[[ $DOMAIN =~ ^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$ && $DOMAIN == *.* ]] || fail 'Invalid AREZO_DOMAIN'

if [[ $ACTION != __server ]]; then
  [[ $SERVER =~ ^[a-zA-Z0-9_.-]+@[a-zA-Z0-9.-]+$ ]] || fail 'Invalid AREZO_SERVER'
  case "$ACTION" in deploy|status|backup|logs|prepare) ;; *) fail 'Usage: ./deploy.sh [deploy|status|backup|logs|prepare]' ;; esac
  SSH=(ssh -o BatchMode=yes -o ConnectTimeout=15 -o ServerAliveInterval=30 -o ServerAliveCountMax=6 -o StrictHostKeyChecking=accept-new "$SERVER")
  REMOTE_SCRIPT="$BASE/deploy-upload-$$-$RANDOM.sh"
  # Install this script remotely without requiring Git credentials on the server.
  "${SSH[@]}" "install -d -m 700 '$BASE'; cat > '$REMOTE_SCRIPT'; chmod 700 '$REMOTE_SCRIPT'" < "$0"
  if [[ $ACTION == deploy ]]; then
    for command in tar git sha256sum; do command -v "$command" >/dev/null || fail "Missing $command"; done
    [[ -f $SCRIPT_DIR/backend/go.mod && -f $SCRIPT_DIR/web/package-lock.json ]] || fail 'Run the script from the source checkout'
    ARCHIVE=$(mktemp /tmp/arezo-release.XXXXXX.tar.gz)
    trap 'rm -f "$ARCHIVE"' EXIT
    # Deploy the current source, including uncommitted application changes; never .env or local data.
    tar -czf "$ARCHIVE" -C "$SCRIPT_DIR" \
      --exclude=node_modules --exclude=.next --exclude='*.tsbuildinfo' \
      --exclude='.env' --exclude='.env.*' --exclude='.git' --exclude='*.log' \
      --exclude='web/app/(portal)/workspace/\[center\]/loading.tsx' \
      backend web design contracts dev/word
    DIGEST=$(sha256sum "$ARCHIVE" | cut -d' ' -f1)
    RELEASE="$(date -u +%Y%m%dT%H%M%SZ)-$(git -C "$SCRIPT_DIR" rev-parse --short HEAD 2>/dev/null || echo nogit)-${DIGEST:0:10}"
    log "Uploading current source as $RELEASE"
    "${SSH[@]}" "cat > '$BASE/source-$RELEASE.tar.gz'" < "$ARCHIVE"
    "${SSH[@]}" "bash '$REMOTE_SCRIPT' __server deploy '$DOMAIN' '$RELEASE' '$DIGEST'; code=\$?; rm -f '$REMOTE_SCRIPT'; exit \$code"
  else
    "${SSH[@]}" "bash '$REMOTE_SCRIPT' __server '$ACTION' '$DOMAIN'; code=\$?; rm -f '$REMOTE_SCRIPT'; exit \$code"
  fi
  exit
fi

[[ $EUID == 0 ]] || fail 'Server actions require root'
ACTION=${2:?}
DOMAIN=${3:?}
RELEASE=${4:-}
install -d -m 700 "$BASE" "$BASE/shared" "$BASE/releases" "$BASE/backups"
case "$ACTION" in
  status|logs) ;;
  *)
    exec 9>"$BASE/deploy.lock"
    flock -n 9 || fail 'Another deployment or backup is running'
    if [[ $(readlink -f "${BASH_SOURCE[0]}") != "$BASE/deploy.sh" ]]; then
      cp -- "${BASH_SOURCE[0]}" "$BASE/deploy.sh"
    fi
    chmod 700 "$BASE/deploy.sh"
    ;;
esac
trap 'printf "\nDeployment stopped at line %s. Existing data and backups are preserved.\n" "$LINENO" >&2' ERR

prepare() {
  # shellcheck source=/dev/null
  . /etc/os-release
  [[ $ID == ubuntu || $ID == debian ]] || fail 'Automatic installation supports Ubuntu and Debian'
  if ! command -v curl >/dev/null || ! command -v openssl >/dev/null; then
    apt-get update
    DEBIAN_FRONTEND=noninteractive apt-get install -y ca-certificates curl openssl
  fi
  if ! command -v docker >/dev/null; then
    log 'Installing Docker from its official APT repository'
    install -m 0755 -d /etc/apt/keyrings
    curl -fsSL --retry 3 "https://download.docker.com/linux/$ID/gpg" -o /etc/apt/keyrings/docker.asc
    chmod a+r /etc/apt/keyrings/docker.asc
    printf 'deb [arch=%s signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/%s %s stable\n' \
      "$(dpkg --print-architecture)" "$ID" "${UBUNTU_CODENAME:-$VERSION_CODENAME}" > /etc/apt/sources.list.d/docker.list
    apt-get update
    DEBIAN_FRONTEND=noninteractive apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
  fi
  docker compose version >/dev/null || fail 'Docker Compose v2 is required'
  systemctl enable --now docker
}
compose() { docker compose --project-name arezo --env-file "$BASE/shared/.env" -f "$1/compose.production.yaml" "${@:2}"; }
backup() {
  local directory=$1 destination
  destination="$BASE/backups/$(date -u +%Y%m%dT%H%M%SZ)-$RANDOM"
  mkdir -m 700 "$destination"
  compose "$directory" exec -T db pg_dump -U arezo -d arezo -Fc > "$destination/database.dump.partial"
  [[ -s $destination/database.dump.partial ]] || fail 'Empty database backup'
  mv "$destination/database.dump.partial" "$destination/database.dump"
  cp "$BASE/shared/.env" "$destination/environment.env"
  cp "$directory/compose.production.yaml" "$directory/Caddyfile" "$destination/"
  readlink -f "$directory" > "$destination/release.txt"
  # Verify that PostgreSQL can read the dump catalogue.
  compose "$directory" exec -T db pg_restore --list < "$destination/database.dump" > "$destination/catalogue.txt"
  log "Backup saved: $destination (includes the SMS master key; keep it private)"
}

case "$ACTION" in
  prepare) prepare; exit ;;
  status) compose "$BASE/current" ps; curl -fsS --max-time 15 "https://$DOMAIN/api/centers"; exit ;;
  logs) compose "$BASE/current" logs --tail=100 api worker web caddy; exit ;;
  backup) backup "$BASE/current"; exit ;;
  deploy) ;;
  *) fail 'Unknown server action' ;;
esac
[[ $RELEASE =~ ^[a-zA-Z0-9-]+$ ]] || fail 'Invalid release'
[[ ${5:-} =~ ^[a-f0-9]{64}$ ]] || fail 'Missing archive checksum'
printf '%s  %s\n' "$5" "$BASE/source-$RELEASE.tar.gz" | sha256sum -c -
prepare
if [[ ! -e $BASE/current ]]; then
  if ss -H -ltn '( sport = :80 or sport = :443 or sport = :3130 )' | grep -q .; then
    fail 'Ports 80, 443 or 3130 are occupied; existing services were left intact'
  fi
fi
DIRECTORY="$BASE/releases/$RELEASE"
mkdir -m 700 "$DIRECTORY"
tar -xzf "$BASE/source-$RELEASE.tar.gz" -C "$DIRECTORY"
rm "$BASE/source-$RELEASE.tar.gz"
printf '%s\n' "$5" > "$DIRECTORY/source.sha256"
if [[ ! -f $BASE/shared/.env ]]; then
  log 'Generating persistent production secrets'
  {
    printf 'DB_PASSWORD=%s\n' "$(openssl rand -hex 32)"
    printf 'SMS_MASTER_KEY=%s\n' "$(openssl rand -base64 32)"
    printf 'SMS_ADMIN_USERNAME=manager\nSMS_LOCAL=false\nSESSION_TTL=8h\nSESSION_CLEANUP_INTERVAL=15m\n'
    printf 'VAPID_PUBLIC_KEY=\nVAPID_PRIVATE_KEY=\nVAPID_SUBJECT=mailto:admin@localhost\n'
  } > "$BASE/shared/.env"
fi
# next/image writes optimized images at runtime as the unprivileged node user.
install -d -m 755 -o 1000 -g 1000 "$BASE/shared/web-cache"
# Online class secret: generate once, keep in shared .env.
if ! grep -q '^LIVEKIT_API_SECRET=.' "$BASE/shared/.env" 2>/dev/null; then
  sed -i '/^LIVEKIT_API_SECRET=/d' "$BASE/shared/.env" 2>/dev/null || true
  printf 'LIVEKIT_API_SECRET=%s\n' "$(openssl rand -hex 32)" >> "$BASE/shared/.env"
fi
cat > "$DIRECTORY/compose.production.yaml" <<YAML
x-backend: &backend
  image: arezo-backend:$RELEASE
  build: ./backend
  restart: unless-stopped
  init: true
  logging: &logging
    driver: local
    options: {max-size: 10m, max-file: "3"}
  environment: &environment
    DATABASE_URL: postgres://arezo:\${DB_PASSWORD}@db/arezo?sslmode=disable
    SMS_MASTER_KEY: \${SMS_MASTER_KEY:?required}
    SMS_ADMIN_USERNAME: \${SMS_ADMIN_USERNAME:-manager}
    SMS_LOCAL: "false"
    VAPID_PUBLIC_KEY: \${VAPID_PUBLIC_KEY:-}
    VAPID_PRIVATE_KEY: \${VAPID_PRIVATE_KEY:-}
    VAPID_SUBJECT: \${VAPID_SUBJECT:-mailto:admin@localhost}
    BACKUP_DIR: /var/backups/arezo
    LIVEKIT_URL: wss://$DOMAIN/livekit
    LIVEKIT_API_KEY: \${LIVEKIT_API_KEY:-arezo}
    LIVEKIT_API_SECRET: \${LIVEKIT_API_SECRET:-}
    LIVEKIT_INTERNAL_URL: http://livekit:7880
    RECORDINGS_DIR: /recordings
services:
  db:
    image: postgres:16
    restart: unless-stopped
    logging: *logging
    environment:
      POSTGRES_DB: arezo
      POSTGRES_USER: arezo
      POSTGRES_PASSWORD: \${DB_PASSWORD:?required}
    volumes: [records:/var/lib/postgresql/data]
    healthcheck:
      test: [CMD-SHELL, pg_isready -h 127.0.0.1 -U arezo -d arezo]
      interval: 3s
      timeout: 3s
      retries: 30
  migrate:
    <<: *backend
    restart: "no"
    command: [arezo-migrate]
    depends_on:
      db: {condition: service_healthy}
  api:
    <<: *backend
    environment:
      <<: *environment
      LISTEN_ADDR: :8080
      COOKIE_SECURE: "true"
      SESSION_TTL: \${SESSION_TTL:-8h}
      WORD_CONVERTER_URL: http://doc-converter:8090/convert
    volumes: [backups:/var/backups/arezo, recordings:/recordings]
    networks: [default, word_conversion]
    depends_on:
      db: {condition: service_healthy}
  worker:
    <<: *backend
    command: [arezo-worker]
    environment:
      <<: *environment
      SESSION_CLEANUP_INTERVAL: \${SESSION_CLEANUP_INTERVAL:-15m}
    volumes: [backups:/var/backups/arezo]
    depends_on:
      db: {condition: service_healthy}
  doc-converter:
    image: arezo-word:$RELEASE
    build: {context: ., dockerfile: dev/word/Dockerfile}
    restart: unless-stopped
    logging: *logging
    read_only: true
    user: "65534:65534"
    cap_drop: [ALL]
    security_opt: ["no-new-privileges:true"]
    mem_limit: 512m
    cpus: 1
    pids_limit: 64
    tmpfs: ["/tmp:rw,noexec,nosuid,size=128m"]
    networks: [word_conversion]
  web:
    image: arezo-web:$RELEASE
    build: {context: ., dockerfile: web/Dockerfile}
    restart: unless-stopped
    init: true
    logging: *logging
    environment: {API_ORIGIN: "http://api:8080"}
    volumes: ["$BASE/shared/web-cache:/app/web/.next/cache"]
    ports: ["127.0.0.1:3130:3000"]
    depends_on: [api]
  redis:
    image: redis:7-alpine
    restart: unless-stopped
    logging: *logging
    mem_limit: 128m
    cpus: 0.25
  livekit:
    image: livekit/livekit-server:v1.14.1
    restart: unless-stopped
    logging: *logging
    depends_on: [redis]
    environment:
      # livekit-server v1.14.1 has no --port/--tcp-port/--udp-port-range/
      # --use-external-ip flags; passing them crash-loops the container
      # ("flag provided but not defined"). Use the documented config body.
      LIVEKIT_CONFIG: |
        port: 7880
        bind_addresses: ["0.0.0.0"]
        rtc:
          tcp_port: 7881
          port_range_start: 50000
          port_range_end: 50100
          use_external_ip: true
        redis:
          address: redis:6379
        keys:
          \${LIVEKIT_API_KEY:-arezo}: \${LIVEKIT_API_SECRET:?set LIVEKIT_API_SECRET in .env}
    ports: ["7881:7881", "50000-50100:50000-50100/udp"]
    mem_limit: 768m
    cpus: 1.0
  egress:
    image: livekit/egress:latest
    restart: unless-stopped
    logging: *logging
    environment:
      LIVEKIT_API_KEY: \${LIVEKIT_API_KEY:-arezo}
      LIVEKIT_API_SECRET: \${LIVEKIT_API_SECRET:?set LIVEKIT_API_SECRET in .env}
      EGRESS_CONFIG_BODY: |
        ws_url: ws://livekit:7880
        insecure: true
        local_directory: /recordings
        redis: {address: redis:6379}
        cpu_cost: {room_composite_cpu_cost: 1.0}
        logging: {level: info}
    volumes: [recordings:/recordings]
    depends_on: [redis, livekit]
    mem_limit: 1536m
    cpus: 1.2
    shm_size: 512m
  caddy:
    image: caddy:2-alpine
    restart: unless-stopped
    logging: *logging
    ports: ["80:80", "443:443", "443:443/udp"]
    volumes:
      - ./Caddyfile:/etc/caddy/Caddyfile:ro
      - caddy_data:/data
      - caddy_config:/config
    depends_on: [web]
volumes:
  records: {name: arezo_records}
  backups: {name: arezo_backups}
  recordings: {name: arezo_recordings}
  caddy_data: {name: arezo_caddy_data}
  caddy_config: {name: arezo_caddy_config}
networks:
  word_conversion: {internal: true}
YAML
cat > "$DIRECTORY/Caddyfile" <<CADDY
$DOMAIN, www.$DOMAIN {
    encode zstd gzip
    header {
        X-Content-Type-Options nosniff
        Referrer-Policy strict-origin-when-cross-origin
        -Server
    }
    # LiveKit signalling on the site domain itself: no live.$DOMAIN DNS,
    # certificate or CDN bypass needed (that subdomain returning 502
    # behind the CDN was the "Failed to fetch" class failure).
    handle_path /livekit/* {
        reverse_proxy livekit:7880
    }
    handle {
        reverse_proxy web:3000
    }
}
live.$DOMAIN {
    reverse_proxy livekit:7880
}
CADDY
compose "$DIRECTORY" config --quiet
log 'Building the candidate before changing running application containers'
# Sequential builds keep memory usage bounded on a 4 GB server.
compose "$DIRECTORY" build api
compose "$DIRECTORY" build web
compose "$DIRECTORY" build doc-converter
compose "$DIRECTORY" pull db caddy livekit egress redis
compose "$DIRECTORY" run --rm --no-deps caddy caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
compose "$DIRECTORY" up -d --wait db
backup "$DIRECTORY"
log 'Applying transactional, versioned database migrations'
compose "$DIRECTORY" run --rm --no-deps migrate

# Create a real administrator only on an empty installation. Never seed demo accounts.
ACCOUNT_COUNT=$(compose "$DIRECTORY" exec -T db psql -U arezo -d arezo -Atc 'SELECT count(*) FROM accounts')
if [[ $ACCOUNT_COUNT == 0 ]]; then
  if [[ ! -f $BASE/shared/admin-password ]]; then openssl rand -hex 18 > "$BASE/shared/admin-password"; fi
  {
    printf "\\set admin_password '%s'\n" "$(cat "$BASE/shared/admin-password")"
    cat <<'SQL'
BEGIN;
SELECT set_config('arezo.actor','production-bootstrap',true);
INSERT INTO accounts(username,display_name,password_hash)
VALUES ('manager','مدیر سامانه',crypt(:'admin_password',gen_salt('bf',12)));
INSERT INTO memberships(account_id,center,role)
SELECT a.id,c.slug,'admin' FROM accounts a CROSS JOIN centers c WHERE a.username='manager';
COMMIT;
SQL
  } | compose "$DIRECTORY" exec -T db psql -v ON_ERROR_STOP=1 -U arezo -d arezo
fi
log 'Starting production services'
compose "$DIRECTORY" up -d --no-build --no-deps api worker doc-converter web redis livekit egress
READY=false
for ((attempt=0; attempt<60; attempt++)); do
  if curl -fsS --max-time 5 http://127.0.0.1:3130/api/centers >/dev/null && \
     curl -fsS --max-time 5 http://127.0.0.1:3130/ >/dev/null && \
     curl -fsS --max-time 5 http://127.0.0.1:3130/arezo >/dev/null && \
     curl -fsS --max-time 5 http://127.0.0.1:3130/mahour >/dev/null; then READY=true; break; fi
  sleep 2
done
if [[ $READY != true ]]; then
  compose "$DIRECTORY" logs --tail=60 api web
  fail "Application health check failed. Candidate: $DIRECTORY; previous release and database backup retained."
fi
compose "$DIRECTORY" up -d --no-build --no-deps caddy
if [[ -L $BASE/current ]]; then ln -sfn "$(readlink -f "$BASE/current")" "$BASE/previous"; fi
ln -sfn "$DIRECTORY" "$BASE/current"
printf '%s\n' "$DOMAIN" > "$BASE/shared/domain"

# Daily backups use the active release and the same deployment lock. Old backups are retained.
cat > /etc/systemd/system/arezo-backup.service <<UNIT
[Unit]
Description=Arezo PostgreSQL and deployment secrets backup
Requires=docker.service
After=docker.service
[Service]
Type=oneshot
ExecStart=/bin/bash $BASE/deploy.sh __server backup $DOMAIN
UNIT
cat > /etc/systemd/system/arezo-backup.timer <<'UNIT'
[Unit]
Description=Daily Arezo database backup
[Timer]
OnCalendar=*-*-* 03:15:00
RandomizedDelaySec=15m
Persistent=true
[Install]
WantedBy=timers.target
UNIT
systemctl daemon-reload
systemctl enable --now arezo-backup.timer
log 'Waiting for public HTTPS (DNS must point to this server and ports 80/443 must be reachable)'
TLS_READY=false
for ((attempt=0; attempt<36; attempt++)); do
  if curl -fsS --max-time 8 "https://$DOMAIN/api/centers" >/dev/null && \
     curl -fsS --max-time 8 "https://www.$DOMAIN/api/centers" >/dev/null; then TLS_READY=true; break; fi
  sleep 3
done
compose "$DIRECTORY" ps
[[ $TLS_READY == true ]] || fail "Application is running; HTTPS is pending. Check DNS and run ./deploy.sh logs. Retry ./deploy.sh status after DNS propagation."
log "Deployment verified: https://$DOMAIN — release $RELEASE"
log "Admin username: manager. Initial password is stored privately at $BASE/shared/admin-password on the server."
log 'Database backups are local to this server; copy them to separate storage for disaster recovery.'
