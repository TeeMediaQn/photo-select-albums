# TEEMEDIA — Studio, RBAC & Portfolio Management

Hệ thống quản trị Studio nhiếp ảnh **TEEMEDIA** với phân quyền bảo mật giữa **01 ADMIN chính** và nhiều **USER con**, quản lý Album (tải ảnh trực tiếp & Google Drive), Portfolio công khai và gửi link chọn ảnh cho khách hàng.

## Các trang & đường dẫn chính

- **`/login`** ([login.html](login.html)) — Cổng đăng nhập nội bộ (hoặc khởi tạo tài khoản ADMIN đầu tiên khi DB trống). Không hiển thị đăng ký tự do.
- **`/admin`** ([admin.html](admin.html)) — Dashboard quản trị ADMIN & Nhật ký hoạt động (`audit_logs`).
- **`/admin/users`** ([admin-users.html](admin-users.html)) — Tạo, sửa, đặt lại mật khẩu, khóa/mở khóa, xóa, tìm kiếm & lọc tài khoản USER con.
- **`/admin/permissions`** ([admin-permissions.html](admin-permissions.html)) — Ma trận 7 quyền chi tiết (`view_album`, `create_album`, `edit_album`, `delete_album`, `upload_photo`, `download_photo`, `manage_customers`).
- **`/admin/albums`** ([admin-albums.html](admin-albums.html)) — Quản lý toàn bộ album, tải ảnh lên máy chủ và cấp quyền cho từng USER vào album.
- **`/dashboard`** ([dashboard.html](dashboard.html)) — Dashboard cá nhân cho USER.
- **`/my-albums`** ([my-albums.html](my-albums.html)) — Không gian album được cấp quyền của USER.
- **`/profile`** ([profile.html](profile.html)) — Thông tin cá nhân, quyền hạn hiện tại, đổi mật khẩu và nhật ký cá nhân.
- **`/`**, **`/portfolio`**, **`/albums`**, **`/studio-*`** — Trang Setup Portfolio, Portfolio công khai, Hợp đồng, Hóa đơn, Thợ chụp, Khách hàng và Báo cáo.

## Chạy cục bộ trên Windows & Triển khai Hosting

1. **Chạy local server full-stack (PowerShell, không cần cài thêm phần mềm):**
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\backend\server.ps1
   ```
   Truy cập `http://127.0.0.1:5500/login`.
2. **Xem hướng dẫn tạo ADMIN đầu tiên & triển khai PHP Hosting / Nginx / Bảo mật tại:** [DEPLOY_HOSTING.md](DEPLOY_HOSTING.md).
3. **Đóng gói bản tĩnh:**
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\scripts\build-pages.ps1
   ```
