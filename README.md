# PICFLOW — Nền Tảng Quản Trị Studio & Chọn Ảnh Khách Hàng (Cloudflare Pages)

Chuyển đổi từ mô hình Studio đơn lẻ sang nền tảng **SaaS Multi-tenant Photo Selection (Picflow)** hoạt động trực tiếp trên **Cloudflare Pages**, kết hợp với **Cloudflare D1 (SQLite Edge)** và **Cloudflare R2 Object Storage**.

- **Website Live:** https://picflow.pages.dev
- **Repository:** https://github.com/TeeMediaQn/photo-select-albums
- **Tài liệu triển khai chi tiết:** Xem tại [CLOUDFLARE_GUIDE.md](CLOUDFLARE_GUIDE.md)

---

## 🌟 Phân Quyền & Các Trang Chính

### 1. Super Admin — `picflow.pages.dev/admin`
Dành cho người quản trị toàn bộ hệ thống:
- **Quản lý tất cả studio:** Xem danh sách studio toàn quốc, tìm kiếm theo tên, slug, email, số điện thoại.
- **Tạo tài khoản studio mới:** Khởi tạo tên studio, đường dẫn rút gọn (`slug`), email đăng nhập, mật khẩu, gói dịch vụ ban đầu.
- **Khóa / Mở khóa tài khoản:** Chuyển đổi trạng thái `active` và `suspended` tức thì. Khi bị khóa, studio không thể đăng nhập và khách hàng không thể mở link album.
- **Quản lý gói dịch vụ (Plans):** Thiết lập giá tiền, dung lượng lưu trữ (GB), số album tối đa cho các gói *Starter (Free)*, *Pro Studio*, *Business Max VIP*.
- **Theo dõi dung lượng (Storage Monitor):** Thống kê tổng dung lượng Cloudflare R2 toàn hệ thống và biểu đồ mức tiêu thụ dung lượng của từng studio (kèm cảnh báo khi đạt ≥80%).
- **Cấu hình hệ thống:** Quản lý kết nối Cloudflare D1/R2, CDN và nhật ký hoạt động.

### 2. Studio Admin — `picflow.pages.dev/studio-a` (hoặc `/:studio-slug`)
Dành cho quản lý của từng Studio (ví dụ: Studio A - Áo Cưới Paris):
- **Quản lý album:** Tạo mới, chỉnh sửa, đặt mật khẩu PIN bảo vệ album, số lượng ảnh tối đa khách được chọn.
- **Upload ảnh:** Tải ảnh lên bộ lưu trữ Cloudflare R2 tốc độ cao với giao diện kéo thả đa tệp (kèm thanh tiến trình upload).
- **Gửi link cho khách:** 1-Click sao chép link xem ảnh rút gọn kèm mẫu tin nhắn chuyên nghiệp gửi qua Zalo / Facebook Messenger / SMS.
- **Xem danh sách ảnh khách chọn:** Theo dõi số lượng ảnh khách đã thả tim ❤️ thời gian thực, xem ghi chú yêu cầu chỉnh sửa chi tiết từng bức ảnh của khách.
- **Xuất file cho thợ ảnh:** Copy danh sách tên file, xuất file `.txt` nhập trực tiếp vào Adobe Lightroom / Capture One để lọc ảnh trong 3 giây, hoặc tải file nén `.zip`.
- **Quản lý khách hàng (CRM):** Theo dõi danh bạ khách, ngày chụp, gói dịch vụ, ngân sách và trạng thái hợp đồng (Tư vấn -> Chuẩn bị chụp -> Đang chọn ảnh -> Đang Retouch -> Hoàn tất).

### 3. Client Portal — `picflow.pages.dev/client?studio=studio-a&album=minh-lan-dalat`
Giao diện công khai dành cho khách hàng của Studio mở link để chọn ảnh:
- Giao diện xem ảnh sang trọng, chuẩn Responsive (tối ưu tuyệt đối cho điện thoại).
- Bộ lọc ảnh theo phân cảnh (Gia tiên, Ngoại cảnh, Tiệc cưới...).
- Thả tim ❤️ chọn ảnh yêu thích, để lại ghi chú chỉnh sửa 💬.
- Xem ảnh phóng to toàn màn hình (Lightbox).
- Bộ đếm thời gian thực: *"Đã chọn: 15 / 30 ảnh"*.
- Nút *"Gửi lựa chọn cho Studio"* để chốt danh sách ảnh ngay lập tức.

---

## 🚀 Đóng Gói & Triển Khai Lên Cloudflare Pages

1. **Đóng gói dự án:**
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\scripts\build-pages.ps1
   ```

2. **Đẩy mã nguồn lên GitHub:**
   ```bash
   git add .
   git commit -m "Build Picflow Multi-tenant on Cloudflare Pages"
   git push origin main
   ```

3. **Kết nối Cloudflare Pages:**
   - Vào [Cloudflare Dashboard](https://dash.cloudflare.com/) -> **Workers & Pages** -> **Create application** -> **Pages** -> **Connect to Git**.
   - Chọn kho lưu trữ `photo-select-albums`.
   - Build output directory: `dist`
   - Tạo D1 Database (`picflow-d1`) và R2 Bucket (`picflow-photos`) theo hướng dẫn trong [CLOUDFLARE_GUIDE.md](CLOUDFLARE_GUIDE.md).
