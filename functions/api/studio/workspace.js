import { hashPassword, jsonResponse } from '../_security.js';
import { resolveOwner } from '../_workspace-owner.js';

const kinds = { contracts:'contract', invoices:'invoice', customers:'customer', photographers:'photographer' };
const settings = {invoice_catalog:'catalog', portfolio_setup:'portfolio', interface_settings:'settings', cloud_config:'cloud'};

export async function onRequestPost({request, env, data}) {
    if (!data?.auth) return jsonResponse({success:false},401);
    const p = await request.json().catch(() => null);
    if (!p || typeof p !== 'object') return jsonResponse({success:false,message:'Dữ liệu không hợp lệ.'},400);
    const db = env.DB;
    const owner = await resolveOwner(db, data.auth, p.studio_slug);
    if (!owner) return jsonResponse({success:false,message:'Không tìm thấy studio.'},404);
    const action = String(p.action);
    if (action === 'list_staff_accounts' || ['create_staff_account','toggle_staff_account','delete_staff_account'].includes(action)) {
        if (data.auth.staffId) return jsonResponse({success:false},403);
        if (action === 'list_staff_accounts') {
            const {results}=await db.prepare('SELECT id,name,email,phone,status FROM staff_accounts WHERE owner_key=? ORDER BY id').bind(owner).all();
            return jsonResponse({success:true,accounts:results});
        }
        if (action === 'create_staff_account') {
            const email=String(p.email||'').trim().toLowerCase();
            if (!email || !p.name || typeof p.password!=='string' || p.password.length<6) return jsonResponse({success:false,message:'Thông tin nhân sự chưa đầy đủ.'},400);
            const passwordHash=await hashPassword(p.password);
            const result=await db.prepare("INSERT OR IGNORE INTO staff_accounts(owner_key,name,email,phone,password_hash) SELECT ?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM studios WHERE LOWER(email)=? UNION ALL SELECT 1 FROM admin_users WHERE LOWER(email)=?)")
                .bind(owner,p.name,email,p.phone||'',passwordHash,email,email).run();
            return jsonResponse({success:!!result.meta.changes,message:result.meta.changes?'Đã cấp tài khoản.':'Email đã tồn tại.'},result.meta.changes?201:409);
        }
        const sql= action==='delete_staff_account' ? 'DELETE FROM staff_accounts WHERE owner_key=? AND id=?'
            : "UPDATE staff_accounts SET session_version=session_version+1,status=CASE status WHEN 'active' THEN 'disabled' ELSE 'active' END WHERE owner_key=? AND id=?";
        const r=await db.prepare(sql).bind(owner,p.user_id).run();
        return jsonResponse({success:!!r.meta.changes},r.meta.changes?200:404);
    }
    const ownerId = Number(owner.split(':')[1]);
    const adminOwner = owner.startsWith('admin:');
    if (action === 'update_studio_profile' || action === 'update_phone') {
        const table = data.auth.staffId ? 'staff_accounts' : adminOwner ? 'admin_users' : 'studios';
        if (p.name !== undefined && !String(p.name).trim()) return jsonResponse({success:false,message:'Tên không hợp lệ.'},400);
        const row = await db.prepare('UPDATE '+table+' SET name=COALESCE(?,name), phone=COALESCE(?,phone), logo_url=COALESCE(?,logo_url) WHERE id=? RETURNING id,name,email,phone,logo_url')
            .bind(p.name?.trim().slice(0,80)??null,p.phone?.trim().slice(0,30)??null,p.logo??null,data.auth.staffId || ownerId).first();
        return jsonResponse({success:!!row,user:row && {...row,role:adminOwner?'superadmin':'studio',logo:row.logo_url}});
    }
    if (action === 'reports_summary') {
        const records = (await db.prepare('SELECT kind,body,id FROM workspace_records WHERE owner_key=? ORDER BY id DESC').bind(owner).all()).results;
        const contracts = records.filter(r=>r.kind==='contracts').map(r=>({...JSON.parse(r.body),id:r.id}));
        const team = records.filter(r=>r.kind==='photographers');
        const albums = await db.prepare('SELECT COUNT(*) AS total, SUM(allow_save) AS allowed FROM drive_albums WHERE owner_key=? AND deleted_at IS NULL').bind(owner).first();
        const picks = adminOwner ? {} : await db.prepare("SELECT SUM(is_favorite) AS photos, COUNT(NULLIF(note,'')) AS comments FROM selections WHERE album_id IN (SELECT id FROM albums WHERE studio_id=?)").bind(ownerId).first();
        return jsonResponse({success:true,report:{totalAlbums:albums.total,allowedAlbums:albums.allowed||0,totalSelectedPhotos:picks.photos||0,totalComments:picks.comments||0,totalPhotographers:team.length,activePhotographers:team.filter(r=>JSON.parse(r.body).status==='active').length,totalCustomers:records.filter(r=>r.kind==='customers').length,totalContracts:contracts.length,totalContractValue:contracts.reduce((s,c)=>s+(Number(c.totalPrice)||0),0),totalContractDeposit:contracts.reduce((s,c)=>s+(Number(c.deposit)||0),0),recentContracts:contracts.slice(0,6)}});
    }
    if (action === 'account_settings') {
        const rows = await db.prepare("SELECT kind,body FROM workspace_settings WHERE owner_key=? AND kind IN ('interface_settings','cloud_config')").bind(owner).all();
        return jsonResponse({success:true,...Object.fromEntries(rows.results.map(row=>[settings[row.kind],JSON.parse(row.body)]))});
    }
    if (action === 'import_workspace_setting') {
        const allowed = ['portfolio_setup','invoice_catalog','interface_settings','cloud_config'];
        if (!allowed.includes(p.kind) || p.value == null) return jsonResponse({success:false},400);
        const result = await db.prepare('INSERT OR IGNORE INTO workspace_settings(owner_key,kind,body) VALUES(?,?,?)')
            .bind(owner,p.kind,JSON.stringify(p.value)).run();
        return jsonResponse({success:true,imported:result.meta.changes});
    }
    if (action === 'import_workspace_record') {
        if (!Object.hasOwn(kinds,p.kind) || !p.record?.id) return jsonResponse({success:false},400);
        const {user_id,id,...body}=p.record;
        const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([id,body])));
        const key=Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');
        const result=await db.prepare('INSERT INTO workspace_records(owner_key,kind,body,legacy_key) SELECT ?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM workspace_imports WHERE owner_key=? AND kind=? AND legacy_key=?)')
            .bind(owner,p.kind,JSON.stringify(body),key,owner,p.kind,key).run();
        return jsonResponse({success:true,imported:result.meta.changes});
    }
    const record = /^(contracts|invoices|customers|photographers)_(list|save|delete)$/.exec(action);
    if (record) {
        const [,kind,op] = record;
        const key = kinds[kind];
        if (op === 'list') {
            const {results} = await db.prepare('SELECT id,body FROM workspace_records WHERE owner_key=? AND kind=? ORDER BY id DESC').bind(owner,kind).all();
            return jsonResponse({success:true,[kind]:results.map(r=>({...JSON.parse(r.body),id:r.id}))});
        }
        if (op === 'delete') {
            const r = await db.prepare('DELETE FROM workspace_records WHERE owner_key=? AND kind=? AND id=?').bind(owner,kind,p.id).run();
            return jsonResponse({success:!!r.meta.changes},r.meta.changes?200:404);
        }
        const item = p[key];
        if (!item || typeof item !== 'object' || Array.isArray(item)) return jsonResponse({success:false},400);
        const body = {...item};
        delete body.id;
        delete body.user_id;
        if (kind === 'invoices') {
            body.updated_at = new Date().toISOString();
            if (!item.id) body.created_at = body.updated_at;
        }
        const row = item.id
            ? await db.prepare('UPDATE workspace_records SET body=json_patch(body,?) WHERE owner_key=? AND kind=? AND id=? RETURNING id,body').bind(JSON.stringify(body),owner,kind,item.id).first()
            : await db.prepare('INSERT INTO workspace_records(owner_key,kind,body) VALUES(?,?,?) RETURNING id,body').bind(owner,kind,JSON.stringify(body)).first();
        return row ? jsonResponse({success:true,[key]:{...JSON.parse(row.body),id:row.id}}) : jsonResponse({success:false,message:'Bản ghi không còn tồn tại.'},404);
    }
    for (const [kind,key] of Object.entries(settings)) {
        if ([kind+'_save','save_'+kind].includes(action)) {
            if (p[key] == null) return jsonResponse({success:false},400);
            await db.prepare('INSERT INTO workspace_settings(owner_key,kind,body) VALUES(?,?,?) ON CONFLICT(owner_key,kind) DO UPDATE SET body=excluded.body')
                .bind(owner,kind,JSON.stringify(p[key])).run();
            return jsonResponse({success:true,[key]:p[key]});
        }
        if ([kind+'_load','load_'+kind].includes(action)) {
            const row=await db.prepare('SELECT body FROM workspace_settings WHERE owner_key=? AND kind=?').bind(owner,kind).first();
            const result={success:true,[key]:row?JSON.parse(row.body):null};
            if (kind==='portfolio_setup') result.albums=(await db.prepare('SELECT id,folder_id,album_name,created_at,allow_save FROM drive_albums WHERE owner_key=? AND deleted_at IS NULL ORDER BY id DESC').bind(owner).all()).results;
            return jsonResponse(result);
        }
    }
    return jsonResponse({success:false,message:'Thao tác không hợp lệ.'},400);
}
