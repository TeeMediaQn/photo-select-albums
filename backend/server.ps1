param(
    [string]$Root = (Split-Path -Parent $PSScriptRoot),
    [int]$Port = 5500
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Web.Extensions
Add-Type -AssemblyName System.Net.Http

$Utf8 = New-Object System.Text.UTF8Encoding($false)
$Utf8Bom = New-Object System.Text.UTF8Encoding($true)
$Latin1 = [System.Text.Encoding]::GetEncoding(28591)
$Json = New-Object System.Web.Script.Serialization.JavaScriptSerializer
$Json.MaxJsonLength = 67108864

$DataDir = Join-Path $Root 'data'
if (-not (Test-Path $DataDir)) { New-Item -ItemType Directory -Path $DataDir -Force | Out-Null }
$UploadsDir = Join-Path $DataDir 'uploads\albums'
if (-not (Test-Path $UploadsDir)) { New-Item -ItemType Directory -Path $UploadsDir -Force | Out-Null }
$DbPath = Join-Path $DataDir 'db.json'
$ConfigPath = Join-Path $DataDir 'config.json'

$PermissionKeys = @(
    'view_album',
    'create_album',
    'edit_album',
    'delete_album',
    'upload_photo',
    'download_photo',
    'manage_customers'
)

$MaxLoginFails = 5
$LoginLockSeconds = 900

function New-RandomHex([int]$Bytes = 16) {
    $buf = New-Object byte[] $Bytes
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    $rng.GetBytes($buf)
    ($buf | ForEach-Object { $_.ToString('x2') }) -join ''
}

function Get-Sha256Hex([string]$Text) {
    $sha = [System.Security.Cryptography.SHA256]::Create()
    $hash = $sha.ComputeHash($Utf8.GetBytes($Text))
    ($hash | ForEach-Object { $_.ToString('x2') }) -join ''
}

function Get-Pbkdf2Hash([string]$Password, [string]$SaltHex, [int]$Iterations = 30000) {
    $pwBytes = $Utf8.GetBytes($Password)
    $saltBytes = $Utf8.GetBytes($SaltHex)
    $hmac = [System.Security.Cryptography.HMACSHA256]::new($pwBytes)
    $block = New-Object byte[] ($saltBytes.Length + 4)
    [Array]::Copy($saltBytes, 0, $block, 0, $saltBytes.Length)
    $block[$saltBytes.Length] = 0
    $block[$saltBytes.Length + 1] = 0
    $block[$saltBytes.Length + 2] = 0
    $block[$saltBytes.Length + 3] = 1
    $u = $hmac.ComputeHash($block)
    $t = [byte[]]$u.Clone()
    for ($i = 2; $i -le $Iterations; $i++) {
        $u = $hmac.ComputeHash($u)
        for ($j = 0; $j -lt $t.Length; $j++) {
            $t[$j] = $t[$j] -bxor $u[$j]
        }
    }
    $hmac.Dispose()
    ($t | ForEach-Object { $_.ToString('x2') }) -join ''
}

function New-PasswordRecord([string]$Password) {
    $salt = New-RandomHex 12
    $iterations = 30000
    $hash = Get-Pbkdf2Hash $Password $salt $iterations
    @{
        salt = $salt
        hash = "pbkdf2_sha256`$$iterations`$$hash"
        legacyHash = ''
    }
}

function Test-PasswordRecord([string]$Password, $UserOrSalt, [string]$ExpectedHash = '') {
    $salt = if ($UserOrSalt -is [System.Collections.IDictionary]) { [string]$UserOrSalt['passwordSalt'] } else { [string]$UserOrSalt }
    $hash = if ($UserOrSalt -is [System.Collections.IDictionary]) { [string]$UserOrSalt['passwordHash'] } else { [string]$ExpectedHash }
    if (-not $hash) { return $false }
    if ($hash -match '^pbkdf2_sha256\$(\d+)\$([0-9a-f]+)$') {
        $iters = [int]$Matches[1]
        $expectedHex = $Matches[2]
        $computed = Get-Pbkdf2Hash $Password $salt $iters
        return ($computed -eq $expectedHex)
    }
    # Legacy SHA-256 fallback (auto-upgraded on login)
    $legacy = Get-Sha256Hex "${salt}:${Password}"
    return ($legacy -eq $hash)
}

function Get-NowIso {
    (Get-Date).ToUniversalTime().ToString('yyyy-MM-dd HH:mm:ss')
}

function Normalize-Username([string]$Raw) {
    $clean = ([string]$Raw).Trim().ToLowerInvariant()
    $clean = [System.Text.RegularExpressions.Regex]::Replace($clean, '[^a-z0-9._-]+', '')
    if ($clean.Length -gt 48) { $clean = $clean.Substring(0, 48) }
    $clean
}

function Normalize-Permissions($Raw, [string]$Role = 'user') {
    $out = @{}
    if ($Role -eq 'admin') {
        foreach ($k in $PermissionKeys) { $out[$k] = $true }
        return $out
    }
    $defaults = @{
        view_album = $true
        create_album = $false
        edit_album = $false
        delete_album = $false
        upload_photo = $false
        download_photo = $false
        manage_customers = $false
    }
    foreach ($k in $PermissionKeys) {
        if ($Raw -is [System.Collections.IDictionary] -and $Raw.ContainsKey($k)) {
            $out[$k] = [bool]$Raw[$k]
        } else {
            $out[$k] = [bool]$defaults[$k]
        }
    }
    $out
}

function Sanitize-UserRow($Row) {
    if (-not $Row) { return $null }
    $role = if ($Row['role'] -eq 'admin') { 'admin' } else { 'user' }
    $status = if ($Row['status'] -eq 'disabled' -or $Row['status'] -eq 'locked') { 'locked' } else { 'active' }
    @{
        id = [int]$Row['id']
        username = [string]$Row['username']
        name = [string]$Row['name']
        full_name = [string]$Row['name']
        email = [string]$Row['email']
        phone = [string]$Row['phone']
        role = $role
        permissions = (Normalize-Permissions $Row['permissions'] $role)
        status = $status
        avatar = [string]$Row['avatar']
        must_change_password = [bool]$Row['must_change_password']
        created_at = $Row['created_at']
        last_login_at = $Row['last_login_at']
    }
}

function Initialize-Database {
    if (Test-Path $DbPath) { return }
    # Cơ sở dữ liệu mới KHÔNG tự tạo mật khẩu mặc định trong mã nguồn.
    # Tài khoản ADMIN đầu tiên sẽ được khởi tạo qua màn hình /login lần đầu hoặc scripts/create-admin.ps1
    $seed = @{
        nextId = 100
        users = @()
        sessions = @{}
        remember_tokens = @{}
        login_attempts = @{}
        audit_logs = @()
        albums = @()
        album_permissions = @()
        album_photos = @()
        shares = @{}
        states = @{}
        photo_selections = @()
        comments = @()
        notifications = @()
        chats = @{ 'conv-default' = @() }
        photographers = @()
        contracts = @()
        invoices = @()
        invoiceCatalog = @(
            @{ id = 'cat-1318'; name = 'In ảnh ép lụa 13×18 cm'; price = 15000; note = 'Ép lụa mịn' },
            @{ id = 'cat-1521'; name = 'In ảnh ép lụa 15×21 cm'; price = 25000; note = 'Ép lụa mịn' },
            @{ id = 'cat-go-2030'; name = 'Ảnh ép gỗ 20×30 cm'; price = 80000; note = 'Gỗ Laminate' },
            @{ id = 'cat-go-3045'; name = 'Ảnh ép gỗ 30×45 cm'; price = 180000; note = 'Gỗ Laminate' },
            @{ id = 'cat-cong-6090'; name = 'Ảnh cổng Pha lê 60×90 cm'; price = 950000; note = 'Tráng gương kèm khung' },
            @{ id = 'cat-pb-2535'; name = 'Album Photobook 25×35 cm (20 trang)'; price = 1800000; note = 'Mở phẳng bìa da' }
        )
        customers = @()
        portfolio = @{ updated_at = $null; albums = @(); photos = @() }
        demoFolders = @{
            'demo-album-dalat-01' = @{
                name = 'Pre-Wedding Minh & Lan - Đà Lạt'
                files = @(
                    @{ id = 'img-dl-1001'; name = 'IMG_1001.JPG'; mimeType = 'image/jpeg'; category = 'Đồi thông'; createdTime = '2026-10-02T07:00:00Z'; palette = @('#2f4858', '#33658a', '#f6ae2d') },
                    @{ id = 'img-dl-1002'; name = 'IMG_1002.JPG'; mimeType = 'image/jpeg'; category = 'Đồi thông'; createdTime = '2026-10-02T07:05:00Z'; palette = @('#3d5a80', '#98c1d9', '#ee6c4d') },
                    @{ id = 'img-dl-1003'; name = 'IMG_1003.JPG'; mimeType = 'image/jpeg'; category = 'Hồ Xuân Hương'; createdTime = '2026-10-02T07:12:00Z'; palette = @('#4a4e69', '#9a8c98', '#f2e9e4') },
                    @{ id = 'img-dl-1004'; name = 'IMG_1004.JPG'; mimeType = 'image/jpeg'; category = 'Hồ Xuân Hương'; createdTime = '2026-10-02T07:18:00Z'; palette = @('#264653', '#2a9d8f', '#e9c46a') }
                )
            }
        }
    }
    [System.IO.File]::WriteAllText($DbPath, (ConvertTo-Json -InputObject $seed -Depth 20 -Compress), $Utf8)
}

function Save-Db($Db) {
    $jsonText = ConvertTo-Json -InputObject $Db -Depth 20 -Compress
    [System.IO.File]::WriteAllText($DbPath, $jsonText, $Utf8)
}

function Get-NextId($Db) {
    $Db['nextId'] = [int]$Db['nextId'] + 1
    [int]$Db['nextId']
}

function Read-Db {
    Initialize-Database
    $raw = [System.IO.File]::ReadAllText($DbPath, $Utf8)
    $db = $Json.DeserializeObject($raw)
    $changed = $false
    foreach ($k in @('remember_tokens','login_attempts','sessions','states','shares','chats','demoFolders')) {
        if (-not $db.ContainsKey($k) -or $null -eq $db[$k]) { $db[$k] = @{}; $changed = $true }
    }
    foreach ($k in @('users','albums','album_permissions','album_photos','audit_logs','photo_selections','comments','notifications','photographers','contracts','invoices','invoiceCatalog','customers')) {
        if (-not $db.ContainsKey($k) -or $null -eq $db[$k]) { $db[$k] = @(); $changed = $true }
    }
    if (-not $db.ContainsKey('portfolio') -or $null -eq $db['portfolio']) {
        $db['portfolio'] = @{ updated_at = $null; albums = @(); photos = @() }; $changed = $true
    }
    $hasAdmin = @($db['users'] | Where-Object { $_['role'] -eq 'admin' }).Count -gt 0
    if (-not $hasAdmin -and @($db['users']).Count -gt 0) {
        $first = @($db['users'])[0]
        $first['role'] = 'admin'
        $first['permissions'] = Normalize-Permissions @{} 'admin'
        if (-not $first['username']) {
            $first['username'] = Normalize-Username (([string]$first['email']).Split('@')[0])
        }
        $changed = $true
    }
    foreach ($u in @($db['users'])) {
        if (-not $u.ContainsKey('role') -or -not $u['role']) { $u['role'] = 'user'; $changed = $true }
        if (-not $u.ContainsKey('username') -or -not $u['username']) {
            $u['username'] = Normalize-Username (([string]$u['email']).Split('@')[0])
            $changed = $true
        }
        if (-not $u.ContainsKey('permissions') -or -not ($u['permissions'] -is [System.Collections.IDictionary])) {
            $u['permissions'] = Normalize-Permissions @{} ([string]$u['role'])
            $changed = $true
        }
        if ($u['status'] -eq 'disabled') { $u['status'] = 'locked'; $changed = $true }
    }
    if ($changed) { Save-Db $db }
    $db
}

function Write-AuditLog($Db, $Actor, [string]$Action, [string]$TargetType = '', [string]$TargetId = '', [string]$Details = '', [string]$Ip = '127.0.0.1') {
    $entry = @{
        id = (Get-NextId $Db)
        actor_user_id = if ($Actor) { [int]$Actor.id } else { 0 }
        actor_name = if ($Actor) { [string]$Actor.name } else { 'Khách / Hệ thống' }
        actor_role = if ($Actor) { [string]$Actor.role } else { 'guest' }
        action = $Action
        target_type = $TargetType
        target_id = $TargetId
        details = $Details
        ip_address = $Ip
        created_at = (Get-NowIso)
    }
    $Db['audit_logs'] = @($entry) + @($Db['audit_logs'] | Select-Object -First 499)
}

function Has-Perm($User, [string]$Perm) {
    if (-not $User) { return $false }
    if ($User.role -eq 'admin') { return $true }
    [bool]$User.permissions[$Perm]
}

function Get-AlbumAccessForUser($Db, $Album, $User) {
    if (-not $User -or -not $Album) {
        return @{ view = $false; edit = $false; delete = $false; upload = $false; download = $false }
    }
    if ($User.role -eq 'admin') {
        return @{ view = $true; edit = $true; delete = $true; upload = $true; download = $true }
    }
    $uid = [int]$User.id
    $aid = [int]$Album['id']
    $isOwner = ([int]$Album['user_id'] -eq $uid)
    $grant = $null
    if (-not $isOwner) {
        $grant = $Db['album_permissions'] | Where-Object { [int]$_['album_id'] -eq $aid -and [int]$_['user_id'] -eq $uid } | Select-Object -First 1
        if (-not $grant) {
            return @{ view = $false; edit = $false; delete = $false; upload = $false; download = $false }
        }
    }
    $canView = (Has-Perm $User 'view_album') -and ($isOwner -or [bool]$grant['can_view'])
    @{
        view = $canView
        edit = $canView -and (Has-Perm $User 'edit_album') -and ($isOwner -or [bool]$grant['can_edit'])
        delete = $canView -and (Has-Perm $User 'delete_album') -and ($isOwner -or [bool]$grant['can_delete'])
        upload = $canView -and (Has-Perm $User 'upload_photo') -and ($isOwner -or [bool]$grant['can_upload'])
        download = $canView -and (Has-Perm $User 'download_photo') -and ($isOwner -or [bool]$grant['can_download'])
    }
}

function Sync-PhotoSelections($Db, [string]$FolderId, $SelectedIds, [string]$GuestName = 'Khách xem album', [string]$ShareToken = '', $PhotoMetaList = @()) {
    if (-not $FolderId) { return }
    $idList = @($SelectedIds | ForEach-Object { [string]$_ } | Where-Object { $_ } | Select-Object -Unique)
    $Db['states']["photoSelectionsByAlbum:$FolderId"] = $idList
    $album = $Db['albums'] | Where-Object { [string]$_['folder_id'] -eq $FolderId -and -not $_['deleted_at'] } | Select-Object -First 1
    $ownerId = if ($album) { [int]$album['user_id'] } else { 1 }
    $metaLookup = @{}
    foreach ($m in @($PhotoMetaList)) { if ($m -and $m['id']) { $metaLookup[[string]$m['id']] = $m } }
    $existingLookup = @{}
    foreach ($r in @($Db['photo_selections'])) { if ([string]$r['folder_id'] -eq $FolderId) { $existingLookup[[string]$r['photo_id']] = $r } }
    $updated = New-Object System.Collections.ArrayList
    foreach ($item in @($Db['photo_selections'] | Where-Object { [string]$_['folder_id'] -ne $FolderId })) { [void]$updated.Add($item) }
    $now = Get-NowIso
    $cleanGuest = if ($GuestName -and $GuestName.Trim()) { $GuestName.Trim() } else { 'Khách xem album' }
    foreach ($itemId in $idList) {
        $prev = $existingLookup[$itemId]
        $meta = $metaLookup[$itemId]
        $df = Find-DemoFile $Db $itemId
        [void]$updated.Add(@{
            id = (Get-NextId $Db)
            owner_user_id = $ownerId
            folder_id = $FolderId
            photo_id = $itemId
            photo_name = if ($meta -and $meta['name']) { [string]$meta['name'] } elseif ($prev) { [string]$prev['photo_name'] } elseif ($df) { [string]$df['name'] } else { $itemId }
            category = if ($meta -and $meta['category']) { [string]$meta['category'] } elseif ($prev) { [string]$prev['category'] } elseif ($df) { [string]$df['category'] } else { 'Album' }
            guest_name = if ($prev -and $prev['guest_name'] -and $cleanGuest -eq 'Khách xem album') { [string]$prev['guest_name'] } else { $cleanGuest }
            share_token = if ($ShareToken) { $ShareToken } elseif ($prev) { [string]$prev['share_token'] } else { '' }
            selected_at = if ($prev -and $prev['selected_at']) { [string]$prev['selected_at'] } else { $now }
        })
    }
    $Db['photo_selections'] = $updated
}

function Get-DemoSvgText([string]$Title, [string]$Subtitle, $Palette) {
    $bg1 = if ($Palette -and $Palette.Count -ge 1) { $Palette[0] } else { '#334155' }
    $bg2 = if ($Palette -and $Palette.Count -ge 2) { $Palette[1] } else { '#64748b' }
    $accent = if ($Palette -and $Palette.Count -ge 3) { $Palette[2] } else { '#f8fafc' }
    @"
<svg xmlns="http://www.w3.org/2000/svg" width="900" height="900" viewBox="0 0 900 900">
  <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="$bg1"/><stop offset="100%" stop-color="$bg2"/></linearGradient></defs>
  <rect width="900" height="900" fill="url(#g)"/>
  <circle cx="450" cy="360" r="145" fill="$accent" opacity="0.22"/>
  <text x="450" y="376" font-family="sans-serif" font-size="44" font-weight="700" fill="#ffffff" text-anchor="middle">$Title</text>
  <text x="450" y="428" font-family="sans-serif" font-size="24" fill="#ffffff" opacity="0.88" text-anchor="middle">$Subtitle</text>
</svg>
"@
}

function Get-DriveApiKey {
    if ($env:GOOGLE_API_KEY) { return $env:GOOGLE_API_KEY }
    if (Test-Path $ConfigPath) {
        try {
            $cfg = $Json.DeserializeObject([System.IO.File]::ReadAllText($ConfigPath, $Utf8))
            if ($cfg['GOOGLE_API_KEY']) { return [string]$cfg['GOOGLE_API_KEY'] }
        } catch {}
    }
    ''
}

$HttpClientHandler = New-Object System.Net.Http.HttpClientHandler
$HttpClientHandler.AllowAutoRedirect = $true
$HttpClient = New-Object System.Net.Http.HttpClient($HttpClientHandler)
$HttpClient.Timeout = [TimeSpan]::FromSeconds(20)
$HttpClient.DefaultRequestHeaders.UserAgent.ParseAdd('Mozilla/5.0 (Windows NT 10.0; Win64; x64) PhotoSelect/1.0')

function Fetch-ExternalString([string]$Url) {
    $resp = $HttpClient.GetAsync($Url).GetAwaiter().GetResult()
    $body = $resp.Content.ReadAsStringAsync().GetAwaiter().GetResult()
    @{ ok = $resp.IsSuccessStatusCode; status = [int]$resp.StatusCode; body = $body }
}

function Get-DriveMeta($Db, [string]$FolderId) {
    if ($Db['demoFolders'].ContainsKey($FolderId)) {
        return @{ id = $FolderId; name = $Db['demoFolders'][$FolderId]['name'] }
    }
    $apiKey = Get-DriveApiKey
    if ($apiKey) {
        $u = "https://www.googleapis.com/drive/v3/files/$([Uri]::EscapeDataString($FolderId))?fields=id,name,mimeType&supportsAllDrives=true&includeItemsFromAllDrives=true&key=$([Uri]::EscapeDataString($apiKey))"
        $res = Fetch-ExternalString $u
        if ($res.ok) { return $Json.DeserializeObject($res.body) }
    }
    $pub = Fetch-ExternalString "https://drive.google.com/embeddedfolderview?id=$([Uri]::EscapeDataString($FolderId))"
    if ($pub.ok -and $pub.body -match '<title>(.*?)</title>') {
        $title = [System.Net.WebUtility]::HtmlDecode($Matches[1]) -replace '\s*-\s*Google Drive\s*$', ''
        if ($title) { return @{ id = $FolderId; name = $title.Trim() } }
    }
    throw "Không thể đọc thông tin thư mục Google Drive ($FolderId)."
}

function Get-DriveList($Db, [string]$FolderId, [string]$PageToken = '') {
    if ($Db['demoFolders'].ContainsKey($FolderId)) {
        $enriched = New-Object System.Collections.ArrayList
        foreach ($f in $Db['demoFolders'][$FolderId]['files']) {
            $clone = @{}
            foreach ($k in $f.Keys) { $clone[$k] = $f[$k] }
            $clone['thumbnailUrl'] = "photowedding/app.php?drive_proxy=thumb&file_id=$([Uri]::EscapeDataString([string]$f['id']))"
            $clone['fullUrl'] = $clone['thumbnailUrl']
            [void]$enriched.Add($clone)
        }
        return @{ files = $enriched; nextPageToken = '' }
    }
    $apiKey = Get-DriveApiKey
    if ($apiKey) {
        $q = [Uri]::EscapeDataString("'$FolderId' in parents and trashed = false")
        $pt = if ($PageToken) { "&pageToken=$([Uri]::EscapeDataString($PageToken))" } else { '' }
        $u = "https://www.googleapis.com/drive/v3/files?q=$q&fields=nextPageToken,files(id,name,mimeType,createdTime,modifiedTime)&pageSize=200&supportsAllDrives=true&includeItemsFromAllDrives=true$pt&key=$([Uri]::EscapeDataString($apiKey))"
        $res = Fetch-ExternalString $u
        if ($res.ok) { return $Json.DeserializeObject($res.body) }
    }
    $pub = Fetch-ExternalString "https://drive.google.com/embeddedfolderview?id=$([Uri]::EscapeDataString($FolderId))"
    if (-not $pub.ok) { throw "Không thể tải danh sách file từ Google Drive." }
    $files = New-Object System.Collections.ArrayList
    $matches = [regex]::Matches($pub.body, 'id="entry-([a-zA-Z0-9_-]+)".*?<div class="flip-entry-title">(.*?)</div>', [System.Text.RegularExpressions.RegexOptions]::Singleline)
    foreach ($m in $matches) {
        [void]$files.Add(@{
            id = $m.Groups[1].Value
            name = [System.Net.WebUtility]::HtmlDecode($m.Groups[2].Value.Trim())
            mimeType = if ($m.Value -match 'drive/folders/') { 'application/vnd.google-apps.folder' } else { 'image/jpeg' }
        })
    }
    return @{ files = $files; nextPageToken = '' }
}

function Find-DemoFile($Db, [string]$FileId) {
    foreach ($folder in $Db['demoFolders'].Values) {
        foreach ($f in $folder['files']) {
            if ([string]$f['id'] -eq $FileId) { return $f }
        }
    }
    $null
}

function ConvertTo-CleanSlug([string]$Text) {
    if ([string]::IsNullOrWhiteSpace($Text)) { return '' }
    $normalized = $Text.Normalize([System.Text.NormalizationForm]::FormD)
    $sb = New-Object System.Text.StringBuilder
    foreach ($ch in $normalized.ToCharArray()) {
        if ([System.Globalization.CharUnicodeInfo]::GetUnicodeCategory($ch) -ne [System.Globalization.UnicodeCategory]::NonSpacingMark) { [void]$sb.Append($ch) }
    }
    $clean = $sb.ToString().Replace('đ', 'd').Replace('Đ', 'd').ToLowerInvariant()
    ([System.Text.RegularExpressions.Regex]::Replace($clean, '[^a-z0-9]+', '-')).Trim('-')
}

function Resolve-ShareRecord($Db, [string]$TokenOrSlug) {
    $key = ([string]$TokenOrSlug).Trim()
    if (-not $key -or -not ($Db['shares'] -is [hashtable])) { return $null }
    if ($Db['shares'].ContainsKey($key)) { return @{ key = $key; share = $Db['shares'][$key] } }
    $slugLower = ConvertTo-CleanSlug $key
    foreach ($ek in $Db['shares'].Keys) {
        $rec = $Db['shares'][$ek]
        if ($rec -and $slugLower -and (([string]$rec['slug']).ToLowerInvariant() -eq $slugLower -or ([string]$ek).ToLowerInvariant() -eq $slugLower)) {
            return @{ key = [string]$ek; share = $rec }
        }
    }
    $null
}

function Send-Response($Context, [int]$StatusCode, [string]$ContentType, [byte[]]$Bytes) {
    $Context.Response.StatusCode = $StatusCode
    $Context.Response.ContentType = $ContentType
    $Context.Response.Headers['Cache-Control'] = 'no-store, no-cache, must-revalidate, max-age=0'
    $Context.Response.Headers['X-Content-Type-Options'] = 'nosniff'
    $Context.Response.ContentLength64 = $Bytes.Length
    $Context.Response.OutputStream.Write($Bytes, 0, $Bytes.Length)
    $Context.Response.Close()
}
function Send-Json($Context, [int]$StatusCode, $Obj) {
    Send-Response $Context $StatusCode 'application/json; charset=utf-8' ($Utf8.GetBytes((ConvertTo-Json -InputObject $Obj -Depth 20 -Compress)))
}
function Send-Text($Context, [int]$StatusCode, [string]$Text) {
    Send-Response $Context $StatusCode 'text/plain; charset=utf-8' ($Utf8.GetBytes($Text))
}
function Send-Html($Context, [int]$StatusCode, [string]$Html) {
    Send-Response $Context $StatusCode 'text/html; charset=utf-8' ($Utf8.GetBytes($Html))
}
function Send-Redirect($Context, [string]$Location) {
    $Context.Response.StatusCode = 302
    $Context.Response.RedirectLocation = $Location
    $Context.Response.Close()
}

function Parse-QueryString([string]$Query) {
    $map = @{}
    if ([string]::IsNullOrWhiteSpace($Query)) { return $map }
    foreach ($pair in $Query.TrimStart('?').Split('&')) {
        if (-not $pair) { continue }
        $parts = $pair.Split('=', 2)
        $map[[Uri]::UnescapeDataString($parts[0].Replace('+', ' '))] = if ($parts.Length -gt 1) { [Uri]::UnescapeDataString($parts[1].Replace('+', ' ')) } else { '' }
    }
    $map
}

function Read-RequestBytes($Request) {
    $ms = New-Object System.IO.MemoryStream
    $Request.InputStream.CopyTo($ms)
    $ms.ToArray()
}

function Parse-MultipartRequest([byte[]]$RawBytes, [string]$ContentType) {
    $fields = @{}
    $files = New-Object System.Collections.ArrayList
    if ($ContentType -notmatch 'boundary=([^\s;]+)') { return @{ fields = $fields; files = $files } }
    $boundary = $Matches[1].Trim('"')
    $latinStr = $Latin1.GetString($RawBytes)
    $delim = "--$boundary"
    $parts = $latinStr -split [regex]::Escape($delim)
    foreach ($part in $parts) {
        if ($part -eq '' -or $part -eq '--' -or $part.StartsWith("--`r`n")) { continue }
        $cleanPart = $part -replace "^\r?\n", ''
        $sepIdx = $cleanPart.IndexOf("`r`n`r`n")
        $sepLen = 4
        if ($sepIdx -lt 0) { $sepIdx = $cleanPart.IndexOf("`n`n"); $sepLen = 2 }
        if ($sepIdx -lt 0) { continue }
        $headerBlock = $cleanPart.Substring(0, $sepIdx)
        $bodyLatin = $cleanPart.Substring($sepIdx + $sepLen)
        if ($bodyLatin.EndsWith("`r`n")) { $bodyLatin = $bodyLatin.Substring(0, $bodyLatin.Length - 2) }
        elseif ($bodyLatin.EndsWith("`n")) { $bodyLatin = $bodyLatin.Substring(0, $bodyLatin.Length - 1) }

        if ($headerBlock -match '(?:^|[;\s])name="?([^";\r\n]+)"?') {
            $fieldName = $Matches[1].Trim()
            if ($headerBlock -match '(?:^|[;\s])filename="?([^";\r\n]*)"?') {
                $origName = $Utf8.GetString($Latin1.GetBytes($Matches[1]))
                $partMime = if ($headerBlock -match 'Content-Type:\s*([^\r\n]+)') { $Matches[1].Trim() } else { 'application/octet-stream' }
                $fileBytes = $Latin1.GetBytes($bodyLatin)
                [void]$files.Add(@{ field = $fieldName; name = $origName; contentType = $partMime; bytes = $fileBytes })
            } else {
                $fields[$fieldName] = $Utf8.GetString($Latin1.GetBytes($bodyLatin))
            }
        }
    }
    @{ fields = $fields; files = $files }
}

function Read-ParsedRequest($Request) {
    $rawBytes = Read-RequestBytes $Request
    $ct = [string]$Request.ContentType
    if ($ct -match 'multipart/form-data') {
        $mp = Parse-MultipartRequest $rawBytes $ct
        return @{ fields = $mp.fields; files = $mp.files }
    }
    $text = $Utf8.GetString($rawBytes)
    if ($ct -match 'application/json' -or $text.TrimStart().StartsWith('{')) {
        if ([string]::IsNullOrWhiteSpace($text)) { return @{ fields = @{}; files = @() } }
        try { return @{ fields = ($Json.DeserializeObject($text)); files = @() } } catch {}
    }
    if ($ct -match 'application/x-www-form-urlencoded') {
        return @{ fields = (Parse-QueryString $text); files = @() }
    }
    @{ fields = @{}; files = @() }
}

function Clear-RememberCookie($Context, $Db) {
    $rc = $Context.Request.Cookies['tm_remember']
    if ($rc -and $rc.Value -and $rc.Value.Contains(':')) {
        $sel = $rc.Value.Split(':')[0]
        if ($Db['remember_tokens'].ContainsKey($sel)) { $Db['remember_tokens'].Remove($sel) }
    }
    $c = New-Object System.Net.Cookie('tm_remember', '', '/')
    $c.Expires = (Get-Date).AddDays(-1)
    $c.HttpOnly = $true
    $Context.Response.Cookies.Add($c)
}

function Issue-RememberCookie($Context, $Db, [int]$UserId) {
    $sel = New-RandomHex 8
    $val = New-RandomHex 24
    $Db['remember_tokens'][$sel] = @{
        user_id = $UserId
        token_hash = (Get-Sha256Hex $val)
        expires_ts = [DateTimeOffset]::UtcNow.AddDays(30).ToUnixTimeSeconds()
    }
    $c = New-Object System.Net.Cookie('tm_remember', "${sel}:${val}", '/')
    $c.Expires = (Get-Date).AddDays(30)
    $c.HttpOnly = $true
    $Context.Response.Cookies.Add($c)
}

function Get-SessionContext($Context, $Db) {
    $sid = ''
    $cookie = $Context.Request.Cookies['PHPSESSID']
    if ($cookie) { $sid = $cookie.Value }
    $changed = $false
    if (-not $sid -or -not $Db['sessions'].ContainsKey($sid)) {
        $sid = New-RandomHex 16
        $Db['sessions'][$sid] = @{
            userId = 0
            csrfToken = (New-RandomHex 24)
            unlockedShares = @()
            remember = $false
            created_at = (Get-NowIso)
        }
        $changed = $true
        $newCookie = New-Object System.Net.Cookie('PHPSESSID', $sid, '/')
        $newCookie.HttpOnly = $true
        $Context.Response.Cookies.Add($newCookie)
    }
    $sess = $Db['sessions'][$sid]
    if (-not $sess['csrfToken']) { $sess['csrfToken'] = New-RandomHex 24; $changed = $true }
    $uid = [int]$sess['userId']

    if ($uid -le 0) {
        $rc = $Context.Request.Cookies['tm_remember']
        if ($rc -and $rc.Value -and $rc.Value.Contains(':')) {
            $parts = $rc.Value.Split(':', 2)
            $sel = $parts[0]; $val = $parts[1]
            if ($Db['remember_tokens'].ContainsKey($sel)) {
                $tok = $Db['remember_tokens'][$sel]
                $nowTs = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
                if ([int64]$tok['expires_ts'] -gt $nowTs -and [string]$tok['token_hash'] -eq (Get-Sha256Hex $val)) {
                    $uid = [int]$tok['user_id']
                    $sess['userId'] = $uid
                    $changed = $true
                } else {
                    Clear-RememberCookie $Context $Db
                    $changed = $true
                }
            }
        }
    }

    $user = $null
    if ($uid -gt 0) {
        $found = $Db['users'] | Where-Object { [int]$_['id'] -eq $uid } | Select-Object -First 1
        if ($found -and $found['status'] -eq 'active') {
            $user = Sanitize-UserRow $found
        } else {
            $sess['userId'] = 0
            $changed = $true
        }
    }
    if ($changed) { Save-Db $Db }
    @{ sid = $sid; session = $sess; user = $user; csrf = [string]$sess['csrfToken'] }
}

function Render-HomeHtml($Db, $SessionCtx, [string]$ShareToken = '') {
    $htmlPath = Join-Path $Root 'index.html'
    $html = [System.IO.File]::ReadAllText($htmlPath, $Utf8)
    $userObj = if ($SessionCtx.user) { $SessionCtx.user } else { @{ id = 0; name = ''; email = ''; phone = ''; role = '' } }
    $sharedFolderId = ''
    $sharedOwnerId = 0
    $allowSave = $true
    $resolved = Resolve-ShareRecord $Db $ShareToken
    if ($resolved) {
        $shareKey = $resolved.key
        $share = $resolved.share
        $sharedFolderId = [string]$share['folder_id']
        $sharedOwnerId = [int]$share['owner_user_id']
        $album = $Db['albums'] | Where-Object { [string]$_['folder_id'] -eq $sharedFolderId -and -not $_['deleted_at'] } | Select-Object -First 1
        if ($album) { $allowSave = ([int]$album['allow_save'] -eq 1) }
        $unlocked = @($SessionCtx.session['unlockedShares'])
        $isOwner = ($userObj.id -gt 0 -and $userObj.id -eq $sharedOwnerId)
        if ($share['requires_code'] -and -not $isOwner -and ($unlocked -notcontains $shareKey) -and ($unlocked -notcontains $ShareToken)) {
            $actionAttr = if ($share['slug']) { "/?a=$([Uri]::EscapeDataString([string]$share['slug']))" } else { "/?share=$([Uri]::EscapeDataString($ShareToken))" }
            return @"
<!DOCTYPE html><html lang="vi"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Nhập mã bảo mật - TEEMEDIA</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;font-family:Manrope,system-ui,sans-serif;background:#141311;color:#f7f3ea;padding:1rem;}.card{width:min(100%,400px);padding:1.8rem;border-radius:18px;background:#1e1b17;border:1px solid rgba(212,175,55,.28);}.err{color:#ff8f86;font-size:.82rem;margin-top:.6rem;}</style>
</head><body><form class="card" method="POST" action="$actionAttr"><h1>Album được bảo vệ</h1><p>Vui lòng nhập mã bảo mật để xem album.</p><input type="password" name="access_code" required autofocus style="width:100%;padding:.75rem;margin-bottom:.75rem;"><button type="submit" style="width:100%;padding:.8rem;">Mở album</button><div class="err" id="err"></div></form></body></html>
"@
        }
    }
    $inject = "<script>window.__APP_USER__ = $($Json.Serialize($userObj));window.__SHARED_FOLDER_ID__ = $($Json.Serialize($sharedFolderId));window.__SHARED_OWNER_USER_ID__ = $sharedOwnerId;window.__SHARED_ALBUM_ALLOW_SAVE__ = $(if ($allowSave) { 'true' } else { 'false' });</script>"
    $html -replace '<script>window\.__APP_USER__[\s\S]*?</script>', $inject
}

function Handle-ApiRequest($Context, $Db, $SessionCtx) {
    $req = $Context.Request
    $query = Parse-QueryString $req.Url.Query
    $clientIp = if ($req.RemoteEndPoint) { [string]$req.RemoteEndPoint.Address } else { '127.0.0.1' }

    # Media endpoint có kiểm tra quyền truy cập ở Backend
    if ($query.ContainsKey('media_photo')) {
        $photoId = [int]$query['media_photo']
        $download = [bool]($query['download'])
        $photo = $Db['album_photos'] | Where-Object { [int]$_['id'] -eq $photoId } | Select-Object -First 1
        if (-not $photo) { Send-Text $Context 404 'Không tìm thấy ảnh.'; return }
        $album = $Db['albums'] | Where-Object { [int]$_['id'] -eq [int]$photo['album_id'] -and -not $_['deleted_at'] } | Select-Object -First 1
        if (-not $album) { Send-Text $Context 404 'Album không tồn tại.'; return }

        $authorized = $false
        $canDownload = $false
        if ($SessionCtx.user) {
            $acc = Get-AlbumAccessForUser $Db $album $SessionCtx.user
            $authorized = $acc.view
            $canDownload = $acc.download
        } elseif ($query['share']) {
            $resolved = Resolve-ShareRecord $Db ([string]$query['share'])
            if ($resolved -and [string]$resolved.share['folder_id'] -eq [string]$album['folder_id']) {
                $unlocked = @($SessionCtx.session['unlockedShares'])
                if (-not $resolved.share['requires_code'] -or ($unlocked -contains $resolved.key)) {
                    $authorized = $true
                    $canDownload = ([int]$album['allow_save'] -eq 1)
                }
            }
        }
        if (-not $authorized -or ($download -and -not $canDownload)) {
            Send-Text $Context 403 'Bạn không có quyền truy cập tệp ảnh này.'
            return
        }
        $filePath = Join-Path (Join-Path $UploadsDir ([string]$album['id'])) ([System.IO.Path]::GetFileName([string]$photo['stored_name']))
        if (-not (Test-Path $filePath -PathType Leaf)) { Send-Text $Context 404 'Tệp ảnh không tồn tại.'; return }
        if ($download) {
            $safeName = ([string]$photo['file_name']) -replace '[^a-zA-Z0-9._-]', '_'
            $Context.Response.Headers['Content-Disposition'] = "attachment; filename=`"$safeName`""
        }
        $bytes = [System.IO.File]::ReadAllBytes($filePath)
        Send-Response $Context 200 ([string]$photo['mime_type']) $bytes
        return
    }

    if ($query.ContainsKey('drive_proxy')) {
        $mode = $query['drive_proxy']
        if ($mode -eq 'meta') {
            try { Send-Json $Context 200 (Get-DriveMeta $Db ([string]$query['folder_id'])) }
            catch { Send-Json $Context 400 @{ error = @{ message = $_.Exception.Message } } }
            return
        }
        if ($mode -eq 'list') {
            try { Send-Json $Context 200 (Get-DriveList $Db ([string]$query['folder_id']) ([string]$query['page_token'])) }
            catch { Send-Json $Context 400 @{ error = @{ message = $_.Exception.Message } } }
            return
        }
        if ($mode -eq 'thumb' -or $mode -eq 'download') {
            $fid = [string]$query['file_id']
            $demoFile = Find-DemoFile $Db $fid
            if ($demoFile) {
                $svg = Get-DemoSvgText $demoFile['name'] $demoFile['category'] $demoFile['palette']
                if ($mode -eq 'download') { $Context.Response.Headers['Content-Disposition'] = "attachment; filename=`"$($demoFile['name'])`"" }
                Send-Response $Context 200 'image/svg+xml; charset=utf-8' ($Utf8.GetBytes($svg))
                return
            }
            try {
                $url = if ($mode -eq 'thumb') { "https://drive.google.com/thumbnail?id=$([Uri]::EscapeDataString($fid))&sz=w1280" } else { "https://drive.google.com/uc?export=download&id=$([Uri]::EscapeDataString($fid))" }
                $resp = $HttpClient.GetAsync($url).GetAwaiter().GetResult()
                $bytes = $resp.Content.ReadAsByteArrayAsync().GetAwaiter().GetResult()
                $ct = if ($resp.Content.Headers.ContentType) { $resp.Content.Headers.ContentType.ToString() } else { 'application/octet-stream' }
                Send-Response $Context ([int]$resp.StatusCode) $ct $bytes
            } catch {
                Send-Text $Context 502 'Không thể tải file từ Google Drive.'
            }
            return
        }
    }

    $parsed = Read-ParsedRequest $req
    $body = $parsed.fields
    $uploadedFiles = @($parsed.files)
    $action = if ($body['action']) { [string]$body['action'] } else { [string]$query['action'] }
    $me = $SessionCtx.user
    $uid = if ($me) { [int]$me.id } else { 0 }

    $csrfExempt = @(
        'session_state','login','logout','setup_first_admin','register','forgot',
        'load_public_portfolio','resolve_share_slug','get_share_permission',
        'save_photo_selection','confirm_guest_selection','load_comments','load_all_comments','save_comment',
        'load_chat','contact_admin','set_chat_typing',
        'load_albums','load_deleted_albums','load_album_detail','load_portfolio_setup',
        'admin_dashboard_summary','admin_list_users','admin_list_albums','admin_list_audit_logs',
        'user_dashboard_summary','load_my_activity','load_album_selections','get_notifications',
        'photographers_list','contracts_list','invoices_list','invoice_catalog_load','customers_list','reports_summary'
    )
    if ($me -and $req.HttpMethod -eq 'POST' -and ($csrfExempt -notcontains $action)) {
        $sentCsrf = [string]$req.Headers['X-CSRF-Token']
        if (-not $sentCsrf -and $body['_csrf']) { $sentCsrf = [string]$body['_csrf'] }
        if (-not $sentCsrf -or $sentCsrf -ne $SessionCtx.csrf) {
            Send-Json $Context 403 @{ success = $false; message = 'Phiên làm việc không hợp lệ (CSRF). Vui lòng tải lại trang.' }
            return
        }
    }

    switch ($action) {
        'session_state' {
            $adminCount = @($Db['users'] | Where-Object { $_['role'] -eq 'admin' }).Count
            Send-Json $Context 200 @{
                success = $true
                needs_setup = ($adminCount -eq 0)
                csrf_token = $SessionCtx.csrf
                user = $me
            }
            return
        }

        'setup_first_admin' {
            $adminCount = @($Db['users'] | Where-Object { $_['role'] -eq 'admin' }).Count
            if ($adminCount -gt 0) {
                Send-Json $Context 403 @{ success = $false; message = 'Hệ thống đã có tài khoản ADMIN chính.' }
                return
            }
            $name = ([string]$body['name']).Trim()
            $username = Normalize-Username ([string]$body['username'])
            $email = ([string]$body['email']).Trim().ToLowerInvariant()
            $phone = ([string]$body['phone']).Trim()
            $password = [string]$body['password']
            $confirm = [string]$body['confirm_password']
            if ($name.Length -lt 2) { Send-Json $Context 400 @{ success = $false; message = 'Tên Studio / Admin tối thiểu 2 ký tự.' }; return }
            if ($username.Length -lt 3) { Send-Json $Context 400 @{ success = $false; message = 'Tên đăng nhập tối thiểu 3 ký tự.' }; return }
            if ($email -notmatch '^[^\s@]+@[^\s@]+\.[^\s@]+$') { Send-Json $Context 400 @{ success = $false; message = 'Email không hợp lệ.' }; return }
            if ($password.Length -lt 8) { Send-Json $Context 400 @{ success = $false; message = 'Mật khẩu ADMIN tối thiểu 8 ký tự.' }; return }
            if ($password -ne $confirm) { Send-Json $Context 400 @{ success = $false; message = 'Mật khẩu xác nhận không khớp.' }; return }

            $pw = New-PasswordRecord $password
            $newId = Get-NextId $Db
            $newUser = @{
                id = $newId
                username = $username
                name = $name
                email = $email
                phone = $phone
                role = 'admin'
                permissions = (Normalize-Permissions @{} 'admin')
                passwordSalt = $pw.salt
                passwordHash = $pw.hash
                status = 'active'
                avatar = ''
                must_change_password = $false
                created_by = 0
                created_at = (Get-NowIso)
                updated_at = (Get-NowIso)
                last_login_at = (Get-NowIso)
            }
            $Db['users'] = @($newUser) + @($Db['users'])
            $SessionCtx.session['userId'] = [int]$newId
            $SessionCtx.session['csrfToken'] = New-RandomHex 24
            $safeAdmin = Sanitize-UserRow $newUser
            Write-AuditLog $Db $safeAdmin 'setup_admin' 'user' ([string]$newId) 'Khởi tạo tài khoản ADMIN đầu tiên' $clientIp
            Save-Db $Db
            Send-Json $Context 200 @{ success = $true; message = 'Đã khởi tạo tài khoản ADMIN thành công!'; user = $safeAdmin; csrf_token = $SessionCtx.session['csrfToken'] }
            return
        }

        'login' {
            $adminCount = @($Db['users'] | Where-Object { $_['role'] -eq 'admin' }).Count
            if ($adminCount -eq 0) {
                Send-Json $Context 400 @{ success = $false; needs_setup = $true; message = 'Chưa khởi tạo tài khoản ADMIN đầu tiên.' }
                return
            }
            $rawLogin = if ($body['login_id']) { $body['login_id'] } elseif ($body['username']) { $body['username'] } else { $body['email'] }
            $loginId = ([string]$rawLogin).Trim().ToLowerInvariant()
            $password = [string]$body['password']
            $remember = ($body['remember_me'] -eq '1' -or $body['remember_me'] -eq $true -or $body['remember_me'] -eq 'true')
            if (-not $loginId -or -not $password) {
                Send-Json $Context 400 @{ success = $false; message = 'Vui lòng nhập tên đăng nhập/email và mật khẩu.' }
                return
            }

            $attemptKey = Get-Sha256Hex "${clientIp}|${loginId}"
            $nowTs = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
            $attempt = if ($Db['login_attempts'].ContainsKey($attemptKey)) { $Db['login_attempts'][$attemptKey] } else { $null }
            if ($attempt -and [int64]$attempt['locked_until_ts'] -gt $nowTs) {
                $waitMin = [Math]::Ceiling(([int64]$attempt['locked_until_ts'] - $nowTs) / 60)
                Write-AuditLog $Db $null 'login_blocked' 'auth' $loginId "IP $clientIp bị tạm khóa ($waitMin phút)" $clientIp
                Save-Db $Db
                Send-Json $Context 429 @{ success = $false; message = "Bạn đã nhập sai quá số lần quy định. Vui lòng thử lại sau khoảng $waitMin phút." }
                return
            }

            $found = $Db['users'] | Where-Object {
                ([string]$_['email']).ToLowerInvariant() -eq $loginId -or
                ([string]$_['username']).ToLowerInvariant() -eq $loginId -or
                ([string]$_['id']) -eq $loginId
            } | Select-Object -First 1

            if (-not $found -or -not (Test-PasswordRecord $password $found)) {
                $withinWindow = $attempt -and (([int64]$attempt['first_failed_ts'] + $LoginLockSeconds) -gt $nowTs)
                $fails = if ($withinWindow) { [int]$attempt['fail_count'] + 1 } else { 1 }
                $firstTs = if ($withinWindow) { [int64]$attempt['first_failed_ts'] } else { $nowTs }
                $lockTs = if ($fails -ge $MaxLoginFails) { $nowTs + $LoginLockSeconds } else { 0 }
                $Db['login_attempts'][$attemptKey] = @{
                    ip_address = $clientIp
                    login_identifier = $loginId
                    fail_count = $fails
                    first_failed_ts = $firstTs
                    locked_until_ts = $lockTs
                }
                Write-AuditLog $Db $null 'login_failed' 'auth' $loginId "Đăng nhập thất bại (lần $fails/$MaxLoginFails)" $clientIp
                Save-Db $Db
                $left = [Math]::Max(0, $MaxLoginFails - $fails)
                $msg = if ($lockTs -gt 0) { 'Bạn đã nhập sai quá 5 lần. Tạm khóa đăng nhập 15 phút.' } else { "Tên đăng nhập/email hoặc mật khẩu không đúng (còn $left lần thử)." }
                Send-Json $Context $(if ($lockTs -gt 0) { 429 } else { 401 }) @{ success = $false; message = $msg }
                return
            }

            if ($found['status'] -ne 'active') {
                Write-AuditLog $Db (Sanitize-UserRow $found) 'login_failed' 'user' ([string]$found['id']) 'Tài khoản đang bị khóa' $clientIp
                Save-Db $Db
                Send-Json $Context 403 @{ success = $false; message = 'Tài khoản này đang bị khóa. Vui lòng liên hệ ADMIN.' }
                return
            }

            # Auto-upgrade legacy SHA-256 hash -> PBKDF2-HMAC-SHA256
            if (-not ([string]$found['passwordHash']).StartsWith('pbkdf2_sha256$')) {
                $upgraded = New-PasswordRecord $password
                $found['passwordSalt'] = $upgraded.salt
                $found['passwordHash'] = $upgraded.hash
            }

            if ($Db['login_attempts'].ContainsKey($attemptKey)) { $Db['login_attempts'].Remove($attemptKey) }
            $found['last_login_at'] = Get-NowIso
            $found['updated_at'] = Get-NowIso
            $SessionCtx.session['userId'] = [int]$found['id']
            $SessionCtx.session['csrfToken'] = New-RandomHex 24
            if ($remember) { Issue-RememberCookie $Context $Db ([int]$found['id']) } else { Clear-RememberCookie $Context $Db }
            $safeUser = Sanitize-UserRow $found
            Write-AuditLog $Db $safeUser 'login_success' 'user' ([string]$safeUser.id) 'Đăng nhập thành công' $clientIp
            Save-Db $Db
            Send-Json $Context 200 @{
                success = $true
                message = 'Đăng nhập thành công.'
                user = $safeUser
                csrf_token = $SessionCtx.session['csrfToken']
                redirect = if ($safeUser.role -eq 'admin') { 'admin' } else { 'dashboard' }
            }
            return
        }

        'logout' {
            if ($me) {
                Write-AuditLog $Db $me 'logout' 'user' ([string]$uid) 'Đăng xuất khỏi hệ thống' $clientIp
            }
            Clear-RememberCookie $Context $Db
            $SessionCtx.session['userId'] = 0
            $SessionCtx.session['csrfToken'] = New-RandomHex 24
            Save-Db $Db
            Send-Json $Context 200 @{ success = $true; message = 'Đã đăng xuất.' }
            return
        }

        'register' {
            Send-Json $Context 403 @{ success = $false; message = 'Chức năng tự đăng ký đã đóng. Chỉ ADMIN mới có quyền cấp tài khoản.' }
            return
        }

        'forgot' {
            Send-Json $Context 403 @{ success = $false; message = 'Vui lòng liên hệ trực tiếp ADMIN để được đặt lại mật khẩu.' }
            return
        }

        'change_password' {
            if (-not $me) { Send-Json $Context 401 @{ success = $false; message = 'Vui lòng đăng nhập.' }; return }
            $oldPw = [string]$body['old_password']
            $newPw = [string]$body['new_password']
            $confirmPw = [string]$body['confirm_password']
            if ($newPw.Length -lt 6 -or $newPw -ne $confirmPw) {
                Send-Json $Context 400 @{ success = $false; message = 'Mật khẩu mới tối thiểu 6 ký tự và phải khớp xác nhận.' }
                return
            }
            $uRow = $Db['users'] | Where-Object { [int]$_['id'] -eq $uid } | Select-Object -First 1
            if (-not $uRow -or -not (Test-PasswordRecord $oldPw $uRow)) {
                Send-Json $Context 400 @{ success = $false; message = 'Mật khẩu hiện tại không đúng.' }
                return
            }
            $pw = New-PasswordRecord $newPw
            $uRow['passwordSalt'] = $pw.salt
            $uRow['passwordHash'] = $pw.hash
            $uRow['must_change_password'] = $false
            $uRow['updated_at'] = Get-NowIso
            Write-AuditLog $Db $me 'password_change' 'user' ([string]$uid) 'Đổi mật khẩu cá nhân' $clientIp
            Save-Db $Db
            if ($req.ContentType -notmatch 'application/json') { Send-Text $Context 200 'success'; return }
            Send-Json $Context 200 @{ success = $true; message = 'Đổi mật khẩu thành công.' }
            return
        }

        'update_profile' {
            if (-not $me) { Send-Json $Context 401 @{ success = $false; message = 'Vui lòng đăng nhập.' }; return }
            $name = ([string]$body['name']).Trim()
            $phone = ([string]$body['phone']).Trim()
            if ($name.Length -lt 2) { Send-Json $Context 400 @{ success = $false; message = 'Họ tên tối thiểu 2 ký tự.' }; return }
            $uRow = $Db['users'] | Where-Object { [int]$_['id'] -eq $uid } | Select-Object -First 1
            $uRow['name'] = $name
            $uRow['phone'] = $phone
            $uRow['updated_at'] = Get-NowIso
            $updated = Sanitize-UserRow $uRow
            Write-AuditLog $Db $updated 'profile_update' 'user' ([string]$uid) 'Cập nhật thông tin cá nhân' $clientIp
            Save-Db $Db
            Send-Json $Context 200 @{ success = $true; message = 'Đã cập nhật thông tin cá nhân.'; user = $updated }
            return
        }

        # ADMIN ROUTES
        'admin_dashboard_summary' {
            if (-not $me -or $me.role -ne 'admin') { Send-Json $Context 403 @{ success = $false; message = 'Chỉ ADMIN mới có quyền truy cập.' }; return }
            $subUsers = @($Db['users'] | Where-Object { $_['role'] -ne 'admin' })
            $activeUsers = @($subUsers | Where-Object { $_['status'] -eq 'active' }).Count
            $activeAlbums = @($Db['albums'] | Where-Object { -not $_['deleted_at'] }).Count
            Send-Json $Context 200 @{
                success = $true
                stats = @{
                    totalUsers = $subUsers.Count
                    activeUsers = $activeUsers
                    lockedUsers = ($subUsers.Count - $activeUsers)
                    totalAlbums = $activeAlbums
                    totalPhotos = @($Db['album_photos']).Count
                    totalSelections = @($Db['photo_selections']).Count
                }
                recentLogs = @($Db['audit_logs'] | Select-Object -First 12)
            }
            return
        }

        { $_ -eq 'admin_list_users' -or $_ -eq 'list_staff_accounts' } {
            if (-not $me -or $me.role -ne 'admin') { Send-Json $Context 403 @{ success = $false; message = 'Chỉ ADMIN mới có quyền quản lý tài khoản.' }; return }
            $ordered = @($Db['users'] | Sort-Object { if ($_['role'] -eq 'admin') { 0 } else { 1 } }, { -[int]$_['id'] })
            $accounts = New-Object System.Collections.ArrayList
            foreach ($r in $ordered) {
                $u = Sanitize-UserRow $r
                $u['album_count'] = @($Db['albums'] | Where-Object {
                    if ($_['deleted_at']) { return $false }
                    if ([int]$_['user_id'] -eq $u.id) { return $true }
                    $aid = [int]$_['id']
                    [bool]($Db['album_permissions'] | Where-Object { [int]$_['album_id'] -eq $aid -and [int]$_['user_id'] -eq $u.id } | Select-Object -First 1)
                }).Count
                [void]$accounts.Add($u)
            }
            Send-Json $Context 200 @{ success = $true; accounts = $accounts; users = $accounts }
            return
        }

        { $_ -eq 'admin_create_user' -or $_ -eq 'create_staff_account' } {
            if (-not $me -or $me.role -ne 'admin') { Send-Json $Context 403 @{ success = $false; message = 'Chỉ ADMIN mới có quyền cấp tài khoản.' }; return }
            $name = if ($body['name']) { ([string]$body['name']).Trim() } else { ([string]$body['full_name']).Trim() }
            $email = ([string]$body['email']).Trim().ToLowerInvariant()
            $rawUser = [string]$body['username']
            $username = if ($rawUser) { Normalize-Username $rawUser } else { Normalize-Username ($email.Split('@')[0]) }
            $phone = ([string]$body['phone']).Trim()
            $password = [string]$body['password']
            if ($name.Length -lt 2) { Send-Json $Context 400 @{ success = $false; message = 'Họ tên tối thiểu 2 ký tự.' }; return }
            if ($username.Length -lt 3) { Send-Json $Context 400 @{ success = $false; message = 'Tên đăng nhập tối thiểu 3 ký tự.' }; return }
            if ($email -notmatch '^[^\s@]+@[^\s@]+\.[^\s@]+$') { Send-Json $Context 400 @{ success = $false; message = 'Email không hợp lệ.' }; return }
            if ($password.Length -lt 6) { Send-Json $Context 400 @{ success = $false; message = 'Mật khẩu tối thiểu 6 ký tự.' }; return }

            $dup = $Db['users'] | Where-Object {
                ([string]$_['email']).ToLowerInvariant() -eq $email -or ([string]$_['username']).ToLowerInvariant() -eq $username
            } | Select-Object -First 1
            if ($dup) { Send-Json $Context 409 @{ success = $false; message = 'Email hoặc tên đăng nhập này đã tồn tại.' }; return }

            $pw = New-PasswordRecord $password
            $newId = Get-NextId $Db
            $newUser = @{
                id = $newId
                username = $username
                name = $name
                email = $email
                phone = $phone
                role = 'user'
                permissions = (Normalize-Permissions $body['permissions'] 'user')
                passwordSalt = $pw.salt
                passwordHash = $pw.hash
                status = 'active'
                avatar = ''
                must_change_password = $false
                created_by = $uid
                created_at = (Get-NowIso)
                updated_at = (Get-NowIso)
                last_login_at = $null
            }
            $Db['users'] = @($Db['users']) + @($newUser)
            $safe = Sanitize-UserRow $newUser
            Write-AuditLog $Db $me 'user_create' 'user' ([string]$newId) "Tạo USER mới: $username ($email)" $clientIp
            Save-Db $Db
            Send-Json $Context 200 @{ success = $true; message = "Đã tạo tài khoản cho $name ($username)."; user = $safe }
            return
        }

        'admin_update_user' {
            if (-not $me -or $me.role -ne 'admin') { Send-Json $Context 403 @{ success = $false; message = 'Chỉ ADMIN mới có quyền thao tác.' }; return }
            $tid = if ($body['user_id']) { [int]$body['user_id'] } else { [int]$body['id'] }
            $target = $Db['users'] | Where-Object { [int]$_['id'] -eq $tid } | Select-Object -First 1
            if (-not $target) { Send-Json $Context 404 @{ success = $false; message = 'Không tìm thấy tài khoản.' }; return }
            if ($target['role'] -eq 'admin') { Send-Json $Context 403 @{ success = $false; message = 'Không thể sửa vai trò tài khoản ADMIN chính tại đây.' }; return }

            $name = if ($body['name']) { ([string]$body['name']).Trim() } else { [string]$target['name'] }
            $email = if ($body['email']) { ([string]$body['email']).Trim().ToLowerInvariant() } else { [string]$target['email'] }
            $username = if ($body['username']) { Normalize-Username ([string]$body['username']) } else { [string]$target['username'] }
            $phone = if ($body.ContainsKey('phone')) { ([string]$body['phone']).Trim() } else { [string]$target['phone'] }
            if ($name.Length -lt 2 -or $username.Length -lt 3 -or $email -notmatch '^[^\s@]+@[^\s@]+\.[^\s@]+$') {
                Send-Json $Context 400 @{ success = $false; message = 'Thông tin họ tên, username hoặc email không hợp lệ.' }; return
            }
            $dup = $Db['users'] | Where-Object {
                [int]$_['id'] -ne $tid -and (([string]$_['email']).ToLowerInvariant() -eq $email -or ([string]$_['username']).ToLowerInvariant() -eq $username)
            } | Select-Object -First 1
            if ($dup) { Send-Json $Context 409 @{ success = $false; message = 'Email hoặc username bị trùng với tài khoản khác.' }; return }

            $target['name'] = $name
            $target['email'] = $email
            $target['username'] = $username
            $target['phone'] = $phone
            if ($body.ContainsKey('permissions')) { $target['permissions'] = Normalize-Permissions $body['permissions'] 'user' }
            $target['updated_at'] = Get-NowIso
            $safe = Sanitize-UserRow $target
            Write-AuditLog $Db $me 'user_update' 'user' ([string]$tid) "Cập nhật tài khoản $username" $clientIp
            Save-Db $Db
            Send-Json $Context 200 @{ success = $true; message = 'Đã cập nhật thông tin tài khoản.'; user = $safe }
            return
        }

        'admin_reset_user_password' {
            if (-not $me -or $me.role -ne 'admin') { Send-Json $Context 403 @{ success = $false; message = 'Chỉ ADMIN mới có quyền thao tác.' }; return }
            $tid = [int]$body['user_id']
            $newPw = [string]$body['new_password']
            if ($newPw.Length -lt 6) { Send-Json $Context 400 @{ success = $false; message = 'Mật khẩu mới tối thiểu 6 ký tự.' }; return }
            $target = $Db['users'] | Where-Object { [int]$_['id'] -eq $tid -and $_['role'] -ne 'admin' } | Select-Object -First 1
            if (-not $target) { Send-Json $Context 404 @{ success = $false; message = 'Không tìm thấy USER hợp lệ.' }; return }
            $pw = New-PasswordRecord $newPw
            $target['passwordSalt'] = $pw.salt
            $target['passwordHash'] = $pw.hash
            $target['must_change_password'] = $true
            $target['updated_at'] = Get-NowIso
            Write-AuditLog $Db $me 'user_password_reset' 'user' ([string]$tid) "Đặt lại mật khẩu cho $($target['email'])" $clientIp
            Save-Db $Db
            Send-Json $Context 200 @{ success = $true; message = 'Đã đặt lại mật khẩu thành công.' }
            return
        }

        { $_ -eq 'admin_toggle_user_status' -or $_ -eq 'toggle_staff_account' } {
            if (-not $me -or $me.role -ne 'admin') { Send-Json $Context 403 @{ success = $false; message = 'Chỉ ADMIN mới có quyền thao tác.' }; return }
            $tid = [int]$body['user_id']
            $target = $Db['users'] | Where-Object { [int]$_['id'] -eq $tid -and $_['role'] -ne 'admin' } | Select-Object -First 1
            if (-not $target) { Send-Json $Context 403 @{ success = $false; message = 'Không thể khóa tài khoản ADMIN chính.' }; return }
            $target['status'] = if ($target['status'] -eq 'active') { 'locked' } else { 'active' }
            $target['updated_at'] = Get-NowIso
            Write-AuditLog $Db $me $(if ($target['status'] -eq 'locked') { 'user_lock' } else { 'user_unlock' }) 'user' ([string]$tid) "$($target['status']) tài khoản $($target['email'])" $clientIp
            Save-Db $Db
            Send-Json $Context 200 @{ success = $true; status = $target['status']; message = if ($target['status'] -eq 'locked') { 'Đã khóa tài khoản.' } else { 'Đã mở khóa tài khoản.' } }
            return
        }

        { $_ -eq 'admin_delete_user' -or $_ -eq 'delete_staff_account' } {
            if (-not $me -or $me.role -ne 'admin') { Send-Json $Context 403 @{ success = $false; message = 'Chỉ ADMIN mới có quyền xóa tài khoản.' }; return }
            $tid = [int]$body['user_id']
            $target = $Db['users'] | Where-Object { [int]$_['id'] -eq $tid -and $_['role'] -ne 'admin' } | Select-Object -First 1
            if (-not $target) { Send-Json $Context 403 @{ success = $false; message = 'Không thể xóa tài khoản ADMIN chính.' }; return }
            $Db['album_permissions'] = @($Db['album_permissions'] | Where-Object { [int]$_['user_id'] -ne $tid })
            $Db['users'] = @($Db['users'] | Where-Object { [int]$_['id'] -ne $tid })
            Write-AuditLog $Db $me 'user_delete' 'user' ([string]$tid) "Xóa tài khoản $($target['email'])" $clientIp
            Save-Db $Db
            Send-Json $Context 200 @{ success = $true; message = 'Đã xóa tài khoản USER.' }
            return
        }

        'admin_update_permissions' {
            if (-not $me -or $me.role -ne 'admin') { Send-Json $Context 403 @{ success = $false; message = 'Chỉ ADMIN mới có quyền phân quyền.' }; return }
            $tid = [int]$body['user_id']
            $target = $Db['users'] | Where-Object { [int]$_['id'] -eq $tid -and $_['role'] -ne 'admin' } | Select-Object -First 1
            if (-not $target) { Send-Json $Context 403 @{ success = $false; message = 'Không tìm thấy USER hợp lệ.' }; return }
            $target['permissions'] = Normalize-Permissions $body['permissions'] 'user'
            $target['updated_at'] = Get-NowIso
            Write-AuditLog $Db $me 'permissions_update' 'user' ([string]$tid) "Cập nhật ma trận quyền cho $($target['email'])" $clientIp
            Save-Db $Db
            Send-Json $Context 200 @{ success = $true; permissions = $target['permissions']; message = 'Đã lưu cấu hình phân quyền.' }
            return
        }

        'admin_list_albums' {
            if (-not $me -or $me.role -ne 'admin') { Send-Json $Context 403 @{ success = $false; message = 'Chỉ ADMIN mới có quyền xem toàn bộ album.' }; return }
            $out = New-Object System.Collections.ArrayList
            foreach ($a in @($Db['albums'])) {
                $aid = [int]$a['id']
                $owner = $Db['users'] | Where-Object { [int]$_['id'] -eq [int]$a['user_id'] } | Select-Object -First 1
                $grants = New-Object System.Collections.ArrayList
                foreach ($gp in @($Db['album_permissions'] | Where-Object { [int]$_['album_id'] -eq $aid })) {
                    $u = $Db['users'] | Where-Object { [int]$_['id'] -eq [int]$gp['user_id'] } | Select-Object -First 1
                    if ($u) {
                        $gc = @{}
                        foreach ($k in $gp.Keys) { $gc[$k] = $gp[$k] }
                        $gc['user_name'] = $u['name']; $gc['username'] = $u['username']; $gc['email'] = $u['email']
                        [void]$grants.Add($gc)
                    }
                }
                $copy = @{}
                foreach ($k in $a.Keys) { $copy[$k] = $a[$k] }
                $copy['owner_name'] = if ($owner) { $owner['name'] } else { 'ADMIN' }
                $copy['owner_email'] = if ($owner) { $owner['email'] } else { '' }
                $copy['uploaded_count'] = @($Db['album_photos'] | Where-Object { [int]$_['album_id'] -eq $aid }).Count
                $copy['selected_count'] = @($Db['photo_selections'] | Where-Object { [string]$_['folder_id'] -eq [string]$a['folder_id'] }).Count
                $copy['assigned_users'] = $grants
                [void]$out.Add($copy)
            }
            Send-Json $Context 200 @{ success = $true; albums = $out }
            return
        }

        'admin_assign_album_users' {
            if (-not $me -or $me.role -ne 'admin') { Send-Json $Context 403 @{ success = $false; message = 'Chỉ ADMIN mới có quyền gán album.' }; return }
            $aid = [int]$body['album_id']
            $album = $Db['albums'] | Where-Object { [int]$_['id'] -eq $aid } | Select-Object -First 1
            if (-not $album) { Send-Json $Context 404 @{ success = $false; message = 'Không tìm thấy album.' }; return }
            $Db['album_permissions'] = @($Db['album_permissions'] | Where-Object { [int]$_['album_id'] -ne $aid })
            $count = 0
            foreach ($item in @($body['assignments'])) {
                $uidGrant = [int]$item['user_id']
                if ($uidGrant -le 0 -or $uidGrant -eq [int]$album['user_id']) { continue }
                $uCheck = $Db['users'] | Where-Object { [int]$_['id'] -eq $uidGrant -and $_['role'] -ne 'admin' } | Select-Object -First 1
                if (-not $uCheck) { continue }
                $Db['album_permissions'] = @($Db['album_permissions']) + @(@{
                    id = (Get-NextId $Db)
                    album_id = $aid
                    user_id = $uidGrant
                    granted_by = $uid
                    can_view = [bool]$item['can_view']
                    can_edit = [bool]$item['can_edit']
                    can_delete = [bool]$item['can_delete']
                    can_upload = [bool]$item['can_upload']
                    can_download = [bool]$item['can_download']
                    created_at = (Get-NowIso)
                })
                $count++
            }
            Write-AuditLog $Db $me 'album_assign' 'album' ([string]$aid) "Phân quyền album `"$($album['album_name'])`" cho $count USER" $clientIp
            Save-Db $Db
            Send-Json $Context 200 @{ success = $true; message = 'Đã cập nhật quyền truy cập album.'; assigned_count = $count }
            return
        }

        'admin_list_audit_logs' {
            if (-not $me -or $me.role -ne 'admin') { Send-Json $Context 403 @{ success = $false; message = 'Chỉ ADMIN mới có quyền xem nhật ký hệ thống.' }; return }
            $limit = [Math]::Min(200, [Math]::Max(10, [int]$(if ($body['limit']) { $body['limit'] } else { 80 })))
            $actorFilter = [int]$body['user_id']
            $logs = if ($actorFilter -gt 0) {
                @($Db['audit_logs'] | Where-Object { [int]$_['actor_user_id'] -eq $actorFilter } | Select-Object -First $limit)
            } else {
                @($Db['audit_logs'] | Select-Object -First $limit)
            }
            Send-Json $Context 200 @{ success = $true; logs = $logs }
            return
        }

        # USER WORKSPACE & ALBUMS
        'user_dashboard_summary' {
            if (-not $me) { Send-Json $Context 401 @{ success = $false; message = 'Vui lòng đăng nhập.' }; return }
            $accessible = @($Db['albums'] | Where-Object { -not $_['deleted_at'] -and (Get-AlbumAccessForUser $Db $_ $me).view })
            $uploadedCnt = 0
            foreach ($a in $accessible) {
                $aid = [int]$a['id']
                $uploadedCnt += @($Db['album_photos'] | Where-Object { [int]$_['album_id'] -eq $aid }).Count
            }
            $permCnt = @($me.permissions.Keys | Where-Object { $me.permissions[$_] }).Count
            Send-Json $Context 200 @{
                success = $true
                stats = @{
                    accessibleAlbums = $accessible.Count
                    uploadedPhotos = $uploadedCnt
                    activePermissions = $permCnt
                    lastLoginAt = $me.last_login_at
                }
                recentLogs = @($Db['audit_logs'] | Where-Object { [int]$_['actor_user_id'] -eq $uid } | Select-Object -First 10)
            }
            return
        }

        'load_my_activity' {
            if (-not $me) { Send-Json $Context 401 @{ success = $false; message = 'Vui lòng đăng nhập.' }; return }
            $logs = @($Db['audit_logs'] | Where-Object { [int]$_['actor_user_id'] -eq $uid } | Select-Object -First 50)
            Send-Json $Context 200 @{ success = $true; logs = $logs }
            return
        }

        'load_albums' {
            if (-not $me) { Send-Json $Context 200 @{ success = $true; data = @() }; return }
            $enriched = New-Object System.Collections.ArrayList
            foreach ($album in @($Db['albums'] | Where-Object { -not $_['deleted_at'] })) {
                $acc = Get-AlbumAccessForUser $Db $album $me
                if (-not $acc.view) { continue }
                $aid = [int]$album['id']
                $fid = [string]$album['folder_id']
                $owner = $Db['users'] | Where-Object { [int]$_['id'] -eq [int]$album['user_id'] } | Select-Object -First 1
                $selRecords = @($Db['photo_selections'] | Where-Object { [string]$_['folder_id'] -eq $fid })
                $copy = @{}
                foreach ($k in $album.Keys) { $copy[$k] = $album[$k] }
                $copy['owner_name'] = if ($owner) { $owner['name'] } else { 'ADMIN' }
                $copy['effective_permissions'] = $acc
                $copy['uploaded_count'] = @($Db['album_photos'] | Where-Object { [int]$_['album_id'] -eq $aid }).Count
                $copy['selected_count'] = $selRecords.Count
                $lastRec = $selRecords | Sort-Object { $_['selected_at'] } -Descending | Select-Object -First 1
                $copy['last_selected_at'] = if ($lastRec) { $lastRec['selected_at'] } else { $null }
                $copy['selected_guests'] = @($selRecords | ForEach-Object { [string]$_['guest_name'] } | Where-Object { $_ } | Select-Object -Unique)
                [void]$enriched.Add($copy)
            }
            Send-Json $Context 200 @{ success = $true; data = $enriched }
            return
        }

        'load_deleted_albums' {
            if (-not $me) { Send-Json $Context 200 @{ success = $true; data = @() }; return }
            $items = if ($me.role -eq 'admin') { @($Db['albums'] | Where-Object { $_['deleted_at'] }) } else { @($Db['albums'] | Where-Object { [int]$_['user_id'] -eq $uid -and $_['deleted_at'] }) }
            Send-Json $Context 200 @{ success = $true; data = $items }
            return
        }

        'load_album_detail' {
            if (-not $me) { Send-Json $Context 401 @{ success = $false; message = 'Vui lòng đăng nhập.' }; return }
            $aid = [int]$body['album_id']
            $album = $Db['albums'] | Where-Object { [int]$_['id'] -eq $aid -and -not $_['deleted_at'] } | Select-Object -First 1
            if (-not $album) { Send-Json $Context 404 @{ success = $false; message = 'Không tìm thấy album.' }; return }
            $acc = Get-AlbumAccessForUser $Db $album $me
            if (-not $acc.view) {
                Write-AuditLog $Db $me 'unauthorized_access' 'album' ([string]$aid) 'Cố truy cập album không được cấp quyền' $clientIp
                Save-Db $Db
                Send-Json $Context 403 @{ success = $false; message = 'Bạn không có quyền xem album này.' }
                return
            }
            $photos = New-Object System.Collections.ArrayList
            foreach ($p in @($Db['album_photos'] | Where-Object { [int]$_['album_id'] -eq $aid })) {
                $pc = @{}
                foreach ($k in $p.Keys) { if ($k -ne 'stored_name') { $pc[$k] = $p[$k] } }
                $pc['url'] = "photowedding/app.php?media_photo=$($p['id'])"
                $pc['download_url'] = "photowedding/app.php?media_photo=$($p['id'])&download=1"
                [void]$photos.Add($pc)
            }
            Send-Json $Context 200 @{ success = $true; album = $album; permissions = $acc; photos = $photos }
            return
        }

        'save_album' {
            if (-not $me) { Send-Json $Context 401 @{ success = $false; message = 'Vui lòng đăng nhập.' }; return }
            if (-not (Has-Perm $me 'create_album')) {
                Send-Json $Context 403 @{ success = $false; message = 'Bạn chưa được ADMIN cấp quyền tạo album.' }
                return
            }
            $albumName = ([string]$body['album_name']).Trim()
            $folderId = ([string]$body['folder_id']).Trim()
            $sourceType = if ($body['source_type'] -in @('drive','upload','mixed')) { [string]$body['source_type'] } elseif ($folderId) { 'drive' } else { 'upload' }
            $desc = ([string]$body['description']).Trim()
            if (-not $albumName) { $albumName = "Album mới $((Get-Date).ToString('dd/MM/yyyy'))" }
            if (-not $folderId) { $folderId = "local-$(New-RandomHex 5)" }
            $newAlbum = @{
                id = (Get-NextId $Db)
                user_id = $uid
                album_name = $albumName
                folder_id = $folderId
                source_type = $sourceType
                description = $desc
                allow_save = if ($body['allow_save']) { 1 } else { 0 }
                created_at = (Get-NowIso)
                updated_at = (Get-NowIso)
                deleted_at = $null
            }
            $Db['albums'] = @($newAlbum) + @($Db['albums'])
            Write-AuditLog $Db $me 'album_create' 'album' ([string]$newAlbum.id) "Tạo album `"$albumName`"" $clientIp
            Save-Db $Db
            Send-Json $Context 200 @{ success = $true; id = $newAlbum.id; data = $newAlbum }
            return
        }

        'update_album_info' {
            if (-not $me) { Send-Json $Context 401 @{ success = $false; message = 'Vui lòng đăng nhập.' }; return }
            $aid = [int]$body['album_id']
            $album = $Db['albums'] | Where-Object { [int]$_['id'] -eq $aid -and -not $_['deleted_at'] } | Select-Object -First 1
            if (-not $album) { Send-Json $Context 404 @{ success = $false; message = 'Không tìm thấy album.' }; return }
            $acc = Get-AlbumAccessForUser $Db $album $me
            if (-not $acc.edit) { Send-Json $Context 403 @{ success = $false; message = 'Bạn không có quyền chỉnh sửa album này.' }; return }
            $name = if ($body['album_name']) { ([string]$body['album_name']).Trim() } else { [string]$album['album_name'] }
            if ($name.Length -lt 2) { Send-Json $Context 400 @{ success = $false; message = 'Tên album tối thiểu 2 ký tự.' }; return }
            $album['album_name'] = $name
            if ($body.ContainsKey('description')) { $album['description'] = ([string]$body['description']).Trim() }
            if ($body.ContainsKey('allow_save')) { $album['allow_save'] = if ($body['allow_save']) { 1 } else { 0 } }
            $album['updated_at'] = Get-NowIso
            Write-AuditLog $Db $me 'album_update' 'album' ([string]$aid) "Cập nhật album `"$name`"" $clientIp
            Save-Db $Db
            Send-Json $Context 200 @{ success = $true; message = 'Đã cập nhật thông tin album.' }
            return
        }

        'update_album_permission' {
            if (-not $me) { Send-Json $Context 401 @{ success = $false; message = 'Vui lòng đăng nhập.' }; return }
            $aid = [int]$body['album_id']
            $album = $Db['albums'] | Where-Object { [int]$_['id'] -eq $aid } | Select-Object -First 1
            if (-not $album) { Send-Json $Context 404 @{ success = $false; message = 'Không tìm thấy album.' }; return }
            $acc = Get-AlbumAccessForUser $Db $album $me
            if (-not $acc.edit) { Send-Json $Context 403 @{ success = $false; message = 'Bạn không có quyền chỉnh sửa album này.' }; return }
            $album['allow_save'] = if ($body['allow_save']) { 1 } else { 0 }
            $album['updated_at'] = Get-NowIso
            Write-AuditLog $Db $me 'album_update' 'album' ([string]$aid) "Đổi quyền tải ($($album['allow_save']))" $clientIp
            Save-Db $Db
            Send-Json $Context 200 @{ success = $true; allow_save = $album['allow_save'] }
            return
        }

        'delete_album' {
            if (-not $me) { Send-Json $Context 401 @{ success = $false; message = 'Vui lòng đăng nhập.' }; return }
            $aid = [int]$body['album_id']
            $album = $Db['albums'] | Where-Object { [int]$_['id'] -eq $aid } | Select-Object -First 1
            if (-not $album) { Send-Json $Context 404 @{ success = $false; message = 'Không tìm thấy album.' }; return }
            $acc = Get-AlbumAccessForUser $Db $album $me
            if (-not $acc.delete) { Send-Json $Context 403 @{ success = $false; message = 'Bạn không có quyền xóa album này.' }; return }
            $album['deleted_at'] = Get-NowIso
            Write-AuditLog $Db $me 'album_delete' 'album' ([string]$aid) "Xóa album `"$($album['album_name'])`"" $clientIp
            Save-Db $Db
            Send-Json $Context 200 @{ success = $true }
            return
        }

        'restore_album' {
            if (-not $me) { Send-Json $Context 401 @{ success = $false; message = 'Vui lòng đăng nhập.' }; return }
            $aid = [int]$body['album_id']
            $album = $Db['albums'] | Where-Object { [int]$_['id'] -eq $aid } | Select-Object -First 1
            if (-not $album) { Send-Json $Context 404 @{ success = $false; message = 'Không tìm thấy album.' }; return }
            if ($me.role -ne 'admin' -and (-not ([int]$album['user_id'] -eq $uid -and (Has-Perm $me 'delete_album')))) {
                Send-Json $Context 403 @{ success = $false; message = 'Không có quyền khôi phục album.' }
                return
            }
            $album['deleted_at'] = $null
            Write-AuditLog $Db $me 'album_restore' 'album' ([string]$aid) "Khôi phục album `"$($album['album_name'])`"" $clientIp
            Save-Db $Db
            Send-Json $Context 200 @{ success = $true }
            return
        }

        'upload_album_photos' {
            if (-not $me) { Send-Json $Context 401 @{ success = $false; message = 'Vui lòng đăng nhập.' }; return }
            $aid = [int]$body['album_id']
            $album = $Db['albums'] | Where-Object { [int]$_['id'] -eq $aid -and -not $_['deleted_at'] } | Select-Object -First 1
            if (-not $album) { Send-Json $Context 404 @{ success = $false; message = 'Không tìm thấy album.' }; return }
            $acc = Get-AlbumAccessForUser $Db $album $me
            if (-not $acc.upload) { Send-Json $Context 403 @{ success = $false; message = 'Bạn chưa được cấp quyền tải ảnh lên album này.' }; return }
            $albumDir = Join-Path $UploadsDir ([string]$aid)
            if (-not (Test-Path $albumDir)) { New-Item -ItemType Directory -Path $albumDir -Force | Out-Null }

            $allowedExts = @{ '.jpg' = 'image/jpeg'; '.jpeg' = 'image/jpeg'; '.png' = 'image/png'; '.webp' = 'image/webp'; '.gif' = 'image/gif' }
            $saved = New-Object System.Collections.ArrayList
            foreach ($f in $uploadedFiles) {
                $orig = [System.IO.Path]::GetFileName([string]$f.name)
                $ext = [System.IO.Path]::GetExtension($orig).ToLowerInvariant()
                if (-not $allowedExts.ContainsKey($ext)) { continue }
                if ($f.bytes.Length -le 0 -or $f.bytes.Length -gt 20 * 1024 * 1024) { continue }
                $stored = "$(New-RandomHex 12)$ext"
                [System.IO.File]::WriteAllBytes((Join-Path $albumDir $stored), $f.bytes)
                $photoItemId = Get-NextId $Db
                $rec = @{
                    id = $photoItemId
                    album_id = $aid
                    uploaded_by = $uid
                    file_name = $orig
                    stored_name = $stored
                    mime_type = $allowedExts[$ext]
                    file_size = $f.bytes.Length
                    category = 'Uploaded'
                    created_at = (Get-NowIso)
                }
                $Db['album_photos'] = @($rec) + @($Db['album_photos'])
                [void]$saved.Add(@{ id = $photoItemId; file_name = $orig; url = "photowedding/app.php?media_photo=$photoItemId" })
            }
            if ($saved.Count -eq 0) {
                Send-Json $Context 400 @{ success = $false; message = 'Không có ảnh hợp lệ được tải lên (JPG, PNG, WEBP, GIF <= 20MB).' }
                return
            }
            Write-AuditLog $Db $me 'photo_upload' 'album' ([string]$aid) "Tải lên $($saved.Count) ảnh" $clientIp
            Save-Db $Db
            Send-Json $Context 200 @{ success = $true; message = "Đã tải lên $($saved.Count) ảnh."; photos = $saved }
            return
        }

        'delete_uploaded_photo' {
            if (-not $me) { Send-Json $Context 401 @{ success = $false; message = 'Vui lòng đăng nhập.' }; return }
            $photoItemId = [int]$body['photo_id']
            $photo = $Db['album_photos'] | Where-Object { [int]$_['id'] -eq $photoItemId } | Select-Object -First 1
            if (-not $photo) { Send-Json $Context 404 @{ success = $false; message = 'Không tìm thấy ảnh.' }; return }
            $album = $Db['albums'] | Where-Object { [int]$_['id'] -eq [int]$photo['album_id'] } | Select-Object -First 1
            $acc = Get-AlbumAccessForUser $Db $album $me
            if (-not $acc.delete -and -not $acc.edit) { Send-Json $Context 403 @{ success = $false; message = 'Bạn không có quyền xóa ảnh trong album này.' }; return }
            $fPath = Join-Path (Join-Path $UploadsDir ([string]$photo['album_id'])) ([System.IO.Path]::GetFileName([string]$photo['stored_name']))
            if (Test-Path $fPath -PathType Leaf) { Remove-Item $fPath -Force }
            $Db['album_photos'] = @($Db['album_photos'] | Where-Object { [int]$_['id'] -ne $photoItemId })
            Write-AuditLog $Db $me 'photo_delete' 'album_photo' ([string]$photoItemId) "Xóa ảnh $($photo['file_name'])" $clientIp
            Save-Db $Db
            Send-Json $Context 200 @{ success = $true }
            return
        }

        'create_share_link' {
            if (-not $me) { Send-Json $Context 401 @{ success = $false; message = 'Vui lòng đăng nhập.' }; return }
            $folderId = ([string]$body['folder_id']).Trim()
            $albumMatch = $Db['albums'] | Where-Object { [string]$_['folder_id'] -eq $folderId -and -not $_['deleted_at'] } | Select-Object -First 1
            if ($albumMatch -and -not (Get-AlbumAccessForUser $Db $albumMatch $me).view) {
                Send-Json $Context 403 @{ success = $false; message = 'Bạn không có quyền chia sẻ album này.' }
                return
            }
            $code = ([string]$body['access_code']).Trim()
            $rawName = if ($body['album_name']) { [string]$body['album_name'] } elseif ($albumMatch) { [string]$albumMatch['album_name'] } else { '' }
            $baseSlug = ConvertTo-CleanSlug $rawName
            if (-not $baseSlug) { $baseSlug = "album-$(New-RandomHex 3)" }
            $slug = $baseSlug
            $token = New-RandomHex 8
            $pw = if ($code) { New-PasswordRecord $code } else { @{ salt = ''; hash = '' } }
            $Db['shares'][$token] = @{
                token = $token; slug = $slug; folder_id = $folderId; album_name = $rawName
                owner_user_id = $uid; access_code_salt = $pw.salt; access_code_hash = $pw.hash
                requires_code = [bool]($code.Length -gt 0); created_at = (Get-NowIso)
            }
            Save-Db $Db
            Send-Json $Context 200 @{ success = $true; url = "/?a=$slug"; slug = $slug; requires_code = [bool]($code.Length -gt 0); token = $token }
            return
        }

        'resolve_share_slug' {
            $resolved = Resolve-ShareRecord $Db ([string]$body['slug'])
            if (-not $resolved) { Send-Json $Context 404 @{ success = $false; message = 'Link chia sẻ không tồn tại.' }; return }
            $s = $resolved.share
            $album = $Db['albums'] | Where-Object { [string]$_['folder_id'] -eq [string]$s['folder_id'] -and -not $_['deleted_at'] } | Select-Object -First 1
            Send-Json $Context 200 @{
                success = $true
                share = @{
                    slug = [string]$s['slug']; token = [string]$s['token']; folder_id = [string]$s['folder_id']
                    owner_user_id = [int]$s['owner_user_id']
                    album_name = if ($album) { [string]$album['album_name'] } else { [string]$s['album_name'] }
                    requires_code = [bool]$s['requires_code']; allow_save = if ($album) { ([int]$album['allow_save'] -eq 1) } else { $true }
                }
            }
            return
        }

        'get_share_permission' {
            $keyOrSlug = if ($body['share_slug']) { [string]$body['share_slug'] } else { [string]$body['share_token'] }
            $resolved = Resolve-ShareRecord $Db $keyOrSlug
            if (-not $resolved) { Send-Json $Context 404 @{ success = $false; allow_save = $true }; return }
            $album = $Db['albums'] | Where-Object { [string]$_['folder_id'] -eq [string]$resolved.share['folder_id'] -and -not $_['deleted_at'] } | Select-Object -First 1
            Send-Json $Context 200 @{ success = $true; allow_save = if ($album) { ([int]$album['allow_save'] -eq 1) } else { $true } }
            return
        }

        'load_portfolio_setup' {
            if (-not $me) { Send-Json $Context 401 @{ success = $false; message = 'Vui lòng đăng nhập.' }; return }
            $active = @($Db['albums'] | Where-Object { -not $_['deleted_at'] -and ($me.role -eq 'admin' -or [int]$_['user_id'] -eq $uid) })
            $portfolio = if ($Db['portfolio']) { $Db['portfolio'] } else { @{ updated_at = $null; albums = @(); photos = @() } }
            Send-Json $Context 200 @{ success = $true; portfolio = $portfolio; albums = $active }
            return
        }

        'save_portfolio_setup' {
            if (-not $me -or $me.role -ne 'admin') { Send-Json $Context 403 @{ success = $false; message = 'Chỉ ADMIN mới có quyền xuất bản Portfolio.' }; return }
            $pIn = if ($body['portfolio']) { $body['portfolio'] } else { $body }
            $Db['portfolio'] = @{
                updated_at = (Get-NowIso)
                headline = [string]$pIn['headline']
                subtitle = [string]$pIn['subtitle']
                albums = if ($pIn['albums']) { @($pIn['albums']) } else { @() }
                photos = if ($pIn['photos']) { @($pIn['photos']) } else { @() }
            }
            Write-AuditLog $Db $me 'portfolio_update' 'portfolio' 'public' 'Cập nhật cấu hình Portfolio công khai' $clientIp
            Save-Db $Db
            Send-Json $Context 200 @{ success = $true; portfolio = $Db['portfolio']; message = 'Đã lưu và xuất bản Portfolio thành công!' }
            return
        }

        'load_public_portfolio' {
            $adminRow = $Db['users'] | Where-Object { $_['role'] -eq 'admin' } | Select-Object -First 1
            $portfolio = if ($Db['portfolio']) { $Db['portfolio'] } else { @{ updated_at = $null; albums = @(); photos = @() } }
            $pubPath = Join-Path (Join-Path $Root 'photowedding') 'public-portfolio.json'
            if (@($portfolio['albums']).Count -eq 0 -and (Test-Path $pubPath -PathType Leaf)) {
                try {
                    $pub = $Json.DeserializeObject([System.IO.File]::ReadAllText($pubPath, $Utf8))
                    if ($pub -and @($pub['albums']).Count -gt 0) { $portfolio = $pub }
                } catch {}
            }
            Send-Json $Context 200 @{
                success = $true; curated = $true; updated_at = $portfolio['updated_at']
                studio = @{
                    name = if ($adminRow -and $adminRow['name']) { [string]$adminRow['name'] } else { 'TEEMEDIA' }
                    phone = if ($adminRow -and $adminRow['phone']) { [string]$adminRow['phone'] } else { '0386 038 930' }
                    email = if ($adminRow -and $adminRow['email']) { [string]$adminRow['email'] } else { '' }
                }
                albums = @($portfolio['albums']); photos = @($portfolio['photos'])
            }
            return
        }

        'load_state' {
            $out = @{}
            foreach ($k in @($body['keys'])) { if ($Db['states'].ContainsKey([string]$k)) { $out[[string]$k] = $Db['states'][[string]$k] } }
            Send-Json $Context 200 @{ success = $true; data = $out }
            return
        }

        'save_state' {
            if (-not $me) { Send-Json $Context 401 @{ success = $false }; return }
            if ($body['data'] -is [System.Collections.IDictionary]) {
                foreach ($k in $body['data'].Keys) { $Db['states'][[string]$k] = $body['data'][$k] }
                Save-Db $Db
            }
            Send-Json $Context 200 @{ success = $true }
            return
        }

        'save_photo_selection' {
            $fid = ([string]$body['folder_id']).Trim()
            if (-not $fid) { Send-Json $Context 400 @{ success = $false; message = 'Thiếu folder_id.' }; return }
            $gName = if ($body['guest_name']) { [string]$body['guest_name'] } elseif ($me) { $me.name } else { 'Khách xem album' }
            Sync-PhotoSelections $Db $fid $body['selected_photos'] $gName ([string]$body['share_token']) $body['photo_meta']
            Save-Db $Db
            $count = @($Db['photo_selections'] | Where-Object { [string]$_['folder_id'] -eq $fid }).Count
            Send-Json $Context 200 @{ success = $true; total_selected = $count }
            return
        }

        'confirm_guest_selection' {
            $fid = ([string]$body['folder_id']).Trim()
            if (-not $fid) { Send-Json $Context 400 @{ success = $false; message = 'Thiếu folder_id.' }; return }
            $gName = if ($body['guest_name']) { [string]$body['guest_name'] } else { 'Khách xem album' }
            Sync-PhotoSelections $Db $fid $body['selected_photos'] $gName ([string]$body['share_token']) $body['photo_meta']
            $album = $Db['albums'] | Where-Object { [string]$_['folder_id'] -eq $fid -and -not $_['deleted_at'] } | Select-Object -First 1
            $ownerId = if ($album) { [int]$album['user_id'] } else { 1 }
            $count = @($Db['photo_selections'] | Where-Object { [string]$_['folder_id'] -eq $fid }).Count
            $Db['notifications'] = @(@{
                id = (Get-NextId $Db); user_id = $ownerId; title = "Khách đã chốt chọn $count ảnh"
                message = "$gName vừa gửi danh sách $count ảnh đã chọn."; created_at = (Get-NowIso); is_read = 0
            }) + @($Db['notifications'])
            Save-Db $Db
            Send-Json $Context 200 @{ success = $true; total_selected = $count; message = "Đã gửi danh sách $count ảnh đã chọn cho Studio." }
            return
        }

        'load_album_selections' {
            if (-not $me) { Send-Json $Context 401 @{ success = $false; message = 'Vui lòng đăng nhập.' }; return }
            $fid = ([string]$body['folder_id']).Trim()
            $album = $Db['albums'] | Where-Object { [string]$_['folder_id'] -eq $fid -and -not $_['deleted_at'] } | Select-Object -First 1
            if ($album -and -not (Get-AlbumAccessForUser $Db $album $me).view) {
                Send-Json $Context 403 @{ success = $false; message = 'Bạn không có quyền xem dữ liệu album này.' }
                return
            }
            $records = @($Db['photo_selections'] | Where-Object { [string]$_['folder_id'] -eq $fid })
            $selectedIds = @($records | ForEach-Object { [string]$_['photo_id'] })
            Send-Json $Context 200 @{
                success = $true; folder_id = $fid; selected_ids = $selectedIds; records = $records
                summary = @{ total_selected = $selectedIds.Count; last_selected_at = if ($records.Count) { $records[0]['selected_at'] } else { $null }; guests = @() }
            }
            return
        }

        'load_all_comments' { Send-Json $Context 200 @{ success = $true; data = @($Db['comments']) }; return }
        'load_comments' {
            $commentPid = [string]$body['photo_id']
            Send-Json $Context 200 @{ success = $true; data = @($Db['comments'] | Where-Object { [string]$_['photo_id'] -eq $commentPid }) }
            return
        }
        'save_comment' {
            $commentPid = [string]$body['photo_id']; $text = ([string]$body['comment_text']).Trim()
            if (-not $commentPid -or -not $text) { Send-Json $Context 400 @{ success = $false }; return }
            $c = @{ id = (Get-NextId $Db); photo_id = $commentPid; user_id = $uid; author = if ($me) { $me.name } else { 'Khách xem album' }; comment_text = $text; created_at = (Get-NowIso) }
            $Db['comments'] = @($Db['comments']) + @($c)
            Save-Db $Db
            Send-Json $Context 200 @{ success = $true; data = $c }
            return
        }

        'get_notifications' {
            if (-not $me) { Send-Json $Context 200 @{ success = $true; notifications = @() }; return }
            Send-Json $Context 200 @{ success = $true; notifications = @($Db['notifications'] | Where-Object { [int]$_['user_id'] -eq $uid }) }
            return
        }
        'mark_notification_read' {
            if (-not $me) { Send-Json $Context 401 @{ success = $false }; return }
            $n = $Db['notifications'] | Where-Object { [int]$_['id'] -eq [int]$body['notification_id'] -and [int]$_['user_id'] -eq $uid } | Select-Object -First 1
            if ($n) { $n['is_read'] = 1; Save-Db $Db }
            Send-Json $Context 200 @{ success = $true }
            return
        }

        'load_chat' {
            $cid = if ($body['conversation_id']) { [string]$body['conversation_id'] } else { 'conv-default' }
            Send-Json $Context 200 @{ success = $true; conversation_id = $cid; data = @($Db['chats'][$cid]); typing = $null }
            return
        }
        'contact_admin' {
            $cid = if ($body['conversation_id']) { [string]$body['conversation_id'] } else { 'conv-default' }
            if (-not $Db['chats'].ContainsKey($cid)) { $Db['chats'][$cid] = @() }
            $msg = ([string]$body['message']).Trim()
            if (-not $msg) { Send-Json $Context 400 @{ success = $false }; return }
            $Db['chats'][$cid] = @($Db['chats'][$cid]) + @(@{ id = (Get-NextId $Db); sender_type = 'guest'; message = $msg; created_at = (Get-NowIso) })
            Save-Db $Db
            Send-Json $Context 200 @{ success = $true; conversation_id = $cid; data = @($Db['chats'][$cid]) }
            return
        }
        'set_chat_typing' { Send-Json $Context 200 @{ success = $true }; return }

        # CRM / Contracts / Invoices / Photographers (require manage_customers)
        'photographers_list' {
            if (-not $me -or -not (Has-Perm $me 'manage_customers')) { Send-Json $Context 403 @{ success = $false; message = 'Không có quyền.' }; return }
            $items = if ($me.role -eq 'admin') { @($Db['photographers']) } else { @($Db['photographers'] | Where-Object { [int]$_['user_id'] -eq $uid }) }
            Send-Json $Context 200 @{ success = $true; photographers = $items }
            return
        }
        'photographers_save' {
            if (-not $me -or -not (Has-Perm $me 'manage_customers')) { Send-Json $Context 403 @{ success = $false }; return }
            $p = $body['photographer']; $itemId = [int]$p['id']
            $existing = if ($itemId -gt 0) { $Db['photographers'] | Where-Object { [int]$_['id'] -eq $itemId -and ($me.role -eq 'admin' -or [int]$_['user_id'] -eq $uid) } | Select-Object -First 1 } else { $null }
            if ($existing) {
                foreach ($k in @('name','role','phone','email','zalo','facebook','shootLocation','shootDates','status')) { if ($p.ContainsKey($k)) { $existing[$k] = $p[$k] } }
                Save-Db $Db; Send-Json $Context 200 @{ success = $true; photographer = $existing }; return
            }
            $newStaff = @{ id = (Get-NextId $Db); user_id = $uid; name = $p['name']; role = $p['role']; phone = $p['phone']; email = $p['email']; zalo = $p['zalo']; facebook = $p['facebook']; shootLocation = $p['shootLocation']; shootDates = @($p['shootDates']); status = if ($p['status']) { $p['status'] } else { 'active' } }
            $Db['photographers'] = @($newStaff) + @($Db['photographers']); Save-Db $Db
            Send-Json $Context 200 @{ success = $true; photographer = $newStaff }
            return
        }
        'photographers_delete' {
            if (-not $me -or -not (Has-Perm $me 'manage_customers')) { Send-Json $Context 403 @{ success = $false }; return }
            $iid = [int]$body['id']
            $Db['photographers'] = @($Db['photographers'] | Where-Object { -not ([int]$_['id'] -eq $iid -and ($me.role -eq 'admin' -or [int]$_['user_id'] -eq $uid)) })
            Save-Db $Db; Send-Json $Context 200 @{ success = $true }; return
        }

        'contracts_list' {
            if (-not $me -or -not (Has-Perm $me 'manage_customers')) { Send-Json $Context 403 @{ success = $false; message = 'Không có quyền.' }; return }
            $items = if ($me.role -eq 'admin') { @($Db['contracts']) } else { @($Db['contracts'] | Where-Object { [int]$_['user_id'] -eq $uid }) }
            Send-Json $Context 200 @{ success = $true; contracts = $items }; return
        }
        'contracts_save' {
            if (-not $me -or -not (Has-Perm $me 'manage_customers')) { Send-Json $Context 403 @{ success = $false }; return }
            $c = $body['contract']; $cid = [int]$c['id']
            $existing = if ($cid -gt 0) { $Db['contracts'] | Where-Object { [int]$_['id'] -eq $cid -and ($me.role -eq 'admin' -or [int]$_['user_id'] -eq $uid) } | Select-Object -First 1 } else { $null }
            if ($existing) { foreach ($k in $c.Keys) { if ($k -ne 'id' -and $k -ne 'user_id') { $existing[$k] = $c[$k] } }; Save-Db $Db; Send-Json $Context 200 @{ success = $true; contract = $existing }; return }
            $nc = @{ id = (Get-NextId $Db); user_id = $uid; created_at = (Get-NowIso) }
            foreach ($k in $c.Keys) { if ($k -ne 'id' -and $k -ne 'user_id') { $nc[$k] = $c[$k] } }
            $Db['contracts'] = @($nc) + @($Db['contracts']); Save-Db $Db; Send-Json $Context 200 @{ success = $true; contract = $nc }; return
        }
        'contracts_delete' {
            if (-not $me -or -not (Has-Perm $me 'manage_customers')) { Send-Json $Context 403 @{ success = $false }; return }
            $cid = [int]$body['id']
            $Db['contracts'] = @($Db['contracts'] | Where-Object { -not ([int]$_['id'] -eq $cid -and ($me.role -eq 'admin' -or [int]$_['user_id'] -eq $uid)) })
            Save-Db $Db; Send-Json $Context 200 @{ success = $true }; return
        }

        'invoices_list' {
            if (-not $me -or -not (Has-Perm $me 'manage_customers')) { Send-Json $Context 403 @{ success = $false }; return }
            $items = if ($me.role -eq 'admin') { @($Db['invoices']) } else { @($Db['invoices'] | Where-Object { [int]$_['user_id'] -eq $uid }) }
            Send-Json $Context 200 @{ success = $true; invoices = $items }; return
        }
        'invoices_save' {
            if (-not $me -or -not (Has-Perm $me 'manage_customers')) { Send-Json $Context 403 @{ success = $false }; return }
            $inv = $body['invoice']; $iid = [int]$inv['id']
            $existing = if ($iid -gt 0) { $Db['invoices'] | Where-Object { [int]$_['id'] -eq $iid -and ($me.role -eq 'admin' -or [int]$_['user_id'] -eq $uid) } | Select-Object -First 1 } else { $null }
            if ($existing) { foreach ($k in $inv.Keys) { if ($k -ne 'id' -and $k -ne 'user_id') { $existing[$k] = $inv[$k] } }; Save-Db $Db; Send-Json $Context 200 @{ success = $true; invoice = $existing }; return }
            $ni = @{ id = (Get-NextId $Db); user_id = $uid; created_at = (Get-NowIso) }
            foreach ($k in $inv.Keys) { if ($k -ne 'id' -and $k -ne 'user_id') { $ni[$k] = $inv[$k] } }
            $Db['invoices'] = @($ni) + @($Db['invoices']); Save-Db $Db; Send-Json $Context 200 @{ success = $true; invoice = $ni }; return
        }
        'invoices_delete' {
            if (-not $me -or -not (Has-Perm $me 'manage_customers')) { Send-Json $Context 403 @{ success = $false }; return }
            $iid = [int]$body['id']
            $Db['invoices'] = @($Db['invoices'] | Where-Object { -not ([int]$_['id'] -eq $iid -and ($me.role -eq 'admin' -or [int]$_['user_id'] -eq $uid)) })
            Save-Db $Db; Send-Json $Context 200 @{ success = $true }; return
        }
        'invoice_catalog_load' {
            if (-not $me) { Send-Json $Context 401 @{ success = $false }; return }
            Send-Json $Context 200 @{ success = $true; catalog = @($Db['invoiceCatalog']) }; return
        }
        'invoice_catalog_save' {
            if (-not $me -or -not (Has-Perm $me 'manage_customers')) { Send-Json $Context 403 @{ success = $false }; return }
            $Db['invoiceCatalog'] = if ($body['catalog']) { @($body['catalog']) } else { @() }; Save-Db $Db
            Send-Json $Context 200 @{ success = $true; catalog = @($Db['invoiceCatalog']) }; return
        }

        'customers_list' {
            if (-not $me -or -not (Has-Perm $me 'manage_customers')) { Send-Json $Context 403 @{ success = $false; message = 'Bạn chưa được cấp quyền quản lý khách hàng.' }; return }
            $items = if ($me.role -eq 'admin') { @($Db['customers']) } else { @($Db['customers'] | Where-Object { [int]$_['user_id'] -eq $uid }) }
            Send-Json $Context 200 @{ success = $true; customers = $items }; return
        }
        'customers_save' {
            if (-not $me -or -not (Has-Perm $me 'manage_customers')) { Send-Json $Context 403 @{ success = $false; message = 'Bạn chưa được cấp quyền quản lý khách hàng.' }; return }
            $c = $body['customer']; $cid = [int]$c['id']
            $existing = if ($cid -gt 0) { $Db['customers'] | Where-Object { [int]$_['id'] -eq $cid -and ($me.role -eq 'admin' -or [int]$_['user_id'] -eq $uid) } | Select-Object -First 1 } else { $null }
            if ($existing) {
                foreach ($k in @('name','phone','email','social','packageName','shootDate','budget','status','notes')) { if ($c.ContainsKey($k)) { $existing[$k] = $c[$k] } }
                Write-AuditLog $Db $me 'customer_save' 'customer' ([string]$cid) "Cập nhật khách hàng $($c['name'])" $clientIp
                Save-Db $Db; Send-Json $Context 200 @{ success = $true; customer = $existing }; return
            }
            $nc = @{ id = (Get-NextId $Db); user_id = $uid; name = $c['name']; phone = $c['phone']; email = $c['email']; social = $c['social']; packageName = $c['packageName']; shootDate = $c['shootDate']; budget = [double]$c['budget']; status = if ($c['status']) { $c['status'] } else { 'lead' }; notes = $c['notes']; created_at = (Get-NowIso) }
            $Db['customers'] = @($nc) + @($Db['customers'])
            Write-AuditLog $Db $me 'customer_save' 'customer' ([string]$nc.id) "Thêm khách hàng $($c['name'])" $clientIp
            Save-Db $Db; Send-Json $Context 200 @{ success = $true; customer = $nc }; return
        }
        'customers_delete' {
            if (-not $me -or -not (Has-Perm $me 'manage_customers')) { Send-Json $Context 403 @{ success = $false }; return }
            $cid = [int]$body['id']
            $Db['customers'] = @($Db['customers'] | Where-Object { -not ([int]$_['id'] -eq $cid -and ($me.role -eq 'admin' -or [int]$_['user_id'] -eq $uid)) })
            Write-AuditLog $Db $me 'customer_delete' 'customer' ([string]$cid) 'Xóa hồ sơ khách hàng' $clientIp
            Save-Db $Db; Send-Json $Context 200 @{ success = $true }; return
        }

        'reports_summary' {
            if (-not $me) { Send-Json $Context 401 @{ success = $false }; return }
            $userAlbums = @($Db['albums'] | Where-Object { -not $_['deleted_at'] -and (Get-AlbumAccessForUser $Db $_ $me).view })
            Send-Json $Context 200 @{
                success = $true
                report = @{
                    totalAlbums = $userAlbums.Count
                    allowedAlbums = @($userAlbums | Where-Object { [int]$_['allow_save'] -eq 1 }).Count
                    totalSelectedPhotos = @($Db['photo_selections']).Count
                    totalComments = @($Db['comments']).Count
                    totalPhotographers = @($Db['photographers'] | Where-Object { [int]$_['user_id'] -eq $uid }).Count
                    activePhotographers = @($Db['photographers'] | Where-Object { [int]$_['user_id'] -eq $uid -and $_['status'] -eq 'active' }).Count
                    totalCustomers = @($Db['customers'] | Where-Object { [int]$_['user_id'] -eq $uid }).Count
                    totalContracts = @($Db['contracts'] | Where-Object { [int]$_['user_id'] -eq $uid }).Count
                    totalContractValue = 0; totalContractDeposit = 0; recentContracts = @()
                }
            }
            return
        }

        default {
            Send-Json $Context 400 @{ success = $false; message = "Action không hợp lệ: $action" }
            return
        }
    }
}

$MimeTypes = @{ '.html'='text/html; charset=utf-8'; '.css'='text/css; charset=utf-8'; '.js'='application/javascript; charset=utf-8'; '.json'='application/json; charset=utf-8'; '.png'='image/png'; '.jpg'='image/jpeg'; '.jpeg'='image/jpeg'; '.webp'='image/webp'; '.gif'='image/gif'; '.svg'='image/svg+xml'; '.ico'='image/x-icon' }

[void](Read-Db)
$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add("http://127.0.0.1:$Port/")
$listener.Prefixes.Add("http://localhost:$Port/")
$listener.Start()
Write-Host "TEEMEDIA Full-Stack Server running at http://127.0.0.1:$Port/ (DB: $DbPath)"

try {
    while ($listener.IsListening) {
        $context = $listener.GetContext()
        try {
            $db = Read-Db
            $sessCtx = Get-SessionContext $context $db
            $req = $context.Request
            $path = $req.Url.AbsolutePath
            $query = Parse-QueryString $req.Url.Query

            # Chặn tuyệt đối truy cập trực tiếp vào data/ hoặc backend/ qua HTTP
            if ($path -match '^/(data|backend|scripts|\.git)(/|$)' -or $path -match '\.(sqlite|db|ps1|bat|sql)$') {
                Send-Text $context 403 '403 Forbidden'
                continue
            }

            if ($path -eq '/photowedding/app.php' -or $path -eq '/admin/photowedding/app.php') {
                Handle-ApiRequest $context $db $sessCtx
                continue
            }

            if (($path -eq '/app' -or $path -eq '/') -and $query['logout'] -eq '1') {
                if ($sessCtx.user) { Write-AuditLog $db $sessCtx.user 'logout' 'user' ([string]$sessCtx.user.id) 'Đăng xuất' }
                Clear-RememberCookie $context $db
                $sessCtx.session['userId'] = 0
                $sessCtx.session['csrfToken'] = New-RandomHex 24
                Save-Db $db
                Send-Redirect $context '/login'
                continue
            }

            if ($path -match '^/a/([^/]+)/?$') { Send-Redirect $context "/?a=$([Uri]::EscapeDataString($Matches[1]))"; continue }
            if ($path -match '^/portfolio/([^/]+)/?$') { Send-Redirect $context "/portfolio?album=$([Uri]::EscapeDataString($Matches[1]))"; continue }

            $cleanPath = $path.TrimEnd('/').ToLowerInvariant()
            # Kiểm tra xác thực & phân quyền phía Server cho các route bảo vệ
            if ($cleanPath -match '^/admin($|/users$|/permissions$|/albums$)') {
                if (-not $sessCtx.user) { Send-Redirect $context "/login?to=$([Uri]::EscapeDataString($cleanPath))"; continue }
                if ($sessCtx.user.role -ne 'admin') { Send-Redirect $context '/dashboard'; continue }
            }
            if ($cleanPath -in @('/dashboard', '/my-albums', '/profile')) {
                if (-not $sessCtx.user) { Send-Redirect $context "/login?to=$([Uri]::EscapeDataString($cleanPath))"; continue }
            }

            if ($path -eq '/' -or $path -eq '/index.html' -or $path -eq '/app') {
                $shareToken = if ($query['a']) { [string]$query['a'] } elseif ($query['s']) { [string]$query['s'] } else { [string]$query['share'] }
                $resolvedShare = Resolve-ShareRecord $db $shareToken
                if ($req.HttpMethod -eq 'POST' -and $resolvedShare) {
                    $parsedForm = Read-ParsedRequest $req
                    $form = $parsedForm.fields
                    $share = $resolvedShare.share
                    if (Test-PasswordRecord ([string]$form['access_code']) $share['access_code_salt'] $share['access_code_hash']) {
                        $sessCtx.session['unlockedShares'] = @($sessCtx.session['unlockedShares']) + @($resolvedShare.key)
                        Save-Db $db
                        $destQuery = if ($share['slug']) { "/?a=$([Uri]::EscapeDataString([string]$share['slug']))" } else { "/?share=$([Uri]::EscapeDataString($shareToken))" }
                        Send-Redirect $context $destQuery
                        continue
                    }
                    $html = (Render-HomeHtml $db $sessCtx $shareToken) -replace '<div class="err" id="err"></div>', '<div class="err" id="err">Mã bảo mật không chính xác.</div>'
                    Send-Html $context 403 $html
                    continue
                }
                Send-Html $context 200 (Render-HomeHtml $db $sessCtx $shareToken)
                continue
            }

            $assetPath = $path -replace '^/admin/(css|js|photowedding)/', '/$1/'
            $mappedRel = switch ($assetPath.TrimEnd('/').ToLowerInvariant()) {
                '/login'                { 'login.html' }
                '/admin'                { 'admin.html' }
                '/admin/users'          { 'admin-users.html' }
                '/admin/permissions'    { 'admin-permissions.html' }
                '/admin/albums'         { 'admin-albums.html' }
                '/dashboard'            { 'dashboard.html' }
                '/my-albums'            { 'my-albums.html' }
                '/profile'              { 'profile.html' }
                '/albums'               { 'albums.html' }
                '/portfolio'            { 'portfolio.html' }
                '/studio-contracts'     { 'studio-contracts.html' }
                '/contracts'            { 'studio-contracts.html' }
                '/hop-dong'             { 'studio-contracts.html' }
                '/studio-invoices'      { 'studio-invoices.html' }
                '/invoices'             { 'studio-invoices.html' }
                '/hoa-don'              { 'studio-invoices.html' }
                '/bao-gia'              { 'studio-invoices.html' }
                '/studio-photographers' { 'studio-photographers.html' }
                '/team'                 { 'studio-photographers.html' }
                '/photographers'        { 'studio-photographers.html' }
                '/tho'                  { 'studio-photographers.html' }
                '/studio-customers'     { 'studio-customers.html' }
                '/customers'            { 'studio-customers.html' }
                '/khach-hang'           { 'studio-customers.html' }
                '/studio-reports'       { 'studio-reports.html' }
                '/reports'              { 'studio-reports.html' }
                '/bao-cao'              { 'studio-reports.html' }
                default { $assetPath.TrimStart('/') }
            }
            $safeRel = $mappedRel -replace '/', '\'
            $fullPath = [System.IO.Path]::GetFullPath((Join-Path $Root $safeRel))
            $rootFull = [System.IO.Path]::GetFullPath($Root)
            if (-not $fullPath.StartsWith($rootFull, [System.StringComparison]::OrdinalIgnoreCase) -or -not (Test-Path $fullPath -PathType Leaf)) {
                Send-Text $context 404 "404 Not Found: $path"
                continue
            }
            $ext = [System.IO.Path]::GetExtension($fullPath).ToLowerInvariant()
            $ct = if ($MimeTypes.ContainsKey($ext)) { $MimeTypes[$ext] } else { 'application/octet-stream' }
            Send-Response $context 200 $ct ([System.IO.File]::ReadAllBytes($fullPath))
        } catch {
            Write-Host "Request error: $($_.Exception.Message)"
            try { Send-Json $context 500 @{ success = $false; message = $_.Exception.Message } } catch {}
        }
    }
} finally {
    $listener.Stop()
}
