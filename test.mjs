import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {isLogin,check} from './server.mjs';
test('only a login redirect counts',()=>{assert.ok(isLogin(302,'/login?next=%2F')); for(const [s,l] of [[500,'/login'],[302,'/other'],[302,'/loginfake'],[200,null]]) assert.equal(isLogin(s,l),false)});
test('failed probe is unknown',async()=>assert.deepEqual(await check(async()=>{throw Error('offline')},false),{login:false,usb:false}));
test('retired SQLite launchers fail with observer migration guidance',()=>{
 for(const [provider,session] of [['sqlite',''],['','old-pairing']]){
  const env={...process.env,KITBOX_SESSION:session};
  if(provider)env.KITBOX_PRESENCE_PROVIDER=provider;
  else delete env.KITBOX_PRESENCE_PROVIDER;
  const result=spawnSync(process.execPath,['server.mjs'],{env,encoding:'utf8',timeout:3000});
  assert.ifError(result.error);
  assert.equal(result.status,1);
  assert.match(result.stderr,/SQLite presence has been retired; configure the Hermes observer/);
 }
});
