# Hướng dẫn cài đặt ADMIN đầu tiên & Triển khai Hosting — TEEMEDIA Studio

## 1. Kiến trúc hệ thống & Bảo mật
Hệ thống sử dụng mô hình **Frontend + Backend thực (PHP 8.1+ & SQLite PDO)** kết hợp quy tắc:
- **01 tài khoản ADMIN chính** và nhiều **USER con** do ADMIN trực tiếp cấp.
- **Không cho phép tự đăng ký công khai**, không dùng `localStorage` để xác thực hoặc lưu quyền.
- Mật khẩu băm bằng `password_hash(..., PASSWORD_DEFAULT)` (Bcrypt/Argon2 trên PHP) hoặc `PBKDF2-HMAC-SHA256` (30.000 vòng trên PowerShell Server cục bộ).
- Phiên đăng nhập quản lý bằng cookie **HttpOnly + SameSite=Lax**, bảo vệ **CSRF Token**, tự khóa tạm **15 phút** khi nhập sai quá **5 lần**, và ghi đầy đủ **Nhật ký hoạt động (Audit Log)**.
- Thư mục `data/` (`photo_select.sqlite`, `uploads/`, `config.json`) bị chặn truy cập trực tiếp qua HTTP bởi `.htaccess`; ảnh upload chỉ được phục vụ qua `photowedding/app.php?media_photo=<id>` sau khi Backend kiểm tra quyền.

---

## 2. Hướng dẫn tạo tài khoản ADMIN đầu tiên

### Cách A: Khởi tạo trực tiếp trên trình duyệt (Khuyên dùng khi mới deploy)
1. Khi cơ sở dữ liệu chưa có tài khoản ADMIN nào, mở đường dẫn `/login`.
2. Hệ thống tự nhận diện trạng thái cài đặt lần đầu và hiển thị form **Tạo tài khoản ADMIN đầu tiên**.
3. Nhập Tên Studio/Admin, Tên đăng nhập, Email và Mật khẩu mạnh (tối thiểu 8 ký tự).
4. Sau khi tạo xong, hệ thống tự đăng nhập vào `/admin` và **khóa vĩnh viễn** màn hình tạo ADMIN lần đầu.

### Cách B: Tạo bằng dòng lệnh (CLI bảo mật cao hơn)
- **Trên PHP Hosting / VPS (SSH):**
  ```bash
  php photowedding/app.php init-admin "TEEMEDIA Studio" "admin" "admin@tenmien.vn" "MatKhauManh@2026"
  ```
- **Trên Windows Local (PowerShell):**
  ```powershell
  powershell -ExecutionPolicy Bypass -File .\scripts\create-admin.ps1 `
    -Name "TEEMEDIA Studio" -Username "admin" -Email "admin@tenmien.vn" -Password "MatKhauManh@2026"
  ```

---

## 3. Hướng dẫn triển khai lên Hosting thực tế (cPanel / DirectAdmin / VPS)

> **Lưu ý về GitHub Pages:** GitHub Pages chỉ chạy file tĩnh nên **không thể kiểm tra phân quyền bảo mật phía Backend**. Để chạy đầy đủ đăng nhập, phân quyền và quản lý USER, hãy triển khai toàn bộ mã nguồn lên Hosting PHP 8.1+ hoặc VPS.

### Bước 1: Yêu cầu máy chủ
- **PHP >= 8.1** đã bật extension `pdo_sqlite`, `fileinfo`, `mbstring`, `json`.
- **Apache (`mod_rewrite` bật, `.htaccess` có hiệu lực)** hoặc **Nginx**.
- Quyền ghi (`755` / `775`) cho thư mục `data/` (để lưu SQLite và ảnh upload trong `data/uploads/`).

### Bước 2: Upload mã nguồn & cấu hình bảo mật
1. Upload toàn bộ thư mục dự án lên `public_html/` (hoặc thư mục gốc domain của bạn), **không** upload `data/db.json` thử nghiệm từ máy cá nhân nếu muốn khởi tạo sạch.
2. Đảm bảo tệp `.htaccess` ở thư mục gốc và `data/.htaccess` được giữ nguyên để chặn truy cập trực tiếp vào `data/*.sqlite`, `data/uploads/`, `backend/`, `scripts/`.
3. *(Tùy chọn Google Drive API Key)*: Nếu sử dụng Google Drive API cho thư mục lớn, đặt biến môi trường `GOOGLE_API_KEY` trên Hosting hoặc tạo tệp `data/config.json` (nằm trong `.gitignore`, **tuyệt đối không đưa lên GitHub công khai**):
   ```json
   {
     "GOOGLE_API_KEY": "AIzaSy_KEY_RIENG_CUA_BAN"
   }
   ```
4. Tăng giới hạn upload ảnh trong `php.ini` / `.user.ini` nếu cần:
   ```ini
   upload_max_filesize = 20M
   post_max_size = 64M
   ```

### Bước 3: Nếu dùng Nginx (thay cho Apache `.htaccess`)
Thêm vào block `server { ... }` trong cấu hình Nginx:
```nginx
location ~* ^/(data|backend|scripts|\.git)(/|$) { deny all; return 403; }
location ~* \.(sqlite|db|ps1|bat|sql)$ { deny all; return 403; }

rewrite ^/admin/(css|js|photowedding)/(.*)$ /$1/$2 last;
rewrite ^/a/([^/]+)/?$ /index.html?a=$1 last;
rewrite ^/portfolio/([^/]+)/?$ /portfolio.html?album=$1 last;
rewrite ^/login/?$ /login.html last;
rewrite ^/admin/?$ /admin.html last;
rewrite ^/admin/users/?$ /admin-users.html last;
rewrite ^/admin/permissions/?$ /admin-permissions.html last;
rewrite ^/admin/albums/?$ /admin-albums.html last;
rewrite ^/dashboard/?$ /dashboard.html last;
rewrite ^/my-albums/?$ /my-albums.html last;
rewrite ^/profile/?$ /profile.html last;
rewrite ^/albums/?$ /albums.html last;
rewrite ^/portfolio/?$ /portfolio.html last;
```

### Bước 4: Bật HTTPS & Kiểm tra sau triển khai
1. Kích hoạt SSL/HTTPS (Let's Encrypt / Cloudflare) để Cookie phiên (`HttpOnly`, `Secure`) được mã hóa trên đường truyền.
2. Truy cập `https://tenmien.vn/login` để khởi tạo tài khoản **ADMIN** đầu tiên.
3. Vào `/admin/users` tạo các tài khoản **USER con**, cấp quyền tại `/admin/permissions` và gán album tại `/admin/albums`.
