# RSMart — một image cho máy chủ: giao diện (bản build) + API (backend chạy chung nghiệp vụ frontend/src/nghiep-vu)
# + lớp AI (Python, chỉ đọc DB) + công cụ sao lưu MongoDB (mongodump / mongorestore). Dựng từ gốc repo:
#   docker compose -f deploy/docker-compose.yml build      (deploy/rsmart.sh làm việc này)

FROM mongo:8 AS mongo-tools

# ---- Dựng giao diện + cài thư viện Node ----
FROM node:26-trixie-slim AS build
WORKDIR /app
COPY frontend/package.json frontend/package-lock.json frontend/
RUN cd frontend && npm ci --no-audit --no-fund
COPY backend/package.json backend/package-lock.json backend/
RUN cd backend && npm ci --omit=dev --no-audit --no-fund
COPY . .
# Backend nạp nghiệp vụ từ frontend/src/nghiep-vu (cần gói msw lúc chạy) → giữ thư viện chạy, bỏ công cụ dựng / kiểm thử
RUN cd frontend && npm run build:may-chu \
 && npm prune --omit=dev --no-audit --no-fund \
 && rm -rf node_modules/.vite node_modules/.vitest-cache

# ---- Image chạy ----
FROM node:26-trixie-slim
ENV TZ=Asia/Ho_Chi_Minh \
    NODE_ENV=production \
    PYTHONDONTWRITEBYTECODE=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1
# libgomp1: LightGBM; tini: chuyển tín hiệu dừng cho Node (tắt máy chủ sạch)
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 python3-venv libgomp1 tini ca-certificates tzdata \
 && rm -rf /var/lib/apt/lists/*
COPY --from=mongo-tools /usr/bin/mongosh /usr/bin/mongodump /usr/bin/mongorestore /usr/bin/mongoimport /usr/local/bin/
WORKDIR /app
COPY ai/requirements.txt ai/requirements.txt
# Mạng chập chờn: thử lại + tải tiếp phần dở (gói LightGBM / pandas vài chục MB)
RUN python3 -m venv ai/.venv \
 && ai/.venv/bin/pip install --no-cache-dir --retries 10 --timeout 60 --resume-retries 5 -r ai/requirements.txt
# mongodump / mongorestore / mongoimport (sao lưu, khôi phục, nạp dữ liệu) cần thư viện Kerberos
RUN apt-get update \
 && apt-get install -y --no-install-recommends libgssapi-krb5-2 \
 && rm -rf /var/lib/apt/lists/* \
 && for b in mongosh mongodump mongorestore mongoimport; do \
      if ldd /usr/local/bin/$b | grep -q 'not found'; then echo "$b thiếu thư viện"; ldd /usr/local/bin/$b; exit 1; fi; \
    done
COPY --from=build /app /app
RUN mkdir -p /data/backups ai/outputs ai/models/candidates \
 && chown -R node:node /data /app/ai/outputs /app/ai/models /app/ai/data /app/ai/reports /app/database /app/backend
USER node
ENV RSMART_BACKEND_HOST=0.0.0.0 \
    RSMART_BACKEND_PORT=3001 \
    RSMART_WEB_DIR=/app/frontend/dist-may-chu \
    RSMART_BACKUP_DIR=/data/backups \
    RSMART_AI_PYTHON=/app/ai/.venv/bin/python
EXPOSE 3001
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3001/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
ENTRYPOINT ["tini", "--"]
CMD ["node", "backend/src/server.ts"]
