# HƯỚNG DẪN TRIỂN KHAI VÀ QUẢN TRỊ PICFLOW TRÊN CLOUDFLARE PAGES

Hệ thống **Picflow** là nền tảng SaaS Multi-tenant quản lý album, upload ảnh tốc độ cao và chọn ảnh trực quan cho các Studio Nhiếp ảnh, chạy trên nền tảng Serverless toàn cầu **Cloudflare Pages**, cơ sở dữ liệu phân tán **Cloudflare D1 (SQLite Edge)** và lưu trữ ảnh gốc **Cloudflare R2 (Zero Egress Fee)**.

---

## 1. Cấu Trúc Hệ Thống & Phân Quyền

| Vai trò | Đường dẫn (URL) | Tài khoản mặc định | Tính năng chính |
| :--- | :--- | :--- | :--- |
| **Super Admin** | `picflow.pages.dev/admin` | `admin@picflow.dev` / `admin123` | - Quản lý tất cả studio<br>- Tạo tài khoản studio mới<br>- Khóa / mở khóa tài khoản tức thì<br>- Quản lý gói dịch vụ (Free / Pro / Business)<br>- Theo dõi dung lượng R2 toàn hệ thống & từng studio<br>- Cấu hình hệ thống & log kiểm toán |
| **Studio Admin** | `picflow.pages.dev/studio-a` (hoặc `/:studio-slug`) | `admin@studio-a.vn` / `123456` | - Quản lý danh sách album bộ ảnh<br>- Upload ảnh trực tiếp lên R2 (kéo thả đa tệp)<br>- Tạo link rút gọn gửi khách + mẫu tin nhắn Zalo<br>- Xem danh sách ảnh khách chọn & ghi chú chi tiết<br>- Xuất file `.txt` Lightroom & tải ZIP ảnh chọn<br>- Quản lý khách hàng CRM & tiến độ hợp đồng |
| **Khách Hàng (Client)** | `picflow.pages.dev/client?studio=studio-a&album=minh-lan-dalat` | Không cần đăng nhập (hoặc nhập PIN nếu studio bật bảo mật) | - Xem bộ ảnh dạng lưới Masonry tối ưu di động<br>- Thả tim ❤️ chọn ảnh yêu thích<br>- Thêm ghi chú yêu cầu chỉnh sửa từng ảnh 💬<br>- Đếm số lượng ảnh chọn thời gian thực<br>- 1-Click gửi danh sách chọn về Studio |

---

## 2. Hướng Dẫn Triển Khai Lên Cloudflare Pages

### Cách 1: Kết Nối Trực Tiếp GitHub (Khuyên Dùng)

1. **Đẩy mã nguồn lên GitHub:**
   ```bash
   git add .
   git commit -m "Picflow SaaS: Multi-tenant Super Admin, Studio Admin, R2 & D1"
   git push origin main
   ```

