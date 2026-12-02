import http from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { randomBytes, scryptSync, timingSafeEqual, createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { mkdirSync } from 'node:fs';
import config from './config.json' with {type:'json'};
import { actions } from './operations.mjs';

const file = process.env.DB_PATH || './data/app.sqlite';
mkdirSync(dirname(file), {recursive:true});
const db = new DatabaseSync(file);
db.exec('PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS users (name TEXT PRIMARY KEY, password TEXT, role TEXT); CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, name TEXT, expires INTEGER); CREATE TABLE IF NOT EXISTS records (id INTEGER PRIMARY KEY, kind TEXT, owner TEXT, data TEXT, sample INTEGER DEFAULT 0);');
const hash = (value, salt) => scryptSync(value, salt, 64).toString('hex');
const digest = value => createHash('sha256').update(value).digest('hex');
db.exec('CREATE INDEX IF NOT EXISTS records_owner_kind ON records(owner,kind,id); CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires);');
const user = name => db.prepare('SELECT * FROM users WHERE name=?').get(name);
const table = kind => config.tables[kind];
const records = (kind, owner) => db.prepare('SELECT * FROM records WHERE kind=? AND owner=? ORDER BY id DESC LIMIT 1000').all(kind, owner).map(decode);
const decode = row => ({id:row.id, kind:row.kind, owner:row.owner, sample:!!row.sample, data:JSON.parse(row.data)});
const insert = (kind, owner, data, sample=0) => Number(db.prepare('INSERT INTO records(kind,owner,data,sample) VALUES(?,?,?,?)').run(kind,owner,JSON.stringify(data),sample).lastInsertRowid);
const audit = (owner, event, detail) => insert('audit',owner,{Event:event,Detail:detail,Time:new Date().toISOString()});
if (config.slug==='rzak-vault') db.exec('CREATE TABLE IF NOT EXISTS grants (document INTEGER, recipient TEXT, granted TEXT, PRIMARY KEY(document,recipient)); CREATE INDEX IF NOT EXISTS grants_recipient ON grants(recipient);');
const sample = name => {
  db.exec('BEGIN IMMEDIATE');
  try {
    if (!db.prepare("SELECT 1 FROM records WHERE kind='seed' AND owner=?").get(name)) {
      for (const [kind, rows] of Object.entries(config.samples)) for (const values of rows) {
        insert(kind,name,Object.fromEntries(Object.keys(table(kind).fields).map((key,i)=>[key,typeof values[i]==='string' && values[i].startsWith('CURRENT-MONTH-') ? new Date().toISOString().slice(0,7)+'-'+values[i].slice(-2) : values[i]])),1);
      }
      insert('seed',name,{});
    }
    db.exec('COMMIT');
  } catch (error) {db.exec('ROLLBACK'); throw error;}
};
if (process.argv[2]==='user') {
  const [, , , name, role='member'] = process.argv;
  const secret = process.env.APP_PASSWORD || '';
  if (!/^[a-zA-Z0-9_-]{3,40}$/.test(name || '') || !['admin','member'].includes(role) || secret.length<12 || secret.length>128) throw Error('Supply a valid username, role and APP_PASSWORD (12–128 characters).');
  const salt = randomBytes(16).toString('hex');
  db.prepare('INSERT INTO users VALUES(?,?,?)').run(name,salt+':'+hash(secret,salt),role);
  console.log('Account created');
  process.exit(0);
}

const cookieName = config.slug.replaceAll('-','_')+'_session';
const tokenFrom = req => req.headers.cookie?.split(/;\s*/).find(item=>item.startsWith(cookieName+'='))?.slice(cookieName.length+1);
const send = (res,status,value,headers={}) => {
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8',...headers});
  res.end(JSON.stringify(value));
};
const fail = (message,status=400) => {throw Object.assign(new Error(message),{status});};
const limit = new Map();
function validate(fields, input) {
  const data = {};
  for (const [key, type] of Object.entries(fields)) {
    const value = input[key];
    if (Array.isArray(type)) {
      if (!type.includes(value)) fail('Choose a valid '+key);
    } else if (type==='number') {
      if (typeof value !== 'number' || !Number.isFinite(value) || value<0 || value>1e9) fail('Invalid '+key);
    } else if (type==='date') {
      if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0,10)!==value) fail('Invalid '+key);
    } else if (typeof value !== 'string' || !value.trim() || value.length>(type==='document'?40000:2000)) fail('Invalid '+key);
    data[key]=typeof value==='string'?value.trim():value;
  }
  return data;
}
const secure = process.env.COOKIE_SECURE==='1';
const port = Number(process.env.PORT || 3000);
const origin = process.env.APP_ORIGIN || 'http://127.0.0.1:'+port;
const sessionCookie = (token,age) => cookieName+'='+token+'; HttpOnly; SameSite=Strict; Path=/; Max-Age='+age+(secure?'; Secure':'');
if (process.env.CHECK_INTERVAL_SECONDS && actions.probe) {
  const seconds=Number(process.env.CHECK_INTERVAL_SECONDS);
  const owner=process.env.MONITOR_ACCOUNT;
  if (!Number.isInteger(seconds)||seconds<60||seconds>86400||!owner||user(owner)?.role!=='admin') {
    throw Error('Use a 60–86400 second interval and an existing MONITOR_ACCOUNT administrator');
  }
  const tick=async()=>{
    try {await actions.probe({input:{},name:owner,role:'admin',insert,fail,scheduled:true});}
    catch(error){console.error('Scheduled monitoring failed:',error.message);}
    finally {setTimeout(tick,seconds*1000).unref();}
  };
  setTimeout(tick,0).unref();
}
const staticFiles = new Map([['/',['index.html','text/html']],['/app.js',['app.js','text/javascript']],['/support.js',['support.js','text/javascript']],['/style.css',['style.css','text/css']],['/logo.svg',['logo.svg','image/svg+xml']]].map(([url,[path,mime]])=>[url,[readFileSync(new URL('./public/'+path,import.meta.url)),mime]]));

