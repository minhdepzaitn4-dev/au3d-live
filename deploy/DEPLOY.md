# Đưa AU3D Server lên Internet miễn phí

Có 3 cách, chọn cách phù hợp:

| Cách | Chi phí | Ưu | Nhược |
| --- | --- | --- | --- |
| **A. Render.com** (khuyên dùng) | 0đ, **không cần thẻ** | Server thật trên Internet, HTTPS + WSS sẵn (`https://<tên>.onrender.com`), deploy tự động bằng 1 lệnh | Free: RAM 512MB, 0.1 CPU, ngủ sau 15 phút không truy cập (tự thức ~1 phút), **ổ đĩa tạm thời** (mất mã đồ/tài khoản tạo thêm sau khi restart — cấu hình đã "bake" vào repo thì còn), 5GB băng thông + 750 giờ/tháng |
| **B. Cloudflare Quick Tunnel** | 0đ, không cần tài khoản | Có link HTTPS công khai ngay lập tức, chạy trên máy bạn | Máy phải bật; link đổi mỗi lần chạy; tắt máy là hết |
| **C. Oracle Cloud Always Free (VPS)** | 0đ (cần thẻ để xác minh) | Máy ảo 24/7 thật sự, ổ cứng bền, RAM 1–24GB | Tự đăng ký + tạo VM (10–15 phút), cần biết chút SSH |

---

## A. Render.com — tự động bằng 1 lệnh

### A1. Chuẩn bị 2 token (làm 1 lần, ~3 phút)

**1) GitHub token** (nơi chứa code — repo công khai):
1. Có tài khoản GitHub (đăng ký miễn phí tại <https://github.com/signup>).
2. Vào <https://github.com/settings/tokens> → **Generate new token (classic)**.
3. Note: `au3d-deploy` · Expiration: 30 days (hoặc No expiration) · Tick quyền **`repo`** (toàn bộ nhóm) → **Generate new token** → copy chuỗi `ghp_...`.

**2) Render API key**:
1. Đăng ký/đăng nhập <https://dashboard.render.com> (miễn phí, **không cần thẻ**; đăng nhập bằng Google/GitHub/email đều được).
2. Vào <https://dashboard.render.com/u/settings?add-api-key> → **Create API Key** → đặt tên → chọn workspace → quyền **Read & Write** (hoặc tạo key rồi copy).
3. Copy chuỗi `rnd_...`.

### A2. Chạy lệnh deploy (trong thư mục `au3d-server`)

```powershell
cd au3d-server
$env:GITHUB_TOKEN  = "ghp_...dán_token_GitHub..."
$env:RENDER_API_KEY = "rnd_...dán_Render_key..."
node scripts\deploy-render.mjs
```

> Script đẩy code bằng **git push** (một lần, nhanh, không bị giới hạn REST API của GitHub). Nếu máy chưa có `git`, script tự tải **Git portable (MinGit ~50 MB)** về `%LOCALAPPDATA%\au3d-tools\mingit` và dùng luôn, không cần cài đặt gì.
> Sau lần deploy thành công đầu tiên, 2 token được lưu vào `data/deploy-secrets.json` (đã nằm trong `.gitignore`, **không** đưa lên repo) → các lần sau chỉ cần chạy `node scripts\deploy-render.mjs` (đẩy code mới + deploy lại) hoặc `node scripts\bake-state.mjs --deploy` (chốt cấu hình) mà **không cần nhập lại token**. Muốn thu hồi token: xoá file đó và revoke token trên GitHub/Render.

Script sẽ tự động:
1. Tạo repo công khai `github.com/<bạn>/au3d-live` và đẩy **toàn bộ** code + giao diện (`public/`) + danh mục 64k item (`data/`) + cache tài nguyên 3D lõi (`assets-cache/`) — khoảng 600 file / ~55 MB.
2. Tạo Web Service tên `au3d-live` trên Render: gói **Free**, Node 22, vùng **Singapore**, build `npm ci --omit=dev`, chạy `node backend/server.mjs`, health check `/api/health`.
3. Đặt biến môi trường: `NODE_VERSION=22.11.0`, `NODE_ENV=production`, `AU3D_ORIGIN=https://au3d.live`, `AU3D_ORIGIN_ASSETS=1`, `ADMIN_USER=admin`, `ADMIN_PASS=<mật khẩu mạnh tự sinh>`.
4. Chờ Render build (2–5 phút), kiểm tra `/api/health` rồi in ra:
   - 🌐 Trang web: `https://au3d-live.onrender.com/`
   - 🎛 Admin: `https://au3d-live.onrender.com/admin` (kèm tài khoản/mật khẩu admin)
   - 📺 Màn hình LIVE: `https://au3d-live.onrender.com/stage` (OBS 1080×1920)
   - 🔌 WebSocket: `wss://au3d-live.onrender.com/ws`
