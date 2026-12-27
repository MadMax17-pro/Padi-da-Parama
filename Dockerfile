FROM node:22-slim

WORKDIR /app

# Copy package manifests first for better layer caching
COPY package.json package-lock.json* ./

# Include devDependencies (tsx is required for server.ts) and bypass vite@8 optional esbuild peer mismatch
RUN npm install --include=dev --legacy-peer-deps

# Copy source code
COPY . .

# Build frontend into dist/
RUN npm run build

ENV NODE_ENV=production
ENV PORT=3000
ENV PUBLIC_LAUNCH=true

EXPOSE 3000

CMD ["npm", "start"]
