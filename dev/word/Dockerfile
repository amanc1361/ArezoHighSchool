FROM golang:1.25-alpine AS build
WORKDIR /src
COPY backend/go.mod backend/go.sum ./
COPY backend/cmd/doc-converter ./cmd/doc-converter
RUN CGO_ENABLED=0 go build -o /converter ./cmd/doc-converter
FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends libreoffice-writer fonts-dejavu-core && rm -rf /var/lib/apt/lists/*
COPY --from=build /converter /usr/local/bin/arezo-doc-converter
ENV HOME=/tmp SAL_USE_VCLPLUGIN=svp
USER 65534:65534
ENTRYPOINT ["arezo-doc-converter"]
