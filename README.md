# AU3D Server — bản clone tự host của https://au3d.live + Admin quản lý TikTok LIVE & màn hình phát live

Đây là **server riêng** cho website mix đồ Audition 3D **au3d.live**:

- **Trang web clone** chạy hoàn toàn trên máy/server của bạn: `http://localhost:8080/` — giao diện gốc (mix đồ 3D, bộ đồ phối sẵn, mã đồ, ảnh/video, Premium FX…) + backend Node.js tự dựng (không cần Python, không cần database).
- **Tài khoản 3D (GLB) được tải & cache tự động**: server đóng vai trò "origin" mới, tự tải model/rig/ảnh từ au3d.live khi người dùng mở web lần đầu rồi phục vụ lại offline (đúng giao thức mã hoá `AU3D / session / ticket / ChaCha20` của client gốc nên **không phải sửa code frontend**).
- **Admin** `/admin`: quản lý **kết nối TikTok LIVE** (username, API key, trạng thái, lỗi, tự kết nối lại) và **màn hình phát live** `/stage` (1080×1920 cho OBS / TikTok LIVE Studio) — cài đặt cảnh nền, tiêu đề, số nhân vật, hiệu ứng, xem trước, gửi thử sự kiện, nhân vật trên sân, mã đồ, cài đặt website, upload code, đồng bộ lại từ au3d.live.
- **Tự động hoá**: `setup.mjs` (cài thư viện → tải giao diện → tải danh mục → tải tài nguyên 3D lõi → tạo config), `start.cmd` / `start.sh` (một lệnh chạy tất cả), `pack.mjs` (đóng gói ZIP để upload lên VPS), trang **Cập nhật code** trong admin (upload ZIP / file đơn, tự backup bản cũ).

> ⚠ **Lưu ý bản quyền:** toàn bộ asset 3D, hình ảnh, tên trang phục, thương hiệu AU3D thuộc bản quyền của **au3d.live và các nhà phát hành gốc (Audition)**. Bản clone này chỉ dùng cho mục đích **cá nhân / học tập / thử nghiệm**. Không phân phối lại công khai, không thương mại hoá khi chưa được phép. Nếu triển khai công khai hãy thay asset/thương hiệu bằng nội dung bạn có quyền sử dụng.

---

## 1. Chạy nhanh

**Yêu cầu:** Node.js ≥ 20 (đã kiểm thử với Node 26), Internet cho lần chạy đầu (để tải tài nguyên còn thiếu), ~2 GB đĩa trống (thư mục hiện tại ~150 MB + cache phát sinh ~150–300 MB khi dùng).

```powershell
cd au3d-server

# Cách 1: một lệnh (Windows) — tự cài thư viện + setup nếu thiếu rồi chạy server
start.cmd

# Cách 2: thủ công
node scripts/setup.mjs       # tự động dựng toàn bộ (có resume — chạy lại bao nhiêu lần cũng được)
node backend/server.mjs      # chạy server (hoặc: npm start)
```

Linux / macOS: `bash start.sh` (hoặc `node scripts/setup.mjs && node backend/server.mjs`).

Sau khi chạy:

| Màn hình | Địa chỉ | Ghi chú |
| --- | --- | --- |
| **Trang web (clone au3d.live)** | <http://localhost:8080/> | Mix đồ 3D, bộ đôi, mã đồ, Premium FX, phối sẵn… |
| **Admin** | <http://localhost:8080/admin> | Tài khoản mặc định: **admin / admin123** (đổi trong `config.json` hoặc tab *Cập nhật code*) |
| **Màn hình phát LIVE** | <http://localhost:8080/stage> | OBS Browser Source **1080×1920** |
| WebSocket trạng thái | `ws://localhost:8080/ws` | `/stage` và `/admin` tự kết nối |

Đổi cổng: sửa `"port"` trong `config.json` hoặc đặt biến môi trường `PORT=9000`.
Đổi mật khẩu admin: `config.json → admin.pass` hoặc `ADMIN_USER` / `ADMIN_PASS` (ưu tiên env), hoặc đổi trực tiếp trong tab **Cập nhật code → Đổi mật khẩu admin**.

---

## 2. Cấu trúc thư mục

```
au3d-server/
├─ start.cmd / start.sh        # chạy nhanh: tự cài thư viện + setup nếu thiếu → chạy server
├─ config.json                 # cổng, origin, bật/tắt tải asset từ origin, tài khoản admin
├─ package.json                # script + 2 phụ thuộc: tiktok-live-connector, ws
├─ scripts/
│  ├─ setup.mjs                # dựng server tự động (idempotent): libs → site → data → asset lõi → config
│  ├─ mirror-site.mjs          # tải HTML/JS/CSS/ảnh/video/three.js của au3d.live về public/
│  ├─ mirror-data.mjs          # chụp /api/config, catalog (64k item), sub lọc, bộ đôi, mã mẫu → data/
│  ├─ mirror-assets.mjs        # tải trước GLB/thumb vào assets-cache/ (--core | --thumbs | --models | --all)
│  ├─ mirror-pages.mjs         # clone 7 trang tĩnh + ảnh/CSS (look-*, stage-*, trang.css) + trích data/stages.json (32 sàn)
│  ├─ mirror-au06.mjs          # clone au06.online: 7 sàn Party + 172 sàn đứng Audition 3D (GLB) + 6 Party FX + 17 bảng tên + danh sách 2.994 mã điệu nhảy / 158 bài nhạc
│  └─ pack.mjs                 # đóng gói mã nguồn + public + data → dist/au3d-server-<ngày>.zip
├─ backend/
│  ├─ server.mjs               # HTTP server: static + API website + API admin + WebSocket /ws
│  ├─ lib/
│  │  ├─ catalog.mjs           # tìm kiếm/lọc catalog, random bộ đồ, bộ đôi
│  │  ├─ origin.mjs            # kết nối au3d.live gốc: session/ticket, tải & giải mã GLB, thumb, face-fx
│  │  ├─ crypto-au3d.mjs       # mã hoá/giải mã phong bì AU3D (ChaCha20 + SHA-256)
│  │  ├─ assets.mjs            # phiên 3D, cấp vé, đóng gói tài nguyên trả cho trình duyệt
│  │  ├─ auth.mjs              # đăng ký/đăng nhập cục bộ (scrypt + cookie phiên)
│  │  ├─ fx.mjs                # kho hiệu ứng Premium theo tiktok_id (bảng tên, vòng chân, sân Party)
│  │  ├─ live.mjs              # bộ máy LIVE: kết nối TikTok, xử lý chat/quà/tim, sân khấu, hàng chờ, giả lập
│  │  ├─ unzip.mjs             # đọc ZIP thuần Node (cho upload code)
│  │  └─ jsonstore.mjs         # đọc/ghi JSON an toàn
│  ├─ live/tiktok.mjs          # TikTokSource (tiktok-live-connector 2.5.0) — chỉ đọc sự kiện LIVE
│  ├─ admin/index.html         # giao diện Admin (một file, không build)
│  └─ stage/index.html         # màn hình phát LIVE 1080×1920 (một file, không build)
├─ public/                     # website au3d.live đã mirror (index.html, static/…)
├─ data/
│  ├─ config.json, portal-meta.json, mat-fx.json, fx-config.json   # snapshot API gốc
│  ├─ catalog/<gender>__<slot>.json          # toàn bộ item theo giới tính × ô đồ
│  ├─ catalog/subs/<gender>__<slot>__<sub>.json  # thứ tự oid theo bộ lọc sub
│  ├─ couples/sets.json + couples/subs/*.json    # 1.483 bộ đôi + sub
│  ├─ codes-seed.json          # vài mã công khai mẫu
│  ├─ db.json                  # DỮ LIỆU THAY ĐỔI: mã đồ, tài khoản, fx, cài đặt site, cài đặt live
│  ├─ backups/                 # bản sao lưu file cũ mỗi lần upload code
│  └─ mirror-*.log/json        # nhật ký đồng bộ
└─ assets-cache/               # cache tài nguyên tải từ origin
   ├─ raw/m/<oid>.glb          # model 3D thô (đã giải mã)
   ├─ raw/r/<rig>.glb          # rig nhân vật (rig_female, rig_male, studio_poses…)
   ├─ raw/a/<anim>.glb         # animation (nếu có)
   ├─ thumbs/<oid>.webp        # ảnh thu nhỏ item
   └─ face-fx/<oid>__<variant> # hiệu ứng khuôn mặt
```

---

## 3. Cách hoạt động

### 3.1. Frontend gốc, không sửa code

`mirror-site.mjs` tải nguyên xi `index.html`, `/static/*.js|css`, three.js, ảnh, video… về `public/`. Server phục vụ file tĩnh, hỗ trợ `Range` (tua video), ETag, SPA fallback (`/mix?code=…` → `index.html`).