5. Lưu thông tin vào `data/deploy-info.json` (không đưa lên repo).

Tùy chọn: `GITHUB_REPO=ten-khac`, `RENDER_SERVICE_NAME=ten-khac`, `RENDER_REGION=oregon|singapore|frankfurt`, `ADMIN_PASS=...` (tự chọn mật khẩu), `RENDER_OWNER_ID=...`.
Chỉ đẩy code (không đụng Render): `--skip-render`. Chỉ tạo/cập nhật Render: `--skip-github`.

### A3. Sau khi online — "để cấu hình"

- Vào **Admin** `https://au3d-live.onrender.com/admin` → nhập **TikTok LIVE** (username kênh của bạn) → kết nối; chỉnh **Màn hình LIVE** (cảnh nền, tiêu đề, số suất…) và **Cài đặt Website** (thương hiệu, banner LIVE…).
- Để OBS: Browser Source 1080×1920 → URL `https://au3d-live.onrender.com/stage`.
- **Quan trọng — giữ cấu hình khi Render restart/ngủ:** trên gói Free, ổ đĩa là tạm thời, nên cài đặt bạn chỉnh trên web live sẽ mất khi service ngủ >15 phút rồi thức dậy. Sau khi đã chỉnh ưng ý trên Admin, chạy **1 lệnh** để "chốt" cấu hình vào repo (file `data/db.json`) rồi deploy lại:

```powershell
cd au3d-server
node scripts\bake-state.mjs --deploy
```

  (Không cần nhập gì thêm: script tự đọc `serviceUrl` + `adminPass` trong `data/deploy-info.json` và token trong `data/deploy-secrets.json`. Nếu chạy trên máy khác chưa có 2 file đó thì đặt biến môi trường `LIVE_URL`, `ADMIN_PASS`, `GITHUB_TOKEN`, `RENDER_API_KEY`.)

  Script lấy `db.json` từ server live (cài đặt site, cài đặt màn hình LIVE, mã đồ, kho FX), bỏ phần tài khoản/email để không lộ lên repo công khai, ghi vào `data/db.json`, rồi đẩy lên GitHub và deploy lại. Từ đó mỗi lần Render khởi động lại đều có sẵn cấu hình đó.
- **Cập nhật code/giao diện sau này:** sửa file ở máy (hoặc upload zip trong Admin → nhớ bake nếu muốn giữ) rồi chạy lại `node scripts\deploy-render.mjs` (chỉ file thay đổi được đẩy lên + Render deploy lại).
- Lần đầu mở link sau khi ngủ: chờ ~1 phút để Render đánh thức service (trình duyệt hiện trang chờ của Render).

### A4. Làm thủ công trên Dashboard Render (nếu không dùng script)

1. Đẩy code lên một repo GitHub công khai (có thể dùng script: `node scripts\deploy-render.mjs --skip-render`).
2. Render Dashboard → **New → Web Service** → tab **Public Git Repository** → dán `https://github.com/<bạn>/au3d-live` → **Connect**.
3. Name `au3d-live`; Region **Singapore**; Branch `main`; Runtime **Node**; Build Command `npm ci --omit=dev --no-audit --no-fund`; Start Command `node backend/server.mjs`; Instance Type **Free**.
4. Advanced → Add Environment Variables: `NODE_VERSION=22.11.0`, `NODE_ENV=production`, `AU3D_ORIGIN=https://au3d.live`, `AU3D_ORIGIN_ASSETS=1`, `ADMIN_USER=admin`, `ADMIN_PASS=<mật khẩu mạnh>`; Health Check Path `/api/health`.
5. **Create Web Service** → chờ build xong → mở `https://<tên>.onrender.com`.

### A5. Lưu ý riêng của gói Render Free

