# Builds the AppImage on the oldest supported system (Ubuntu 22.04, glibc 2.35),
# so the libraries it carries run on Ubuntu 22.04+, Debian 12+ and Linux Mint 21+.
# Built on a newer system they would need its newer glibc.
FROM ubuntu:22.04
ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update && apt-get install -y --no-install-recommends \
      build-essential curl ca-certificates file git pkg-config xdg-utils \
      libwebkit2gtk-4.1-dev libgtk-3-dev librsvg2-dev libssl-dev \
      libayatana-appindicator3-dev patchelf squashfs-tools \
    && rm -rf /var/lib/apt/lists/*
ARG NODE_VERSION=22.23.3
RUN curl -fsSL "https://nodejs.org/dist/v${NODE_VERSION}/node-v${NODE_VERSION}-linux-x64.tar.xz" \
      | tar -xJ -C /usr/local --strip-components=1 \
    && npm install -g pnpm@10
ARG RUST_VERSION=1.100.1
RUN curl -fsSL https://sh.rustup.rs | sh -s -- -y --profile minimal --default-toolchain "${RUST_VERSION}"
ENV PATH=/root/.cargo/bin:$PATH
WORKDIR /src