`mirror-pages.mjs` clone **toàn bộ trang tĩnh** của au3d.live về `public/<slug>/index.html`: `/huong-dan` (Hướng dẫn chơi — bảng quà, lệnh bình luận, sân khấu, ảnh/video 2K, điểm tương tác, hiệu ứng Premium…), `/phoi-do`, `/phoi-do-nu`, `/phoi-do-nam`, `/phoi-do-baby` (253 bộ phối sẵn kèm ảnh `look-*.webp`), `/san-party` (31 sân Party 3D), `/bang-ten-vong-chan` (72 bảng tên & vòng chân) — cùng CSS `trang.css` và đủ ảnh mà các trang dùng. Script cũng trích danh sách 31 sân Party (tên, mô tả, lệnh `pt <id>`, màu chủ đạo) → `data/stages.json` + `public/stages.json`. Server tự phục vụ `public/<slug>/index.html` khi truy cập `/huong-dan`, `/phoi-do`… (trước khi fallback SPA).
File tĩnh nào chưa mirror mà trình duyệt gọi (vd `/static/signature-*.webp`) sẽ được server tải bù từ au3d.live và lưu vào `public/`.

### 3.2. Giao thức tài nguyên 3D AU3D

Client gốc (`static/au3d-client.js`) hoạt động như sau:

1. `POST /api/session` → server tạo khoá phiên `k` (32 byte base64) + cookie `au_sid`.
2. `POST /api/ticket {oids, rigs, anims}` → server cấp vé dạng `<exp>.<hmac>` cho từng tài nguyên.
3. `GET /api/m/<oid>?t=<vé>` (model), `/api/r/<rig>` (rig), `/api/a/<anim>` → server trả **phong bì AU3D**: header 24 byte + ciphertext ChaCha20; khoá = `SHA256(sessionKey || ":m:<oid>:<f>")`, nonce = header[8..20], counter = 1.

Server này **cài đúng giao thức đó** (`backend/lib/assets.mjs`, `crypto-au3d.mjs`). Khi trình duyệt hỏi một model chưa có trong `assets-cache/raw/m/`, server liên hệ au3d.live gốc (`origin.mjs`): xin session + ticket của origin → tải phong bì → giải mã về GLB thô → lưu cache → **mã hoá lại bằng phiên/vé của chính server** rồi trả về. Vì vậy:

- Model tải một lần, các lần sau phục vụ tức thì từ đĩa, không phụ thuộc mạng.
- Có thể tắt hẳn liên hệ origin: `config.json → "originAssets": false` (hoặc env `AU3D_ORIGIN_ASSETS=0`) — khi đó chỉ dùng những gì đã cache.
- Origin có giới hạn tần suất (HTTP 429): `origin.mjs` tôn trọng `Retry-After` và tự thử lại; các script mirror cũng tự giới hạn tốc độ (`MIRROR_RPS`, mặc định 3 req/giây).

### 3.3. API website đã cài đặt cục bộ

| Endpoint | Cài đặt |
| --- | --- |
| `GET /api/config` | snapshot `data/config.json` (slot_states, counts, starters, subcats…) |
| `GET /api/portal/meta` | snapshot gốc **trộn** cài đặt admin (thương hiệu, hero, banner LIVE, thông báo, bảo trì, trạng thái tab) |
| `GET /api/mat-fx` | snapshot `data/mat-fx.json` |
| `GET /api/catalog` | lọc theo `gender, slot, sub, q, page, limit` (≤ 48) từ catalog cục bộ |
| `GET /api/random` | phối ngẫu nhiên `{face, wing, set, top, pants, hair, shoes}` theo `gender`, `use_set` |
| `GET /api/couple_sets`, `/api/couple_sets/random` | 1.483 bộ đôi + sub `cuoi, new, doi, hoanggia, noel, cute, hocsinh, cotrang` |
| `POST /api/codes` | tạo mã 4 ký tự (đơn hoặc bộ đôi `male_slots`/`female_slots`), lưu `db.json` |
| `GET /api/codes/recent_public`, `/by_user/:id`, `GET/DELETE /api/codes/:code` | kho mã đồ cục bộ (hits, xoá theo `tiktok_id`) |
| `GET /api/thumb/:oid`, `/api/face-fx/:oid/:variant` | cache ảnh/webp, tải bù từ origin khi thiếu |
| `POST /api/session`, `POST /api/ticket`, `GET /api/m|r|a/:id` | giao thức AU3D ở trên |
| `POST /api/auth/register|login|logout`, `GET /api/auth/me`, `GET /api/auth/support` | tài khoản cục bộ (username + mật khẩu ≥ 10 ký tự; **không cần xác minh TikTok**) |
| `GET /api/fx/config`, `GET /api/fx/user/:id`, `POST /api/fx/claim|equip|party-message|ring-name|plate-name` | kho FX theo `tiktok_id` (chế độ open beta: mọi hiệu ứng dùng miễn phí) |
| `GET /api/premium` (+ header `X-Mix-Time`) | gói trả phí tắt giống bản gốc (`open_beta: true, paid_mode: false`) |
| `GET /api/media/photos|videos` | kho cá nhân (trả danh sách trống khi chưa có ảnh lưu trên server) |
| `GET/POST /api/dance/*` | trả 403 "tạm bảo trì / sắp ra mắt" — **giống bản gốc hiện tại** (tab Biên đạo đang `soon`) |
| `GET /api/live/state` | trạng thái LIVE công khai cho `/stage` (kèm `characters[].points/nametag/ring/partner`, `party`) |
| `GET /api/live/themes` | 72 mẫu bảng tên / vòng chân (từ `data/fx-themes.json`) cho lệnh `bt`/`vc` |
| `GET /api/live/gallery?kind=photos\|videos` | kho Ảnh chụp 2K / Video 20s công khai (trang `/gallery`, tab Admin) |
| `POST /api/live/media?kind=photos\|videos&mode=…` | màn hình LIVE gửi ảnh/video vừa chụp/quay lên kho (`data/media/…`) |
| `* /api/*` khác (GET) | chuyển tiếp sang au3d.live và cache 5 phút; không có mạng → 404 |

### 3.4. Bộ máy LIVE & màn hình `/stage`

`backend/lib/live.mjs` + `backend/live/tiktok.mjs` dùng **tiktok-live-connector 2.5.0** (chỉ đọc sự kiện LIVE, không gửi gì lên TikTok):

