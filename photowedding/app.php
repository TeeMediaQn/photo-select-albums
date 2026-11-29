<?php
declare(strict_types=1);

/**
 * TEEMEDIA - Full PHP 8+ Backend (SQLite PDO + RBAC + Secure Media & Drive Proxy).
 * Sử dụng khi triển khai trên Apache/LiteSpeed/Nginx + PHP 8.1+.
 */

const PERMISSION_KEYS = [
    'view_album',
    'create_album',
    'edit_album',
    'delete_album',
    'upload_photo',
    'download_photo',
    'manage_customers',
];

const DEFAULT_USER_PERMISSIONS = [
    'view_album' => true,
    'create_album' => false,
    'edit_album' => false,
    'delete_album' => false,
    'upload_photo' => false,
    'download_photo' => false,
    'manage_customers' => false,
];

const MAX_LOGIN_FAILS = 5;
const LOGIN_LOCK_SECONDS = 900; // 15 phút
const REMEMBER_COOKIE_NAME = 'tm_remember';

$dataDir = dirname(__DIR__) . '/data';
if (!is_dir($dataDir)) {
    mkdir($dataDir, 0755, true);
}
$uploadsDir = $dataDir . '/uploads/albums';
if (!is_dir($uploadsDir)) {
    mkdir($uploadsDir, 0755, true);
}

$pdo = new PDO('sqlite:' . $dataDir . '/photo_select.sqlite');
$pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
$pdo->setAttribute(PDO::ATTR_DEFAULT_FETCH_MODE, PDO::FETCH_ASSOC);