2. **Tạo Project trên Cloudflare Dashboard:**
   - Đăng nhập [Cloudflare Dashboard](https://dash.cloudflare.com/) -> Chọn mục **Workers & Pages** -> Bấm **Create application** -> Chọn tab **Pages** -> **Connect to Git**.
   - Chọn repository `photo-select-albums`.

3. **Cài đặt thông số Build (Build Settings):**
   - **Framework preset:** `None`
   - **Build command:** `powershell -ExecutionPolicy Bypass -File ./scripts/build-pages.ps1` (hoặc để trống nếu build thư mục gốc)
   - **Build output directory:** `dist` (hoặc `.`)

4. **Kích hoạt Cloudflare D1 Database (Lưu trữ dữ liệu):**
   - Vào Cloudflare Dashboard -> **Storage & Databases** -> **D1 SQL Database** -> Bấm **Create Database** đặt tên `picflow-d1`.
   - Vào tab **Console** trong database vừa tạo, copy toàn bộ nội dung file `schema.sql` dán vào và bấm **Execute** để tạo bảng và nạp dữ liệu khởi tạo.
   - Quay lại trang Pages project của bạn: **Settings** -> **Functions** -> **D1 database bindings** -> Bấm **Add binding**:
     - Variable name: `DB`
     - D1 database: Chọn `picflow-d1`

5. **Kích hoạt Cloudflare R2 Bucket (Lưu trữ ảnh dung lượng lớn, miễn phí băng thông):**
   - Vào Cloudflare Dashboard -> **R2 Object Storage** -> Bấm **Create bucket** đặt tên `picflow-photos`.
   - Quay lại Pages project: **Settings** -> **Functions** -> **R2 bucket bindings** -> Bấm **Add binding**:
     - Variable name: `PHOTOS_BUCKET`
     - R2 bucket: Chọn `picflow-photos`

6. Bấm **Save and Deploy**. Cloudflare sẽ tự động cấp phát domain: `https://picflow.pages.dev`!

---

### Cách 2: Triển Khai Nhanh Bằng Wrangler CLI

Nếu bạn muốn deploy trực tiếp từ dòng lệnh máy tính:

```bash
# 1. Đóng gói thư mục dist
powershell -ExecutionPolicy Bypass -File .\scripts\build-pages.ps1

# 2. Đăng nhập Cloudflare
npx wrangler login

# 3. Tạo D1 Database và chạy migration
npx wrangler d1 create picflow-d1
npx wrangler d1 execute picflow-d1 --file=./schema.sql

# 4. Tạo R2 Bucket
npx wrangler r2 bucket create picflow-photos

# 5. Triển khai thư mục dist lên Cloudflare Pages
npx wrangler pages deploy dist --project-name=picflow
```

---

## 3. Cấu Hình Tên Miền Riêng (Custom Domain)

Nếu bạn có tên miền riêng (ví dụ `picflow.vn` hoặc subdomain `studio.teemedia.vn`):
1. Vào Cloudflare Pages Project -> Chọn tab **Custom domains**.
2. Nhập tên miền (ví dụ `app.picflow.vn`) -> Bấm **Continue**.
3. Cloudflare tự động cấu hình DNS và cấp chứng chỉ SSL miễn phí chỉ trong 1 phút!

---

## 4. Chế Độ Chạy Thử Nghiệm Local (Không Cần Cài Đặt)

- Khi mở bằng `file://` hoặc máy chủ thử nghiệm trên `localhost`, bộ lưu trữ LocalStorage cung cấp dữ liệu mẫu nếu không chạy backend PHP.
- Trên Cloudflare Pages, phiên đăng nhập và danh sách album Google Drive dùng D1. Giao diện báo lỗi khi API hoặc cơ sở dữ liệu không sẵn sàng.

## 5. Đồng Bộ Album Google Drive Trên Cloudflare Pages

Trong môi trường cần triển khai, kiểm tra binding `DB` trỏ đến đúng D1 và secret `JWT_SECRET` đã được cấu hình. Sau khi xác nhận tên DB của môi trường, chạy migration từ thư mục chứa `wrangler.toml` trước khi triển khai mã mới. Ví dụ với DB `picflow-d1`:

```bash
npx wrangler d1 migrations list picflow-d1 --remote
npx wrangler d1 migrations apply picflow-d1 --remote
```

Với cơ sở dữ liệu mới, khởi tạo các bảng tài khoản bằng `schema.sql` trước khi chạy migration. Để kiểm tra, đăng nhập bằng tài khoản Studio trên hai trình duyệt độc lập cùng địa chỉ web, thêm một album Drive trên trình duyệt thứ nhất và tải lại danh sách trên trình duyệt thứ hai.

Để khôi phục album đã lưu cục bộ, mở đúng địa chỉ web bằng trình duyệt từng thêm album và đăng nhập bằng tài khoản D1 có cùng email. Trong mục **Danh sách album**, chọn **Nhập album từ trình duyệt này** khi nút xuất hiện. Thao tác giữ tên album, ID thư mục Drive, quyền tải và ngày tạo khi có thể đọc được. Nếu tài khoản trước đây chỉ tồn tại trong trình duyệt, quản trị viên cần cấp tài khoản D1 cùng email để nhập lại.
