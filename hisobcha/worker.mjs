const initial = {"salt": "89f33e0cdde6c601c314d450ca019940", "digest": "deac8a267ddd5e13c30c287c52336819d7c1698cd00924f8f2e8bbd70166f822"};
const owner = '+998901581881';
const ttl = 7*86400;
const hex = bytes => Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2,'0')).join('');
const random = size => hex(crypto.getRandomValues(new Uint8Array(size)));
const encode = s => new TextEncoder().encode(s);
async function digest(password,salt) {
  const key = await crypto.subtle.importKey('raw',encode(password),'PBKDF2',false,['deriveBits']);
  return hex(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',iterations:100000,salt:encode(salt)},key,256));
}
function json(body,status=200,headers={}) {
  return Response.json(body,{status,headers:{'Cache-Control':'no-store',...headers}});
}
const fail = (message,status) => json({error:message},status);
const cookie = (token,age) => '__Host-hisobcha='+token+'; Max-Age='+age+'; Path=/; Secure; HttpOnly; SameSite=Lax';
function validRow(r) {
  if (!r || !/^[a-zA-Z0-9-]{1,64}$/.test(r.id) || !/^\d{4}-\d{2}-\d{2}$/.test(r.date)) return false;
  const stamp = Date.parse(r.date+'T00:00:00Z');
  return Number.isFinite(stamp) && new Date(stamp).toISOString().startsWith(r.date+'T') &&
    ['expense','income'].includes(r.kind) && Number.isSafeInteger(r.amount) && r.amount>0 && r.amount<=999999999999 &&
    typeof r.category==='string' && r.category.length<=60 && typeof r.note==='string' && r.note.length<=120;
}
export default {async fetch(req,env) {
  const url=new URL(req.url), path=url.pathname;
  if (req.method==='GET' && ['/', '/index.html','/app.js'].includes(path)) return new Response(path==='/app.js'?js:html,{headers:{'Content-Type':path==='/app.js'?'text/javascript;charset=utf-8':'text/html;charset=utf-8','Cache-Control':'no-store'}});
  const download = req.method==='GET' && /^\/api\/attachment\/\d+$/.test(path);
  const upload = req.method==='POST' && path==='/api/send';
  let body = {};
  if (!download) {
    if (req.method!=='POST' || !path.startsWith('/api/')) return fail('Topilmadi',404);
    if (req.headers.get('Origin')!==url.origin) return fail('So‘rov rad etildi',403);
    if (!upload) {
      if (!req.headers.get('Content-Type')?.startsWith('application/json')) return fail('So‘rov rad etildi',403);
      const raw=await req.text();
      if(raw.length>32000) return fail('So‘rov juda katta',413);
      try {body=JSON.parse(raw);} catch {return fail('So‘rov xato',400);}
      if(!body || typeof body!=='object') return fail('So‘rov xato',400);
    }
  }
  const db=env.DB;
  const sql=(query,...args)=>db.prepare(query).bind(...args);
  const now=Math.floor(Date.now()/1000);
  const phone=String(body.phone||'').replace(/[ ()-]/g,'');
  const password=body.password;
  const validCredentials=/^\+[1-9]\d{7,14}$/.test(phone) && typeof password==='string' && password.length>=10 && password.length<=128;
  if (path==='/api/login') {
    if (!validCredentials) return fail('Telefon yoki parol xato',400);
    const bucket=Math.floor(now/600)+':'+(req.headers.get('CF-Connecting-IP')||'local')+':'+phone;
    const {n}=await sql('INSERT INTO attempts VALUES (?,1) ON CONFLICT(bucket) DO UPDATE SET n=n+1 RETURNING n',bucket).first();
    if(n>12) return fail('10 daqiqadan keyin qayta urining',429);
    const user=await sql('SELECT * FROM accounts WHERE phone=?',phone).first();
    const expected=user || initial;
    const hash=await digest(password,expected.salt);
    if (hash!==expected.digest || (!user && phone!==owner)) return fail('Telefon yoki parol xato',401);
    if (!user) await sql('INSERT OR IGNORE INTO accounts VALUES (?,?,?,?)',owner,'super',initial.salt,initial.digest).run();
    const token=random(32);
    const tokenHash=hex(await crypto.subtle.digest('SHA-256',encode(token)));
    const loginResult=await db.batch([sql('DELETE FROM sessions WHERE expires<=?',now),sql('DELETE FROM attempts WHERE CAST(bucket AS INTEGER) < ?',Math.floor(now/600)),sql('INSERT INTO sessions SELECT ?,phone,? FROM accounts WHERE phone=? AND digest=?',tokenHash,now+ttl,phone,hash)]);
    if (!loginResult[2].meta.changes) return fail('Telefon yoki parol xato',401);
    return json({phone,role:user?.role||'super'},200,{'Set-Cookie':cookie(token,ttl)});
  }
  const token=req.headers.get('Cookie')?.match(/(?:^|;\s*)__Host-hisobcha=([0-9a-f]{64})(?:;|$)/)?.[1] || '';
  const tokenHash=hex(await crypto.subtle.digest('SHA-256',encode(token)));
  const user=await sql('SELECT a.phone,a.role FROM sessions s JOIN accounts a ON a.phone=s.phone WHERE s.token=? AND s.expires>?',tokenHash,now).first();
  if (!user) return fail('Telefon va parol bilan kiring',401);
  const superUser = user.role === 'super';
  if (download) {
    const message = await sql('SELECT object_key,filename,mime FROM messages WHERE id=? AND (admin=? OR ?)',path.split('/').pop(),user.phone,+superUser).first();
    if (!message?.object_key) return fail('Fayl topilmadi',404);
    const file = await env.BUCKET.get(message.object_key);
    if (!file) return fail('Fayl topilmadi',404);
    const inline = /^(image\/(png|jpeg|webp|gif)|audio\/(webm|ogg|mpeg|mp4|wav))$/.test(message.mime);
    return new Response(file.body,{headers:{'Content-Type':inline?message.mime:'application/octet-stream',
      'Content-Disposition':(inline?'inline':'attachment')+"; filename*=UTF-8''"+encodeURIComponent(message.filename),
      'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"sandbox; default-src 'none'" }});
  }
  if (path === '/api/teams') {
    const teams=await sql('SELECT * FROM teams WHERE owner=? OR ? ORDER BY name',user.phone,+superUser).all();
    const staff=await sql('SELECT id,name,team,owner FROM staff WHERE owner=? OR ? ORDER BY name',user.phone,+superUser).all();
    return json({teams:teams.results,staff:staff.results});
  }
  if (path === '/api/team') {
    const {action,id,staffId}=body;
    const name=typeof body.name==='string'?body.name.trim():'';
    if (['create','rename'].includes(action) && (!name || name.length>80)) return fail('Jamoa nomini tekshiring',400);
    if (action==='create') {
      await sql('INSERT INTO teams VALUES (?,?,?)',crypto.randomUUID(),user.phone,name).run();
      return json({});
    }
    if (typeof id!=='string') return fail('Jamoani tanlang',400);
    const team=await sql('SELECT owner FROM teams WHERE id=? AND (owner=? OR ?)',id,user.phone,+superUser).first();
    if (!team) return fail('Jamoa topilmadi',404);
    if (action==='rename') await sql('UPDATE teams SET name=? WHERE id=?',name,id).run();
    else if (action==='delete') await db.batch([sql('UPDATE staff SET team=NULL WHERE team=?',id),sql('DELETE FROM teams WHERE id=?',id)]);
    else if (['add','remove'].includes(action) && typeof staffId==='string') {
      const change=action==='add'
        ? sql('UPDATE staff SET team=? WHERE id=? AND owner=? AND team IS NULL',id,staffId,team.owner)
        : sql('UPDATE staff SET team=NULL WHERE id=? AND team=?',staffId,id);
      if (!(await change.run()).meta.changes) return fail('A’zolar ro‘yxati o‘zgardi',409);
    } else return fail('Amal noto‘g‘ri',400);
    return json({});
  }
  if (path==='/api/threads') {
    const admins=await sql("SELECT phone FROM accounts WHERE role='admin' AND (phone=? OR ?) ORDER BY phone",user.phone,+superUser).all();
    return json({admins:admins.results.map(a=>a.phone),superUser});
  }
  if (upload || path==='/api/messages') {
    if (upload) {
      const size=Number(req.headers.get('Content-Length'));
      if (!size || size>11*1024*1024) return fail('Fayl 10 MB gacha bo‘lishi mumkin',413);
      try {body=Object.fromEntries(await req.formData());} catch {return fail('Xabar noto‘g‘ri',400);}
    }
    const {admin,day}=body;
    if (typeof admin!=='string' || (!superUser && admin!==user.phone) ||
        !await sql("SELECT 1 FROM accounts WHERE phone=? AND role='admin'",admin).first()) return fail('Suhbat topilmadi',404);
    if (typeof day!=='string' || !/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(Date.parse(day)) || new Date(day).toISOString().slice(0,10)!==day) return fail('Sanani tekshiring',400);
    if (!upload) return json({messages:(await sql('SELECT id,sender,text,sent,filename,mime FROM messages WHERE admin=? AND day=? ORDER BY id',admin,day).all()).results});
    const file=body.file;
    const text=typeof body.text==='string'?body.text.trim():'';
    if (text.length>4000 || (!text && !file) || (file && (typeof file==='string' || !file.size || file.size>10*1024*1024))) return fail('Xabar yoki 10 MB gacha fayl kiriting',400);
    const key=file?crypto.randomUUID():null;
    if (file) await env.BUCKET.put(key,file.stream());
    try {
      await sql('INSERT INTO messages(admin,sender,day,sent,text,object_key,filename,mime) VALUES (?,?,?,?,?,?,?,?)',admin,user.phone,day,now,text,key,file?.name.slice(0,200)||null,file?.type.split(';')[0]||null).run();
    } catch(error) {if (key) await env.BUCKET.delete(key); throw error;}
    return json({});
  }
  if (path === '/api/password') {
    const {currentPassword, newPassword} = body;
    if (typeof currentPassword !== 'string' || currentPassword.length > 128 ||
        typeof newPassword !== 'string' || newPassword.length < 10 || newPassword.length > 128)
      return fail('Yangi parol 10–128 belgidan iborat bo‘lsin',400);
    if (newPassword === currentPassword) return fail('Joriy paroldan farqli parol tanlang',400);
    const bucket = Math.floor(now/600)+':password:'+user.phone;
    const attempt = await sql('INSERT INTO attempts VALUES (?,1) ON CONFLICT(bucket) DO UPDATE SET n=n+1 RETURNING n',bucket).first();
    if (attempt.n > 12) return fail('10 daqiqadan keyin qayta urining',429);
    const account = await sql('SELECT salt,digest FROM accounts WHERE phone=?',user.phone).first();
    if (await digest(currentPassword,account.salt) !== account.digest) return fail('Joriy parol xato',400);
    const salt = random(16);
    const nextDigest = await digest(newPassword,salt);
    const [updated] = await db.batch([
      sql('UPDATE accounts SET salt=?,digest=? WHERE phone=? AND digest=? AND EXISTS (SELECT 1 FROM sessions WHERE token=? AND expires>?)',
        salt,nextDigest,user.phone,account.digest,tokenHash,now),
      sql('DELETE FROM sessions WHERE phone=? AND token<>? AND EXISTS (SELECT 1 FROM accounts WHERE phone=? AND digest=?)',
        user.phone,tokenHash,user.phone,nextDigest)
    ]);
    if (!updated.meta.changes) return fail('Hisobga qayta kiring',409);
    return json({});
  }
  if(path==='/api/logout') {
    await sql('DELETE FROM sessions WHERE token=?',tokenHash).run();
    return json({},200,{'Set-Cookie':cookie('',0)});
  }
  if(path==='/api/admin') {
    if(user.role!=='super') return fail('Ruxsat yo‘q',403);
    if(!validCredentials || phone===owner) return fail('Telefon yoki parol talabga mos emas',400);
    const salt=random(16);
    const result=await sql('INSERT OR IGNORE INTO accounts VALUES (?,?,?,?)',phone,'admin',salt,await digest(password,salt)).run();
    return result.meta.changes ? json({}) : fail('Raqam allaqachon mavjud',409);
  }
  if (path === '/api/staff' || path === '/api/salary') {
    const payday = body.payday ?? null;
    if (payday !== null && (!Number.isInteger(payday) || payday < 1 || payday > 31))
      return fail('To‘lov kuni 1 dan 31 gacha bo‘lsin',400);
    const salary = body.salary ?? null;
    if ((salary !== null || path === '/api/salary') &&
        (!Number.isSafeInteger(salary) || salary < 1 || salary > 999999999999))
      return fail('Oylikni musbat butun so‘mda kiriting',400);
    if (path === '/api/salary') {
      if (typeof body.id !== 'string') return fail('Ishchi tanlanmagan',400);
      const result = await sql('UPDATE staff SET salary=?,payday=CASE WHEN ? THEN ? ELSE payday END WHERE id=? AND owner=?',salary,Number('payday' in body),payday,body.id,user.phone).run();
      return result.meta.changes ? json({}) : fail('Ishchi topilmadi',404);
    }
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (!name || name.length > 80) return fail('Ishchi ismini kiriting',400);
    if (typeof body.id !== 'string' || !/^[a-f0-9-]{36}$/.test(body.id)) return fail('Ishchi raqami noto‘g‘ri',400);
    await sql('INSERT OR IGNORE INTO staff(id,owner,name,salary,payday) VALUES (?,?,?,?,?)',body.id,user.phone,name,salary,payday).run();
    return json({});
  }
  if (path === '/api/attendance' || path === '/api/mark' || path === '/api/advance') {
    const day = body.day;
    const stamp = Date.parse(day+'T00:00:00Z');
    if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(stamp) ||
        new Date(stamp).toISOString().slice(0,10) !== day) return fail('Sanani tekshiring',400);
    const month = day.slice(0,7);
    if (path === '/api/advance') {
      const {id,staffId,amount} = body;
      if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id) || typeof staffId !== 'string' ||
          !Number.isSafeInteger(amount) || amount < 1 || amount > 999999999999)
        return fail('Avans summasini tekshiring',400);
      const result = await sql(`WITH payroll AS (
        SELECT s.id,COALESCE(MAX(v.salary),s.salary) AS base,COALESCE(SUM(v.amount),0) AS paid
        FROM staff s LEFT JOIN advances v ON v.staff_id=s.id AND substr(v.day,1,7)=?
        WHERE s.id=? AND s.owner=? GROUP BY s.id)
        INSERT OR IGNORE INTO advances(id,staff_id,day,amount,salary)
        SELECT ?,id,?,?,base FROM payroll WHERE base-paid>=?`,
        month,staffId,user.phone,id,day,amount,amount).run();
      if (!result.meta.changes) {
        const same = await sql(`SELECT 1 FROM advances v JOIN staff s ON s.id=v.staff_id
          WHERE v.id=? AND s.id=? AND s.owner=? AND v.day=? AND v.amount=?`,id,staffId,user.phone,day,amount).first();
        if (!same) return fail('Avans saqlanmadi. Oylik qoldig‘i va ishchini tekshiring.',409);
      }
      return json({});
    }
    if (path === '/api/mark') {
      const {status,arrival,id} = body;
      if (typeof id !== 'string' || !['present','absent'].includes(status) ||
          (status === 'present' && (typeof arrival !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(arrival)))) {
        return fail('Holat va kelgan vaqtini tekshiring',400);
      }
      const result = await sql(`INSERT INTO attendance(staff_id,day,status,arrival)
        SELECT id,?,?,? FROM staff WHERE id=? AND owner=?
        ON CONFLICT(staff_id,day) DO UPDATE SET status=excluded.status,arrival=excluded.arrival`,
        day,status,status==='present'?arrival:null,id,user.phone).run();
      return result.meta.changes ? json({}) : fail('Ishchi topilmadi',404);
    }
    const {results} = await sql(`SELECT s.id,s.name,s.salary,s.payday,COALESCE(v.base,s.salary) AS monthSalary,COALESCE(v.paid,0) AS paid,s.owner=? AS canMark,a.status,a.arrival FROM staff s LEFT JOIN attendance a
      ON a.staff_id=s.id AND a.day=? LEFT JOIN (
        SELECT staff_id,MAX(salary) AS base,SUM(amount) AS paid FROM advances WHERE substr(day,1,7)=? GROUP BY staff_id
      ) v ON v.staff_id=s.id ORDER BY s.name,s.id`,user.phone,day,month).all();
    return json({staff:results});
  }
  if(path==='/api/add') {
    if(!validRow(body)) return fail('Yozuv noto‘g‘ri',400);
    await sql('INSERT OR IGNORE INTO entries VALUES (?,?,?)',user.phone,body.id,JSON.stringify(body)).run();
  } else if(path==='/api/remove') {
    await sql('DELETE FROM entries WHERE phone=? AND id=?',user.phone,body.id).run();
  } else if(path!=='/api/state') return fail('Topilmadi',404);
  const {results}=await sql('SELECT data, phone=? AS canRemove FROM entries ORDER BY rowid',user.phone).all();
  const rows = results.map(r=>({...JSON.parse(r.data),canRemove:Boolean(r.canRemove)}));
  const advances = await sql(`SELECT v.id,v.day AS date,v.amount,s.name FROM advances v
    JOIN staff s ON s.id=v.staff_id ORDER BY v.rowid`).all();
  for (const v of advances.results) rows.push({id:v.id,date:v.date,amount:v.amount,kind:'expense',
    category:'Avans',note:v.name+' · Avans',canRemove:false});
  return json({...user, rows});
}};
