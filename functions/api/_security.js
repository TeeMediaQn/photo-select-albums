// Shared Security Utilities for PicFlow Pro Cloudflare Pages Functions
// Implements PBKDF2-SHA256 password hashing, HS256 JWT signing/verification, and HttpOnly cookie helpers.

export const SESSION_COOKIE_NAME = 'picflow_session';
export const ALBUM_PIN_COOKIE_NAME = 'picflow_album_pin';

function toBase64Url(bytes) {
    let binary = '';
    const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    for (let i = 0; i < arr.length; i++) {
        binary += String.fromCharCode(arr[i]);
    }
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(str) {
    const padded = String(str || '').replace(/-/g, '+').replace(/_/g, '/');
    const padLen = (4 - (padded.length % 4)) % 4;
    const binary = atob(padded + '='.repeat(padLen));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
}

function toHex(bytes) {
    return Array.from(new Uint8Array(bytes)).map(b => b.toString(16).padStart(2, '0')).join('');
}

function fromHex(hex) {
    const clean = String(hex || '').trim();
    const out = new Uint8Array(clean.length / 2);
    for (let i = 0; i < out.length; i++) {
        out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
    }
    return out;
}

function timingSafeEqual(a, b) {
    if (!(a instanceof Uint8Array) || !(b instanceof Uint8Array) || a.length !== b.length) {
        return false;
    }
    let diff = 0;
    for (let i = 0; i < a.length; i++) {
        diff |= a[i] ^ b[i];
    }
    return diff === 0;
}

export function getJwtSecret(env) {
    const secret = env && env.JWT_SECRET ? String(env.JWT_SECRET).trim() : '';
    if (!secret) {
        throw new Error('Server security misconfiguration: JWT_SECRET is not set.');
    }
    return secret;
}

export async function hashPassword(password) {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const keyMaterial = await crypto.subtle.importKey(
        'raw',
        new TextEncoder().encode(String(password || '')),
        { name: 'PBKDF2' },
        false,
        ['deriveBits']
    );
    const derived = await crypto.subtle.deriveBits(
        { name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' },
        keyMaterial,
        256
    );
    return `pbkdf2_sha256$${toHex(salt)}$${toHex(derived)}`;
}

export async function verifyPassword(password, storedHash) {
    const raw = String(storedHash || '');
    const pw = String(password || '');
    if (!raw || !pw) return { valid: false, needsRehash: false };

    if (raw.startsWith('pbkdf2_sha256$')) {
        const parts = raw.split('$');
        if (parts.length !== 3) return { valid: false, needsRehash: false };
        const salt = fromHex(parts[1]);
        const expected = fromHex(parts[2]);
        const keyMaterial = await crypto.subtle.importKey(
            'raw',
            new TextEncoder().encode(pw),
            { name: 'PBKDF2' },
            false,
            ['deriveBits']
        );
        const derived = await crypto.subtle.deriveBits(
            { name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' },
            keyMaterial,
            256
        );
        return { valid: timingSafeEqual(new Uint8Array(derived), expected), needsRehash: false };
    }

    // Legacy plaintext transition support: verify safely and flag for immediate PBKDF2 upgrade
    const a = new TextEncoder().encode(pw);
    const b = new TextEncoder().encode(raw);
    const valid = timingSafeEqual(a, b);
    return { valid, needsRehash: valid };
}

export async function signJwt(payload, secret, ttlSeconds = 60 * 60 * 24 * 7) {
    const header = { alg: 'HS256', typ: 'JWT' };
    const now = Math.floor(Date.now() / 1000);
    const fullPayload = {
        ...payload,
        iat: now,
        exp: now + ttlSeconds
    };
    const enc = new TextEncoder();
    const headerB64 = toBase64Url(enc.encode(JSON.stringify(header)));
    const payloadB64 = toBase64Url(enc.encode(JSON.stringify(fullPayload)));
    const signingInput = `${headerB64}.${payloadB64}`;

    const key = await crypto.subtle.importKey(
        'raw',
        enc.encode(secret),
        { name: 'HMAC', hash: 'SHA-256' },
        false,
        ['sign']
    );
    const sig = await crypto.subtle.sign('HMAC', key, enc.encode(signingInput));
    return `${signingInput}.${toBase64Url(sig)}`;
}

export async function verifyJwt(token, secret) {
    try {
        const parts = String(token || '').split('.');
        if (parts.length !== 3) return null;
        const [headerB64, payloadB64, sigB64] = parts;
        const enc = new TextEncoder();
        const key = await crypto.subtle.importKey(
            'raw',
            enc.encode(secret),
            { name: 'HMAC', hash: 'SHA-256' },
            false,
            ['verify']
        );
        const sigBytes = fromBase64Url(sigB64);
        const ok = await crypto.subtle.verify(
            'HMAC',
            key,
            sigBytes,
            enc.encode(`${headerB64}.${payloadB64}`)
        );
        if (!ok) return null;
        const payloadJson = new TextDecoder().decode(fromBase64Url(payloadB64));
        const payload = JSON.parse(payloadJson);
        if (!payload || (payload.exp && Math.floor(Date.now() / 1000) > Number(payload.exp))) {
            return null;
        }
        return payload;
    } catch {
        return null;
    }
}

export const STUDIO_PLAN_EXPIRED = 'Gói Studio đã hết hạn. Vui lòng liên hệ quản trị viên để gia hạn.';

export async function getStaffSessionUser(env, staff) {
    if (!staff) return null;
    const [kind,id]=staff.owner_key.split(':');
    const owner=await env.DB.prepare(kind==='studio' ? "SELECT slug, plan_id, plan_expires_at FROM studios WHERE id=? AND status='active' AND (plan_expires_at IS NULL OR plan_expires_at > unixepoch('now'))" : "SELECT 'albums' AS slug FROM admin_users WHERE id=?").bind(id).first();
    if (!owner) return null;
    return {id:staff.id,slug:owner.slug,role:'studio',staff:true,name:staff.name,email:staff.email,phone:staff.phone,logo_url:staff.logo_url,plan_id:owner.plan_id,plan_expires_at:owner.plan_expires_at};
}

export async function verifyAccountSession(token, env) {
    const claims = await verifyJwt(token, getJwtSecret(env));
    if (!claims || !['superadmin', 'studio'].includes(claims.role)) return null;
    if (claims.staffId) {
        const staff=await env.DB.prepare("SELECT id,name,email,phone,owner_key,session_version FROM staff_accounts WHERE id=? AND status='active'").bind(claims.staffId).first();
        if (!staff || claims.version!==staff.session_version || !await getStaffSessionUser(env,staff)) return null;
        return {...claims,ownerKey:staff.owner_key};
    }
    const admin = claims.role === 'superadmin';
    const row = await env.DB.prepare(admin
        ? 'SELECT session_version FROM admin_users WHERE id = ?'
        : "SELECT session_version FROM studios WHERE id = ? AND status <> 'suspended' AND (plan_expires_at IS NULL OR plan_expires_at > unixepoch('now'))")
        .bind(admin ? claims.userId : claims.studioId).first();
    return row && Number(claims.version ?? 0) === row.session_version ? claims : null;
}

export function parseCookies(request) {
    const header = request.headers.get('Cookie') || '';
    const map = {};
    header.split(';').forEach(part => {
        const idx = part.indexOf('=');
        if (idx <= 0) return;
        const k = part.slice(0, idx).trim();
        const v = part.slice(idx + 1).trim();
        try {
            map[k] = decodeURIComponent(v);
        } catch {
            map[k] = v;
        }
    });
    return map;
}

export function extractSessionToken(request) {
    const authHeader = request.headers.get('Authorization') || '';
    if (authHeader.toLowerCase().startsWith('bearer ')) {
        return authHeader.slice(7).trim();
    }
    const cookies = parseCookies(request);
    return cookies[SESSION_COOKIE_NAME] || '';
}

export function buildSessionCookie(token, maxAgeSeconds = 60 * 60 * 24 * 7) {
    return `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAgeSeconds}`;
}

export function buildClearSessionCookie() {
    return `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
}

export function jsonResponse(data, status = 200, extraHeaders = {}) {
    return new Response(JSON.stringify(data), {
        status,
        headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store',
            ...extraHeaders
        }
    });
}
