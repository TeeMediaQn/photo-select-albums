-- Picflow Multi-tenant Database Schema for Cloudflare D1
-- Supports Super Admin, Studio Admin, and Client Selection

-- 1. Service Plans (Gói dịch vụ)
CREATE TABLE IF NOT EXISTS plans (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    price INTEGER DEFAULT 0,
    storage_limit_mb INTEGER NOT NULL,
    max_albums INTEGER NOT NULL,
    max_photos_per_album INTEGER DEFAULT 1000,
    allow_download_original INTEGER DEFAULT 1,
    features TEXT,
    is_default INTEGER DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 2. Super Admin Users
CREATE TABLE IF NOT EXISTS admin_users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    name TEXT NOT NULL,
    role TEXT DEFAULT 'superadmin',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 3. Studios (Các Studio trong hệ thống)
CREATE TABLE IF NOT EXISTS studios (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    slug TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    phone TEXT,
    address TEXT,
    plan_id TEXT REFERENCES plans(id),
    status TEXT DEFAULT 'active', -- 'active' | 'suspended'
    storage_used_bytes INTEGER DEFAULT 0,
    storage_limit_mb INTEGER DEFAULT 51200,
    logo_url TEXT,
    banner_url TEXT,
    custom_domain TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 4. Albums
CREATE TABLE IF NOT EXISTS albums (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    studio_id INTEGER NOT NULL REFERENCES studios(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    slug TEXT NOT NULL,
    client_name TEXT,
    client_phone TEXT,
    shoot_date TEXT,
    cover_photo_url TEXT,
    description TEXT,
    pin_code TEXT,
    allow_download INTEGER DEFAULT 1,
    max_selections INTEGER DEFAULT 0,
    status TEXT DEFAULT 'active', -- 'active' | 'draft' | 'archived'
    is_submitted INTEGER DEFAULT 0,
    submitted_at TIMESTAMP,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(studio_id, slug)
);

-- 5. Photos
CREATE TABLE IF NOT EXISTS photos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    studio_id INTEGER NOT NULL REFERENCES studios(id) ON DELETE CASCADE,
    album_id INTEGER NOT NULL REFERENCES albums(id) ON DELETE CASCADE,
    filename TEXT NOT NULL,
    file_url TEXT NOT NULL,
    thumbnail_url TEXT,
    file_size_bytes INTEGER DEFAULT 0,
    width INTEGER DEFAULT 0,
    height INTEGER DEFAULT 0,
    category TEXT DEFAULT 'Tất cả',
    sort_order INTEGER DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 6. Photo Selections (Ảnh khách chọn)
CREATE TABLE IF NOT EXISTS selections (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    album_id INTEGER NOT NULL REFERENCES albums(id) ON DELETE CASCADE,
    photo_id INTEGER NOT NULL REFERENCES photos(id) ON DELETE CASCADE,
    client_name TEXT,
    client_phone TEXT,
    is_favorite INTEGER DEFAULT 1,
    rating INTEGER DEFAULT 0,
    note TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(album_id, photo_id)
);

-- 7. Customers (CRM khách hàng Studio)
CREATE TABLE IF NOT EXISTS customers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    studio_id INTEGER NOT NULL REFERENCES studios(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    phone TEXT,
    email TEXT,
    package_name TEXT,
    shoot_date TEXT,
    budget INTEGER DEFAULT 0,
    status TEXT DEFAULT 'lead', -- 'lead' | 'shooting' | 'selecting' | 'retouching' | 'completed'
    notes TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 8. System Logs
CREATE TABLE IF NOT EXISTS system_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    studio_id INTEGER,
    action TEXT NOT NULL,
    details TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Seed Initial Data
INSERT OR IGNORE INTO plans (id, name, price, storage_limit_mb, max_albums, max_photos_per_album, features, is_default) VALUES
('free', 'Starter Free', 0, 2048, 3, 200, '["2 GB lưu trữ", "Tối đa 3 Albums", "Chọn ảnh cơ bản", "Hỗ trợ cộng đồng"]', 0),
('pro', 'Pro Studio', 299000, 51200, 50, 2000, '["50 GB R2 siêu tốc", "50 Albums hoạt động", "Xuất file Lightroom .txt", "Custom logo & link", "Hỗ trợ 24/7"]', 1),
('business', 'Business Max', 799000, 512000, 9999, 10000, '["500 GB R2 không giới hạn", "Không giới hạn Albums", "Tên miền riêng studio.vn", "Ưu tiên băng thông VIP", "Quản lý nhân sự & hợp đồng"]', 0);

INSERT OR IGNORE INTO admin_users (id, email, password_hash, name, role) VALUES
(1, 'admin@picflow.dev', 'admin123', 'Picflow Super Admin', 'superadmin');

INSERT OR IGNORE INTO studios (id, slug, name, email, password_hash, phone, plan_id, status, storage_used_bytes, storage_limit_mb) VALUES
(1, 'studio-a', 'Studio A - Áo Cưới Paris', 'admin@studio-a.vn', '123456', '0901234567', 'pro', 'active', 1258291200, 51200),
(2, 'studio-b', 'Studio B - Wedding Film', 'studio-b@gmail.com', '123456', '0908123456', 'business', 'active', 4718592000, 512000),
(3, 'lumina-photo', 'Lumina Bridal Concept', 'contact@lumina.vn', '123456', '0912345678', 'free', 'suspended', 1887436800, 2048);