- Khán giả **bình luận `#MÃ`** (mã đồ tạo trên web, VD `#PGUV`) → nhân vật xuất hiện/diễn viên đổi đúng bộ đồ đó (bộ đôi tự chọn phần Nam/Nữ; gõ kèm `nam`/`nữ` để chọn). Các lệnh còn lại theo Hướng dẫn: `nam`/`nu`, `@tên bạn`, `bt <mã>` (72 bảng tên), `vc <mã>` (72 vòng chân), `pt <mã sân>` (chọn sân Party), `led <lời chúc>`, `led` (15 điểm — hạ màn LED), và 15 lệnh điểm `zoom`, `doi bo`, `doi toc`, `deo canh`, `finish`, `anh don`, `anh doi`, `nhay doi`, `trio`, `dj`, `anh phong`, `led`, `video`, `video doi`, `center`, `party` — chi tiết ở §3.4 mục “Tích hợp ĐẦY ĐỦ chức năng mục Hướng dẫn”.
- Bình luận **`random`** / `rand` / `ngẫu nhiên` → lên sàn với bộ đồ ngẫu nhiên mới (miễn phí). Bình luận thường (khi bật *Bình luận tự lên sàn*) → lên sàn với bộ ngẫu nhiên.
- **Quà tặng**: cộng xu, XP; 21 món quà trong Hướng dẫn kích hoạt hiệu ứng tương ứng (zoom, đổi đồ, Finish, ảnh 2K, nhảy đôi/ba, DJ, LED, video, Center, Party…); quà khác hiện banner quà + pháo giấy + tim bay trên `/stage`. **Thả tim**: 150 tim = 1 điểm (tối đa 300, nghỉ 7 ngày về 0) + bắn tim; **chia sẻ LIVE**: 1 điểm/10 phút; **theo dõi / vào phòng**: cập nhật thống kê & feed.
- Sàn đầy (`maxChars`, 1–12) → nhân vật vào **hàng chờ**, tự lên khi có suất trống; nhân vật không hoạt động quá `idleMinutes` phút tự rời sân.
- Khi kênh **chưa lên sóng** hoặc rớt mạng: trạng thái "Chờ lên sóng"/"Đang kết nối lại…" và tự thử lại (15s / 60s / 30s).
- `/stage` là **sàn nhảy 3D** 1080×1920 (tự co giãn theo khung), kết nối WebSocket `/ws` (có HTTP poll dự phòng):
  - **32 sàn diễn 3D THẬT (không phải ảnh nền)** — `public/static/stage-world.js`, mỗi sàn là một cảnh Three.js thủ tục riêng theo chủ đề + màu của sân (`/stages.json`, lấy từ `fx_catalog.js`), gồm: **sàn mix AU3D** (hộp đêm neon: vòm neon, đèn chùm pha lê, loa, đám đông cầm gậy sáng, sàn grid) và **31 sân Party 3D**: Phòng Game Thủ (máy arcade, tam giác neon, pixel + 🎮 bay), Hội Múa Lân (cột đình, mái ngói, trống hội, đuốc, hai đầu lân, cờ hội), Đồi Chill (đồi hoa hoàng hôn, lều trại, dây đèn, khinh khí cầu), Sinh Nhật (bánh 2 tầng có nến lửa, bóng bay, hộp quà, cờ, phố đêm), Nguyệt Đỏ (trăng đỏ khổng lồ, cây khô, lá phong, hoa bỉ ngạn), Hồ Thiên Nga (lâu đài, hồ nước, trăng lưỡi liềm, đôi thiên nga 3D), Hội An Đêm Lụa (phố cổ mái ngói, đèn lồng lụa, thuyền đèn), Chuyến Tàu Mây (biển mây, khí cầu, thuyền bay, cầu vồng), Hồ Cá Koi (cầu son, sen hồng, cá koi bơi, đèn đá), Đường Đua Neon (phố neon, cổng đèn, caro, vệt tốc độ), Hẹn Lúc Nửa Đêm (tháp đồng hồ quay kim THẬT theo giờ máy, đèn phố, hoa hồng), Rừng Đom Đóm (đại thụ, suối, nấm phát sáng, đom đóm), Giáng Sinh (cực quang, thông tuyết đèn màu, người tuyết, quà), Tết (cổng tam quan, cột son, mai vàng, pháo, chậu quất), Trung Thu (trăng rằm, đèn ông sao, lầu trăng, thỏ ngọc, bánh trung thu), Trái Tim (tim 3D đập theo nhạc, cột tim, tim bay), Cỏ May Mắn (đồi xanh, cỏ bốn lá, nồi vàng, cầu vồng), Lâu Đài Băng (lâu đài pha lê, núi tuyết, cực quang, người tuyết), Dải Ngân Hà (thiên hà xoắn ốc 3D, hành tinh có vành, sao băng), Giai Điệu (cột equalizer nhảy theo nhạc, khuông nhạc neon, đĩa than, banh disco, nốt nhạc), Anh Đào (cổng torii, rừng anh đào, cánh hoa rơi), Đêm Hoa Đăng (cầu gỗ, hoa đăng khổng lồ, đèn lồng bay), Phượng Lửa (cánh phượng lửa vỗ, đuốc, đất dung nham), Rừng Bươm Bướm (vòm cánh bướm vỗ nhẹ, hoa phát sáng, bướm bay), Kim Cương (cung điện pha lê, tinh thể xoay, kim cương treo), Đại Dương (tia sáng, san hô, rong biển, đàn cá, bong bóng), Sao Băng (núi tuyết, hồ, mưa sao băng), Hoàng Gia (đại sảnh cột vàng, vòm vàng, đèn chùm, rèm nhung, vương miện), Sấm Sét (phố bão, mây giông, tia chớp loé sáng + mưa), Cầu Vồng (cầu vồng 3D, mây kẹo, kẹo mút, sao), Lễ Thành Hôn (vòm hoa cưới, cột trắng, rèm voan bay, nhẫn vàng, hồ hoàng hôn).
  - **Hiệu ứng động theo nhạc (beat-synced)**: mỗi sàn có hệ hạt riêng (cánh hoa, tim, tuyết, lá phong, đồng xu, nốt nhạc, đom đóm, bong bóng, đèn lồng, lửa, bướm, mảnh pháo giấy…), **cột sáng sân khấu** toả/quét, **pháo hoa 3D nhiều kiểu** (chrysanthemum, willow, heart, star, ring, crackle, pixel, bubbles — nổ theo phách, mỗi 6–16 phách, mạnh hơn mỗi 4 vòng), **quầng sáng mặt sàn nhấp theo phách**, mưa sao băng, tia chớp + mưa, bảng equalizer… Tất cả đổi màu/nhịp theo nhạc (`beat`, `beatPulse`) và bung thêm pháo hoa khi có quà. Đạo cụ sân khấu nằm trong nhóm `SC` (co vào khung 9:16) để vừa màn hình dọc; bầu trời, sàn, cột sáng, hạt, pháo hoa vẽ ở toạ độ gốc.
  - Ảnh `stage-<id>.webp` / `hero_banner.webp` của web chỉ còn dùng cho trang `/san-party` và trang trí admin — sân diễn không còn dùng ảnh nền.
  - **Clone & tích hợp từ au06.online (`scripts/mirror-au06.mjs` → `public/au06/`, `data/au06/`)**:
    - **7 sàn Party 3D của au06** (`/party/<id>.webp` 720×960 + tên/mô tả vi/en/zh trích từ bundle frontend): `atlantis` (Atlantis dưới đáy biển — cung điện, Poseidon giơ đinh ba gọi sét, sứa/cá heo/cá đuối/rùa/cá voi phát sáng), `west` (Cowboy hoàng hôn — saloon, tàu hỏa vòng quanh, ngựa, xương rồng, mũ cao bồi bay), `tetpond` (Hồ sen hoa đăng — cổng Tết, mai đào, hoa đăng trôi, pháo hoa), `tettown` (Giao thừa ấm — phố cổ đèn lồng, ao ngọc lục, tre, đá rêu, đom đóm, lì xì rơi), `noel`, `noel2` (Hội chợ Giáng Sinh — vòng quay khổng lồ + vòng xoay ngựa gỗ), `noel3` (Lâu đài băng Giáng Sinh — cây thông lớn, nhà gỗ, ông già Noel + xe trượt tuần lộc bay). Mỗi sàn là cảnh Three.js thủ tục mới trong `stage-world.js` (`id = au06-<tên>`), có hiệu ứng riêng (sét, sương, tuyết, cực quang, bong bóng, đom đóm, pháo hoa…) + đủ 7 điệu nhảy.
    - **6 Party FX của au06** (`/api/fx` party_fx: Party Pháo Hoa Tết, Dải Ngân Hà, Mưa Anh Đào, Đêm Tuyết, Sân Khấu EDM, Dạ Tiệc Vàng — id `au06fx-*`): dùng màu `primary/secondary` của au06, tái sử dụng cảnh 3D tương ứng (tet/nganha/anhdao/tuyet/edm/hoanggia).
    - **172 sàn đứng Audition 3D** (`/api/fx` foot_fx: `Sàn 3D Audition PLATFORMxx` + bản `_pet`, model GLB giải mã từ `/api/asset/model` bằng khoá `ha` trong bundle + phong bì “AU”) → `public/au06/platforms/*.glb` (~11 MB). Chọn sàn `au06-platform-<tên>` trong Admin: trang `/stage` tải đúng model GLB đó làm **mặt sàn thật** (căn giữa, đường kính 5.5, hạ chiều cao 0.16× cho vừa khung, viền ring phát sáng) + sân khấu neon/cột sáng/equalizer/loa/khán giả + hiệu ứng theo nhạc.
    - **17 bảng tên** (`public/au06/nametags/*.webp` + tên/chủ sở hữu), **10 name_tag FX**, **8 vòng chân** (metadata) và **kho điệu nhảy + nhạc của au06**: `dance_recent_moves` = 80 bộ / 6.330 lượt / **2.994 mã điệu khác nhau** (vd `new_kr02_bts_boywithluv_07`, `acv_...`) → `public/au06/dances.json`; `music_order` = **158 bài** (`user_...`) → `public/au06/music.json`; tổng hợp `public/au06/au06.json`. (File nhị phân của kho điệu nhảy/nhạc au06 không được server au06 mở công khai — chỉ danh sách mã nằm trong `/api/settings` — nên đã clone đủ danh mục; phần phát nhạc/vũ đạo của sàn ta vẫn dùng kho nhạc + 7 điệu `studio_poses` của au3d.live.)
    - `/stages.json` gộp **217 sàn**: 32 của au3d.live (mix + 31 Party) + 7 sàn Party au06 + 6 Party FX au06 + 172 sàn đứng Audition; Admin → Màn hình LIVE chia nhóm chọn rõ ràng. `scripts/mirror-pages.mjs` giữ lại các sàn `source: 'au06'` khi chạy lại.
  - **Góc quay camera kiểu au06.online** (fov 34, camera chạy trên **quỹ đạo trụ** quanh điểm nhìn `(tx + sin(ang)·r, h, tz + cos(ang)·r)` nên khi đổi góc camera xoay vòng quanh sân, **không bay xuyên nhân vật / cảnh**; **không ẩn nhân vật nào** — mọi nhân vật & bảng tên trong khung luôn hiện):
    - `front` (mặc định thay `full`): chính diện toàn cảnh, bám tầm au06 (1 người: z≈4.9, y≈1.34, nhìn y≈1.12; 2 người z 6.4 … 7–8 người z 9.5 cho thấy cả đội hình);
    - `face` (close-up): cận cảnh nhân vật CENTER kiểu au06 — camera trước cách thân ~2.35×scale, chéo nhẹ 0.16 rad, thấy đầu → đùi;
    - `duo`: cận đôi 2 nhân vật giữa (CENTER + người kế bên, camera cách ~5.2×scale);
    - `wide`: góc rộng lùi xa thấy cả phòng (r×1.42, cao 3.05, chéo nhẹ −0.16) — giống đoạn “20s cận cảnh + 20s cả phòng” MV au06;
    - `side`: góc chéo ~41° (ang 0.72, r×0.96, cao 1.78);
    - `back`: qua vai / sau lưng nhân vật CENTER (vòng ra sau: ang ≈ π−0.15, r 2.95×scale);
    - `auto` (mặc định): đạo diễn tự động kiểu au06, 38s/vòng theo đồng hồ nhạc: **front 10s → cận cảnh CENTER 5s → front 8s → wide 6s → góc chéo 45° 5s → duo 4s**; mỗi phách nhấp nhẹ (zoom 1.4% theo `beatPulse` — “camera follows the beat”). Tương thích giá trị cũ `full`→`front`, `closeup`→`face`. Chọn trong Admin → Màn hình LIVE → “Góc quay camera”.
  - **Nhân vật 3D mix y như web**: mỗi nhân vật = rig `rig_female`/`rig_male` + các món đồ `m/<oid>` (tóc, mặt, áo/quần hoặc bộ liền, giày, cánh, phụ kiện…) lấy qua đúng giao thức tài nguyên AU3D (`session`/`ticket` + ChaCha20, client `ProtectedMeshClient` dùng chung với web). SkinnedMesh được gắn vào xương rig theo tên xương, có **chớp mắt/nháy mắt** (`anim-fx.js`), cánh động nếu món cánh có animation, hiệu ứng phát sáng vật liệu (`mat-fx`).
  - **Vũ đạo thật & ĐỒNG BỘ — đủ 7 điệu trong `studio_poses.glb` của au3d.live**: `ClubGroove_W06`, `LISA_Lalisa_01`, `AESPA_NextLevel_01`, `BLACKPINK_Fire_01`, `ITZY_Wannabe_01`, `ClubGroove_M01`, `d_djmotion` (các file `studio_poses.glb` khác chỉ là pose shop/guitar, không phải điệu nhảy). Cả sàn nhảy **cùng một điệu, cùng một mốc thời gian** (đạo diễn theo đồng hồ chung: mọi nhân vật đặt `action.time` như nhau mỗi khung hình); **tốc độ clip = BPM/120 × 1.3** (`DANCE_SPEED = 1.3`, nhảy nhanh hơn 30%) — clip gốc 120 BPM (4s = 8 phách), nhạc 140 BPM → tổng tốc độ **1.517×**; thời gian clip trôi 0.65s mỗi phách nhạc nên **luôn khớp phách**. Mỗi điệu chỉ **1 vòng** (`DANCE_LOOPS = 1`) rồi đổi ngay sang điệu kế tiếp, chuyển mượt 0.16s (`crossfade`); **thứ tự 7 điệu đổi theo 4 vòng xoay** (`DANCE_ORDERS`, không lặp điệu liền kề kể cả lúc sang vòng) → một vòng 7 điệu chỉ ≈ 23s ở 140 BPM, không còn cảnh lặp mãi một động tác. Đồng hồ vũ đạo chạy mượt theo thời gian thực rồi bám nhẹ về `audio.currentTime` (PLL, lệch nhỏ kéo về từ từ, lệch &gt; 0.9s mới bám lại ngay) nên **không giật khi nhạc đệm/buffer**, nhạc chững tạm thời nhân vật vẫn nhảy tiếp. Người vào giữa buổi tự khớp nhịp với mọi người. Chân luôn chạm đúng mặt sàn từng khung hình (thuật toán `it()` của mix.js), có bóng blob nhẹ thay shadow map. *(Kho động tác mở rộng của web — `/api/dance/catalog`, `/api/dance/next_smooth`… — hiện trả 403 “tạm bảo trì hoặc sắp ra mắt” nên chưa lấy thêm được; khi web mở kho đó có thể mirror bổ sung.)*
  - **Tích hợp TOÀN BỘ vũ điệu từ `game-audition-live` (Au Mobile + Au2) — 27 vũ điệu xoay vòng tự động** (`scripts/build-dances.mjs` → `public/static/dances/`, 44 GLB · ~30 MB · manifest thời lượng):
    - **Au Mobile (12 clip)**: 6 điệu `beethoven`, `crooked`, `growl`, `happy`, `timber`, `timber_double` — mỗi điệu có bản nam (`_b`) và nữ (`_g`).
    - **Au2 đơn (12 clip)**: `boxibo`, `ungquachung`, `growl`, `timber`, `boliqiu`, `shakeit` — bản `_bo` (nam) / `_nu` (nữ), tách từ `a2_bo_dances.glb` / `a2_nu_dances.glb`.
    - **Au2 đôi (8 clip)**: `boliqiu`, `leavethedoor`, `shakeit`, `xuewu` bản `_bo`/`_nu` — **chế độ Nhảy đôi nam–nữ dùng thật 1 trong 4 vũ điệu đôi** (nam nhảy bản bo, nữ nhảy bản nu, đồng bộ cùng mốc thời gian) thay cho clip studio cũ; cặp cùng giới vẫn dùng clip studio `LISA_Lalisa_01`.
    - **Au2 biểu cảm (8 clip)**: `sajiao`, `kaixin`, `baifo`, `zoukai` bản nam/nữ, chèn vào vòng xoay như điệu ngắn (~6,9s).
    - **Finish (4 clip)**: 2 động tác chiến thắng thật `chien_thang_xm_shengli` (2–3,83s) và `quan_quan_guanjun` (2,83–3,13s) bản nam/nữ — chế độ **Finish** chọn ngẫu nhiên 1 động tác, mỗi nhân vật nhảy bản theo giới tính, lặp lại trong 18s.
    - **Cách làm (retarget chuẩn)**: skeleton nguồn (Bip01 35 xương / Bip001 68 xương) có rest-pose & trục xương khác rig AU3D (Bip01 24 xương) nên không copy track thô (sẽ quay ngang/sai dáng). `build-dances.mjs` đọc rest-pose nguồn (`dance_*.glb` hoặc `au2/chars/nu|nam_01_newbie.glb`) và rig đích (`assets-cache/raw/r/rig_female|male.glb`), tính **world rotation delta** `D = W_src(t) × inv(W_src_rest)` → áp lên rest đích `W_tgt = D × W_tgt_rest` → quy về local cho 24 xương Bip01 (bỏ ngón tay/áo váy), lấy mẫu **15fps** (bớt 1 nửa keyframe), root translation giữ biên độ 0.42× (Finish căn giữa ngang), xuất GLB animation-only gọn nhẹ. Clip nguồn dài 78–278s được cắt thành **slot 56 phách (~24s ở 140 BPM)**; mỗi vòng xoay đổi thứ tự (`rot = cycle×7 mod N`) và **đổi đoạn bắt đầu** của vũ điệu dài để xem hết bài; clip tải **lazy + preload trước vũ điệu hiện tại & kế tiếp** (cache theo `id:giới_tính`, chưa tải xong tạm nhảy điệu studio). Vòng xoay gồm **7 điệu studio gốc + 20 vũ điệu mới = 27** (xen kẽ studio với vũ điệu mới). Debug/kiểm thử: `window.__stageEngine.getDanceList()`, `window.__stageEngine.setForcedDance('a2s_boxibo')` (ép nhảy 1 vũ điệu), `setForcedDance(null)` trả lại lịch tự động. Build lại: `node scripts/build-dances.mjs` (đọc `../game-audition-live/assets`). Finish đứng giữa sân theo số người (1–4 người căn giữa, không lệch trái).
  - **Nhạc nền & bắt nhịp** (Admin → Màn hình LIVE → card “🎵 Nhạc nền & vũ đạo”):
    - **Bài MẶC ĐỊNH**: `public/music/nhac-remix-tiktok-2027.mp3` — *“Nhạc Remix TikTok 2027 — Top 20 Nhạc Hot TikTok (Ness Remix)”* (bản gốc 256 kbps 87 MB đã chuẩn hoá loudness −16 LUFS, 44.1 kHz, 112 kbps còn **38 MB**, dài 47:44, có ID3). Cấu hình mặc định: `source: 'file'`, `track: '/music/nhac-remix-tiktok-2027.mp3'`, `enabled: true`, **`bpm: 140`** (đã đo tempo bài remix ≈ 140 BPM bằng phân tích onset để vũ đạo khớp phách).
    - **Nguồn nhạc**: `file` — kho nhạc trong máy (`public/music/*.mp3` có sẵn: bài remix mặc định + `homeland-zither.mp3`; và bài admin **tải lên từ máy** lưu ở `data/music/`, phát tại `/music/up/<tên>`, hỗ trợ Range để tua); `builtin` — beat synth WebAudio “AU3D Beat” theo BPM hoặc `Homeland Zither`; `youtube` — **DANH SÁCH nhiều link YouTube** (textarea, mỗi dòng 1 link watch / youtu.be / shorts / live / ID; phát **lần lượt**, hết bài này tự sang bài kế, hết danh sách quay lại bài đầu; video lỗi/chặn nhúng **tự bỏ qua** sang bài kế; tất cả lỗi → tự chuyển beat nội bộ); `url` — link mp3/ogg/m4a trực tiếp; `off`.
    - **Tải nhạc từ máy** (khi nguồn `file`): chọn tệp mp3 / m4a / ogg / wav / flac (tối đa 150 MB) → **“⬆️ Tải lên & chọn”** (`POST /api/admin/music/upload?name=…`, theo dõi tiến độ), tự chọn bài vừa tải, bấm **“💾 Lưu nhạc nền”** để phát ngay trên `/stage`. Có nút **“🗑 Xoá bài đã tải”** (`DELETE /api/admin/music/up/<tên>`). API kho nhạc: `GET /api/admin/music`. Lưu ý Render Free có ổ đĩa tạm thời → tệp trong `data/music/` mất khi service khởi động lại; tệp trong `public/music/` (như bài mặc định) luôn còn.
    - Chỉnh BPM, âm lượng, bật/tắt “vũ đạo bám theo nhạc”. Khi nhạc đang phát (bài trong kho / YouTube / link / beat), mọi nhân vật nhảy theo đúng thời gian của nhạc và sàn/đèn **nhấp sáng theo từng phách** (beat pulse tính từ `pos × BPM / 60`). Tệp nhạc lỗi → tự chuyển beat nội bộ. Trình duyệt chặn tự phát → hiện nút **“🎵 Bấm để bật nhạc”** (OBS Browser tự phát, không cần bấm). Badge nhỏ góc dưới trái hiển thị bài đang phát (vd `♪ Nhạc Remix TikTok 2027 (Ness Remix)` hoặc `♪ YouTube 1/5 · id`).
  - **Tối ưu hiệu năng chống đơ/giật**: renderer tắt `antialias` + `stencil`, tắt shadow map (thay bằng bóng blob canvas dưới chân); **bắt đầu render ở 0.85 độ phân giải** (nhẹ hơn 28% pixel, vẫn nét trên OBS) rồi **tự điều chỉnh mỗi ~0,75s** (`PERF_WINDOW = 45` khung): trung bình &gt; 18/20/26 ms → hạ ngay 0.06/0.10/0.16 (sàn **0.55**), mượt đều &lt; 16.95 ms → nâng dần lên tối đa 1.0; bỏ qua lúc đang tải model; **đã bỏ toàn bộ `backdrop-filter: blur()`** trên bảng tên / pill / badge / khung hàng chờ (nguyên nhân gây tụt FPS nặng trong OBS/CEF vì phải đọc lại nền WebGL mỗi khung hình); **debug state (`__danceState`, `__stageFx`) chỉ cập nhật 5 lần/giây** thay vì tạo object mới mỗi khung hình (giảm GC gây khựng); cache model phía trình duyệt tăng lên **320 mục** (không evict/dispose model đang dùng khi đổi đồ); phản hồi `/api/m|r|a` có `Cache-Control: private, max-age=600` + client `cache: 'default'`; không dựng lại DOM bảng tên / hàng chờ mỗi lần state LIVE cập nhật. Debug: `window.__stagePerf = { avgMs, renderScale }`.
  - **Bố cục sân khấu**: 1 người đứng giữa (CENTER, có vương miện), 2–3 người xếp cánh, 4–8 người xếp thành các hàng so le kiểu đội hình nhảy; đông người thì nhân vật tự nhỏ lại cho khỏi che nhau. Bảng tên (tên + mã đồ + LV) bay theo đầu nhân vật, nâng theo hàng để không đè nhau.
  - **Tương tác**: bình luận `#MÃ` → nhân vật xuất hiện với hiệu ứng pop + nhảy cùng đội hình; quà → nhân vật nhảy bật lên, nháy mắt cười + loé sáng + pháo giấy + tim bay; thả tim → tim bay; vào phòng → banner chào; hiệu ứng thủ công từ Admin → banner + pháo giấy.
  - **Tích hợp ĐẦY ĐỦ chức năng mục Hướng dẫn chơi (`/huong-dan`, `/bang-ten-vong-chan`, `/san-party`) vào game LIVE**:
    - **Lệnh bình luận**: `nam`/`nu` (lên sàn, đổi nam–nữ), `#MÃ` (mặc bộ đồ theo mã), `@tên bạn` (chọn bạn nhảy cùng — dùng cho ảnh đôi / nhảy đôi / video đôi), `bt <mã>` (72 **bảng tên** — dùng đúng bộ theme `fx_catalog.js` của web: màu viền/nền/chữ + icon motif, áp CSS `--pc1/--pc2/--pbg` lên bảng tên DOM), `vc <mã>` / `vc tat` (72 **vòng chân** 3D — dùng lại `createVipFootRing` trong `public/static/rings.js` của web, gắn dưới chân nhân vật, xoay + nhấp theo phách; mỗi khung hình bù `group.position.y = (0.018 − root.y) / scale` vì rig có gốc ngang hông bị nâng ~0.52m → vòng luôn nằm **sát mặt sàn dưới bàn chân**, không trôi lên đầu gối và không bay theo khi nhân vật nhảy), `pt <mã sân>` (chọn sân Party trước khi mở — nhận đủ 31 sân au3d.live + 7 sân au06), `led <lời chúc>` (ghi lời nhắn LED trước; gõ `led` trống = 15 điểm hạ màn LED; quà **Hoan hô!** cũng hạ màn LED với lời nhắn đã ghi), `random` (bộ đồ ngẫu nhiên miễn phí).
    - **Hệ thống điểm** (lưu theo người chơi trong phiên, hiện ⭐ cạnh bảng tên): **150 tim = 1 điểm**, **chia sẻ LIVE = 1 điểm mỗi 10 phút**, tối đa **300 điểm**, nghỉ **7 ngày về 0**. Lệnh điểm đúng bảng Hướng dẫn: `zoom` (−1đ, cận cảnh 4s), `doi bo` (−1đ), `doi toc` (−1đ), `deo canh` (−1đ), `finish` (−5đ, Finish 18s tối đa 4 người), `anh don` (−5đ, ảnh đơn 2K), `anh doi` (−5đ, ảnh đôi 2K), `nhay doi` (−10đ, nhảy đôi 40s), `trio` (−10đ, nhảy ba 40s), `dj` (−10đ, đứng bàn DJ 90s), `anh phong` (−10đ, ảnh cả phòng 2K), `led` (−15đ), `video` (−20đ, quay video 1 người 20s), `video doi` (−20đ, video đôi 20s), `center` (−30đ, đổi vị trí Center), `party` (−100đ, mở Party 2 phút). Thiếu điểm → chỉ báo cần bao nhiêu điểm, không trừ.
    - **Bảng quà 21 loại** (nhận cả tên tiếng Việt theo Hướng dẫn lẫn tên tiếng Anh thường gặp của TikTok: `Rose`, `TikTok`, `GG`, `Thumbs Up`, `Glow Stick`, `Love You`, `Agree`, `Ice Cream Cone`, `Birthday Cake`, `Finger Heart`/`Hand Hearts`, `OK`, `Peach`, `Four Leaf Clover`, `Rosa`, `Coffee`, `Lucky Pig`, `Cheering`/`Clap`, `Perfume`, `Little Kiss`, `Doughnut`, `Heart Me`; quà lạ có giá trị **≥ 99 xu tự mở Party** như Hướng dẫn): Hoa hồng (zoom) · TikTok (đổi cả bộ) · GG (tóc) · Đỉnh (mặt) · Que phát sáng (áo) · Yêu bạn (quần/váy) · Tán thành (giày) · Kem ốc quế (cánh 3D) · Bánh sinh nhật (đổi nam/nữ — dựng lại rig đúng giới tính) · Bắn tim (Finish 18s, tối đa 4 người) · OK (ảnh đơn 2K) · Quả đào (ảnh đôi 2K) · Cỏ bốn lá (nhảy đôi 40s) · Rosa (nhảy ba 40s) · Cà phê phin (bàn DJ 90s — gắn model slot `dj` trong catalog rồi tự gỡ sau 90s) · Chú heo may mắn (ảnh cả phòng 2K) · Hoan hô! (màn LED có lời nhắn) · Nước hoa (video 1 người 20s) · Nụ hôn nhỏ (video đôi 20s) · Bánh vòng (Center) · Thả tim (Party 2 phút). Quà không khớp tên + &lt; 99 xu → banner quà chung như cũ. Quà cộng thêm xu/XP. Danh sách quà dùng chung ở `GIFT_GUIDE` (`backend/lib/live.mjs`) + API `GET /api/live/gifts`.
    - **Hiệu ứng trên `/stage`**: `zoom` khóa camera cận cảnh nhân vật; `finish` mọi người trong nhóm nhảy điệu riêng `ClubGroove_W06` nhanh 1.35×, còn lại lùi ra sau; `nhay doi`/`trio` đưa 2–3 nhân vật ra trước giữa, camera **duo** (trio lùi rộng 1.32×), nhảy `LISA_Lalisa_01`/`AESPA_NextLevel_01` 1.2×; `dj` nhân vật ra bàn DJ phía sau giữa, nhảy `d_djmotion`, camera chính diện; `center` server đưa nhân vật lên đầu danh sách → layout Center + vương miện; `party` đổi cả sân sang sân Party đã chọn trong **2 phút** (server giữ `state.party`, `state.scene` = sân Party, hết giờ tự về sân cũ; chủ Party đứng giữa trên **bục tròn phát sáng** dưới chân, người khác lùi ra xung quanh, overlay 🎉 PARTY hiện tên + đồng hồ đếm ngược); màn **LED** chữ chạy phát sáng; **chụp ảnh 2K** (1080×1920) composite thanh chú thích AU3D.LIVE rồi upload; **quay video 20s** bằng `canvas.captureStream()` + `MediaRecorder` (WebM 1080×1920, hiện badge ● REC + đồng hồ, tự upload khi xong). Hàng đợi tác vụ ảnh/video không chồng nhau.
    - **Hàng chờ chế độ & chế độ ghép đôi (kiểu app)**: mọi chế độ có thời lượng (zoom 4s · finish 18s · ảnh đơn/đôi/cả phòng · video 20s · nhảy đôi/ba 40s · bàn DJ 90s · LED · center · đổi đồ/nam-nữ) giờ **xếp hàng chạy lần lượt**, mỗi lượt có đếm ngược và thanh tiến trình; lượt sau tự bắt đầu sau lượt trước ~0,35s. Server giữ `activeFx` + `fxQueue` + `pairing` và trả trong `state.modeQueue = { active, queue, pairing }`. **Chế độ đôi** (`nhay doi` / `Cỏ bốn lá`, `anh doi` / `Quả đào`, `video doi` / `Nụ hôn nhỏ`): nếu đã chọn `@tên bạn` (đang trên sàn) thì vào hàng chờ ngay; nếu chưa chọn thì vào **chờ ghép cặp** — hiện khung “💞 NHẢY ĐÔI / ẢNH ĐÔI · chờ ghép cặp”, “@user (Nữ) · Chờ 1 bạn Nam ghép cặp”; khi có người **khác giới** gửi cùng chế độ đôi → tự ghép thành cặp (`pair_matched`, banner + pháo giấy) và đưa vào hàng chờ với 2 người. Trên `/stage` góc dưới phải có 3 khung kiểu app: **🎬 chế độ đang chạy** (kèm `còn Xs` + progress), **💞 chờ ghép cặp**, **🎬 HÀNG CHỜ** (danh sách `▶ @user [Nhãn]`), dưới nữa là “⏳ Chờ lên sàn” (chỉ hiện khi có người chờ suất). Nhân vật rời sàn sẽ tự xoá khỏi pairing/hàng chờ. Admin → Nhân vật & Sân khấu có thêm khối **🎛 Hàng chờ chế độ** + nút **⏭ Bỏ qua chế độ hiện tại** (`POST /api/admin/live/fx/skip`) và **🧹 Xóa hàng chờ chế độ** (`POST /api/admin/live/fx/clear`).
    - **Kho Ảnh chụp / Video**: ảnh lưu `data/media/photos/*.jpg` (2K), video lưu `data/media/videos/*.webm`; API `POST /api/live/media?kind=photos|videos&mode=…&nickname=…&uniqueId=…` (màn hình LIVE gửi lên), `GET /api/live/gallery?kind=photos|videos` (công khai), file phục vụ tại `/media/live/<photos|videos>/<tên>`; trang thư viện **`/gallery`** (chọn Ảnh chụp / Video, tải về, xem) và tab Admin **📸 Ảnh & Video** (xem, tải về, xoá). Lưu ý Render Free có ổ đĩa tạm nên ảnh/video sẽ mất khi service khởi động lại.
    - **Admin → Nhân vật & Sân khấu → card “🧪 Thử chức năng theo Hướng dẫn”**: nhập tên + TikTok ID, nút *Lên sàn*, *Thả tim ×150 (+1đ)*, *Chia sẻ LIVE (+1đ)*, *Cộng đủ 300 điểm*, *Kết thúc Party*, ô gõ lệnh bất kỳ + *Gửi lệnh*, chọn quà + *Tặng quà*; **bảng 21 nút quà “Quà tặng → chức năng”** (bấm là tặng thử ngay, vd `🌹 Hoa hồng (1 xu) → Zoom cận mặt nhân vật`, `🎵 TikTok (1 xu) → Đổi cả bộ đồ`, `🍦 Kem ốc quế → Đeo cánh 3D`…) và **23 chip lệnh thử nhanh**; danh sách nhân vật hiện thêm ⭐ điểm, 🏷️ bảng tên, 💫 vòng chân, 💞 bạn nhảy. API mới: `GET /api/live/themes` (72 mẫu từ `data/fx-themes.json`), `GET /api/live/gifts` (bảng 21 quà), `POST /api/admin/live/party/end`, `POST /api/admin/media/remove`.
    - **Bật/tắt nhạc trong khối “🎛 Điều khiển màn hình”** (Admin → Màn hình LIVE): checkbox **🔊 Bật nhạc nền trên sàn LIVE** (đồng bộ 2 chiều với ô trong card Nhạc nền) + nút **🔇 Tắt nhạc ngay / 🔊 Bật nhạc ngay** áp dụng tức thì (`POST /api/admin/live/settings { music: { enabled } }`, không cần lưu cả form) + trạng thái “Nhạc đang BẬT/TẮT”. **Bản xem trước trong Admin luôn tắt tiếng** (`/stage?preview=1` → `Music` nhận `muted: true`, vẫn phát & đồng bộ vũ đạo nhưng âm lượng 0, badge hiện `· 🔇 (xem trước)`) — chỉ OBS / tab LIVE mới phát nhạc, tránh 2 nguồn nhạc chồng nhau. Khi tắt nhạc, `Music.apply` dừng ngay audio/YouTube/beat synth.
  - Khung giao diện gọn: header thương hiệu + LIVE + người xem, tiêu đề/phụ đề, banner hiệu ứng, khung **hàng chờ** ở góc dưới phải (bật/tắt trong Admin). **Đã bỏ khung bình luận LIVE và khung "Phiên LIVE" (thống kê) khỏi màn hình** — bình luận vẫn được xử lý ngầm để đưa nhân vật lên sàn.
  - Bản 2D thẻ nhân vật cũ vẫn giữ ở `backend/stage/legacy-2d.html` để tham khảo.
  - Lần đầu mở một nhân vật mới, trình duyệt tải các món đồ chưa có (server tự lấy từ au3d.live nếu bật `originAssets` hoặc trả món rỗng nếu offline) — sau đó nằm trong cache trình duyệt + `assets-cache/`.

