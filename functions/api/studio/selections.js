// Cloudflare Pages Function: /api/studio/selections
export async function onRequest(context) {
    const { request, env } = context;
    const url = new URL(request.url);
    const albumId = url.searchParams.get('album_id');

    const json = (data, status = 200) => new Response(JSON.stringify(data), {
        status,
        headers: { 'Content-Type': 'application/json' }
    });

    if (!env.DB) {
        return json({ mock: true });
    }

    try {
        if (!albumId) return json({ success: false, error: 'Thiếu album_id' }, 400);

        const selections = await env.DB.prepare(`
            SELECT s.*, p.filename, p.file_url, p.category, p.file_size_bytes
            FROM selections s
            JOIN photos p ON s.photo_id = p.id
            WHERE s.album_id = ? AND s.is_favorite = 1
            ORDER BY s.created_at ASC
        `).bind(albumId).all();

        const filenames = selections.results.map(s => s.filename);
        const lightroomText = filenames.join('\n');
        const lightroomComma = filenames.join(', ');

        return json({
            success: true,
            total_selected: selections.results.length,
            selections: selections.results,
            export: {
                filenames,
                lightroom_text: lightroomText,
                lightroom_comma: lightroomComma
            }
        });
    } catch (err) {
        return json({ success: false, error: err.message }, 500);
    }
}
