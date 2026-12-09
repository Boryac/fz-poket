# syntax=docker/dockerfile:1

# ---- web build ----
FROM node:24-alpine AS web
WORKDIR /app
COPY package.json package-lock.json ./
COPY web/package.json web/package.json
COPY caizong/package.json caizong/package.json
RUN npm ci --workspace web --ignore-scripts
COPY web/ web/
ARG VITE_TILE_URL=/tiles/{z}/{x}/{y}.png
ENV VITE_TILE_URL=$VITE_TILE_URL
RUN npm run build --workspace web

# ---- caizong build ----
FROM node:24-alpine AS caizong
WORKDIR /app
COPY package.json package-lock.json ./
COPY caizong/package.json caizong/package.json
COPY web/package.json web/package.json
RUN npm ci --workspace caizong --ignore-scripts
COPY caizong/ caizong/
RUN npm run build --workspace caizong

# ---- admin-web build ----
FROM node:24-alpine AS admin-web
WORKDIR /app
COPY package.json package-lock.json ./
COPY web/package.json web/package.json
COPY caizong/package.json caizong/package.json
COPY admin-web/package.json admin-web/package.json
RUN npm ci --workspace admin-web --ignore-scripts
COPY admin-web/ admin-web/
RUN npm run build --workspace admin-web

# ---- engine build ----
FROM rust:1.99-alpine AS engine
WORKDIR /app
COPY engine/ engine/
RUN cargo build --release -p fz-service -p fz-asset

# ---- engine runtime ----
FROM alpine:3.22 AS engine-runtime
RUN apk add --no-cache ca-certificates tzdata && adduser -D -u 10001 app
WORKDIR /srv
COPY --from=engine /app/target/release/fz-engine /srv/fz-engine
COPY --from=engine /app/target/release/fz-asset /srv/fz-asset
USER app
ENV FZ_ENGINE_ADDR=0.0.0.0:8090
EXPOSE 8090
HEALTHCHECK --interval=30s --timeout=3s --retries=3 CMD wget -qO- http://127.0.0.1:8090/healthz >/dev/null || exit 1
ENTRYPOINT ["/srv/fz-engine"]

# ---- edge build ----
FROM golang:1.27-alpine AS edge
WORKDIR /app
COPY edge/ edge/
RUN go mod download && CGO_ENABLED=0 go build -o /out/fzd ./cmd/fzd

# ---- admin-server build ----
FROM golang:1.27-alpine AS admin-server-build
WORKDIR /app
COPY admin-server/ admin-server/
RUN go mod download && CGO_ENABLED=0 go build -o /out/admin-server ./cmd/admin-server

# ---- admin-server runtime ----
FROM alpine:3.22 AS admin-runtime
RUN apk add --no-cache ca-certificates tzdata && adduser -D -u 10001 app
WORKDIR /srv
COPY --from=admin-server-build /out/admin-server /srv/admin-server
COPY --from=admin-web /app/admin-web/dist /srv/admin-web/dist
RUN mkdir -p /srv/data && chown -R app:app /srv
USER app
ENV ADMIN_ADDR=0.0.0.0:8095 \
    ADMIN_DB=/srv/data/admin.db \
    ADMIN_WEB=/srv/admin-web/dist
EXPOSE 8095
HEALTHCHECK --interval=30s --timeout=3s --retries=3 CMD wget -qO- http://127.0.0.1:8095/healthz >/dev/null || exit 1
ENTRYPOINT ["/srv/admin-server"]

# ---- edge runtime ----
FROM alpine:3.22 AS runtime
RUN apk add --no-cache ca-certificates tzdata && adduser -D -u 10001 app
WORKDIR /srv
COPY --from=edge /out/fzd /srv/fzd
COPY --from=web /app/web/dist /srv/web/dist
COPY --from=caizong /app/caizong/dist /srv/caizong/dist
COPY shared/ /srv/shared/
RUN mkdir -p /srv/data && chown -R app:app /srv
USER app
ENV FZ_ADDR=0.0.0.0:8080 \
    FZ_DB=/srv/data/fz.db \
    FZ_WEB=/srv/web/dist \
    FZ_ENGINE=http://engine:8090 \
    CZ_WEB=/srv/caizong/dist
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --retries=3 CMD wget -qO- http://127.0.0.1:8080/healthz >/dev/null || exit 1
ENTRYPOINT ["/srv/fzd"]
