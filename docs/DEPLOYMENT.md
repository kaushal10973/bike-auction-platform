# Deployment Instructions

## Local Production Run

```bash
SESSION_SECRET="$(openssl rand -hex 32)" PORT=3000 npm start
```

On Windows PowerShell:

```powershell
$env:SESSION_SECRET = [guid]::NewGuid().ToString() + [guid]::NewGuid().ToString()
$env:PORT = "3000"
npm start
```

## Container Deployment

Example Dockerfile:

```dockerfile
FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm ci --omit=dev || npm install --omit=dev
COPY . .
ENV NODE_ENV=production
EXPOSE 3000
CMD ["node", "src/server.js"]
```

Runtime requirements:

- set `SESSION_SECRET` from a secret manager;
- expose `/healthz` for health checks;
- scrape `/metrics`;
- forward structured logs to the platform log sink;
- terminate TLS at the load balancer or ingress.

## Production Hardening Checklist

- Replace in-memory storage with PostgreSQL migrations.
- Add Redis or NATS for cross-process realtime fan-out.
- Add rate limiting and CSRF protection.
- Persist audit logs immutably.
- Add object storage for uploaded images and inspection PDFs.
- Run dependency and container image vulnerability scans.
- Configure backup, restore, and disaster recovery tests.
- Add end-to-end browser tests for buyer and admin journeys.
