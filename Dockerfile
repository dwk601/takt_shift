# syntax=docker/dockerfile:1
FROM node:22-slim AS build

WORKDIR /app

RUN apt-get update \
	&& apt-get install -y --no-install-recommends python3 make g++ \
	&& rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./
RUN --mount=type=cache,id=dw-takt-shift-npm,target=/root/.npm npm ci

COPY . .
RUN npm run build

FROM node:22-slim AS runtime

WORKDIR /app

RUN apt-get update \
	&& apt-get install -y --no-install-recommends curl \
	&& rm -rf /var/lib/apt/lists/*

COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/drizzle ./drizzle
COPY --from=build /app/server.mjs ./server.mjs
COPY --from=build /app/package.json ./package.json

ENV NODE_ENV=production

EXPOSE 3000
CMD ["node", "server.mjs"]