http.createServer(async (req,res)=>{
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Cache-Control','no-store');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('Content-Security-Policy',"default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
  try {
    const path = new URL(req.url,origin).pathname;
    if (req.method==='GET' && staticFiles.has(path)) {
      const [content,mime] = staticFiles.get(path);
      res.writeHead(200,{'Content-Type':mime+'; charset=utf-8'}); return res.end(content);
    }
    if (path==='/api/config' && req.method==='GET') {
      const {samples,...publicConfig}=config; return send(res,200,publicConfig);
    }
    if (!['GET','POST'].includes(req.method)) fail('Method unavailable',405);
    let input = {};
    if (req.method==='POST') {
      if (req.headers.origin!==origin || req.headers['content-type']?.split(';')[0]!=='application/json') fail('Request origin or content type rejected',403);
      let body='';
      for await (const chunk of req) {
        body+=chunk;
        if (Buffer.byteLength(body)>150000) return send(res,413,{error:'Request exceeds size limit'});
      }
      try {input=JSON.parse(body);} catch {fail('Malformed JSON');}
      if (!input || typeof input!=='object' || Array.isArray(input)) fail('Expected a JSON object');
    }
    if (path==='/api/login' && req.method==='POST') {
      const now=Date.now();
      for (const [key,value] of limit) if (value.expires<=now) limit.delete(key);
      const ip=req.socket.remoteAddress;
      const attempts=limit.get(ip) || {count:0,expires:now+600000};
      if (attempts.count>=8) fail('Try again in 10 minutes',429);
      attempts.count++; limit.set(ip,attempts);
      const account=typeof input.name==='string' && input.name.length<=40 ? user(input.name):null;
      const [salt,expected]=(account?.password || '00000000000000000000000000000000:'+ '0'.repeat(128)).split(':');
      const password=typeof input.password==='string' && input.password.length<=128 ? input.password:'';
      if (!timingSafeEqual(Buffer.from(hash(password,salt),'hex'),Buffer.from(expected,'hex')) || !account) fail('Invalid credentials',401);
      limit.delete(ip);
      const token=randomBytes(32).toString('hex');
      db.prepare('DELETE FROM sessions WHERE expires<=? OR token=?').run(now,digest(tokenFrom(req)||''));
      db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(digest(token),account.name,now+28800000);
      return send(res,200,{name:account.name,role:account.role},{'Set-Cookie':sessionCookie(token,28800)});
    }
    const token=digest(tokenFrom(req)||'');
    const account=db.prepare('SELECT users.name, users.role FROM sessions JOIN users USING(name) WHERE token=? AND expires>?').get(token,Date.now());
    if (!account) fail('Sign in to continue',401);
    const {name,role}=account;
    if (path==='/api/state' && req.method==='GET') {
      const result=Object.fromEntries(Object.keys(config.tables).map(kind=>[kind,records(kind,name)]));
      const extra=await actions.state?.({name,role,db,records,decode});
      return send(res,200,{name,role,records:{...result,...extra}});
    }
    if (req.method!=='POST') fail('Route unavailable',404);
    if (path==='/api/logout') {
      db.prepare('DELETE FROM sessions WHERE token=?').run(token);
      return send(res,200,{}, {'Set-Cookie':sessionCookie('',0)});
    }
    if (path==='/api/sample') {sample(name);return send(res,200,{});}
    if (path==='/api/action') {
      if (!Object.hasOwn(actions,input.action) || input.action==='state') fail('Unknown action');
      const result=await actions[input.action]({input, name, role, db, records, decode, insert, audit, fail, user});
      return send(res,200,result||{});
    }
    if (path==='/api/save' || path==='/api/delete') {
      const {kind,id}=input;
      if (typeof kind!=='string' || !Object.hasOwn(config.tables,kind) || table(kind).readonly) fail('This collection is read-only',403);
      if (table(kind).admin && role!=='admin') fail('Administrator access required',403);
      if (id!==undefined && (!Number.isSafeInteger(id) || id<=0)) fail('Invalid record ID');
      if (path==='/api/delete' && !id) fail('Record ID required');
      if (id && !db.prepare('SELECT 1 FROM records WHERE kind=? AND id=? AND owner=?').get(kind,id,name)) fail('Record unavailable',404);
      if (path==='/api/delete') {
        db.prepare('DELETE FROM records WHERE id=?').run(id);
      } else {
        const data=validate(table(kind).fields,input.data || {});
        if (kind==='tickets'&&data.Status==='Resolved'&&data.Resolution.toLowerCase()==='pending') fail('Enter a resolution before closing the ticket');
        if (id) {
          if (kind === 'cases') {
            const existing = db.prepare('SELECT data FROM records WHERE id=?').get(id);
            const history = JSON.parse(existing.data).Executions;
            if (history) data.Executions = history;
          }
          db.prepare('UPDATE records SET data=? WHERE id=?').run(JSON.stringify(data),id);
        }
        else insert(kind,name,data);
      }
      return send(res,200,{});
    }
    fail('Route unavailable',404);
  } catch(error) {
    if (!error.status) console.error(error);
    if (!res.headersSent) send(res,error.status||500,{error:error.status?error.message:'The operation could not be completed'});
  }
}).listen(port,process.env.HOST || '127.0.0.1',()=>console.log(origin));
