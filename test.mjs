import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:http';
import {randomBytes} from 'node:crypto';
import config from './config.json' with {type:'json'};
const temp=mkdtempSync(join(tmpdir(),'workspace-test-'));
const source=join(temp,'watch.txt');
writeFileSync(source,'baseline');
const fixture=createServer((req,res)=>res.end('ok'));
await new Promise(resolve=>fixture.listen(0,'127.0.0.1',resolve));
const url='http://127.0.0.1:'+fixture.address().port;
const probe=createServer();
await new Promise(resolve=>probe.listen(0,'127.0.0.1',resolve));
const PORT=String(probe.address().port);
await new Promise(resolve=>probe.close(resolve));
const origin='http://127.0.0.1:'+PORT;
const env={...process.env,HOST:'127.0.0.1',COOKIE_SECURE:'0',PORT,APP_ORIGIN:origin,DB_PATH:join(temp,'test.sqlite'),APP_PASSWORD:randomBytes(24).toString('hex'),WATCH_FILES:JSON.stringify([source]),CHECK_TARGETS:JSON.stringify({Fixture:url}),VAULT_KEY:randomBytes(32).toString('hex')};
let child;
let checks=0;
async function start(){
  child=spawn(process.execPath,['server.mjs'],{env,stdio:['ignore','pipe','inherit']});
  await Promise.race([once(child.stdout,'data'),once(child,'exit').then(()=>{throw Error('Server exited during startup');})]);
}
async function call(path,{status=200,body,cookie,requestOrigin=origin}={}){
  const response=await fetch(origin+'/api/'+path,{
    method:body===undefined?'GET':'POST',
    headers:{...(body!==undefined?{'Content-Type':'application/json',Origin:requestOrigin}:{}),...(cookie?{Cookie:cookie}:{})},
    body:body===undefined?undefined:JSON.stringify(body)
  });
  const result=await response.json();
  assert.equal(response.status,status,JSON.stringify(result));
  checks++;
  return {result,headers:response.headers};
}
async function login(name){
  const {headers}=await call('login',{body:{name,password:env.APP_PASSWORD}});
  const cookie=headers.get('set-cookie');
  assert.match(cookie,/HttpOnly; SameSite=Strict/);
  return cookie.split(';')[0];
}
try{
  for (const [name,role] of [['tester','admin'],['second','member']]){
    assert.equal(spawnSync(process.execPath,['server.mjs','user',name,role],{env,encoding:'utf8'}).status,0);
  }
  await start();
  await call('state',{status:401});
  await call('login',{body:{name:'tester',password:'wrong'},status:401});
  const cookie=await login('tester');
  const other=await login('second');
  const authenticated=(path,body,status=200)=>call(path,{cookie,body,status});
  const action=(action,data={},id,status=200)=>authenticated('action',{action,data,id},status);
  await call('sample',{cookie,body:{},requestOrigin:'https://example.invalid',status:403});
  await authenticated('sample',{});
  const seeded=(await authenticated('state')).result.records;
  await authenticated('sample',{});
  assert.deepEqual((await authenticated('state')).result.records,seeded);
  await authenticated('action',{action:'constructor'},400);
  const editable=Object.keys(config.tables).find(key=>!config.tables[key].readonly);
  if(editable){
    const kind=editable;
    const record=seeded[kind][0];
    await authenticated('save',{kind,data:{}},400);
    if(config.tables[kind].admin) await call('save',{cookie:other,body:{kind,data:record.data},status:403});
    else await call('save',{cookie:other,body:{kind,id:record.id,data:record.data},status:404});
    await authenticated('save',{kind,data:record.data});
    const inserted=(await authenticated('state')).result.records[kind][0];
    assert.equal(inserted.sample,false);
    await authenticated('save',{kind,id:inserted.id,data:record.data});
    await authenticated('delete',{kind,id:inserted.id});
    assert.deepEqual((await authenticated('state')).result.records[kind],seeded[kind]);
  }
  if(config.slug==='ak26-sentinel'){
    await call('action',{cookie:other,body:{action:'baseline'},status:403});
    await action('baseline');
    await action('scan');
    writeFileSync(source,'modified');
    await action('scan');
    await action('scan');
    const {alerts,audit}= (await authenticated('state')).result.records;
    assert.equal(alerts.filter(row=>!row.sample).length,1);
    assert.equal(alerts[0].data.Status,'Modified');
    assert.ok(audit.some(row=>row.data.Event==='Scan'));
  }
  if(['nimbus26','ra26-nexus','ra-core'].includes(config.slug)){
    await call('action',{cookie:other,body:{action:'probe'},status:403});
    await action('probe',{Target:'http://unconfigured.invalid'},undefined,400);
    await action('probe',{Target:'Fixture'});
    const result=(await authenticated('state')).result.records.checks[0];
    assert.equal(result.data.Status,'Healthy');
    await new Promise(resolve=>fixture.close(resolve));
    await action('probe',{Target:'Fixture'});
    assert.equal((await authenticated('state')).result.records.checks[0].data.Status,'Unavailable');
    if(config.slug==='nimbus26'){
      await action('snapshot');
      assert.ok(Number.isFinite((await authenticated('state')).result.records.host[0].data['Memory %']));
    }
  }
  if(config.slug==='rzak-vault'){
    const secret='Sensitive fixture '+randomBytes(12).toString('hex');
    await call('action',{cookie:other,body:{action:'create',data:{Title:'Fixture',Content:secret}},status:403});
    await action('create',{Title:'Private notes',Content:secret});
    const state=(await authenticated('state')).result;
    const id=state.records.documents[0].id;
    assert.ok(!JSON.stringify(state).includes(secret));
    assert.ok(!readFileSync(env.DB_PATH+'-wal').includes(secret));
    await call('action',{cookie:other,body:{action:'read',id},status:404});
    await action('share',{Recipient:'second'},id);
    assert.equal((await call('action',{cookie:other,body:{action:'read',id}})).result.document,secret);
    await action('revoke',{Recipient:'second'},id);
    await call('action',{cookie:other,body:{action:'read',id},status:404});
    assert.ok((await authenticated('state')).result.records.audit.some(row=>row.data.Event==='Revoke'));
  }
  child.kill();
  await once(child,'exit');
  await start();
  const restored=(await authenticated('state')).result.records;
  const sampleKind=Object.keys(config.samples)[0];
  assert.deepEqual(restored[sampleKind].filter(row=>row.sample),seeded[sampleKind]);
  await authenticated('logout',{});
  await authenticated('state',undefined,401);
  console.log(checks+' HTTP checks passed, including restart persistence');
} finally {if(child?.exitCode===null)child.kill();fixture.close();rmSync(temp,{recursive:true,force:true});}
