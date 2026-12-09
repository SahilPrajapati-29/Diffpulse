FROM node:22-slim

WORKDIR /app

# Install dependencies first for Docker layer caching
COPY package.json ./
RUN npm install

# Copy application source and build the Vite frontend
COPY . .
RUN npm run build

ENV NODE_ENV=production
ENV PORT=8080
EXPOSE 8080

# server.ts serves the built dist/ frontend and all /api/* routes on $PORT
CMD ["npx", "tsx", "server.ts"]
