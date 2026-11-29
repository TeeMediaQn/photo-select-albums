param(
    [Parameter(Mandatory = $true)][string]$Name,
    [Parameter(Mandatory = $true)][string]$Username,
    [Parameter(Mandatory = $true)][string]$Email,
    [Parameter(Mandatory = $true)][string]$Password,
    [string]$Phone = ''
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Web.Extensions
$Utf8 = New-Object System.Text.UTF8Encoding($false)
$Json = New-Object System.Web.Script.Serialization.JavaScriptSerializer
$Json.MaxJsonLength = 67108864

$Root = Split-Path -Parent $PSScriptRoot
$DbPath = Join-Path (Join-Path $Root 'data') 'db.json'
if (-not (Test-Path $DbPath)) {
    throw "Chưa tìm thấy $DbPath. Hãy chạy backend\server.ps1 một lần hoặc kiểm tra thư mục data."
}

$db = $Json.DeserializeObject([System.IO.File]::ReadAllText($DbPath, $Utf8))
$adminCount = @($db['users'] | Where-Object { $_['role'] -eq 'admin' }).Count
if ($adminCount -gt 0) {
    throw "Đã tồn tại tài khoản ADMIN chính trong $DbPath."
}

$cleanUser = ([string]$Username).Trim().ToLowerInvariant() -replace '[^a-z0-9._-]+', ''
$cleanEmail = ([string]$Email).Trim().ToLowerInvariant()
if ($Name.Trim().Length -lt 2) { throw 'Tên Studio/Admin tối thiểu 2 ký tự.' }
if ($cleanUser.Length -lt 3) { throw 'Username tối thiểu 3 ký tự.' }
if ($cleanEmail -notmatch '^[^\s@]+@[^\s@]+\.[^\s@]+$') { throw 'Email không hợp lệ.' }
if ($Password.Length -lt 8) { throw 'Mật khẩu ADMIN phải từ 8 ký tự trở lên.' }

$buf = New-Object byte[] 12
[System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($buf)
$salt = ($buf | ForEach-Object { $_.ToString('x2') }) -join ''

$pwBytes = $Utf8.GetBytes($Password)
$saltBytes = $Utf8.GetBytes($salt)
$hmac = [System.Security.Cryptography.HMACSHA256]::new($pwBytes)
$block = New-Object byte[] ($saltBytes.Length + 4)
[Array]::Copy($saltBytes, 0, $block, 0, $saltBytes.Length)
$block[$saltBytes.Length + 3] = 1
$u = $hmac.ComputeHash($block)
$t = [byte[]]$u.Clone()
for ($i = 2; $i -le 30000; $i++) {
    $u = $hmac.ComputeHash($u)
    for ($j = 0; $j -lt $t.Length; $j++) { $t[$j] = $t[$j] -bxor $u[$j] }
}
$hmac.Dispose()
$hashHex = ($t | ForEach-Object { $_.ToString('x2') }) -join ''

$db['nextId'] = [int]$db['nextId'] + 1
$newId = [int]$db['nextId']
$now = (Get-Date).ToUniversalTime().ToString('yyyy-MM-dd HH:mm:ss')
$adminUser = @{
    id = $newId
    username = $cleanUser
    name = $Name.Trim()
    email = $cleanEmail
    phone = $Phone.Trim()
    role = 'admin'
    permissions = @{
        view_album = $true; create_album = $true; edit_album = $true; delete_album = $true
        upload_photo = $true; download_photo = $true; manage_customers = $true
    }
    passwordSalt = $salt
    passwordHash = "pbkdf2_sha256`$30000`$$hashHex"
    status = 'active'
    avatar = ''
    must_change_password = $false
    created_by = 0
    created_at = $now
    updated_at = $now
    last_login_at = $null
}
$db['users'] = @($adminUser) + @($db['users'])
[System.IO.File]::WriteAllText($DbPath, (ConvertTo-Json -InputObject $db -Depth 20 -Compress), $Utf8)
Write-Host "Đã khởi tạo ADMIN đầu tiên thành công: $cleanUser ($cleanEmail) [ID=$newId]"
