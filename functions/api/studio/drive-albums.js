import { jsonResponse } from '../_security.js';

import { resolveOwner } from '../_workspace-owner.js';

const columns = 'id, folder_id, album_name, allow_save, created_at, deleted_at';
const folderPattern = /^[A-Za-z0-9_-]{10,200}$/;



function readAlbum(payload) {
    const folderId = String(payload?.folder_id || '').trim();
    const albumName = String(payload?.album_name || '').trim();
    if (!folderPattern.test(folderId) || !albumName || albumName.length > 500) return null;
    return [folderId, albumName, Number(payload.allow_save) === 1 ? 1 : 0];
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
                if (deleted) return jsonResponse({ success: true, data: results });
                const stats = await db.prepare('SELECT d.album_id,d.updated_at,d.records FROM drive_album_selections d JOIN drive_albums a ON a.id=d.album_id WHERE a.owner_key=? AND a.deleted_at IS NULL').bind(owner).all();
                const byAlbum = new Map(stats.results.map(row => [row.album_id, row]));
                return jsonResponse({ success: true, data: results.map(album => {
                    const row = byAlbum.get(album.id);
                    const records = JSON.parse(row?.records || '[]');
                    return { ...album, selected_count: records.length, last_selected_at: row?.updated_at || null,
                        selected_guests: [...new Set(records.map(record => record.guest_name).filter(Boolean))] };
                }) });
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
            case 'create_share_link': {
                const album = await db.prepare(`SELECT ${columns}, share_key FROM drive_albums
                    WHERE owner_key = ? AND folder_id = ? AND deleted_at IS NULL`).bind(owner, payload.folder_id || '').first();
                if (!album) return jsonResponse({ success: false, message: 'Không tìm thấy album.' }, 404);
                let studio = null;
                const [kind, rawOwnerId] = String(owner || '').split(':');
                const ownerId = Number(rawOwnerId || 0);
                if (kind === 'studio' && ownerId > 0) {
                    const sRow = await db.prepare('SELECT name, slug, phone, logo_url FROM studios WHERE id = ?').bind(ownerId).first();
                    if (sRow) {
                        studio = {
                            name: String(sRow.name || '').trim(),
                            slug: String(sRow.slug || '').trim(),
                            phone: String(sRow.phone || '').trim(),
                            logo: String(sRow.logo_url || '').trim()
                        };
                    }
                } else if (kind === 'admin' && ownerId > 0) {
                    const aRow = await db.prepare('SELECT name, phone, logo_url FROM admin_users WHERE id = ?').bind(ownerId).first();
                    if (aRow) {
                        studio = {
                            name: String(aRow.name || '').trim(),
                            slug: 'admin',
                            phone: String(aRow.phone || '').trim(),
                            logo: String(aRow.logo_url || '').trim()
                        };
                    }
                }
                return jsonResponse({ success: true, data: album, studio });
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
