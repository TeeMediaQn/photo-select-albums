import { serveOgImageByKey } from '../api/og-image.js';

async function handleOgFile(context) {
    const rawFile = String(context.params?.file || '').trim().toLowerCase();
    // Matches /og/<32-hex>.jpg or /og/<32-hex>-p.jpg (protected album)
    const match = rawFile.match(/^([a-f0-9]{32})(-p)?\.(?:jpg|jpeg|png)$/i);
    const shareKey = match ? match[1] : '';
    const isProtected = Boolean(match && match[2]);
    return serveOgImageByKey({
        request: context.request,
        env: context.env,
        waitUntil: context.waitUntil,
        shareKey,
        isProtected,
        cacheUrl: context.request.url
    });
}

export async function onRequestGet(context) {
    return handleOgFile(context);
}

export async function onRequestHead(context) {
    return handleOgFile(context);
}
