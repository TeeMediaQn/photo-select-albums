export async function resolveOwner(db, auth, studioSlug) {
    if (auth.staffId) return auth.ownerKey;
    if (auth.role === 'studio' && Number(auth.studioId) > 0) return `studio:${auth.studioId}`;
    if (auth.role !== 'superadmin' || !(Number(auth.userId) > 0)) return null;
    if (!studioSlug || studioSlug === 'admin') return `admin:${auth.userId}`;

    const studio = await db.prepare('SELECT id FROM studios WHERE slug = ?').bind(studioSlug).first();
    return studio ? `studio:${studio.id}` : null;
}
