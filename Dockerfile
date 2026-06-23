# Mole Guard / WinLEW all-in-one dev container
# Runs the same root command you use locally: yarn dev:all
FROM node:20-bookworm-slim

WORKDIR /app

ENV NODE_ENV=development \
    COREPACK_ENABLE_DOWNLOAD_PROMPT=0

# Base tools:
# - curl/ca-certificates for installing ngrok
# - git/procps for common Node tooling/debugging
# - bash for an easy shell inside the container
RUN apt-get update \
  && apt-get install -y --no-install-recommends bash ca-certificates curl git procps \
  && rm -rf /var/lib/apt/lists/* \
  && corepack enable

# Install ngrok CLI because src/scripts/dev-all.js starts `ngrok http ...`.
# Supports common Docker platforms used by Windows/macOS/Linux Docker Desktop.
ARG TARGETARCH=amd64
RUN set -eux; \
  case "${TARGETARCH}" in \
    amd64) NGROK_ARCH="amd64" ;; \
    arm64) NGROK_ARCH="arm64" ;; \
    *) echo "Unsupported architecture for ngrok: ${TARGETARCH}"; exit 1 ;; \
  esac; \
  curl -fsSL "https://bin.equinox.io/c/bNyj1mQVY4c/ngrok-v3-stable-linux-${NGROK_ARCH}.tgz" \
    | tar -xz -C /usr/local/bin; \
  ngrok version

# Install dependencies from the root Yarn lock.
COPY package.json yarn.lock .yarnrc.yml ./
RUN yarn install --immutable

# Copy source after deps so Docker can cache installs. Secrets and runtime data are
# intentionally excluded by .dockerignore and mounted at runtime by docker-compose.
COPY . .

COPY docker/entrypoint.sh /usr/local/bin/moleguard-entrypoint
RUN chmod +x /usr/local/bin/moleguard-entrypoint

EXPOSE 8787 8788 8790

ENTRYPOINT ["moleguard-entrypoint"]
CMD ["yarn", "dev:all"]
