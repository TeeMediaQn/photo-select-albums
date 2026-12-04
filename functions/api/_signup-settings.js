// Shared public trial signup toggle stored in D1 workspace_settings (no migration required)

const OWNER_KEY = 'system';
const SETTING_KIND = 'public_signup';

export async function getPublicSignupStatus(env) {
    const lockedByEnv = String(env?.DISABLE_PUBLIC_SIGNUP || '').trim().toLowerCase() === 'true';
    if (lockedByEnv) {
        return { enabled: false, lockedByEnv: true };
    }
    if (!env?.DB) {
        return { enabled: true, lockedByEnv: false };
    }
    try {
        const row = await env.DB.prepare(
            'SELECT body FROM workspace_settings WHERE owner_key = ? AND kind = ?'
        ).bind(OWNER_KEY, SETTING_KIND).first();
        if (row?.body) {
            const parsed = JSON.parse(row.body);
            if (typeof parsed?.enabled === 'boolean') {
                return { enabled: parsed.enabled, lockedByEnv: false };
            }
        }
    } catch {}
    return { enabled: true, lockedByEnv: false };
}

export async function setPublicSignupEnabled(env, enabled) {
    const cleanEnabled = Boolean(enabled);
    const body = JSON.stringify({
        enabled: cleanEnabled,
        updated_at: new Date().toISOString()
    });
    await env.DB.prepare(
        'INSERT INTO workspace_settings (owner_key, kind, body) VALUES (?, ?, ?) ON CONFLICT(owner_key, kind) DO UPDATE SET body = excluded.body'
    ).bind(OWNER_KEY, SETTING_KIND, body).run();
    const status = await getPublicSignupStatus(env);
    return status;
}
