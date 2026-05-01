FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages ./packages
COPY vendor ./vendor
RUN npm ci
COPY index.html ./
COPY public ./public
COPY src ./src
COPY tsconfig.json tsconfig.server.json vite.config.ts ./
RUN npm run build

FROM node:24-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
COPY packages ./packages
COPY vendor ./vendor
RUN npm ci --omit=dev
COPY --from=build /app/dist ./dist
COPY public ./public
CMD ["npm", "run", "start"]
