FROM golang:1.25-alpine@sha256:1ae0735f00daffa3aaf1363a5184c0d2dc55c78e3db4ec70241cdac97bf84b59 AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 go build -o /bin/arezo-api ./cmd/api && CGO_ENABLED=0 go build -o /bin/arezo-migrate ./cmd/migrate && CGO_ENABLED=0 go build -o /bin/arezo-worker ./cmd/worker && CGO_ENABLED=0 go build -o /bin/arezo-backup ./cmd/backup
FROM alpine:3.22@sha256:49340b346798875b5592e5d420241f2f9cfba5f47e62ebb1446a1b34734e898f
RUN apk add --no-cache postgresql16-client tzdata su-exec && adduser -D arezo && mkdir -p /var/backups/arezo && chown arezo:arezo /var/backups/arezo \
 && ln -sf /usr/libexec/postgresql16/pg_dump /usr/local/bin/pg_dump \
 && ln -sf /usr/libexec/postgresql16/pg_restore /usr/local/bin/pg_restore \
 && pg_dump --version && pg_restore --version
COPY --from=build /bin/arezo-* /usr/local/bin/
COPY --chmod=755 docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN chmod 755 /usr/local/bin/docker-entrypoint.sh
ENTRYPOINT ["/bin/sh", "/usr/local/bin/docker-entrypoint.sh"]
CMD ["arezo-api"]