function initSchema(PDO $pdo): void {
    $pdo->exec('
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            username TEXT DEFAULT NULL UNIQUE,
            name TEXT NOT NULL,
            email TEXT NOT NULL UNIQUE,
            phone TEXT DEFAULT "",
            role TEXT NOT NULL DEFAULT "user",
            permissions TEXT NOT NULL DEFAULT "{}",
            password_hash TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT "active",
            avatar TEXT DEFAULT "",
            must_change_password INTEGER NOT NULL DEFAULT 0,
            created_by INTEGER DEFAULT 0,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP,
            updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
            last_login_at TEXT DEFAULT NULL
        );
        CREATE TABLE IF NOT EXISTS albums (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            album_name TEXT NOT NULL,
            folder_id TEXT NOT NULL,
            source_type TEXT NOT NULL DEFAULT "drive",
            description TEXT DEFAULT "",
            allow_save INTEGER DEFAULT 0,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP,
            updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
            deleted_at TEXT DEFAULT NULL
        );
        CREATE TABLE IF NOT EXISTS album_permissions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            album_id INTEGER NOT NULL,
            user_id INTEGER NOT NULL,
            granted_by INTEGER NOT NULL DEFAULT 0,
            can_view INTEGER NOT NULL DEFAULT 1,
            can_edit INTEGER NOT NULL DEFAULT 0,
            can_delete INTEGER NOT NULL DEFAULT 0,
            can_upload INTEGER NOT NULL DEFAULT 0,
            can_download INTEGER NOT NULL DEFAULT 0,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP,
            UNIQUE(album_id, user_id)
        );
        CREATE TABLE IF NOT EXISTS album_photos (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            album_id INTEGER NOT NULL,
            uploaded_by INTEGER NOT NULL,
            file_name TEXT NOT NULL,
            stored_name TEXT NOT NULL,
            mime_type TEXT NOT NULL DEFAULT "image/jpeg",
            file_size INTEGER NOT NULL DEFAULT 0,
            category TEXT NOT NULL DEFAULT "Uploaded",
            created_at TEXT DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS remember_tokens (
            selector TEXT PRIMARY KEY,
            user_id INTEGER NOT NULL,
            token_hash TEXT NOT NULL,
            expires_at TEXT NOT NULL,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS login_attempts (
            attempt_key TEXT PRIMARY KEY,
            ip_address TEXT NOT NULL,
            login_identifier TEXT NOT NULL,
            fail_count INTEGER NOT NULL DEFAULT 0,
            first_failed_at TEXT NOT NULL,
            locked_until TEXT DEFAULT NULL
        );
        CREATE TABLE IF NOT EXISTS audit_logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            actor_user_id INTEGER DEFAULT 0,
            actor_name TEXT DEFAULT "",
            actor_role TEXT DEFAULT "",
            action TEXT NOT NULL,
            target_type TEXT DEFAULT "",
            target_id TEXT DEFAULT "",
            details TEXT DEFAULT "",
            ip_address TEXT DEFAULT "",
            created_at TEXT DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS shares (
            token TEXT PRIMARY KEY,
            slug TEXT DEFAULT "",
            folder_id TEXT NOT NULL,
            owner_user_id INTEGER NOT NULL,
            access_code_hash TEXT DEFAULT "",
            requires_code INTEGER DEFAULT 0,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS kv_state (
            state_key TEXT PRIMARY KEY,
            state_value TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS photo_selections (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            owner_user_id INTEGER NOT NULL,
            folder_id TEXT NOT NULL,
            photo_id TEXT NOT NULL,
            photo_name TEXT NOT NULL,
            category TEXT DEFAULT "Album",
            guest_name TEXT DEFAULT "Khách xem album",
            share_token TEXT DEFAULT "",
            selected_at TEXT DEFAULT CURRENT_TIMESTAMP,
            UNIQUE(folder_id, photo_id)
        );
        CREATE TABLE IF NOT EXISTS comments (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            photo_id TEXT NOT NULL,
            user_id INTEGER DEFAULT 0,
            author TEXT NOT NULL,
            comment_text TEXT NOT NULL,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS notifications (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            title TEXT NOT NULL,
            message TEXT NOT NULL,
            is_read INTEGER DEFAULT 0,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS chat_messages (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            conversation_id TEXT NOT NULL,
            sender_type TEXT NOT NULL,
            message TEXT NOT NULL,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS photographers (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            name TEXT NOT NULL,
            role TEXT NOT NULL,
            phone TEXT DEFAULT "",
            email TEXT DEFAULT "",
            zalo TEXT DEFAULT "",
            facebook TEXT DEFAULT "",
            shoot_location TEXT DEFAULT "",
            shoot_dates TEXT DEFAULT "[]",
            status TEXT DEFAULT "active"
        );
        CREATE TABLE IF NOT EXISTS contracts (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            payload TEXT NOT NULL,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS invoices (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            payload TEXT NOT NULL,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS customers (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            name TEXT NOT NULL,
            phone TEXT DEFAULT "",
            email TEXT DEFAULT "",
            social TEXT DEFAULT "",
            package_name TEXT DEFAULT "",
            shoot_date TEXT DEFAULT "",
            budget REAL DEFAULT 0,
            status TEXT DEFAULT "lead",
            notes TEXT DEFAULT "",
            created_at TEXT DEFAULT CURRENT_TIMESTAMP
        );
    ');

    $ensureCol = function (string $table, string $col, string $def) use ($pdo): void {
        $cols = $pdo->query("PRAGMA table_info($table)")->fetchAll();
        foreach ($cols as $c) {
            if (($c['name'] ?? '') === $col) return;
        }
        $pdo->exec("ALTER TABLE $table ADD COLUMN $col $def");
    };

    $ensureCol('users', 'username', 'TEXT DEFAULT NULL');
    $ensureCol('users', 'role', 'TEXT NOT NULL DEFAULT "user"');
    $ensureCol('users', 'permissions', 'TEXT NOT NULL DEFAULT "{}"');
    $ensureCol('users', 'avatar', 'TEXT DEFAULT ""');
    $ensureCol('users', 'must_change_password', 'INTEGER NOT NULL DEFAULT 0');
    $ensureCol('users', 'created_by', 'INTEGER DEFAULT 0');
    $ensureCol('users', 'updated_at', 'TEXT DEFAULT NULL');
    $ensureCol('users', 'last_login_at', 'TEXT DEFAULT NULL');

    $ensureCol('albums', 'source_type', 'TEXT NOT NULL DEFAULT "drive"');
    $ensureCol('albums', 'description', 'TEXT DEFAULT ""');
    $ensureCol('albums', 'updated_at', 'TEXT DEFAULT NULL');

    $ensureCol('shares', 'slug', 'TEXT DEFAULT ""');

    // Nâng cấp người dùng đầu tiên thành admin nếu chưa có admin nào và bảng đã có sẵn user cũ
    $adminCount = (int)$pdo->query("SELECT COUNT(*) FROM users WHERE role = 'admin'")->fetchColumn();
    if ($adminCount === 0) {
        $firstId = $pdo->query('SELECT id FROM users ORDER BY id ASC LIMIT 1')->fetchColumn();
        if ($firstId) {
            $allPerms = json_encode(array_fill_keys(PERMISSION_KEYS, true), JSON_UNESCAPED_UNICODE);
            $pdo->prepare("UPDATE users SET role = 'admin', permissions = ? WHERE id = ?")->execute([$allPerms, (int)$firstId]);
        }
    }
}

initSchema($pdo);

function normalizePermissions($raw, string $role = 'user'): array {
    if ($role === 'admin') {
        return array_fill_keys(PERMISSION_KEYS, true);
    }
    $decoded = is_array($raw) ? $raw : (is_string($raw) ? (json_decode($raw, true) ?: []) : []);
    $out = [];
    foreach (PERMISSION_KEYS as $key) {
        $out[$key] = array_key_exists($key, $decoded) ? (bool)$decoded[$key] : DEFAULT_USER_PERMISSIONS[$key];
    }
    return $out;
}

function nowUtc(): string {
    return gmdate('Y-m-d H:i:s');
}

function sanitizeUsername(string $raw): string {
    $clean = strtolower(trim($raw));
    $clean = preg_replace('/[^a-z0-9._-]+/', '', $clean) ?: '';
    return substr($clean, 0, 48);
}

function getClientIp(): string {
    return substr(trim((string)($_SERVER['REMOTE_ADDR'] ?? '0.0.0.0')), 0, 64);
}

function writeAuditLog(PDO $pdo, ?array $actor, string $action, string $targetType = '', string $targetId = '', string $details = ''): void {
    $stmt = $pdo->prepare('INSERT INTO audit_logs (actor_user_id, actor_name, actor_role, action, target_type, target_id, details, ip_address, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
    $stmt->execute([
        $actor ? (int)$actor['id'] : 0,
        $actor ? (string)$actor['name'] : 'Khách / Hệ thống',
        $actor ? (string)$actor['role'] : 'guest',
        $action,
        $targetType,
        $targetId,
        $details,
        getClientIp(),
        nowUtc(),
    ]);
}

// CLI command hỗ trợ tạo ADMIN đầu tiên trực tiếp từ terminal
if (PHP_SAPI === 'cli') {
    $cmd = $argv[1] ?? '';
    if ($cmd === 'init-admin') {
        $adminExists = (int)$pdo->query("SELECT COUNT(*) FROM users WHERE role = 'admin'")->fetchColumn();
        if ($adminExists > 0) {
            fwrite(STDERR, "Đã tồn tại tài khoản ADMIN chính trong cơ sở dữ liệu.\n");
            exit(1);
        }
        $name = trim((string)($argv[2] ?? ''));
        $username = sanitizeUsername((string)($argv[3] ?? ''));
        $email = strtolower(trim((string)($argv[4] ?? '')));
        $password = (string)($argv[5] ?? '');
        if (mb_strlen($name) < 2 || strlen($username) < 3 || !filter_var($email, FILTER_VALIDATE_EMAIL) || strlen($password) < 8) {
            fwrite(STDERR, "Cú pháp: php photowedding/app.php init-admin \"Tên Studio\" \"admin\" \"admin@domain.com\" \"MatKhauManh>=8KyTu\"\n");
            exit(1);
        }
        $allPerms = json_encode(array_fill_keys(PERMISSION_KEYS, true), JSON_UNESCAPED_UNICODE);
        $pdo->prepare('INSERT INTO users (username, name, email, phone, role, permissions, password_hash, status, created_at, updated_at) VALUES (?, ?, ?, "", "admin", ?, ?, "active", ?, ?)')
            ->execute([$username, $name, $email, $allPerms, password_hash($password, PASSWORD_DEFAULT), nowUtc(), nowUtc()]);
        $newId = (int)$pdo->lastInsertId();
        writeAuditLog($pdo, ['id' => $newId, 'name' => $name, 'role' => 'admin'], 'setup_admin', 'user', (string)$newId, 'Khởi tạo ADMIN đầu tiên qua CLI');
        echo "Đã khởi tạo tài khoản ADMIN thành công (ID: $newId, username: $username, email: $email)\n";
        exit(0);
    }
    echo "TEEMEDIA CLI sẵn sàng. Dùng: php photowedding/app.php init-admin \"Tên\" \"username\" \"email\" \"password\"\n";
    exit(0);
}

// Cấu hình session bảo mật
$isHttps = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || (($_SERVER['SERVER_PORT'] ?? '') === '443');
session_set_cookie_params([
    'lifetime' => 0,
    'path' => '/',
    'httponly' => true,
    'samesite' => 'Lax',
    'secure' => $isHttps,
]);
session_start();

if (empty($_SESSION['csrf_token'])) {
    $_SESSION['csrf_token'] = bin2hex(random_bytes(24));
}

function jsonOut(array $data, int $status = 200): void {
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
    header('X-Content-Type-Options: nosniff');
    echo json_encode($data, JSON_UNESCAPED_UNICODE);
    exit;
}

function getAppConfig(string $dataDir): array {
    $cfgPath = $dataDir . '/config.json';
    $cfg = [];
    if (is_file($cfgPath)) {
        $decoded = json_decode((string)file_get_contents($cfgPath), true);
        if (is_array($decoded)) $cfg = $decoded;
    }
    return [
        'googleApiKey' => getenv('GOOGLE_API_KEY') ?: (string)($cfg['GOOGLE_API_KEY'] ?? ''),
    ];
}

function sanitizeUserRow(array $row): array {
    $role = ($row['role'] ?? 'user') === 'admin' ? 'admin' : 'user';
    $status = ($row['status'] ?? 'active') === 'disabled' ? 'locked' : (string)($row['status'] ?? 'active');
    return [
        'id' => (int)$row['id'],
        'username' => (string)($row['username'] ?? ''),
        'name' => (string)$row['name'],
        'full_name' => (string)$row['name'],
        'email' => (string)$row['email'],
        'phone' => (string)($row['phone'] ?? ''),
        'role' => $role,
        'permissions' => normalizePermissions($row['permissions'] ?? '{}', $role),
        'status' => $status,
        'avatar' => (string)($row['avatar'] ?? ''),
        'must_change_password' => (int)($row['must_change_password'] ?? 0) === 1,
        'created_at' => $row['created_at'] ?? null,
        'last_login_at' => $row['last_login_at'] ?? null,
    ];
}

function clearRememberCookie(PDO $pdo, bool $isHttps): void {
    $cookie = (string)($_COOKIE[REMEMBER_COOKIE_NAME] ?? '');
    if ($cookie !== '' && str_contains($cookie, ':')) {
        [$selector] = explode(':', $cookie, 2);
        $pdo->prepare('DELETE FROM remember_tokens WHERE selector = ?')->execute([$selector]);
    }
    setcookie(REMEMBER_COOKIE_NAME, '', [
        'expires' => time() - 3600,
        'path' => '/',
        'httponly' => true,
        'samesite' => 'Lax',
        'secure' => $isHttps,
    ]);
}

function issueRememberCookie(PDO $pdo, int $userId, bool $isHttps): void {
    $selector = bin2hex(random_bytes(8));
    $validator = bin2hex(random_bytes(24));
    $hash = hash('sha256', $validator);
    $expiresTs = time() + 86400 * 30;
    $expiresSql = gmdate('Y-m-d H:i:s', $expiresTs);
    $pdo->prepare('INSERT INTO remember_tokens (selector, user_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)')
        ->execute([$selector, $userId, $hash, $expiresSql, nowUtc()]);
    setcookie(REMEMBER_COOKIE_NAME, $selector . ':' . $validator, [
        'expires' => $expiresTs,
        'path' => '/',
        'httponly' => true,
        'samesite' => 'Lax',
        'secure' => $isHttps,
    ]);
}

function currentUser(PDO $pdo, bool $isHttps): ?array {
    $uid = (int)($_SESSION['user_id'] ?? 0);
    if ($uid <= 0 && !empty($_COOKIE[REMEMBER_COOKIE_NAME])) {
        $raw = (string)$_COOKIE[REMEMBER_COOKIE_NAME];
        if (str_contains($raw, ':')) {
            [$selector, $validator] = explode(':', $raw, 2);
            $stmt = $pdo->prepare('SELECT * FROM remember_tokens WHERE selector = ? LIMIT 1');
            $stmt->execute([$selector]);
            $tok = $stmt->fetch();
            if ($tok && strtotime($tok['expires_at'] . ' UTC') > time() && hash_equals((string)$tok['token_hash'], hash('sha256', $validator))) {
                $uid = (int)$tok['user_id'];
                $_SESSION['user_id'] = $uid;
            } else {
                clearRememberCookie($pdo, $isHttps);
            }
        }
    }
    if ($uid <= 0) return null;
    $stmt = $pdo->prepare('SELECT * FROM users WHERE id = ? LIMIT 1');
    $stmt->execute([$uid]);
    $row = $stmt->fetch();
    if (!$row) {
        $_SESSION['user_id'] = 0;
        return null;
    }
    if (($row['status'] ?? 'active') !== 'active') {
        $_SESSION['user_id'] = 0;
        clearRememberCookie($pdo, $isHttps);
        return null;
    }
    return sanitizeUserRow($row);
}

function hasPerm(array $user, string $perm): bool {
    if (($user['role'] ?? 'user') === 'admin') return true;
    return !empty($user['permissions'][$perm]);
}

function requireAuth(?array $user): array {
    if (!$user) jsonOut(['success' => false, 'message' => 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.'], 401);
    return $user;
}

function requireAdmin(?array $user): array {
    $u = requireAuth($user);
    if ($u['role'] !== 'admin') {
        jsonOut(['success' => false, 'message' => 'Bạn không có quyền truy cập khu vực quản trị ADMIN.'], 403);
    }
    return $u;
}

function getAlbumAccessForUser(PDO $pdo, array $albumRow, ?array $user): array {
    if (!$user) {
        return ['view' => false, 'edit' => false, 'delete' => false, 'upload' => false, 'download' => false];
    }
    if ($user['role'] === 'admin') {
        return ['view' => true, 'edit' => true, 'delete' => true, 'upload' => true, 'download' => true];
    }
    $uid = (int)$user['id'];
    $isOwner = ((int)$albumRow['user_id'] === $uid);
    $grant = null;
    if (!$isOwner) {
        $stmt = $pdo->prepare('SELECT * FROM album_permissions WHERE album_id = ? AND user_id = ? LIMIT 1');
        $stmt->execute([(int)$albumRow['id'], $uid]);
        $grant = $stmt->fetch();
        if (!$grant) {
            return ['view' => false, 'edit' => false, 'delete' => false, 'upload' => false, 'download' => false];
        }
    }
    $canView = hasPerm($user, 'view_album') && ($isOwner || !empty($grant['can_view']));
    return [
        'view' => $canView,
        'edit' => $canView && hasPerm($user, 'edit_album') && ($isOwner || !empty($grant['can_edit'])),
        'delete' => $canView && hasPerm($user, 'delete_album') && ($isOwner || !empty($grant['can_delete'])),
        'upload' => $canView && hasPerm($user, 'upload_photo') && ($isOwner || !empty($grant['can_upload'])),
        'download' => $canView && hasPerm($user, 'download_photo') && ($isOwner || !empty($grant['can_download'])),
    ];
}

function slugifyClean(string $text, string $fallback = 'album'): string {
    $map = [
        'à'=>'a','á'=>'a','ạ'=>'a','ả'=>'a','ã'=>'a','â'=>'a','ầ'=>'a','ấ'=>'a','ậ'=>'a','ẩ'=>'a','ẫ'=>'a','ă'=>'a','ằ'=>'a','ắ'=>'a','ặ'=>'a','ẳ'=>'a','ẵ'=>'a',
        'è'=>'e','é'=>'e','ẹ'=>'e','ẻ'=>'e','ẽ'=>'e','ê'=>'e','ề'=>'e','ế'=>'e','ệ'=>'e','ể'=>'e','ễ'=>'e',
        'ì'=>'i','í'=>'i','ị'=>'i','ỉ'=>'i','ĩ'=>'i',
        'ò'=>'o','ó'=>'o','ọ'=>'o','ỏ'=>'o','õ'=>'o','ô'=>'o','ồ'=>'o','ố'=>'o','ộ'=>'o','ổ'=>'o','ỗ'=>'o','ơ'=>'o','ờ'=>'o','ớ'=>'o','ợ'=>'o','ở'=>'o','ỡ'=>'o',
        'ù'=>'u','ú'=>'u','ụ'=>'u','ủ'=>'u','ũ'=>'u','ư'=>'u','ừ'=>'u','ứ'=>'u','ự'=>'u','ử'=>'u','ữ'=>'u',
        'ỳ'=>'y','ý'=>'y','ỵ'=>'y','ỷ'=>'y','ỹ'=>'y','đ'=>'d',
    ];
    $s = mb_strtolower($text, 'UTF-8');
    $s = strtr($s, $map);
    $s = preg_replace('/[^a-z0-9]+/', '-', $s) ?: '';
    $s = trim($s, '-');
    return $s !== '' ? $s : $fallback;
}

// Endpoint phục vụ ảnh tải lên có kiểm tra quyền truy cập ở Backend
if (isset($_GET['media_photo'])) {
    $photoId = (int)$_GET['media_photo'];
    $download = !empty($_GET['download']);
    $stmt = $pdo->prepare('SELECT p.*, a.user_id AS album_owner_id, a.folder_id, a.allow_save, a.deleted_at FROM album_photos p JOIN albums a ON a.id = p.album_id WHERE p.id = ? LIMIT 1');
    $stmt->execute([$photoId]);
    $row = $stmt->fetch();
    if (!$row || !empty($row['deleted_at'])) {
        http_response_code(404);
        exit('Không tìm thấy ảnh.');
    }

    $user = currentUser($pdo, $isHttps);
    $authorized = false;
    $canDownload = false;

    if ($user) {
        $access = getAlbumAccessForUser($pdo, ['id' => (int)$row['album_id'], 'user_id' => (int)$row['album_owner_id']], $user);
        $authorized = $access['view'];
        $canDownload = $access['download'];
    } else {
        $shareToken = trim((string)($_GET['share'] ?? ''));
        if ($shareToken !== '') {
            $sStmt = $pdo->prepare('SELECT * FROM shares WHERE (token = ? OR slug = ?) AND folder_id = ? LIMIT 1');
            $sStmt->execute([$shareToken, $shareToken, (string)$row['folder_id']]);
            $shareRow = $sStmt->fetch();
            if ($shareRow) {
                $unlocked = (array)($_SESSION['unlocked_shares'] ?? []);
                if (empty($shareRow['requires_code']) || in_array($shareRow['token'], $unlocked, true)) {
                    $authorized = true;
                    $canDownload = ((int)$row['allow_save'] === 1);
                }
            }
        }
    }

    if (!$authorized || ($download && !$canDownload)) {
        http_response_code(403);
        exit('Bạn không có quyền truy cập tệp ảnh này.');
    }

    $filePath = $uploadsDir . '/' . (int)$row['album_id'] . '/' . basename((string)$row['stored_name']);
    if (!is_file($filePath)) {
        http_response_code(404);
        exit('Tệp ảnh không tồn tại trên máy chủ.');
    }
    header('Content-Type: ' . (string)$row['mime_type']);
    header('Content-Length: ' . (string)filesize($filePath));
    header('Cache-Control: private, max-age=3600');
    header('X-Content-Type-Options: nosniff');
    if ($download) {
        $safeName = preg_replace('/[^a-zA-Z0-9._-]/', '_', (string)$row['file_name']) ?: ('photo_' . $photoId . '.jpg');
        header('Content-Disposition: attachment; filename="' . $safeName . '"');
    }
    readfile($filePath);
    exit;
}

// Drive Proxy GET endpoints (chỉ dùng Google API Key từ env / data/config.json phía server)
if (isset($_GET['drive_proxy'])) {
    $mode = (string)$_GET['drive_proxy'];
    $cfg = getAppConfig($dataDir);
    $apiKey = $cfg['googleApiKey'];
    if ($mode === 'meta') {
        $fid = trim((string)($_GET['folder_id'] ?? ''));
        if ($apiKey !== '') {
            $url = 'https://www.googleapis.com/drive/v3/files/' . urlencode($fid) . '?fields=id,name&supportsAllDrives=true&includeItemsFromAllDrives=true&key=' . urlencode($apiKey);
            $raw = @file_get_contents($url);
            if ($raw !== false) {
                header('Content-Type: application/json; charset=utf-8');
                echo $raw;
                exit;
            }
        }
        $html = @file_get_contents('https://drive.google.com/embeddedfolderview?id=' . urlencode($fid));
        if ($html !== false && preg_match('/<title>(.*?)<\/title>/si', $html, $m)) {
            $title = trim(preg_replace('/\s*-\s*Google Drive\s*$/i', '', html_entity_decode($m[1], ENT_QUOTES, 'UTF-8')));
            jsonOut(['id' => $fid, 'name' => $title]);
        }
        jsonOut(['error' => ['message' => 'Không thể truy cập thư mục Google Drive.']], 400);
    }
    if ($mode === 'list') {
        $fid = trim((string)($_GET['folder_id'] ?? ''));
        $pt = trim((string)($_GET['page_token'] ?? ''));
        if ($apiKey !== '') {
            $q = urlencode("'$fid' in parents and trashed = false");
            $url = "https://www.googleapis.com/drive/v3/files?q=$q&fields=nextPageToken,files(id,name,mimeType,createdTime,modifiedTime)&pageSize=200&supportsAllDrives=true&includeItemsFromAllDrives=true" . ($pt ? '&pageToken=' . urlencode($pt) : '') . '&key=' . urlencode($apiKey);
            $raw = @file_get_contents($url);
            if ($raw !== false) {
                header('Content-Type: application/json; charset=utf-8');
                echo $raw;
                exit;
            }
        }
        $html = @file_get_contents('https://drive.google.com/embeddedfolderview?id=' . urlencode($fid));
        if ($html === false) {
            jsonOut(['error' => ['message' => 'Không thể tải danh sách ảnh.']], 400);
        }
        $files = [];
        if (preg_match_all('/id="entry-([a-zA-Z0-9_-]+)".*?<div class="flip-entry-title">(.*?)<\/div>/si', $html, $matches, PREG_SET_ORDER)) {
            foreach ($matches as $m) {
                $files[] = [
                    'id' => $m[1],
                    'name' => trim(html_entity_decode($m[2], ENT_QUOTES, 'UTF-8')),
                    'mimeType' => str_contains($m[0], 'drive/folders/') ? 'application/vnd.google-apps.folder' : 'image/jpeg',
                ];
            }
        }
        jsonOut(['files' => $files, 'nextPageToken' => '']);
    }
    if ($mode === 'download') {
        $fid = trim((string)($_GET['file_id'] ?? ''));
        header('Location: https://drive.google.com/uc?export=download&id=' . urlencode($fid));
        exit;
    }
}

$rawBody = file_get_contents('php://input') ?: '';
$body = json_decode($rawBody, true);
if (!is_array($body)) {
    $body = $_POST;
}

$action = (string)($body['action'] ?? ($_GET['action'] ?? ''));
$user = currentUser($pdo, $isHttps);
$uid = $user ? (int)$user['id'] : 0;

// Kiểm tra CSRF cho các action ghi dữ liệu khi đã đăng nhập qua session
$csrfExempt = [
    'session_state', 'login', 'logout', 'setup_first_admin', 'register', 'forgot',
    'load_public_portfolio', 'resolve_share_slug', 'get_share_permission',
    'save_photo_selection', 'confirm_guest_selection', 'load_comments', 'load_all_comments', 'save_comment',
    'load_chat', 'contact_admin', 'set_chat_typing',
    'load_albums', 'load_deleted_albums', 'load_album_detail', 'load_portfolio_setup',
    'admin_dashboard_summary', 'admin_list_users', 'admin_list_albums', 'admin_list_audit_logs',
    'user_dashboard_summary', 'load_my_activity', 'load_album_selections', 'get_notifications',
    'photographers_list', 'contracts_list', 'invoices_list', 'invoice_catalog_load', 'customers_list', 'reports_summary',
];
if ($user && $_SERVER['REQUEST_METHOD'] === 'POST' && !in_array($action, $csrfExempt, true)) {
    $sentToken = (string)($_SERVER['HTTP_X_CSRF_TOKEN'] ?? ($body['_csrf'] ?? ''));
    if ($sentToken === '' || !hash_equals((string)$_SESSION['csrf_token'], $sentToken)) {
        jsonOut(['success' => false, 'message' => 'Phiên làm việc không hợp lệ (CSRF). Vui lòng tải lại trang.'], 403);
    }
}

switch ($action) {
    case 'session_state': {
        $adminCount = (int)$pdo->query("SELECT COUNT(*) FROM users WHERE role = 'admin'")->fetchColumn();
        jsonOut([
            'success' => true,
            'needs_setup' => $adminCount === 0,
            'csrf_token' => (string)$_SESSION['csrf_token'],
            'user' => $user,
        ]);
    }

    case 'setup_first_admin': {
        $adminCount = (int)$pdo->query("SELECT COUNT(*) FROM users WHERE role = 'admin'")->fetchColumn();
        if ($adminCount > 0) {
            jsonOut(['success' => false, 'message' => 'Hệ thống đã có tài khoản ADMIN chính.'], 403);
        }
        $name = trim((string)($body['name'] ?? ''));
        $username = sanitizeUsername((string)($body['username'] ?? ''));
        $email = strtolower(trim((string)($body['email'] ?? '')));
        $phone = trim((string)($body['phone'] ?? ''));
        $password = (string)($body['password'] ?? '');
        $confirm = (string)($body['confirm_password'] ?? '');
        if (mb_strlen($name) < 2) jsonOut(['success' => false, 'message' => 'Vui lòng nhập tên Studio hoặc họ tên Admin (tối thiểu 2 ký tự).'], 400);
        if (strlen($username) < 3) jsonOut(['success' => false, 'message' => 'Tên đăng nhập tối thiểu 3 ký tự (chữ thường, số, ., _, -).'], 400);
        if (!filter_var($email, FILTER_VALIDATE_EMAIL)) jsonOut(['success' => false, 'message' => 'Email không hợp lệ.'], 400);
        if (strlen($password) < 8) jsonOut(['success' => false, 'message' => 'Mật khẩu ADMIN phải dài ít nhất 8 ký tự.'], 400);
        if ($password !== $confirm) jsonOut(['success' => false, 'message' => 'Mật khẩu xác nhận không khớp.'], 400);

        $allPerms = json_encode(array_fill_keys(PERMISSION_KEYS, true), JSON_UNESCAPED_UNICODE);
        $pdo->prepare('INSERT INTO users (username, name, email, phone, role, permissions, password_hash, status, created_by, created_at, updated_at, last_login_at) VALUES (?, ?, ?, ?, "admin", ?, ?, "active", 0, ?, ?, ?)')
            ->execute([$username, $name, $email, $allPerms, password_hash($password, PASSWORD_DEFAULT), nowUtc(), nowUtc(), nowUtc()]);
        $newId = (int)$pdo->lastInsertId();
        session_regenerate_id(true);
        $_SESSION['user_id'] = $newId;
        $_SESSION['csrf_token'] = bin2hex(random_bytes(24));
        $createdAdmin = currentUser($pdo, $isHttps);
        writeAuditLog($pdo, $createdAdmin, 'setup_admin', 'user', (string)$newId, 'Khởi tạo tài khoản ADMIN đầu tiên');
        jsonOut(['success' => true, 'message' => 'Đã khởi tạo tài khoản ADMIN thành công!', 'user' => $createdAdmin, 'csrf_token' => $_SESSION['csrf_token']]);
    }

    case 'login': {
        $adminCount = (int)$pdo->query("SELECT COUNT(*) FROM users WHERE role = 'admin'")->fetchColumn();
        if ($adminCount === 0) {
            jsonOut(['success' => false, 'needs_setup' => true, 'message' => 'Hệ thống chưa khởi tạo tài khoản ADMIN đầu tiên.'], 400);
        }
        $rawLogin = (string)($body['login_id'] ?? $body['username'] ?? $body['email'] ?? '');
        $loginId = strtolower(trim($rawLogin));
        $password = (string)($body['password'] ?? '');
        $remember = !empty($body['remember_me']);
        if ($loginId === '' || $password === '') {
            jsonOut(['success' => false, 'message' => 'Vui lòng nhập tên đăng nhập/email và mật khẩu.'], 400);
        }

        $ip = getClientIp();
        $attemptKey = sha1($ip . '|' . $loginId);
        $attStmt = $pdo->prepare('SELECT * FROM login_attempts WHERE attempt_key = ? LIMIT 1');
        $attStmt->execute([$attemptKey]);
        $attempt = $attStmt->fetch();
        $nowTs = time();

        if ($attempt && !empty($attempt['locked_until'])) {
            $lockUntilTs = strtotime($attempt['locked_until'] . ' UTC');
            if ($lockUntilTs > $nowTs) {
                $waitMin = (int)ceil(($lockUntilTs - $nowTs) / 60);
                writeAuditLog($pdo, null, 'login_blocked', 'auth', $loginId, "IP $ip tạm khóa đăng nhập ($waitMin phút)");
                jsonOut(['success' => false, 'message' => "Bạn đã nhập sai quá số lần quy định. Vui lòng thử lại sau khoảng $waitMin phút."], 429);
            }
        }

        $stmt = $pdo->prepare('SELECT * FROM users WHERE LOWER(email) = ? OR LOWER(COALESCE(username, "")) = ? OR CAST(id AS TEXT) = ? LIMIT 1');
        $stmt->execute([$loginId, $loginId, $loginId]);
        $row = $stmt->fetch();

        if (!$row || !password_verify($password, (string)$row['password_hash'])) {
            $firstTs = ($attempt && (strtotime($attempt['first_failed_at'] . ' UTC') + LOGIN_LOCK_SECONDS > $nowTs))
                ? $attempt['first_failed_at']
                : nowUtc();
            $fails = ($attempt && $firstTs === $attempt['first_failed_at']) ? ((int)$attempt['fail_count'] + 1) : 1;
            $lockedUntil = $fails >= MAX_LOGIN_FAILS ? gmdate('Y-m-d H:i:s', $nowTs + LOGIN_LOCK_SECONDS) : null;
            $pdo->prepare('INSERT INTO login_attempts (attempt_key, ip_address, login_identifier, fail_count, first_failed_at, locked_until) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(attempt_key) DO UPDATE SET fail_count = excluded.fail_count, first_failed_at = excluded.first_failed_at, locked_until = excluded.locked_until')
                ->execute([$attemptKey, $ip, $loginId, $fails, $firstTs, $lockedUntil]);
            writeAuditLog($pdo, null, 'login_failed', 'auth', $loginId, "Đăng nhập thất bại (lần $fails/" . MAX_LOGIN_FAILS . ')');
            $left = max(0, MAX_LOGIN_FAILS - $fails);
            $msg = $lockedUntil
                ? 'Bạn đã nhập sai quá 5 lần. Tài khoản/thiết bị bị tạm khóa đăng nhập 15 phút.'
                : "Tên đăng nhập/email hoặc mật khẩu không đúng (còn $left lần thử).";
            jsonOut(['success' => false, 'message' => $msg], $lockedUntil ? 429 : 401);
        }

        if (($row['status'] ?? 'active') !== 'active') {
            writeAuditLog($pdo, sanitizeUserRow($row), 'login_failed', 'user', (string)$row['id'], 'Tài khoản đang bị khóa');
            jsonOut(['success' => false, 'message' => 'Tài khoản này đang bị khóa. Vui lòng liên hệ ADMIN để được mở khóa.'], 403);
        }

        $pdo->prepare('DELETE FROM login_attempts WHERE attempt_key = ?')->execute([$attemptKey]);
        $pdo->prepare('UPDATE users SET last_login_at = ?, updated_at = ? WHERE id = ?')->execute([nowUtc(), nowUtc(), (int)$row['id']]);
        session_regenerate_id(true);
        $_SESSION['user_id'] = (int)$row['id'];
        $_SESSION['csrf_token'] = bin2hex(random_bytes(24));
        if ($remember) {
            issueRememberCookie($pdo, (int)$row['id'], $isHttps);
        } else {
            clearRememberCookie($pdo, $isHttps);
        }

        $safeUser = currentUser($pdo, $isHttps);
        writeAuditLog($pdo, $safeUser, 'login_success', 'user', (string)$safeUser['id'], 'Đăng nhập thành công');
        jsonOut([
            'success' => true,
            'message' => 'Đăng nhập thành công.',
            'user' => $safeUser,
            'csrf_token' => $_SESSION['csrf_token'],
            'redirect' => $safeUser['role'] === 'admin' ? 'admin' : 'dashboard',
        ]);
    }

    case 'logout': {
        if ($user) {
            writeAuditLog($pdo, $user, 'logout', 'user', (string)$uid, 'Đăng xuất khỏi hệ thống');
        }
        clearRememberCookie($pdo, $isHttps);
        $_SESSION = [];
        session_destroy();
        jsonOut(['success' => true, 'message' => 'Đã đăng xuất.']);
    }

    case 'register':
        jsonOut(['success' => false, 'message' => 'Chức năng tự đăng ký đã đóng. Chỉ ADMIN mới có quyền cấp tài khoản.'], 403);

    case 'forgot':
        jsonOut(['success' => false, 'message' => 'Vui lòng liên hệ trực tiếp ADMIN để được đặt lại mật khẩu.'], 403);

    case 'change_password': {
        $me = requireAuth($user);
        $old = (string)($body['old_password'] ?? '');
        $new = (string)($body['new_password'] ?? '');
        $confirm = (string)($body['confirm_password'] ?? '');
        if (strlen($new) < 6 || $new !== $confirm) {
            if (isset($_POST['action'])) { http_response_code(400); echo 'Mật khẩu mới tối thiểu 6 ký tự và phải khớp xác nhận.'; exit; }
            jsonOut(['success' => false, 'message' => 'Mật khẩu mới tối thiểu 6 ký tự và phải khớp xác nhận.'], 400);
        }
        $stmt = $pdo->prepare('SELECT password_hash FROM users WHERE id = ?');
        $stmt->execute([$me['id']]);
        $row = $stmt->fetch();
        if (!$row || !password_verify($old, (string)$row['password_hash'])) {
            if (isset($_POST['action'])) { http_response_code(400); echo 'Mật khẩu hiện tại không đúng.'; exit; }
            jsonOut(['success' => false, 'message' => 'Mật khẩu hiện tại không đúng.'], 400);
        }
        $pdo->prepare('UPDATE users SET password_hash = ?, must_change_password = 0, updated_at = ? WHERE id = ?')
            ->execute([password_hash($new, PASSWORD_DEFAULT), nowUtc(), $me['id']]);
        writeAuditLog($pdo, $me, 'password_change', 'user', (string)$me['id'], 'Đổi mật khẩu cá nhân');
        if (isset($_POST['action']) && empty($rawBody)) { echo 'success'; exit; }
        jsonOut(['success' => true, 'message' => 'Đổi mật khẩu thành công.']);
    }

    case 'update_profile': {
        $me = requireAuth($user);
        $name = trim((string)($body['name'] ?? $me['name']));
        $phone = trim((string)($body['phone'] ?? ''));
        if (mb_strlen($name) < 2) jsonOut(['success' => false, 'message' => 'Họ tên tối thiểu 2 ký tự.'], 400);
        $pdo->prepare('UPDATE users SET name = ?, phone = ?, updated_at = ? WHERE id = ?')->execute([$name, $phone, nowUtc(), $me['id']]);
        $updated = currentUser($pdo, $isHttps);
        writeAuditLog($pdo, $updated, 'profile_update', 'user', (string)$me['id'], 'Cập nhật thông tin cá nhân');
        jsonOut(['success' => true, 'message' => 'Đã cập nhật thông tin cá nhân.', 'user' => $updated]);
    }

    // =========================================================================
    // KHU VỰC QUẢN TRỊ ADMIN (Tài khoản, Phân quyền, Album, Audit Log)
    // =========================================================================
    case 'admin_dashboard_summary': {
        requireAdmin($user);
        $totalUsers = (int)$pdo->query("SELECT COUNT(*) FROM users WHERE role != 'admin'")->fetchColumn();
        $activeUsers = (int)$pdo->query("SELECT COUNT(*) FROM users WHERE role != 'admin' AND status = 'active'")->fetchColumn();
        $lockedUsers = $totalUsers - $activeUsers;
        $totalAlbums = (int)$pdo->query('SELECT COUNT(*) FROM albums WHERE deleted_at IS NULL')->fetchColumn();
        $totalPhotos = (int)$pdo->query('SELECT COUNT(*) FROM album_photos')->fetchColumn();
        $totalSelections = (int)$pdo->query('SELECT COUNT(*) FROM photo_selections')->fetchColumn();
        $recentLogs = $pdo->query('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 12')->fetchAll();
        jsonOut([
            'success' => true,
            'stats' => [
                'totalUsers' => $totalUsers,
                'activeUsers' => $activeUsers,
                'lockedUsers' => $lockedUsers,
                'totalAlbums' => $totalAlbums,
                'totalPhotos' => $totalPhotos,
                'totalSelections' => $totalSelections,
            ],
            'recentLogs' => $recentLogs,
        ]);
    }

    case 'admin_list_users':
    case 'list_staff_accounts': {
        requireAdmin($user);
        $rows = $pdo->query('SELECT * FROM users ORDER BY CASE WHEN role = "admin" THEN 0 ELSE 1 END, id DESC')->fetchAll();
        $accounts = array_map(function ($r) use ($pdo) {
            $u = sanitizeUserRow($r);
            $cntStmt = $pdo->prepare('SELECT COUNT(DISTINCT a.id) FROM albums a LEFT JOIN album_permissions ap ON ap.album_id = a.id AND ap.user_id = ? WHERE a.deleted_at IS NULL AND (a.user_id = ? OR ap.user_id = ?)');
            $cntStmt->execute([$u['id'], $u['id'], $u['id']]);
            $u['album_count'] = (int)$cntStmt->fetchColumn();
            return $u;
        }, $rows);
        jsonOut(['success' => true, 'accounts' => $accounts, 'users' => $accounts]);
    }

    case 'admin_create_user':
    case 'create_staff_account': {
        $admin = requireAdmin($user);
        $name = trim((string)($body['name'] ?? $body['full_name'] ?? ''));
        $email = strtolower(trim((string)($body['email'] ?? '')));
        $rawUser = (string)($body['username'] ?? '');
        $username = $rawUser !== '' ? sanitizeUsername($rawUser) : sanitizeUsername(explode('@', $email)[0] ?? '');
        $phone = trim((string)($body['phone'] ?? ''));
        $password = (string)($body['password'] ?? '');
        $perms = normalizePermissions($body['permissions'] ?? [], 'user');

        if (mb_strlen($name) < 2) jsonOut(['success' => false, 'message' => 'Họ tên tối thiểu 2 ký tự.'], 400);
        if (strlen($username) < 3) jsonOut(['success' => false, 'message' => 'Tên đăng nhập tối thiểu 3 ký tự.'], 400);
        if (!filter_var($email, FILTER_VALIDATE_EMAIL)) jsonOut(['success' => false, 'message' => 'Email không hợp lệ.'], 400);
        if (strlen($password) < 6) jsonOut(['success' => false, 'message' => 'Mật khẩu ban đầu phải có ít nhất 6 ký tự.'], 400);

        $dup = $pdo->prepare('SELECT id FROM users WHERE LOWER(email) = ? OR LOWER(COALESCE(username, "")) = ? LIMIT 1');
        $dup->execute([$email, $username]);
        if ($dup->fetch()) jsonOut(['success' => false, 'message' => 'Email hoặc tên đăng nhập này đã tồn tại.'], 409);

        $pdo->prepare('INSERT INTO users (username, name, email, phone, role, permissions, password_hash, status, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, "user", ?, ?, "active", ?, ?, ?)')
            ->execute([$username, $name, $email, $phone, json_encode($perms, JSON_UNESCAPED_UNICODE), password_hash($password, PASSWORD_DEFAULT), $admin['id'], nowUtc(), nowUtc()]);
        $newId = (int)$pdo->lastInsertId();
        $row = $pdo->prepare('SELECT * FROM users WHERE id = ?');
        $row->execute([$newId]);
        $created = sanitizeUserRow($row->fetch());
        writeAuditLog($pdo, $admin, 'user_create', 'user', (string)$newId, "Tạo USER mới: $username ($email)");
        jsonOut(['success' => true, 'message' => "Đã tạo tài khoản cho $name ($username).", 'user' => $created]);
    }

    case 'admin_update_user': {
        $admin = requireAdmin($user);
        $targetId = (int)($body['user_id'] ?? $body['id'] ?? 0);
        $stmt = $pdo->prepare('SELECT * FROM users WHERE id = ? LIMIT 1');
        $stmt->execute([$targetId]);
        $target = $stmt->fetch();
        if (!$target) jsonOut(['success' => false, 'message' => 'Không tìm thấy tài khoản.'], 404);
        if (($target['role'] ?? 'user') === 'admin') jsonOut(['success' => false, 'message' => 'Không thể sửa vai trò tài khoản ADMIN chính tại đây.'], 403);

        $name = trim((string)($body['name'] ?? $target['name']));
        $email = strtolower(trim((string)($body['email'] ?? $target['email'])));
        $username = sanitizeUsername((string)($body['username'] ?? $target['username'] ?? ''));
        $phone = trim((string)($body['phone'] ?? $target['phone'] ?? ''));
        if (mb_strlen($name) < 2 || strlen($username) < 3 || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
            jsonOut(['success' => false, 'message' => 'Thông tin họ tên, username hoặc email không hợp lệ.'], 400);
        }
        $dup = $pdo->prepare('SELECT id FROM users WHERE id != ? AND (LOWER(email) = ? OR LOWER(COALESCE(username, "")) = ?) LIMIT 1');
        $dup->execute([$targetId, $email, $username]);
        if ($dup->fetch()) jsonOut(['success' => false, 'message' => 'Email hoặc username bị trùng với tài khoản khác.'], 409);

        $perms = array_key_exists('permissions', $body)
            ? normalizePermissions($body['permissions'], 'user')
            : normalizePermissions($target['permissions'], 'user');
        $pdo->prepare('UPDATE users SET name = ?, username = ?, email = ?, phone = ?, permissions = ?, updated_at = ? WHERE id = ?')
            ->execute([$name, $username, $email, $phone, json_encode($perms, JSON_UNESCAPED_UNICODE), nowUtc(), $targetId]);
        $stmt->execute([$targetId]);
        $updated = sanitizeUserRow($stmt->fetch());
        writeAuditLog($pdo, $admin, 'user_update', 'user', (string)$targetId, "Cập nhật thông tin tài khoản $username");
        jsonOut(['success' => true, 'message' => 'Đã cập nhật thông tin tài khoản.', 'user' => $updated]);
    }

    case 'admin_reset_user_password': {
        $admin = requireAdmin($user);
        $targetId = (int)($body['user_id'] ?? 0);
        $newPw = (string)($body['new_password'] ?? '');
        if (strlen($newPw) < 6) jsonOut(['success' => false, 'message' => 'Mật khẩu mới tối thiểu 6 ký tự.'], 400);
        $stmt = $pdo->prepare('SELECT * FROM users WHERE id = ? LIMIT 1');
        $stmt->execute([$targetId]);
        $target = $stmt->fetch();
        if (!$target || $target['role'] === 'admin') jsonOut(['success' => false, 'message' => 'Không tìm thấy USER hợp lệ.'], 404);
        $pdo->prepare('UPDATE users SET password_hash = ?, must_change_password = 1, updated_at = ? WHERE id = ?')
            ->execute([password_hash($newPw, PASSWORD_DEFAULT), nowUtc(), $targetId]);
        $pdo->prepare('DELETE FROM remember_tokens WHERE user_id = ?')->execute([$targetId]);
        writeAuditLog($pdo, $admin, 'user_password_reset', 'user', (string)$targetId, "Đặt lại mật khẩu cho {$target['email']}");
        jsonOut(['success' => true, 'message' => 'Đã đặt lại mật khẩu thành công.']);
    }

    case 'admin_toggle_user_status':
    case 'toggle_staff_account': {
        $admin = requireAdmin($user);
        $targetId = (int)($body['user_id'] ?? 0);
        $stmt = $pdo->prepare('SELECT * FROM users WHERE id = ? LIMIT 1');
        $stmt->execute([$targetId]);
        $target = $stmt->fetch();
        if (!$target || $target['role'] === 'admin') jsonOut(['success' => false, 'message' => 'Không thể khóa tài khoản ADMIN chính.'], 403);
        $nextStatus = ($target['status'] === 'active') ? 'locked' : 'active';
        $pdo->prepare('UPDATE users SET status = ?, updated_at = ? WHERE id = ?')->execute([$nextStatus, nowUtc(), $targetId]);
        if ($nextStatus === 'locked') {
            $pdo->prepare('DELETE FROM remember_tokens WHERE user_id = ?')->execute([$targetId]);
        }
        writeAuditLog($pdo, $admin, $nextStatus === 'locked' ? 'user_lock' : 'user_unlock', 'user', (string)$targetId, ($nextStatus === 'locked' ? 'Khóa' : 'Mở khóa') . " tài khoản {$target['email']}");
        jsonOut(['success' => true, 'status' => $nextStatus, 'message' => $nextStatus === 'locked' ? 'Đã khóa tài khoản.' : 'Đã mở khóa tài khoản.']);
    }

    case 'admin_delete_user':
    case 'delete_staff_account': {
        $admin = requireAdmin($user);
        $targetId = (int)($body['user_id'] ?? 0);
        $stmt = $pdo->prepare('SELECT * FROM users WHERE id = ? LIMIT 1');
        $stmt->execute([$targetId]);
        $target = $stmt->fetch();
        if (!$target || $target['role'] === 'admin') jsonOut(['success' => false, 'message' => 'Không thể xóa tài khoản ADMIN chính.'], 403);
        $pdo->prepare('DELETE FROM album_permissions WHERE user_id = ?')->execute([$targetId]);
        $pdo->prepare('DELETE FROM remember_tokens WHERE user_id = ?')->execute([$targetId]);
        $pdo->prepare('DELETE FROM users WHERE id = ?')->execute([$targetId]);
        writeAuditLog($pdo, $admin, 'user_delete', 'user', (string)$targetId, "Xóa tài khoản {$target['email']}");
        jsonOut(['success' => true, 'message' => 'Đã xóa tài khoản USER.']);
    }

    case 'admin_update_permissions': {
        $admin = requireAdmin($user);
        $targetId = (int)($body['user_id'] ?? 0);
        $stmt = $pdo->prepare('SELECT * FROM users WHERE id = ? LIMIT 1');
        $stmt->execute([$targetId]);
        $target = $stmt->fetch();
        if (!$target || $target['role'] === 'admin') jsonOut(['success' => false, 'message' => 'Không thể thay đổi quyền tài khoản ADMIN chính.'], 403);
        $perms = normalizePermissions($body['permissions'] ?? [], 'user');
        $pdo->prepare('UPDATE users SET permissions = ?, updated_at = ? WHERE id = ?')->execute([json_encode($perms, JSON_UNESCAPED_UNICODE), nowUtc(), $targetId]);
        writeAuditLog($pdo, $admin, 'permissions_update', 'user', (string)$targetId, 'Cập nhật ma trận quyền cho ' . $target['email']);
        jsonOut(['success' => true, 'permissions' => $perms, 'message' => 'Đã lưu cấu hình phân quyền.']);
    }

    case 'admin_list_albums': {
        requireAdmin($user);
        $rows = $pdo->query('SELECT a.*, u.name AS owner_name, u.email AS owner_email, (SELECT COUNT(*) FROM album_photos ap WHERE ap.album_id = a.id) AS uploaded_count, (SELECT COUNT(*) FROM photo_selections ps WHERE ps.folder_id = a.folder_id) AS selected_count FROM albums a LEFT JOIN users u ON u.id = a.user_id ORDER BY a.id DESC')->fetchAll();
        foreach ($rows as &$r) {
            $gStmt = $pdo->prepare('SELECT gp.*, u.name AS user_name, u.username, u.email FROM album_permissions gp JOIN users u ON u.id = gp.user_id WHERE gp.album_id = ?');
            $gStmt->execute([(int)$r['id']]);
            $r['assigned_users'] = $gStmt->fetchAll();
        }
        jsonOut(['success' => true, 'albums' => $rows]);
    }

    case 'admin_assign_album_users': {
        $admin = requireAdmin($user);
        $albumId = (int)($body['album_id'] ?? 0);
        $assignments = is_array($body['assignments'] ?? null) ? $body['assignments'] : [];
        $aStmt = $pdo->prepare('SELECT * FROM albums WHERE id = ? LIMIT 1');
        $aStmt->execute([$albumId]);
        $album = $aStmt->fetch();
        if (!$album) jsonOut(['success' => false, 'message' => 'Không tìm thấy album.'], 404);

        $pdo->prepare('DELETE FROM album_permissions WHERE album_id = ?')->execute([$albumId]);
        $ins = $pdo->prepare('INSERT INTO album_permissions (album_id, user_id, granted_by, can_view, can_edit, can_delete, can_upload, can_download, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
        $count = 0;
        foreach ($assignments as $item) {
            $uidGrant = (int)($item['user_id'] ?? 0);
            if ($uidGrant <= 0 || $uidGrant === (int)$album['user_id']) continue;
            $uCheck = $pdo->prepare('SELECT id FROM users WHERE id = ? AND role != "admin"');
            $uCheck->execute([$uidGrant]);
            if (!$uCheck->fetch()) continue;
            $ins->execute([
                $albumId,
                $uidGrant,
                $admin['id'],
                !empty($item['can_view']) ? 1 : 0,
                !empty($item['can_edit']) ? 1 : 0,
                !empty($item['can_delete']) ? 1 : 0,
                !empty($item['can_upload']) ? 1 : 0,
                !empty($item['can_download']) ? 1 : 0,
                nowUtc(),
            ]);
            $count++;
        }
        writeAuditLog($pdo, $admin, 'album_assign', 'album', (string)$albumId, "Phân quyền album \"{$album['album_name']}\" cho $count USER");
        jsonOut(['success' => true, 'message' => 'Đã cập nhật quyền truy cập album.', 'assigned_count' => $count]);
    }

    case 'admin_list_audit_logs': {
        requireAdmin($user);
        $limit = min(200, max(10, (int)($body['limit'] ?? 80)));
        $actorFilter = (int)($body['user_id'] ?? 0);
        if ($actorFilter > 0) {
            $stmt = $pdo->prepare("SELECT * FROM audit_logs WHERE actor_user_id = ? ORDER BY id DESC LIMIT $limit");
            $stmt->execute([$actorFilter]);
            $rows = $stmt->fetchAll();
        } else {
            $rows = $pdo->query("SELECT * FROM audit_logs ORDER BY id DESC LIMIT $limit")->fetchAll();
        }
        jsonOut(['success' => true, 'logs' => $rows]);
    }

    // =========================================================================
    // KHÔNG GIAN LÀM VIỆC USER & ALBUM ĐƯỢC CẤP QUYỀN
    // =========================================================================
    case 'user_dashboard_summary': {
        $me = requireAuth($user);
        $stmt = $pdo->prepare('SELECT DISTINCT a.* FROM albums a LEFT JOIN album_permissions ap ON ap.album_id = a.id AND ap.user_id = ? WHERE a.deleted_at IS NULL AND (a.user_id = ? OR (ap.user_id = ? AND ap.can_view = 1)) ORDER BY a.id DESC');
        $stmt->execute([$me['id'], $me['id'], $me['id']]);
        $albums = $me['role'] === 'admin'
            ? $pdo->query('SELECT * FROM albums WHERE deleted_at IS NULL ORDER BY id DESC')->fetchAll()
            : $stmt->fetchAll();

        $accessibleCount = 0;
        $uploadedPhotos = 0;
        foreach ($albums as $alb) {
            $acc = getAlbumAccessForUser($pdo, $alb, $me);
            if ($acc['view']) {
                $accessibleCount++;
                $pCnt = $pdo->prepare('SELECT COUNT(*) FROM album_photos WHERE album_id = ?');
                $pCnt->execute([(int)$alb['id']]);
                $uploadedPhotos += (int)$pCnt->fetchColumn();
            }
        }
        $logStmt = $pdo->prepare('SELECT * FROM audit_logs WHERE actor_user_id = ? ORDER BY id DESC LIMIT 10');
        $logStmt->execute([$me['id']]);
        jsonOut([
            'success' => true,
            'stats' => [
                'accessibleAlbums' => $accessibleCount,
                'uploadedPhotos' => $uploadedPhotos,
                'activePermissions' => count(array_filter($me['permissions'])),
                'lastLoginAt' => $me['last_login_at'],
            ],
            'recentLogs' => $logStmt->fetchAll(),
        ]);
    }

    case 'load_my_activity': {
        $me = requireAuth($user);
        $stmt = $pdo->prepare('SELECT * FROM audit_logs WHERE actor_user_id = ? ORDER BY id DESC LIMIT 50');
        $stmt->execute([$me['id']]);
        jsonOut(['success' => true, 'logs' => $stmt->fetchAll()]);
    }

    case 'load_albums': {
        if (!$user) jsonOut(['success' => true, 'data' => []]);
        if ($user['role'] === 'admin') {
            $rows = $pdo->query('SELECT a.*, u.name AS owner_name FROM albums a LEFT JOIN users u ON u.id = a.user_id WHERE a.deleted_at IS NULL ORDER BY a.id DESC')->fetchAll();
        } else {
            if (!hasPerm($user, 'view_album')) jsonOut(['success' => true, 'data' => []]);
            $stmt = $pdo->prepare('SELECT DISTINCT a.*, u.name AS owner_name FROM albums a LEFT JOIN users u ON u.id = a.user_id LEFT JOIN album_permissions ap ON ap.album_id = a.id AND ap.user_id = ? WHERE a.deleted_at IS NULL AND (a.user_id = ? OR (ap.user_id = ? AND ap.can_view = 1)) ORDER BY a.id DESC');
            $stmt->execute([$uid, $uid, $uid]);
            $rows = $stmt->fetchAll();
        }
        $out = [];
        foreach ($rows as $r) {
            $acc = getAlbumAccessForUser($pdo, $r, $user);
            if (!$acc['view']) continue;
            $r['effective_permissions'] = $acc;
            $pCnt = $pdo->prepare('SELECT COUNT(*) FROM album_photos WHERE album_id = ?');
            $pCnt->execute([(int)$r['id']]);
            $r['uploaded_count'] = (int)$pCnt->fetchColumn();
            $sStmt = $pdo->prepare('SELECT COUNT(*) FROM photo_selections WHERE folder_id = ?');
            $sStmt->execute([(string)$r['folder_id']]);
            $r['selected_count'] = (int)$sStmt->fetchColumn();
            $out[] = $r;
        }
        jsonOut(['success' => true, 'data' => $out]);
    }

    case 'load_deleted_albums': {
        $me = requireAuth($user);
        if ($me['role'] === 'admin') {
            $rows = $pdo->query('SELECT * FROM albums WHERE deleted_at IS NOT NULL ORDER BY id DESC')->fetchAll();
        } else {
            $stmt = $pdo->prepare('SELECT * FROM albums WHERE user_id = ? AND deleted_at IS NOT NULL ORDER BY id DESC');
            $stmt->execute([$uid]);
            $rows = $stmt->fetchAll();
        }
        jsonOut(['success' => true, 'data' => $rows]);
    }

    case 'load_album_detail': {
        $me = requireAuth($user);
        $albumId = (int)($body['album_id'] ?? $_GET['album_id'] ?? 0);
        $stmt = $pdo->prepare('SELECT * FROM albums WHERE id = ? AND deleted_at IS NULL LIMIT 1');
        $stmt->execute([$albumId]);
        $album = $stmt->fetch();
        if (!$album) jsonOut(['success' => false, 'message' => 'Không tìm thấy album.'], 404);
        $acc = getAlbumAccessForUser($pdo, $album, $me);
        if (!$acc['view']) {
            writeAuditLog($pdo, $me, 'unauthorized_access', 'album', (string)$albumId, 'Cố truy cập album không được cấp quyền');
            jsonOut(['success' => false, 'message' => 'Bạn không có quyền xem album này.'], 403);
        }
        $pStmt = $pdo->prepare('SELECT id, album_id, uploaded_by, file_name, mime_type, file_size, category, created_at FROM album_photos WHERE album_id = ? ORDER BY id DESC');
        $pStmt->execute([$albumId]);
        $photos = array_map(function ($p) {
            $p['id'] = (int)$p['id'];
            $p['url'] = 'photowedding/app.php?media_photo=' . $p['id'];
            $p['download_url'] = 'photowedding/app.php?media_photo=' . $p['id'] . '&download=1';
            return $p;
        }, $pStmt->fetchAll());
        jsonOut(['success' => true, 'album' => $album, 'permissions' => $acc, 'photos' => $photos]);
    }

    case 'save_album': {
        $me = requireAuth($user);
        if (!hasPerm($me, 'create_album')) {
            jsonOut(['success' => false, 'message' => 'Bạn chưa được ADMIN cấp quyền tạo album.'], 403);
        }
        $albumName = trim((string)($body['album_name'] ?? ''));
        $folderId = trim((string)($body['folder_id'] ?? ''));
        $sourceType = in_array((string)($body['source_type'] ?? ''), ['drive', 'upload', 'mixed'], true)
            ? (string)$body['source_type']
            : ($folderId !== '' ? 'drive' : 'upload');
        $description = trim((string)($body['description'] ?? ''));
        $allowSave = !empty($body['allow_save']) ? 1 : 0;
        if ($albumName === '') $albumName = 'Album mới ' . gmdate('d/m/Y');
        if ($folderId === '') $folderId = 'local-' . bin2hex(random_bytes(5));

        $pdo->prepare('INSERT INTO albums (user_id, album_name, folder_id, source_type, description, allow_save, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
            ->execute([$uid, $albumName, $folderId, $sourceType, $description, $allowSave, nowUtc(), nowUtc()]);
        $newId = (int)$pdo->lastInsertId();
        $row = $pdo->prepare('SELECT * FROM albums WHERE id = ?');
        $row->execute([$newId]);
        writeAuditLog($pdo, $me, 'album_create', 'album', (string)$newId, "Tạo album \"$albumName\"");
        jsonOut(['success' => true, 'id' => $newId, 'data' => $row->fetch()]);
    }

    case 'update_album_info': {
        $me = requireAuth($user);
        $aid = (int)($body['album_id'] ?? 0);
        $stmt = $pdo->prepare('SELECT * FROM albums WHERE id = ? AND deleted_at IS NULL LIMIT 1');
        $stmt->execute([$aid]);
        $album = $stmt->fetch();
        if (!$album) jsonOut(['success' => false, 'message' => 'Không tìm thấy album.'], 404);
        $acc = getAlbumAccessForUser($pdo, $album, $me);
        if (!$acc['edit']) jsonOut(['success' => false, 'message' => 'Bạn không có quyền chỉnh sửa album này.'], 403);

        $name = trim((string)($body['album_name'] ?? $album['album_name']));
        $desc = trim((string)($body['description'] ?? $album['description'] ?? ''));
        $allow = array_key_exists('allow_save', $body) ? (!empty($body['allow_save']) ? 1 : 0) : (int)$album['allow_save'];
        if (mb_strlen($name) < 2) jsonOut(['success' => false, 'message' => 'Tên album tối thiểu 2 ký tự.'], 400);
        $pdo->prepare('UPDATE albums SET album_name = ?, description = ?, allow_save = ?, updated_at = ? WHERE id = ?')
            ->execute([$name, $desc, $allow, nowUtc(), $aid]);
        writeAuditLog($pdo, $me, 'album_update', 'album', (string)$aid, "Cập nhật album \"$name\"");
        jsonOut(['success' => true, 'message' => 'Đã cập nhật thông tin album.']);
    }

    case 'update_album_permission': {
        $me = requireAuth($user);
        $aid = (int)($body['album_id'] ?? 0);
        $stmt = $pdo->prepare('SELECT * FROM albums WHERE id = ? LIMIT 1');
        $stmt->execute([$aid]);
        $album = $stmt->fetch();
        if (!$album) jsonOut(['success' => false, 'message' => 'Không tìm thấy album.'], 404);
        $acc = getAlbumAccessForUser($pdo, $album, $me);
        if (!$acc['edit']) jsonOut(['success' => false, 'message' => 'Bạn không có quyền sửa quyền tải album này.'], 403);
        $allow = !empty($body['allow_save']) ? 1 : 0;
        $pdo->prepare('UPDATE albums SET allow_save = ?, updated_at = ? WHERE id = ?')->execute([$allow, nowUtc(), $aid]);
        writeAuditLog($pdo, $me, 'album_update', 'album', (string)$aid, "Cập nhật quyền khách tải ảnh ($allow)");
        jsonOut(['success' => true, 'allow_save' => $allow]);
    }

    case 'delete_album': {
        $me = requireAuth($user);
        $aid = (int)($body['album_id'] ?? 0);
        $stmt = $pdo->prepare('SELECT * FROM albums WHERE id = ? LIMIT 1');
        $stmt->execute([$aid]);
        $album = $stmt->fetch();
        if (!$album) jsonOut(['success' => false, 'message' => 'Không tìm thấy album.'], 404);
        $acc = getAlbumAccessForUser($pdo, $album, $me);
        if (!$acc['delete']) jsonOut(['success' => false, 'message' => 'Bạn không có quyền xóa album này.'], 403);
        $pdo->prepare('UPDATE albums SET deleted_at = CURRENT_TIMESTAMP WHERE id = ?')->execute([$aid]);
        writeAuditLog($pdo, $me, 'album_delete', 'album', (string)$aid, "Xóa album \"{$album['album_name']}\"");
        jsonOut(['success' => true]);
    }

    case 'restore_album': {
        $me = requireAuth($user);
        $aid = (int)($body['album_id'] ?? 0);
        $stmt = $pdo->prepare('SELECT * FROM albums WHERE id = ? LIMIT 1');
        $stmt->execute([$aid]);
        $album = $stmt->fetch();
        if (!$album) jsonOut(['success' => false, 'message' => 'Không tìm thấy album.'], 404);
        if ($me['role'] !== 'admin' && ((int)$album['user_id'] !== $uid || !hasPerm($me, 'delete_album'))) {
            jsonOut(['success' => false, 'message' => 'Bạn không có quyền khôi phục album này.'], 403);
        }
        $pdo->prepare('UPDATE albums SET deleted_at = NULL WHERE id = ?')->execute([$aid]);
        writeAuditLog($pdo, $me, 'album_restore', 'album', (string)$aid, "Khôi phục album \"{$album['album_name']}\"");
        jsonOut(['success' => true]);
    }

    case 'upload_album_photos': {
        $me = requireAuth($user);
        $albumId = (int)($_POST['album_id'] ?? $body['album_id'] ?? 0);
        $stmt = $pdo->prepare('SELECT * FROM albums WHERE id = ? AND deleted_at IS NULL LIMIT 1');
        $stmt->execute([$albumId]);
        $album = $stmt->fetch();
        if (!$album) jsonOut(['success' => false, 'message' => 'Không tìm thấy album.'], 404);
        $acc = getAlbumAccessForUser($pdo, $album, $me);
        if (!$acc['upload']) jsonOut(['success' => false, 'message' => 'Bạn chưa được cấp quyền tải ảnh lên album này.'], 403);

        $filesInput = $_FILES['photos'] ?? ($_FILES['file'] ?? null);
        if (!$filesInput) jsonOut(['success' => false, 'message' => 'Vui lòng chọn ít nhất 1 tệp ảnh hợp lệ.'], 400);

        $albumDir = $uploadsDir . '/' . $albumId;
        if (!is_dir($albumDir)) mkdir($albumDir, 0755, true);

        $allowedMimes = ['image/jpeg' => 'jpg', 'image/png' => 'png', 'image/webp' => 'webp', 'image/gif' => 'gif'];
        $names = is_array($filesInput['name']) ? $filesInput['name'] : [$filesInput['name']];
        $tmps = is_array($filesInput['tmp_name']) ? $filesInput['tmp_name'] : [$filesInput['tmp_name']];
        $errs = is_array($filesInput['error']) ? $filesInput['error'] : [$filesInput['error']];
        $sizes = is_array($filesInput['size']) ? $filesInput['size'] : [$filesInput['size']];

        $saved = [];
        $finfo = new finfo(FILEINFO_MIME_TYPE);
        foreach ($names as $idx => $origName) {
            if (($errs[$idx] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) continue;
            $tmp = (string)$tmps[$idx];
            $size = (int)($sizes[$idx] ?? 0);
            if ($size <= 0 || $size > 20 * 1024 * 1024) continue;
            $mime = (string)$finfo->file($tmp);
            if (!isset($allowedMimes[$mime])) continue;

            $storedName = bin2hex(random_bytes(12)) . '.' . $allowedMimes[$mime];
            if (!move_uploaded_file($tmp, $albumDir . '/' . $storedName)) continue;

            $cleanName = basename((string)$origName);
            $pdo->prepare('INSERT INTO album_photos (album_id, uploaded_by, file_name, stored_name, mime_type, file_size, category, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
                ->execute([$albumId, $uid, $cleanName, $storedName, $mime, $size, 'Uploaded', nowUtc()]);
            $pid = (int)$pdo->lastInsertId();
            $saved[] = ['id' => $pid, 'file_name' => $cleanName, 'url' => 'photowedding/app.php?media_photo=' . $pid];
        }
        if (count($saved) === 0) {
            jsonOut(['success' => false, 'message' => 'Không có ảnh hợp lệ được tải lên (hỗ trợ JPG, PNG, WEBP, GIF tối đa 20MB).'], 400);
        }
        writeAuditLog($pdo, $me, 'photo_upload', 'album', (string)$albumId, 'Tải lên ' . count($saved) . ' ảnh');
        jsonOut(['success' => true, 'message' => 'Đã tải lên ' . count($saved) . ' ảnh.', 'photos' => $saved]);
    }

    case 'delete_uploaded_photo': {
        $me = requireAuth($user);
        $photoId = (int)($body['photo_id'] ?? 0);
        $stmt = $pdo->prepare('SELECT p.*, a.user_id AS album_owner_id FROM album_photos p JOIN albums a ON a.id = p.album_id WHERE p.id = ? LIMIT 1');
        $stmt->execute([$photoId]);
        $row = $stmt->fetch();
        if (!$row) jsonOut(['success' => false, 'message' => 'Không tìm thấy ảnh.'], 404);
        $acc = getAlbumAccessForUser($pdo, ['id' => (int)$row['album_id'], 'user_id' => (int)$row['album_owner_id']], $me);
        if (!$acc['delete'] && !$acc['edit']) {
            jsonOut(['success' => false, 'message' => 'Bạn không có quyền xóa ảnh trong album này.'], 403);
        }
        $filePath = $uploadsDir . '/' . (int)$row['album_id'] . '/' . basename((string)$row['stored_name']);
        if (is_file($filePath)) @unlink($filePath);
        $pdo->prepare('DELETE FROM album_photos WHERE id = ?')->execute([$photoId]);
        writeAuditLog($pdo, $me, 'photo_delete', 'album_photo', (string)$photoId, "Xóa ảnh {$row['file_name']}");
        jsonOut(['success' => true]);
    }

    case 'create_share_link': {
        $me = requireAuth($user);
        $folderId = trim((string)($body['folder_id'] ?? ''));
        $aStmt = $pdo->prepare('SELECT * FROM albums WHERE folder_id = ? AND deleted_at IS NULL LIMIT 1');
        $aStmt->execute([$folderId]);
        $album = $aStmt->fetch();
        if ($album) {
            $acc = getAlbumAccessForUser($pdo, $album, $me);
            if (!$acc['view']) jsonOut(['success' => false, 'message' => 'Bạn không có quyền chia sẻ album này.'], 403);
        }
        $token = bin2hex(random_bytes(8));
        $slugBase = slugifyClean((string)($body['album_name'] ?? ($album['album_name'] ?? 'album')));
        $slug = $slugBase;
        $code = trim((string)($body['access_code'] ?? ''));
        $hash = $code !== '' ? password_hash($code, PASSWORD_DEFAULT) : '';
        $pdo->prepare('INSERT INTO shares (token, slug, folder_id, owner_user_id, access_code_hash, requires_code) VALUES (?, ?, ?, ?, ?, ?)')
            ->execute([$token, $slug, $folderId, $uid, $hash, $code !== '' ? 1 : 0]);
        jsonOut(['success' => true, 'url' => "/?a=$slug", 'slug' => $slug, 'requires_code' => $code !== '', 'token' => $token]);
    }

    case 'resolve_share_slug': {
        $slug = trim((string)($body['slug'] ?? ''));
        $stmt = $pdo->prepare('SELECT * FROM shares WHERE token = ? OR LOWER(slug) = LOWER(?) LIMIT 1');
        $stmt->execute([$slug, $slug]);
        $s = $stmt->fetch();
        if (!$s) jsonOut(['success' => false, 'message' => 'Link chia sẻ không tồn tại hoặc đã bị gỡ.'], 404);
        $aStmt = $pdo->prepare('SELECT * FROM albums WHERE folder_id = ? AND deleted_at IS NULL LIMIT 1');
        $aStmt->execute([$s['folder_id']]);
        $album = $aStmt->fetch();
        jsonOut([
            'success' => true,
            'share' => [
                'slug' => $s['slug'],
                'token' => $s['token'],
                'folder_id' => $s['folder_id'],
                'owner_user_id' => (int)$s['owner_user_id'],
                'album_name' => $album ? $album['album_name'] : $s['slug'],
                'requires_code' => (bool)$s['requires_code'],
                'allow_save' => $album ? ((int)$album['allow_save'] === 1) : true,
            ],
        ]);
    }

    case 'get_share_permission': {
        $keyOrSlug = trim((string)($body['share_slug'] ?? $body['share_token'] ?? ''));
        $stmt = $pdo->prepare('SELECT a.allow_save FROM shares s LEFT JOIN albums a ON a.folder_id = s.folder_id AND a.deleted_at IS NULL WHERE s.token = ? OR LOWER(s.slug) = LOWER(?) LIMIT 1');
        $stmt->execute([$keyOrSlug, $keyOrSlug]);
        $row = $stmt->fetch();
        jsonOut(['success' => true, 'allow_save' => $row ? ((int)$row['allow_save'] === 1) : true]);
    }

    case 'load_portfolio_setup': {
        $me = requireAuth($user);
        $raw = $pdo->query("SELECT state_value FROM kv_state WHERE state_key = 'portfolioSetup' LIMIT 1")->fetchColumn();
        $portfolio = $raw ? (json_decode((string)$raw, true) ?: ['albums' => [], 'photos' => []]) : ['albums' => [], 'photos' => []];
        $albums = $me['role'] === 'admin'
            ? $pdo->query('SELECT * FROM albums WHERE deleted_at IS NULL ORDER BY id DESC')->fetchAll()
            : $pdo->query("SELECT * FROM albums WHERE user_id = $uid AND deleted_at IS NULL ORDER BY id DESC")->fetchAll();
        jsonOut(['success' => true, 'portfolio' => $portfolio, 'albums' => $albums]);
    }

    case 'save_portfolio_setup': {
        $admin = requireAdmin($user);
        $pIn = is_array($body['portfolio'] ?? null) ? $body['portfolio'] : $body;
        $pData = [
            'updated_at' => nowUtc(),
            'headline' => (string)($pIn['headline'] ?? ''),
            'subtitle' => (string)($pIn['subtitle'] ?? ''),
            'albums' => is_array($pIn['albums'] ?? null) ? $pIn['albums'] : [],
            'photos' => is_array($pIn['photos'] ?? null) ? $pIn['photos'] : [],
        ];
        $pdo->prepare('INSERT INTO kv_state (state_key, state_value) VALUES (?, ?) ON CONFLICT(state_key) DO UPDATE SET state_value = excluded.state_value')
            ->execute(['portfolioSetup', json_encode($pData, JSON_UNESCAPED_UNICODE)]);
        writeAuditLog($pdo, $admin, 'portfolio_update', 'portfolio', 'public', 'Cập nhật cấu hình Portfolio công khai');
        jsonOut(['success' => true, 'portfolio' => $pData, 'message' => 'Đã lưu và xuất bản Portfolio thành công!']);
    }

    case 'load_public_portfolio': {
        $primary = $pdo->query("SELECT name, email, phone FROM users WHERE role = 'admin' ORDER BY id ASC LIMIT 1")->fetch();
        $raw = $pdo->query("SELECT state_value FROM kv_state WHERE state_key = 'portfolioSetup' LIMIT 1")->fetchColumn();
        $portfolio = $raw ? (json_decode((string)$raw, true) ?: []) : [];
        if (empty($portfolio['albums']) && is_file(__DIR__ . '/public-portfolio.json')) {
            $pub = json_decode((string)file_get_contents(__DIR__ . '/public-portfolio.json'), true);
            if (is_array($pub)) $portfolio = $pub;
        }
        jsonOut([
            'success' => true,
            'curated' => true,
            'updated_at' => $portfolio['updated_at'] ?? null,
            'studio' => [
                'name' => $primary['name'] ?? 'TEEMEDIA',
                'phone' => $primary['phone'] ?? '0386 038 930',
                'email' => $primary['email'] ?? '',
            ],
            'albums' => $portfolio['albums'] ?? [],
            'photos' => $portfolio['photos'] ?? [],
        ]);
    }

    case 'load_state': {
        $keys = $body['keys'] ?? [];
        $out = [];
        $stmt = $pdo->prepare('SELECT state_value FROM kv_state WHERE state_key = ?');
        foreach ($keys as $k) {
            $stmt->execute([(string)$k]);
            if ($row = $stmt->fetch()) $out[(string)$k] = json_decode((string)$row['state_value'], true);
        }
        jsonOut(['success' => true, 'data' => $out]);
    }

    case 'save_state': {
        requireAuth($user);
        $data = $body['data'] ?? [];
        $stmt = $pdo->prepare('INSERT INTO kv_state (state_key, state_value) VALUES (?, ?) ON CONFLICT(state_key) DO UPDATE SET state_value = excluded.state_value');
        foreach ($data as $k => $v) {
            $stmt->execute([(string)$k, json_encode($v, JSON_UNESCAPED_UNICODE)]);
        }
        jsonOut(['success' => true]);
    }

    case 'save_photo_selection':
    case 'confirm_guest_selection': {
        $fid = trim((string)($body['folder_id'] ?? ''));
        if ($fid === '') jsonOut(['success' => false, 'message' => 'Thiếu folder_id.'], 400);
        $selectedPhotos = is_array($body['selected_photos'] ?? null) ? $body['selected_photos'] : [];
        $photoMeta = is_array($body['photo_meta'] ?? null) ? $body['photo_meta'] : [];
        $guestName = trim((string)($body['guest_name'] ?? '')) ?: ($user ? $user['name'] : 'Khách xem album');
        $shareToken = trim((string)($body['share_token'] ?? ''));
        $metaById = [];
        foreach ($photoMeta as $m) {
            if (!empty($m['id'])) $metaById[(string)$m['id']] = $m;
        }
        $albumStmt = $pdo->prepare('SELECT user_id, album_name FROM albums WHERE folder_id = ? AND deleted_at IS NULL LIMIT 1');
        $albumStmt->execute([$fid]);
        $albumRow = $albumStmt->fetch();
        $ownerId = $albumRow ? (int)$albumRow['user_id'] : 1;

        $pdo->prepare('DELETE FROM photo_selections WHERE folder_id = ?')->execute([$fid]);
        $ins = $pdo->prepare('INSERT INTO photo_selections (owner_user_id, folder_id, photo_id, photo_name, category, guest_name, share_token) VALUES (?, ?, ?, ?, ?, ?, ?)');
        foreach ($selectedPhotos as $pid) {
            $pidStr = (string)$pid;
            $meta = $metaById[$pidStr] ?? [];
            $ins->execute([$ownerId, $fid, $pidStr, (string)($meta['name'] ?? $pidStr), (string)($meta['category'] ?? 'Album'), $guestName, $shareToken]);
        }
        $pdo->prepare('INSERT INTO kv_state (state_key, state_value) VALUES (?, ?) ON CONFLICT(state_key) DO UPDATE SET state_value = excluded.state_value')
            ->execute(["photoSelectionsByAlbum:$fid", json_encode(array_values($selectedPhotos), JSON_UNESCAPED_UNICODE)]);
        if ($action === 'confirm_guest_selection') {
            $count = count($selectedPhotos);
            $title = $albumRow ? $albumRow['album_name'] : $fid;
            $pdo->prepare('INSERT INTO notifications (user_id, title, message) VALUES (?, ?, ?)')
                ->execute([$ownerId, "Khách đã chốt chọn $count ảnh", "$guestName vừa gửi danh sách $count ảnh đã chọn trong album \"$title\"."]);
        }
        jsonOut(['success' => true, 'total_selected' => count($selectedPhotos), 'message' => 'Đã lưu lựa chọn ảnh vào database.']);
    }

    case 'load_album_selections': {
        $me = requireAuth($user);
        $fid = trim((string)($body['folder_id'] ?? ''));
        $aStmt = $pdo->prepare('SELECT * FROM albums WHERE folder_id = ? AND deleted_at IS NULL LIMIT 1');
        $aStmt->execute([$fid]);
        $album = $aStmt->fetch();
        if ($album) {
            $acc = getAlbumAccessForUser($pdo, $album, $me);
            if (!$acc['view']) jsonOut(['success' => false, 'message' => 'Bạn không có quyền xem dữ liệu album này.'], 403);
        } elseif ($me['role'] !== 'admin') {
            jsonOut(['success' => false, 'message' => 'Không tìm thấy album thuộc phạm vi của bạn.'], 403);
        }
        $stmt = $pdo->prepare('SELECT * FROM photo_selections WHERE folder_id = ? ORDER BY selected_at DESC, id DESC');
        $stmt->execute([$fid]);
        $records = $stmt->fetchAll();
        $selectedIds = array_map(fn($r) => (string)$r['photo_id'], $records);
        $guests = array_values(array_unique(array_filter(array_map(fn($r) => (string)$r['guest_name'], $records))));
        jsonOut([
            'success' => true,
            'folder_id' => $fid,
            'selected_ids' => $selectedIds,
            'records' => $records,
            'summary' => [
                'total_selected' => count($selectedIds),
                'last_selected_at' => $records[0]['selected_at'] ?? null,
                'guests' => $guests,
            ],
        ]);
    }

    case 'load_all_comments':
        jsonOut(['success' => true, 'data' => $pdo->query('SELECT * FROM comments ORDER BY id ASC')->fetchAll()]);

    case 'load_comments': {
        $stmt = $pdo->prepare('SELECT * FROM comments WHERE photo_id = ? ORDER BY id ASC');
        $stmt->execute([(string)($body['photo_id'] ?? '')]);
        jsonOut(['success' => true, 'data' => $stmt->fetchAll()]);
    }

    case 'save_comment': {
        $pid = (string)($body['photo_id'] ?? '');
        $text = trim((string)($body['comment_text'] ?? ''));
        $author = $user ? $user['name'] : 'Khách xem album';
        $pdo->prepare('INSERT INTO comments (photo_id, user_id, author, comment_text) VALUES (?, ?, ?, ?)')->execute([$pid, $uid, $author, $text]);
        jsonOut(['success' => true]);
    }

    case 'get_notifications': {
        if (!$user) jsonOut(['success' => true, 'notifications' => []]);
        $stmt = $pdo->prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY id DESC');
        $stmt->execute([$uid]);
        jsonOut(['success' => true, 'notifications' => $stmt->fetchAll()]);
    }

    case 'mark_notification_read':
        requireAuth($user);
        $pdo->prepare('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?')->execute([(int)($body['notification_id'] ?? 0), $uid]);
        jsonOut(['success' => true]);

    case 'load_chat': {
        $cid = trim((string)($body['conversation_id'] ?? '')) ?: 'conv-default';
        $stmt = $pdo->prepare('SELECT sender_type, message, created_at FROM chat_messages WHERE conversation_id = ? ORDER BY id ASC');
        $stmt->execute([$cid]);
        jsonOut(['success' => true, 'conversation_id' => $cid, 'data' => $stmt->fetchAll(), 'typing' => null]);
    }

    case 'contact_admin': {
        $cid = trim((string)($body['conversation_id'] ?? '')) ?: 'conv-default';
        $msg = trim((string)($body['message'] ?? ''));
        $pdo->prepare('INSERT INTO chat_messages (conversation_id, sender_type, message) VALUES (?, "guest", ?)')->execute([$cid, $msg]);
        $stmt = $pdo->prepare('SELECT sender_type, message, created_at FROM chat_messages WHERE conversation_id = ? ORDER BY id ASC');
        $stmt->execute([$cid]);
        jsonOut(['success' => true, 'conversation_id' => $cid, 'data' => $stmt->fetchAll(), 'message' => 'Đã gửi tin nhắn tới admin.']);
    }

    case 'set_chat_typing':
        jsonOut(['success' => true, 'conversation_id' => (string)($body['conversation_id'] ?? 'conv-default')]);

    // Studio CRM / Contracts / Invoices / Photographers / Reports (tách biệt dữ liệu theo user_id + kiểm tra quyền manage_customers)
    case 'photographers_list': {
        $me = requireAuth($user);
        if (!hasPerm($me, 'manage_customers')) jsonOut(['success' => false, 'message' => 'Bạn không có quyền xem quản lý thợ chụp.'], 403);
        $rows = $me['role'] === 'admin'
            ? $pdo->query('SELECT * FROM photographers ORDER BY id DESC')->fetchAll()
            : $pdo->query("SELECT * FROM photographers WHERE user_id = $uid ORDER BY id DESC")->fetchAll();
        $out = array_map(function ($r) {
            $r['shootLocation'] = $r['shoot_location'];
            $r['shootDates'] = json_decode($r['shoot_dates'] ?: '[]', true) ?: [];
            return $r;
        }, $rows);
        jsonOut(['success' => true, 'photographers' => $out]);
    }

    case 'photographers_save': {
        $me = requireAuth($user);
        if (!hasPerm($me, 'manage_customers')) jsonOut(['success' => false, 'message' => 'Bạn không có quyền quản lý thợ chụp.'], 403);
        $p = $body['photographer'] ?? [];
        $pid = (int)($p['id'] ?? 0);
        $dates = json_encode($p['shootDates'] ?? []);
        if ($pid > 0) {
            if ($me['role'] === 'admin') {
                $pdo->prepare('UPDATE photographers SET name=?, role=?, phone=?, email=?, zalo=?, facebook=?, shoot_location=?, shoot_dates=?, status=? WHERE id=?')
                    ->execute([$p['name'], $p['role'], $p['phone'] ?? '', $p['email'] ?? '', $p['zalo'] ?? '', $p['facebook'] ?? '', $p['shootLocation'] ?? '', $dates, $p['status'] ?? 'active', $pid]);
            } else {
                $pdo->prepare('UPDATE photographers SET name=?, role=?, phone=?, email=?, zalo=?, facebook=?, shoot_location=?, shoot_dates=?, status=? WHERE id=? AND user_id=?')
                    ->execute([$p['name'], $p['role'], $p['phone'] ?? '', $p['email'] ?? '', $p['zalo'] ?? '', $p['facebook'] ?? '', $p['shootLocation'] ?? '', $dates, $p['status'] ?? 'active', $pid, $uid]);
            }
        } else {
            $pdo->prepare('INSERT INTO photographers (user_id, name, role, phone, email, zalo, facebook, shoot_location, shoot_dates, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
                ->execute([$uid, $p['name'], $p['role'], $p['phone'] ?? '', $p['email'] ?? '', $p['zalo'] ?? '', $p['facebook'] ?? '', $p['shootLocation'] ?? '', $dates, $p['status'] ?? 'active']);
            $pid = (int)$pdo->lastInsertId();
        }
        $p['id'] = $pid;
        jsonOut(['success' => true, 'photographer' => $p]);
    }

    case 'photographers_delete': {
        $me = requireAuth($user);
        if (!hasPerm($me, 'manage_customers')) jsonOut(['success' => false, 'message' => 'Không có quyền.'], 403);
        if ($me['role'] === 'admin') {
            $pdo->prepare('DELETE FROM photographers WHERE id = ?')->execute([(int)($body['id'] ?? 0)]);
        } else {
            $pdo->prepare('DELETE FROM photographers WHERE id = ? AND user_id = ?')->execute([(int)($body['id'] ?? 0), $uid]);
        }
        jsonOut(['success' => true]);
    }

    case 'contracts_list': {
        $me = requireAuth($user);
        if (!hasPerm($me, 'manage_customers')) jsonOut(['success' => false, 'message' => 'Bạn không có quyền xem hợp đồng.'], 403);
        $rows = $me['role'] === 'admin'
            ? $pdo->query('SELECT id, payload FROM contracts ORDER BY id DESC')->fetchAll()
            : $pdo->query("SELECT id, payload FROM contracts WHERE user_id = $uid ORDER BY id DESC")->fetchAll();
        $out = [];
        foreach ($rows as $r) {
            $item = json_decode((string)$r['payload'], true) ?: [];
            $item['id'] = (int)$r['id'];
            $out[] = $item;
        }
        jsonOut(['success' => true, 'contracts' => $out]);
    }

    case 'contracts_save': {
        $me = requireAuth($user);
        if (!hasPerm($me, 'manage_customers')) jsonOut(['success' => false, 'message' => 'Bạn không có quyền lưu hợp đồng.'], 403);
        $c = $body['contract'] ?? [];
        $cid = (int)($c['id'] ?? 0);
        unset($c['id']);
        $payload = json_encode($c, JSON_UNESCAPED_UNICODE);
        if ($cid > 0) {
            if ($me['role'] === 'admin') {
                $pdo->prepare('UPDATE contracts SET payload = ? WHERE id = ?')->execute([$payload, $cid]);
            } else {
                $pdo->prepare('UPDATE contracts SET payload = ? WHERE id = ? AND user_id = ?')->execute([$payload, $cid, $uid]);
            }
        } else {
            $pdo->prepare('INSERT INTO contracts (user_id, payload) VALUES (?, ?)')->execute([$uid, $payload]);
            $cid = (int)$pdo->lastInsertId();
        }
        $c['id'] = $cid;
        jsonOut(['success' => true, 'contract' => $c]);
    }

    case 'contracts_delete': {
        $me = requireAuth($user);
        if (!hasPerm($me, 'manage_customers')) jsonOut(['success' => false], 403);
        if ($me['role'] === 'admin') {
            $pdo->prepare('DELETE FROM contracts WHERE id = ?')->execute([(int)($body['id'] ?? 0)]);
        } else {
            $pdo->prepare('DELETE FROM contracts WHERE id = ? AND user_id = ?')->execute([(int)($body['id'] ?? 0), $uid]);
        }
        jsonOut(['success' => true]);
    }

    case 'invoices_list': {
        $me = requireAuth($user);
        if (!hasPerm($me, 'manage_customers')) jsonOut(['success' => false, 'message' => 'Bạn không có quyền xem hóa đơn.'], 403);
        $rows = $me['role'] === 'admin'
            ? $pdo->query('SELECT id, payload FROM invoices ORDER BY id DESC')->fetchAll()
            : $pdo->query("SELECT id, payload FROM invoices WHERE user_id = $uid ORDER BY id DESC")->fetchAll();
        $out = [];
        foreach ($rows as $r) {
            $item = json_decode((string)$r['payload'], true) ?: [];
            $item['id'] = (int)$r['id'];
            $out[] = $item;
        }
        jsonOut(['success' => true, 'invoices' => $out]);
    }

    case 'invoices_save': {
        $me = requireAuth($user);
        if (!hasPerm($me, 'manage_customers')) jsonOut(['success' => false], 403);
        $inv = $body['invoice'] ?? [];
        $iid = (int)($inv['id'] ?? 0);
        unset($inv['id']);
        $payload = json_encode($inv, JSON_UNESCAPED_UNICODE);
        if ($iid > 0) {
            if ($me['role'] === 'admin') {
                $pdo->prepare('UPDATE invoices SET payload = ? WHERE id = ?')->execute([$payload, $iid]);
            } else {
                $pdo->prepare('UPDATE invoices SET payload = ? WHERE id = ? AND user_id = ?')->execute([$payload, $iid, $uid]);
            }
        } else {
            $pdo->prepare('INSERT INTO invoices (user_id, payload) VALUES (?, ?)')->execute([$uid, $payload]);
            $iid = (int)$pdo->lastInsertId();
        }
        $inv['id'] = $iid;
        jsonOut(['success' => true, 'invoice' => $inv]);
    }

    case 'invoices_delete': {
        $me = requireAuth($user);
        if (!hasPerm($me, 'manage_customers')) jsonOut(['success' => false], 403);
        if ($me['role'] === 'admin') {
            $pdo->prepare('DELETE FROM invoices WHERE id = ?')->execute([(int)($body['id'] ?? 0)]);
        } else {
            $pdo->prepare('DELETE FROM invoices WHERE id = ? AND user_id = ?')->execute([(int)($body['id'] ?? 0), $uid]);
        }
        jsonOut(['success' => true]);
    }

    case 'invoice_catalog_load': {
        requireAuth($user);
        $row = $pdo->prepare('SELECT state_value FROM kv_state WHERE state_key = ?');
        $row->execute(["invoiceCatalog:$uid"]);
        $val = $row->fetchColumn();
        jsonOut(['success' => true, 'catalog' => $val ? (json_decode((string)$val, true) ?: []) : []]);
    }

    case 'invoice_catalog_save': {
        requireAuth($user);
        $cat = $body['catalog'] ?? [];
        $pdo->prepare('INSERT INTO kv_state (state_key, state_value) VALUES (?, ?) ON CONFLICT(state_key) DO UPDATE SET state_value = excluded.state_value')
            ->execute(["invoiceCatalog:$uid", json_encode($cat, JSON_UNESCAPED_UNICODE)]);
        jsonOut(['success' => true, 'catalog' => $cat]);
    }

    case 'customers_list': {
        $me = requireAuth($user);
        if (!hasPerm($me, 'manage_customers')) jsonOut(['success' => false, 'message' => 'Bạn chưa được cấp quyền quản lý khách hàng.'], 403);
        $rows = $me['role'] === 'admin'
            ? $pdo->query('SELECT * FROM customers ORDER BY id DESC')->fetchAll()
            : $pdo->query("SELECT * FROM customers WHERE user_id = $uid ORDER BY id DESC")->fetchAll();
        $out = array_map(function ($r) {
            $r['packageName'] = $r['package_name'];
            $r['shootDate'] = $r['shoot_date'];
            return $r;
        }, $rows);
        jsonOut(['success' => true, 'customers' => $out]);
    }

    case 'customers_save': {
        $me = requireAuth($user);
        if (!hasPerm($me, 'manage_customers')) jsonOut(['success' => false, 'message' => 'Bạn chưa được cấp quyền quản lý khách hàng.'], 403);
        $c = $body['customer'] ?? [];
        $cid = (int)($c['id'] ?? 0);
        if ($cid > 0) {
            if ($me['role'] === 'admin') {
                $pdo->prepare('UPDATE customers SET name=?, phone=?, email=?, social=?, package_name=?, shoot_date=?, budget=?, status=?, notes=? WHERE id=?')
                    ->execute([$c['name'], $c['phone'] ?? '', $c['email'] ?? '', $c['social'] ?? '', $c['packageName'] ?? '', $c['shootDate'] ?? '', (float)($c['budget'] ?? 0), $c['status'] ?? 'lead', $c['notes'] ?? '', $cid]);
            } else {
                $pdo->prepare('UPDATE customers SET name=?, phone=?, email=?, social=?, package_name=?, shoot_date=?, budget=?, status=?, notes=? WHERE id=? AND user_id=?')
                    ->execute([$c['name'], $c['phone'] ?? '', $c['email'] ?? '', $c['social'] ?? '', $c['packageName'] ?? '', $c['shootDate'] ?? '', (float)($c['budget'] ?? 0), $c['status'] ?? 'lead', $c['notes'] ?? '', $cid, $uid]);
            }
        } else {
            $pdo->prepare('INSERT INTO customers (user_id, name, phone, email, social, package_name, shoot_date, budget, status, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
                ->execute([$uid, $c['name'], $c['phone'] ?? '', $c['email'] ?? '', $c['social'] ?? '', $c['packageName'] ?? '', $c['shootDate'] ?? '', (float)($c['budget'] ?? 0), $c['status'] ?? 'lead', $c['notes'] ?? '']);
            $cid = (int)$pdo->lastInsertId();
        }
        writeAuditLog($pdo, $me, 'customer_save', 'customer', (string)$cid, 'Lưu thông tin khách hàng ' . ($c['name'] ?? ''));
        $c['id'] = $cid;
        jsonOut(['success' => true, 'customer' => $c]);
    }

    case 'customers_delete': {
        $me = requireAuth($user);
        if (!hasPerm($me, 'manage_customers')) jsonOut(['success' => false, 'message' => 'Không có quyền.'], 403);
        $cid = (int)($body['id'] ?? 0);
        if ($me['role'] === 'admin') {
            $pdo->prepare('DELETE FROM customers WHERE id = ?')->execute([$cid]);
        } else {
            $pdo->prepare('DELETE FROM customers WHERE id = ? AND user_id = ?')->execute([$cid, $uid]);
        }
        writeAuditLog($pdo, $me, 'customer_delete', 'customer', (string)$cid, 'Xóa hồ sơ khách hàng');
        jsonOut(['success' => true]);
    }

    case 'reports_summary': {
        $me = requireAuth($user);
        $totalAlbums = $me['role'] === 'admin'
            ? (int)$pdo->query('SELECT COUNT(*) FROM albums WHERE deleted_at IS NULL')->fetchColumn()
            : (int)$pdo->query("SELECT COUNT(DISTINCT a.id) FROM albums a LEFT JOIN album_permissions ap ON ap.album_id = a.id AND ap.user_id = $uid WHERE a.deleted_at IS NULL AND (a.user_id = $uid OR ap.user_id = $uid)")->fetchColumn();
        jsonOut([
            'success' => true,
            'report' => [
                'totalAlbums' => $totalAlbums,
                'allowedAlbums' => (int)$pdo->query('SELECT COUNT(*) FROM albums WHERE deleted_at IS NULL AND allow_save = 1')->fetchColumn(),
                'totalSelectedPhotos' => (int)$pdo->query('SELECT COUNT(*) FROM photo_selections')->fetchColumn(),
                'totalComments' => (int)$pdo->query('SELECT COUNT(*) FROM comments')->fetchColumn(),
                'totalPhotographers' => (int)$pdo->query("SELECT COUNT(*) FROM photographers WHERE user_id = $uid")->fetchColumn(),
                'activePhotographers' => (int)$pdo->query("SELECT COUNT(*) FROM photographers WHERE user_id = $uid AND status = 'active'")->fetchColumn(),
                'totalCustomers' => (int)$pdo->query("SELECT COUNT(*) FROM customers WHERE user_id = $uid")->fetchColumn(),
                'totalContracts' => (int)$pdo->query("SELECT COUNT(*) FROM contracts WHERE user_id = $uid")->fetchColumn(),
                'totalContractValue' => 0,
                'totalContractDeposit' => 0,
                'recentContracts' => [],
            ],
        ]);
    }

    default:
        jsonOut(['success' => false, 'message' => "Action không hợp lệ: $action"], 400);
}
