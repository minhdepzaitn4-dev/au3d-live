# Dockerfile cho AU3D Server — dùng được với Render (Docker), Fly.io, Oracle Cloud, VPS, máy nội bộ…
FROM node:22-slim

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=7860

WORKDIR /app

# Cài thư viện trước để tận dụng cache layer
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund

# Toàn bộ mã nguồn + giao diện mirror + dữ liệu danh mục + cache tài nguyên lõi
COPY . .

EXPOSE 7860

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||7860)+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "backend/server.mjs"]
