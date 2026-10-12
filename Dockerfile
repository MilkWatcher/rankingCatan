# Ranking Catan: one Node process serving the API and the static frontend.
FROM node:20-slim

WORKDIR /app

# Install production dependencies first so this layer is cached between deploys
COPY backend/package.json backend/package-lock.json backend/
RUN cd backend && npm ci --omit=dev

COPY backend/src backend/src
COPY frontend frontend
COPY docs/design-document.pdf docs/

ENV NODE_ENV=production
EXPOSE 8080
CMD ["node", "backend/src/server.js"]
