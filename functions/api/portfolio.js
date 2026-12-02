import { jsonResponse } from './_security.js';

export async function onRequestGet({request,env}) {
    const slug = new URL(request.url).searchParams.get('studio') || 'admin';
    const admin = slug === 'admin';
    const studio = admin
        ? await env.DB.prepare('SELECT id,name,phone,logo_url FROM admin_users ORDER BY id LIMIT 1').first()
        : await env.DB.prepare("SELECT id,name,phone,logo_url FROM studios WHERE slug=? AND status='active'").bind(slug).first();
    if (!studio) return jsonResponse({success:false,message:'Không tìm thấy Portfolio.'},404);
    const owner = (admin?'admin:':'studio:')+studio.id;
    const row = await env.DB.prepare("SELECT body FROM workspace_settings WHERE owner_key=? AND kind='portfolio_setup'").bind(owner).first();
    const config = JSON.parse(row?.body || '{}');
    const albums = (config.albums || []).filter(a=>a.visible!==false).map(a=>({
        id:a.id,album_name:a.album_name,category:a.category,description:a.description,order:a.order,
        featured:a.featured,cover_photo_id:a.cover_photo_id,created_at:a.created_at,
        photos:(a.photos || []).map(p=>({id:p.id,folder_id:p.folder_id,thumbnailLink:p.thumbnailLink,thumbnailUrl:p.thumbnailUrl,fullUrl:p.fullUrl,mimeType:p.mimeType}))
    }));
    return jsonResponse({success:true,studio:{name:studio.name,phone:studio.phone,logo:studio.logo_url,slug},
        portfolio:{headline:config.headline,subtitle:config.subtitle,updated_at:config.updated_at,albums}});
}
