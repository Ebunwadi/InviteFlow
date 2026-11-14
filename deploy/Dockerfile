# Build the complete npm workspace; this favours reproducibility over image size.
# An image-size-optimised standalone build can follow after deployment smoke testing.
FROM node:22-bookworm-slim AS builder
WORKDIR /app

# Copy manifests first so npm-ci can reuse Docker's dependency layer.
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
COPY packages/shared-types/package.json packages/shared-types/package.json
RUN npm ci --no-audit --no-fund

COPY . .
# The Prisma 7 client is generated at build time; no live DB is required.
RUN DATABASE_URL=postgresql://build:build@127.0.0.1:5432/inviteflow npm run db:generate

# Next.js rewrites are evaluated at BUILD time. The Docker Compose service
# name is the default internal destination; never use localhost here.
ARG API_INTERNAL_URL=http://api:8001
ENV API_INTERNAL_URL=${API_INTERNAL_URL}
RUN npm run build

FROM node:22-bookworm-slim AS api
WORKDIR /app
ENV NODE_ENV=production
COPY --from=builder --chown=node:node /app /app
USER node
EXPOSE 8001
CMD ["npm", "run", "start", "-w", "@inviteflow/api"]

FROM node:22-bookworm-slim AS web
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000
COPY --from=builder --chown=node:node /app /app
USER node
EXPOSE 3000
CMD ["npm", "run", "start", "-w", "@inviteflow/web"]