---

## 4. Admin `/admin` — hướng dẫn sử dụng

Đăng nhập bằng tài khoản trong `config.json` (mặc định `admin` / `admin123`).

| Tab | Chức năng |
| --- | --- |
| **📊 Tổng quan** | Thẻ trạng thái (kết nối TikTok, người xem, nhân vật trên sân, kim cương/quà), kết nối nhanh, thống kê phiên (bình luận, tim, theo dõi, chia sẻ, vào phòng), **thử nhanh** mọi loại sự kiện không cần LIVE, feed sự kiện, link nhanh kèm nút chép. |
| **🎵 TikTok LIVE** | Nhập username kênh đang LIVE (không cần `@`) + Euler Stream API key (tuỳ chọn) → **Kết nối LIVE** / **Ngắt kết nối**; xem trạng thái, username, người xem, thời điểm bắt đầu, thời gian thử lại, lỗi gần nhất, nhật ký sự kiện. |
| **📺 Màn hình LIVE** | Xem trước 9:16 ngay trong admin (iframe `/stage`), link cho OBS (nút chép, nút dùng localhost), chọn **sàn diễn** (sàn mix + 31 sân Party 3D + 7 sàn au06 + 6 Party FX + 172 bệ đứng au06), **góc quay camera** kiểu au06 (tự động / front / wide / side / face / duo / back), số nhân vật tối đa, tiêu đề/phụ đề, bật/tắt người xem/hàng chờ, **bình luận/vào phòng/tặng quà tự lên sàn**, thời gian tự rời sân, nút **Dọn sạch sân**. Card **🎵 Nhạc nền & vũ đạo**: nguồn nhạc (beat nội bộ / bài trong máy / link YouTube / link mp3), BPM, âm lượng, “vũ đạo bám theo nhạc”. |
| **📸 Ảnh & Video** | Kho ảnh 2K / video 20s do màn hình LIVE chụp & quay (từ lệnh `anh don`, `anh doi`, `anh phong`, `video`, `video doi` hoặc quà OK / Quả đào / Chú heo may mắn / Nước hoa / Nụ hôn nhỏ): xem, tải về, xoá; link mở trang thư viện công khai `/gallery`. Card **🧪 Thử chức năng theo Hướng dẫn** ở tab Nhân vật & Sân khấu để test từng lệnh / điểm / quà / Party. |
| **🕺 Nhân vật & Sân khấu** | Thêm nhân vật thủ công (tên, TikTok ID, mã đồ tuỳ chọn, giới tính); danh sách nhân vật trên sân (LV, XP, xu, tên bộ đồ) kèm nút **Mời rời**; hàng chờ kèm nút **Lên sân**; gửi bình luận/quà/vào phòng/hiệu ứng thử. |
| **#️⃣ Mã đồ** | Tìm kiếm, chép mã, xem loại (đơn/bộ đôi), TikTok ID, lượt xem, thời gian tạo; xoá mã. |
| **🌐 Cài đặt Website** | **Clone toàn bộ cài đặt của au3d.live** (xem §10): thương hiệu, hero (eyebrow/tiêu đề/mô tả/**ảnh hero_img_url**), TikTok handle, banner LIVE + popup + người xem + lời nhắn, thanh thông báo, **bảo trì**, **tester_access / tester_mode**, trạng thái 8 tab, trạng thái **15 ô đồ (slot_states)**, cấu hình **FX** (open_beta, paid_mode, giờ dùng thử, giá, VIP, liên hệ, support_handle). Lưu là trang chủ + API đổi ngay (không cần khởi động lại). |
| **📦 Cập nhật code** | Upload **ZIP** hoặc **file đơn** vào `public/` (tự backup file cũ vào `data/backups/<thời-gian>/`, chặn ZIP-slip), nút **Đồng bộ lại từ au3d.live** (giao diện / danh mục / tài nguyên lõi — chạy nền, xem nhật ký), đổi mật khẩu admin. |

### Quy trình lên LIVE điển hình

1. Mở TikTok trên điện thoại → phát LIVE từ tài khoản của bạn (VD `@tenkenh`).
2. Vào **Admin → TikTok LIVE** → nhập `tenkenh` → **Kết nối LIVE**. Khi trạng thái chuyển "Đang LIVE" là hệ thống đã nhận bình luận/quà/tim.
3. Trong **OBS / TikTok LIVE Studio**: thêm nguồn **Browser** → URL `http://localhost:8080/stage` → kích thước **1080×1920**.
4. Khán giả vào web (nếu bạn mở máy cho mạng LAN: `http://<IP-máy>:8080/`), mix đồ → **Tạo mã LIVE** → bình luận `#MÃ` trên LIVE → nhân vật 3D mặc đúng bộ đồ đó bước lên sàn nhảy `/stage` và nhảy theo nhạc.
5. Tinh chỉnh cảnh nền, tiêu đề, số suất trong **Admin → Màn hình LIVE**.

> Nếu không có TikTok LIVE để thử, dùng các nút **Thử nhanh** ở tab Tổng quan hoặc tab Nhân vật: `random`, `#MÃ`, tặng quà, thả tim, hiệu ứng…

### Lưu ý khi kết nối TikTok
- `tiktok-live-connector` cần kênh **đang thực sự LIVE** và username đúng; nếu bị giới hạn ký kết nối (Euler Stream) hãy thêm **API key** (lấy tại eulerstream.com) vào ô API key.
- Server chỉ đọc dữ liệu công khai của LIVE, không đăng nhập, không gửi bình luận/quà.
- Nếu kênh chưa lên sóng, admin hiện "Chờ lên sóng" và tự thử lại mỗi 15 giây; khi kết nối được sẽ tự chuyển "Đang LIVE".

---

## 5. Đồng bộ & tài nguyên (tự động / thủ công)

```powershell
node scripts/setup.mjs                 # tất cả (bỏ qua phần đã có)
node scripts/mirror-site.mjs           # chỉ giao diện tĩnh  (~20 MB, vài giây)
node scripts/mirror-data.mjs           # chỉ dữ liệu         (~30–40 MB JSON, vài phút vì bị giới hạn tốc độ)
node scripts/mirror-assets.mjs --core  # tài nguyên lõi: rig + đồ khởi đầu + thumb (~150 MB, 1–3 phút)
node scripts/mirror-assets.mjs --thumbs# toàn bộ ~68k ảnh thu nhỏ (~300–500 MB)
node scripts/mirror-assets.mjs --models# toàn bộ model 3D (RẤT lớn — nhiều GB, tuỳ chọn)
```

- `mirror-data.mjs` có resume theo từng bảng; bị 429 sẽ tự nghỉ `Retry-After` (hoặc 20s) rồi làm tiếp. Có thể chỉnh tốc độ: `MIRROR_RPS=2`.
- `--only config,extras | catalog | subs | couples` để chạy từng phần.
- **Không bắt buộc tải hết model**: khi người dùng chọn món nào trên web, server tự tải model món đó từ origin (nếu còn bật `originAssets`) và cache lại — giống cơ chế của backend au06 trước đây. Nếu bạn muốn bản offline 100%, hãy chạy `--all` (cần nhiều GB đĩa) hoặc dùng web một thời gian để cache dần rồi đặt `"originAssets": false`.
- Nếu au3d.live có mẫu đồ / giao diện mới: bấm **Đồng bộ lại** trong Admin (hoặc chạy lại `mirror-data.mjs --only catalog,subs` …) — dữ liệu mới ghi đè file snapshot, mã đồ và tài khoản của bạn trong `data/db.json` **không bị ảnh hưởng**.

### Cấu hình (`config.json`)

```json
{
  "port": 8080,
  "host": "0.0.0.0",
  "origin": "https://au3d.live",
  "originAssets": true,
  "admin": { "user": "admin", "pass": "admin123" }
}
```

Biến môi trường ghi đè: `PORT`, `HOST`, `AU3D_ORIGIN`, `AU3D_ORIGIN_ASSETS=0|1`, `ADMIN_USER`, `ADMIN_PASS`.

Biến cho script mirror: `MIRROR_RPS` (mặc định 3), `MIRROR_CONCURRENCY` (3).

---

## 6. Upload code & triển khai lên server khác

### 6.1. Upload qua Admin (không cần SSH)

Tab **Cập nhật code** → chọn file `.zip` chứa code web mới (có thể để ở gốc zip: `index.html`, `static/...` hoặc trong `public/`) → **Upload & áp dụng ngay**. File cũ được sao lưu vào `data/backups/<timestamp>/`. Với file đơn (`.html .js .css .json`), nhập "thư mục đích" (vd `static`) rồi upload — file được ghi vào `public/static/<tên file>`.

### 6.2. Đóng gói mang sang VPS / máy khác

```powershell
node scripts/pack.mjs            # → dist/au3d-server-<YYYYMMDD-HHmm>.zip (gồm code + public + data, KHÔNG gồm node_modules/assets-cache)
```

Trên server đích (Linux, Node ≥ 20):

```bash
unzip au3d-server-*.zip -d au3d-server && cd au3d-server
npm install --no-audit --no-fund
node scripts/setup.mjs        # tải bù public/data/asset lõi nếu gói thiếu
PORT=8080 node backend/server.mjs
# chạy nền: pm2 start backend/server.mjs --name au3d   (hoặc systemd)
```

- Mở cổng 8080 trên firewall / router nếu muốn truy cập từ Internet; nên đặt sau reverse proxy (Nginx/Caddy) có HTTPS khi public, và **đổi mật khẩu admin**.
- `assets-cache/` không nằm trong gói pack: server tự tải lại khi cần (hoặc copy nguyên thư mục `assets-cache/` sang nếu muốn mang theo cache).
- Có thể đặt `"originAssets": false` trên server public để chỉ phục vụ tài nguyên đã cache.

---

## 7. Xử lý sự cố

| Hiện tượng | Cách xử lý |
| --- | --- |
| Trang chủ hiện "Đang khởi tạo Phòng Mix 3D…" mãi | Kiểm tra log server: các request `/api/m/...`, `/api/r/...` báo 404/429? Origin đang giới hạn tần suất → chờ 20–60s rồi tải lại; hoặc chạy `node scripts/mirror-assets.mjs --core`. Nếu đã tắt `originAssets` mà cache thiếu → bật lại để tải bù. |
| Ảnh mẫu / thumbnail trắng | `/api/thumb/<oid>` cần mạng để tải lần đầu; chạy `mirror-assets.mjs --thumbs` để tải sẵn. |
| Admin báo "Chưa đăng nhập admin" dù vừa đăng nhập | Server khởi động lại làm mất phiên admin (lưu trong RAM) → đăng nhập lại. |
| Kết nối TikTok báo lỗi ký / SignatureRateLimit | Thêm Euler Stream API key vào ô API key ở tab TikTok LIVE (hoặc `data/db.json → live.settings.tiktokApiKey`). |
| Kết nối TikTok báo "chưa đang LIVE" | Đúng — kênh chưa lên sóng hoặc sai username. Để trạng thái "Chờ lên sóng", hệ thống tự kết nối lại khi bạn mở LIVE. |
| `/stage` trông khác tỉ lệ trong OBS | Đặt Browser Source đúng **1080×1920** (trang tự co giãn theo khung nên khung nào cũng hiển thị, nhưng 1080×1920 cho nét nhất). |
| `npm install` bị chặn trên Windows PowerShell | Dùng `start.cmd` (gọi `npm.cmd`) hoặc `cmd /c npm install`. |
| 429 khi chạy mirror | Bình thường — script tự nghỉ và làm tiếp; giảm `MIRROR_RPS=2` nếu bị nhiều. |

---

## 8. Giới hạn đã biết / khác biệt so với bản gốc

- **Đăng nhập** đơn giản hơn bản gốc: username + mật khẩu cục bộ, không có xác minh bình luận TikTok, không gửi email khôi phục; `handle` TikTok được gán theo username.
- **Kho ảnh/video cá nhân** trống (bản gốc lưu ảnh/video do bot LIVE tạo). Ảnh/video chụp trực tiếp trong phòng mix vẫn tải về máy bình thường (xử lý phía trình duyệt).
- **Biên đạo 3D** đang trả "sắp ra mắt / bảo trì" giống trạng thái bản gốc hiện tại.
- **Premium** ở chế độ open beta, không có thanh toán.
- **Màn hình LIVE** là overlay 2D kiểu thẻ nhân vật + thông báo (không phải bot 3D nhảy như dịch vụ gốc — muốn sân khấu 3D nhảy nhót có thể tham khảo dự án `game-audition-live` trong cùng workspace).
- Server không gửi dữ liệu lên TikTok; mọi thao tác ghi (mã đồ, tài khoản, fx, cài đặt) chỉ nằm trong `data/db.json` trên máy bạn.

---

## 9. Đưa lên Internet miễn phí (deploy)

Chi tiết đầy đủ + từng bước lấy token: **[`deploy/DEPLOY.md`](deploy/DEPLOY.md)**. Tóm tắt:

| Cách | Cần gì | Kết quả |
| --- | --- | --- |
| **Render.com (khuyên dùng)** | Tài khoản GitHub (token `repo`) + Render API key (không cần thẻ) | `https://<tên>.onrender.com` — HTTPS/WSS, ngủ sau 15 phút không truy cập, ổ đĩa tạm thời |
| **Cloudflare Quick Tunnel** | Không cần gì (máy bật) | Link `https://xxx.trycloudflare.com` ngay lập tức |
| **Oracle Cloud Always Free** | Tài khoản Oracle (xác minh thẻ) + SSH | VPS 24/7, ổ cứng bền |

**Render — 1 lệnh tự động** (`scripts/deploy-render.mjs`, không cần cài git/Docker):

```powershell
cd au3d-server
$env:GITHUB_TOKEN  = "ghp_..."      # GitHub → Settings → Developer settings → Tokens (classic) → scope: repo
$env:RENDER_API_KEY = "rnd_..."     # Render → Account Settings → API Keys (Read & Write)
node scripts\deploy-render.mjs
```

Script tự tạo repo GitHub công khai (`au3d-live`) + đẩy toàn bộ code/giao diện/danh mục/cache lõi (~600 file, ~55 MB, bằng `git push` — máy chưa có git thì script tự tải Git portable MinGit ~50 MB) → tạo Web Service Render gói **Free** (Node 22, vùng Singapore, health check `/api/health`) → đặt env (`ADMIN_USER`, `ADMIN_PASS` mạnh tự sinh, `AU3D_ORIGIN_ASSETS=1`…) → chờ build → kiểm tra → in ra link web / admin / `/stage` + mật khẩu admin (lưu ở `data/deploy-info.json`; token lưu ở `data/deploy-secrets.json` — cả hai đều nằm trong `.gitignore`, không đưa lên repo).

Sau khi online, cấu hình trên Admin rồi **chốt cấu hình vào repo** (vì đĩa Render Free là tạm thời):

```powershell
node scripts\bake-state.mjs --deploy     # tự đọc deploy-info/deploy-secrets: lấy db.json từ live (bỏ users/email) → ghi data/db.json → đẩy repo → deploy lại
node scripts\deploy-render.mjs           # hoặc chỉ đẩy code mới ở máy lên + deploy lại
```

Có sẵn thêm: `Dockerfile` + `.dockerignore` (chạy bằng Docker ở bất kỳ đâu: `docker build -t au3d . && docker run -p 8080:7860 au3d`), `render.yaml` (Blueprint), `.node-version`. Endpoint kiểm tra sức khỏe: `GET /api/health`, `GET /healthz`.

---

## 10. Cài đặt clone từ au3d.live (đầy đủ)

Toàn bộ cài đặt của au3d.live được chụp về `data/` và **có thể chỉnh trong Admin → Cài đặt Website** (lưu vào `db.site` trong `data/db.json`), áp dụng ngay cho cả trang chủ lẫn API:

| Nhóm cài đặt | Nguồn gốc | Nơi áp dụng |
| --- | --- | --- |
| `brand_short`, `site_brand`, `hero_eyebrow`, `hero_title`, `hero_sub`, `hero_img_url`, `has_hero_img`, `tiktok_live_handle`, `tiktok_live_url`, `announcement{enabled,text,level,url}`, `live_session{is_live,banner_enabled,viewers,text}`, `maintenance{enabled,message}`, `tester_access`, `tester_mode`, `tab_states` / `enabled_tabs` | `/api/portal/meta` → `data/portal-meta.json` + `db.site` | `GET /api/portal/meta` (trang chủ: topbar, hero, banner LIVE, popup LIVE, thông báo, bảo trì, khoá tab) |
| `open_beta`, `paid_mode`, `free_trial_hours`, `price_vnd`, `vip_month_vnd`, `vip_perm_vnd`, `shop_banner_note`, `shop_contact_url`, `shop_contact_label`, `support_handle` (+ `signature_count`, `counts` giữ từ snapshot) | `/api/fx/config` → `data/fx-config.json` + `db.site.fx` | `GET /api/fx/config`, `GET /api/fx/user/:id` (open_beta/paid_mode/giờ dùng thử), `GET /api/premium`, `GET /api/auth/support` |
| `slot_states` 15 ô đồ (`hair, face, top, pants, shoes, set, acc_hand, acc_hair, guitar, wing, ring, pet, dj, platform, ride`), `enabled_extras{pet,dj,platform,ride}` | `/api/config` → `data/config.json` + `db.site.slots.states` | `GET /api/config` (frontend khoá/mở ô đồ; phụ kiện tự bật khi ô ở trạng thái `active`) |
| `mat-fx` (bảng hiệu ứng phát sáng vật liệu) | `/api/mat-fx` → `data/mat-fx.json` | `GET /api/mat-fx` + trang mix & sân nhảy 3D |
| Nhạc nền sân nhảy (`enabled, source, track, youtubeUrls[], youtubeUrl, url, volume, bpm, sync`) | Cài đặt riêng của màn hình LIVE | `db.live.settings.music` → `/api/live/state` → `/stage` |

- Giá trị mặc định lấy từ snapshot gốc trong `data/` (chạy `node scripts/mirror-data.mjs --only config,extras` để chụp lại từ au3d.live). Lần đầu chạy, `defaultSite()` trong `backend/server.mjs` khởi tạo `db.site` đúng theo các giá trị gốc đó; các lần sau chỉ bổ sung khoá mới, không ghi đè giá trị bạn đã chỉnh.
- Đổi cài đặt trên web live xong muốn giữ lại sau khi Render restart: `node scripts\bake-state.mjs --deploy` (đã mô tả ở §9).