- **Ngủ/thức:** không có request HTTP mới hoặc tin nhắn WebSocket trong 15 phút → ngủ; có truy cập → tự thức (~1 phút). Trong lúc đang LIVE (mở OBS `/stage` hoặc admin đang mở), trang tự polling WebSocket/HTTP nên service **thức suốt buổi live**.
- **Tài nguyên:** 512MB RAM — server AU3D dùng ~110–170MB, thoải mái. 0.1 CPU đủ cho web + TikTok connector.
- **Băng thông 5GB/tháng** (dùng chung workspace) — với traffic nhỏ/vừa đủ dùng; tài nguyên 3D chưa cache sẽ tải bù từ au3d.live (đi ra ngoài) rồi cache trong phiên chạy.
- **Mất dữ liệu khi restart:** mã đồ mới tạo, tài khoản web đăng ký mới, cấu hình chỉnh trên Admin, model đã cache → mất khi ngủ/restart/deploy. Cấu hình "chốt" bằng `bake-state.mjs --deploy` thì còn. Mã đồ tạo mới nên lưu/ghi lại nếu cần.
- **Chia sẻ web cho khán giả:** khán giả không bắt buộc vào web — họ bình luận `#MÃ` trên TikTok LIVE; ai muốn mix đồ thì mở link Render.
- **Bảo mật:** repo GitHub công khai nên đừng bao giờ đưa mật khẩu/API key vào file trong repo (mật khẩu admin chỉ nằm ở biến môi trường Render + `data/deploy-info.json` ở máy bạn). Muốn repo riêng tư thì cần liên kết GitHub với Render trong Dashboard (OAuth) rồi tạo service từ repo private.

---

## B. Cloudflare Quick Tunnel — link công khai ngay, không cần tài khoản

Chạy server trên máy bạn (`start.cmd`), rồi ở cửa sổ khác:

```powershell
# Tải cloudflared (1 lần)
Invoke-WebRequest -Uri "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe" -OutFile "$env:USERPROFILE\cloudflared.exe"
# Mở tunnel trỏ về server local
& "$env:USERPROFILE\cloudflared.exe" tunnel --url http://localhost:8080
```

cloudflared in ra link dạng `https://abcxyz.trycloudflare.com` — dùng link đó cho web / admin (`/admin`) / màn hình LIVE (`/stage`) / OBS. **Dữ liệu đầy đủ, không giới hạn ổ đĩa, không ngủ** — nhưng máy bạn phải bật và link đổi mỗi lần chạy lại. Phù hợp khi đang LIVE tại nhà; muốn tên miền cố định thì tạo Cloudflare Named Tunnel (miễn phí, cần tên miền riêng).

---

## C. Oracle Cloud Always Free (VPS 24/7, ổ cứng bền)

1. Đăng ký <https://www.oracle.com/cloud/free/> (cần thẻ để xác minh, không trừ tiền). Tạo VM **Always Free**: Ampere A1 (ARM, tới 4 OCPU/24GB) hoặc AMD micro (1GB RAM) — cài **Ubuntu 22.04/24.04**.
2. Mở cổng: Security List / NSG của VCN → Ingress 0.0.0.0/0 TCP `8080` (hoặc chỉ mở 80/443 nếu dùng reverse proxy); trên VM: `sudo iptables -I INPUT -p tcp --dport 8080 -j ACCEPT` (Ubuntu Oracle image có iptables mặc định).
3. Copy file đóng gói lên VM rồi chạy:
   ```bash
   # Ở máy Windows: node scripts\pack.mjs  → dist\au3d-server-*.zip
   scp dist/au3d-server-*.zip ubuntu@<IP-VM>:~/
   ssh ubuntu@<IP-VM>
   sudo apt-get update && sudo apt-get install -y unzip curl
   curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt-get install -y nodejs
   unzip au3d-server-*.zip -d au3d && cd au3d
   npm ci --omit=dev --no-audit --no-fund
   # (tuỳ chọn) node scripts/setup.mjs   # nếu gói thiếu dữ liệu/tài nguyên
   ADMIN_PASS='matkhau-manh' PORT=8080 node backend/server.mjs   # chạy thử
   ```
4. Chạy nền tự khởi động lại bằng systemd:
   ```bash
   sudo tee /etc/systemd/system/au3d.service >/dev/null <<'EOF'
   [Unit]
   Description=AU3D Server
   After=network.target

   [Service]
   WorkingDirectory=/home/ubuntu/au3d
   ExecStart=/usr/bin/node backend/server.mjs
   Environment=PORT=8080
   Environment=HOST=0.0.0.0
   Environment=ADMIN_USER=admin
   Environment=ADMIN_PASS=matkhau-manh
   Environment=AU3D_ORIGIN=https://au3d.live
   Environment=AU3D_ORIGIN_ASSETS=1
   Restart=always
   RestartSec=3

   [Install]
   WantedBy=multi-user.target
   EOF
   sudo systemctl daemon-reload && sudo systemctl enable --now au3d
   ```
5. Mở `http://<IP-VM>:8080/` — dữ liệu (db.json, cache, ảnh…) lưu bền trên ổ cứng VM. Muốn HTTPS + tên miền: trỏ domain về IP rồi dùng Caddy/Nginx làm reverse proxy (WebSocket đi kèm bình thường) hoặc Cloudflare Tunnel trỏ về `http://localhost:8080`.
