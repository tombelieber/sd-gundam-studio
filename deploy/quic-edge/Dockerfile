# Multi-stage release build for the optional HK QUIC WebTransport edge server.
# Exposes UDP 4433 (WebTransport HTTP/3 QDL1 datagrams) + TCP 4433 (SGF4 WS fallback).
FROM rust:1.86-slim-bookworm AS builder
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends pkg-config libssl-dev && rm -rf /var/lib/apt/lists/*
COPY Cargo.toml Cargo.lock ./
COPY crates ./crates
RUN cargo build --release -p dedicated-server

FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*
COPY --from=builder /app/target/release/dedicated-server /usr/local/bin/dedicated-server
ENV RUST_LOG=info
ENV BIND_ADDR=0.0.0.0:4433
EXPOSE 4433/udp 4433/tcp
ENTRYPOINT ["/usr/local/bin/dedicated-server"]
