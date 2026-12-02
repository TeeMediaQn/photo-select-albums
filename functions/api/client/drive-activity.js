import { extractSessionToken, verifyAccountSession, jsonResponse } from '../_security.js';
import { resolveOwner } from '../_workspace-owner.js';

const failure = (message, status) => jsonResponse({ success: false, message }, status);

export async function onRequestPost({ request, env }) {
    const origin = request.headers.get('Origin');
    if (origin && origin !== new URL(request.url).origin) return failure('Nguồn yêu cầu không hợp lệ.', 403);
    const p = await request.json().catch(() => null);
    if (!p || typeof p.action !== 'string') return failure('Dữ liệu không hợp lệ.', 400);

    const db = env.DB;
    const token = extractSessionToken(request);
    const auth = token ? await verifyAccountSession(token, env) : null;
    const owner = auth ? await resolveOwner(db, auth, p.studio_slug) : null;
    const action = p.action;
    const share = String(p.share_key || '');
    const comments = 'SELECT c.id,c.photo_id,c.author,c.comment_text,c.created_at FROM drive_album_comments c JOIN drive_albums a ON a.id=c.album_id';

    if (action === 'get_notifications' || action === 'mark_notification_read') {
        if (!owner) return failure('Vui lòng đăng nhập.', 401);
        if (action === 'mark_notification_read') {
            await db.prepare('UPDATE workspace_notifications SET is_read=1 WHERE owner_key=? AND id=?')
                .bind(owner, p.notification_id).run();
            return jsonResponse({ success: true });
        }
        const { results } = await db.prepare('SELECT * FROM workspace_notifications WHERE owner_key=? ORDER BY id DESC LIMIT 100').bind(owner).all();
        return jsonResponse({ success: true, notifications: results });
    }

    if (action === 'load_all_comments' && owner && !share && !p.folder_id) {
        const { results } = await db.prepare(comments + ' WHERE a.owner_key=? AND a.deleted_at IS NULL ORDER BY c.id DESC LIMIT 2000').bind(owner).all();
        return jsonResponse({ success: true, data: results });
    }

    const folder = String(p.folder_id || '');
    const album = share
        ? await db.prepare('SELECT id,owner_key FROM drive_albums WHERE share_key=? AND folder_id=? AND deleted_at IS NULL').bind(share, folder).first()
        : owner && await db.prepare('SELECT id,owner_key FROM drive_albums WHERE owner_key=? AND folder_id=? AND deleted_at IS NULL').bind(owner, folder).first();
    if (!album) return failure('Không tìm thấy album hoặc bạn không có quyền truy cập.', 404);

    if (action === 'load_album_selections' && owner !== album.owner_key) return failure('Yêu cầu quyền của studio.', 403);
    if (action === 'load_album_selections' || action === 'load_state') {
        const row = await db.prepare('SELECT records,updated_at FROM drive_album_selections WHERE album_id=?').bind(album.id).first();
        const records = JSON.parse(row?.records || '[]');
        const selectedIds = records.map(r => r.photo_id);
        if (action === 'load_state') return jsonResponse({ success: true, data: { ['photoSelectionsByAlbum:' + folder]: selectedIds } });
        return jsonResponse({ success: true, folder_id: folder, selected_ids: selectedIds, records, summary: {
            total_selected: selectedIds.length,
            last_selected_at: row?.updated_at || null,
            guests: [...new Set(records.map(r => r.guest_name))]
        } });
    }

    if (action === 'save_photo_selection' || action === 'confirm_guest_selection') {
        if (!Array.isArray(p.selected_photos) || p.selected_photos.length > 2500) return failure('Danh sách ảnh không hợp lệ.', 400);
        const ids = [...new Set(p.selected_photos.map(String).filter(id => /^[a-zA-Z0-9_-]{1,200}$/.test(id)))];
        const meta = new Map((Array.isArray(p.photo_meta) ? p.photo_meta.slice(0, 2500) : []).map(item => [String(item?.id), item]));
        const name = String(p.guest_name || auth?.name || 'Khách xem album').trim().slice(0, 100);
        const stamp = new Date().toISOString();
        const records = ids.map(id => ({
            photo_id: id, photo_name: String(meta.get(id)?.name || id).slice(0, 240),
            category: String(meta.get(id)?.category || 'Album').slice(0, 100),
            folder_id: folder, guest_name: name, selected_at: stamp
        }));
        const serialized = JSON.stringify(records);
        if (new TextEncoder().encode(serialized).byteLength > 1000000) return failure('Danh sách ảnh vượt giới hạn lưu trữ.', 413);
        const save = db.prepare('INSERT INTO drive_album_selections(album_id,records,updated_at) VALUES(?,?,?) ON CONFLICT(album_id) DO UPDATE SET records=excluded.records,updated_at=excluded.updated_at')
            .bind(album.id, serialized, stamp);
        if (action === 'confirm_guest_selection') {
            await db.batch([save, db.prepare('INSERT INTO workspace_notifications(owner_key,title,message) VALUES(?,?,?)')
                .bind(album.owner_key, 'Khách đã chốt chọn ảnh', name + ' vừa gửi danh sách ' + ids.length + ' ảnh đã chọn.')]);
        } else await save.run();
        return jsonResponse({ success: true, total_selected: ids.length, message: 'Đã lưu danh sách ' + ids.length + ' ảnh đã chọn.' });
    }

    if (action === 'load_comments' || action === 'load_all_comments') {
        const photo = action === 'load_comments';
        const params = photo ? [album.id, String(p.photo_id || '')] : [album.id];
        const { results } = await db.prepare(comments + ' WHERE a.id=?' + (photo ? ' AND c.photo_id=?' : '') + ' ORDER BY c.id LIMIT 2000').bind(...params).all();
        return jsonResponse({ success: true, data: results });
    }

    if (action === 'save_comment') {
        const text = String(p.comment_text || '').trim();
        const photo = String(p.photo_id || '');
        if (!text || text.length > 3000 || !/^[a-zA-Z0-9_-]{1,200}$/.test(photo)) return failure('Bình luận không hợp lệ.', 400);
        const row = await db.prepare('INSERT INTO drive_album_comments(album_id,photo_id,author,comment_text) VALUES(?,?,?,?) RETURNING id,photo_id,author,comment_text,created_at')
            .bind(album.id, photo, auth?.name || 'Khách xem album', text).first();
        return jsonResponse({ success: true, data: row });
    }

    return failure('Thao tác không được hỗ trợ.', 400);
}
