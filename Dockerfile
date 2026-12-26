# One image for the API, the worker and the demo site. docker-compose.yml picks the command.
FROM node:22-slim
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
WORKDIR /app
RUN corepack enable pnpm

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY packages/shared/package.json packages/shared/
COPY packages/widget/package.json packages/widget/
RUN pnpm install --frozen-lockfile --filter @bugme/api... --filter @bugme/widget...

COPY tsconfig.base.json ./
COPY packages packages
COPY apps apps
RUN pnpm --filter @bugme/api --filter @bugme/widget build

USER node
