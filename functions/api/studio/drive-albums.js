import { jsonResponse } from '../_security.js';

const columns = 'id, folder_id, album_name, allow_save, created_at, deleted_at';
const folderPattern = /^[A-Za-z0-9_-]{10,200}$/;

async function resolveOwner(db, auth, studioSlug) {
    if (auth.role === 'studio' && Number(auth.studioId) > 0) return `studio:${auth.studioId}`;
    if (auth.role !== 'superadmin' || !(Number(auth.userId) > 0)) return null;
    if (!studioSlug || studioSlug === 'admin') return `admin:${auth.userId}`;

    const studio = await db.prepare('SELECT id FROM studios WHERE slug = ?').bind(studioSlug).first();
    return studio ? `studio:${studio.id}` : null;
}

function readAlbum(payload) {
    const folderId = String(payload?.folder_id || '').trim();
    const albumName = String(payload?.album_name || '').trim();
    if (!folderPattern.test(folderId) || !albumName || albumName.length > 500) return null;
    return [folderId, albumName, Number(payload.allow_save) === 1 ? 1 : 0];
}

function readOriginalDate(value) {
    const text = typeof value === 'string' ? value.trim() : '';
    if (!/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z?$/.test(text)) return null;
    const iso = text.replace(' ', 'T').replace(/Z?$/, 'Z');
    const time = Date.parse(iso);
    return Number.isFinite(time) ? new Date(time).toISOString().slice(0, 19).replace('T', ' ') : null;
}

export async function onRequestPost({ request, env, data }) {
    if (!data?.auth) return jsonResponse({ success: false, message: 'Vui lòng đăng nhập lại.' }, 401);
    if (!env.DB) return jsonResponse({ success: false, message: 'Máy chủ chưa kết nối cơ sở dữ liệu album.' }, 503);
    const origin = request.headers.get('Origin');
    if (origin && origin !== new URL(request.url).origin) {
        return jsonResponse({ success: false, message: 'Yêu cầu phải gửi từ cùng trang web.' }, 403);
    }
    const payload = await request.json().catch(() => null);
    if (!payload || typeof payload.action !== 'string') {
        return jsonResponse({ success: false, message: 'Yêu cầu album không hợp lệ.' }, 400);
    }

    const db = env.DB;
    try {
        const owner = await resolveOwner(db, data.auth, payload.studio_slug);
        if (!owner) return jsonResponse({ success: false, message: 'Không tìm thấy Studio.' }, 404);

        switch (payload.action) {
            case 'load_albums':
            case 'load_deleted_albums': {
                const deleted = payload.action === 'load_deleted_albums';
                const { results } = await db.prepare(`SELECT ${columns} FROM drive_albums
                    WHERE owner_key = ? AND deleted_at IS ${deleted ? 'NOT ' : ''}NULL
                    ORDER BY created_at DESC, id DESC`).bind(owner).all();
                return jsonResponse({ success: true, data: results });
            }
            case 'save_album': {
                const album = readAlbum(payload);
                if (!album) return jsonResponse({ success: false, message: 'Tên album hoặc ID thư mục Google Drive không hợp lệ.' }, 400);
                const saved = await db.prepare(`INSERT INTO drive_albums (owner_key, folder_id, album_name, allow_save)
                    VALUES (?, ?, ?, ?) ON CONFLICT (owner_key, folder_id) DO UPDATE SET
                    album_name = excluded.album_name, allow_save = excluded.allow_save,
                    created_at = CURRENT_TIMESTAMP, deleted_at = NULL WHERE drive_albums.deleted_at IS NOT NULL
                    RETURNING ${columns}`).bind(owner, ...album).first();
                if (!saved) return jsonResponse({ success: false, message: 'Album này đã có trong danh sách.' }, 409);
                return jsonResponse({ success: true, data: saved }, 201);
            }
            case 'import_drive_albums': {
                const albums = Array.isArray(payload.albums) && payload.albums.length <= 50
                    ? payload.albums.map(readAlbum) : null;
                if (!albums?.length || albums.some(album => !album)) {
                    return jsonResponse({ success: false, message: 'Danh sách album cần nhập không hợp lệ.' }, 400);
                }
                const insert = db.prepare(`INSERT INTO drive_albums (owner_key, folder_id, album_name, allow_save, created_at)
                    VALUES (?, ?, ?, ?, COALESCE(?, CURRENT_TIMESTAMP)) ON CONFLICT (owner_key, folder_id) DO NOTHING`);
                const results = await db.batch(albums.map((album, index) =>
                    insert.bind(owner, ...album, readOriginalDate(payload.albums[index].created_at))));
                const imported = results.reduce((sum, result) => sum + Number(result.meta.changes), 0);
                return jsonResponse({ success: true, imported });
            }
            case 'create_share_link': {
                const album = await db.prepare(`SELECT ${columns}, share_key FROM drive_albums
                    WHERE owner_key = ? AND folder_id = ? AND deleted_at IS NULL`).bind(owner, payload.folder_id || '').first();
                if (!album) return jsonResponse({ success: false, message: 'Không tìm thấy album.' }, 404);
                return jsonResponse({ success: true, data: album });
            }
            case 'update_album_permission':
            case 'delete_album':
            case 'restore_album': {
                const action = payload.action;
                const id = Number(payload.album_id);
                if (!Number.isSafeInteger(id) || id <= 0) {
                    return jsonResponse({ success: false, message: 'ID album không hợp lệ.' }, 400);
                }
                const allowSave = Number(payload.allow_save) === 1 ? 1 : 0;
                const update = action === 'update_album_permission' ? 'allow_save = ?'
                    : action === 'delete_album' ? 'deleted_at = CURRENT_TIMESTAMP' : 'deleted_at = NULL';
                const params = action === 'update_album_permission' ? [allowSave, owner, id] : [owner, id];
                const result = await db.prepare(`UPDATE drive_albums SET ${update}
                    WHERE owner_key = ? AND id = ? AND deleted_at IS ${action === 'restore_album' ? 'NOT ' : ''}NULL`)
                    .bind(...params).run();
                if (!result.meta.changes) return jsonResponse({ success: false, message: 'Không tìm thấy album.' }, 404);
                return jsonResponse({ success: true, allow_save: allowSave });
            }
            default:
                return jsonResponse({ success: false, message: 'Thao tác album không hợp lệ.' }, 400);
        }
    } catch (error) {
        console.error('Drive album operation failed', payload.action, error);
        return jsonResponse({ success: false, message: 'Máy chủ không thể đọc hoặc lưu album. Vui lòng thử lại.' }, 503);
    }
}
