# ---- build the React app ----
FROM oven/bun:1 AS build
WORKDIR /app
COPY package.json bun.lock ./
COPY client/package.json client/
COPY server/package.json server/
RUN bun install --frozen-lockfile
COPY . .
RUN bun run build

# ---- small runtime image: the Bun server + built site ----
FROM oven/bun:1-slim
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/shared ./shared
COPY --from=build /app/server ./server
COPY --from=build /app/client/dist ./client/dist
WORKDIR /app/server
EXPOSE 4000
CMD ["bun", "src/index.ts"]
