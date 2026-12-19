import {test} from 'node:test';
import assert from 'node:assert/strict';
import tls from 'node:tls';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,rmSync,statSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {CIPHERS,startTlsBridge} from './tls_bridge.mjs';
import {inConfiguredLan} from './network.mjs';
import {createDevice,lookupKey,pairFrames,pairingDir,revokeDevice} from './pairing.mjs';

// All secrets here are synthetic and generated per run.
const scratch=()=>mkdtempSync(join(tmpdir(),'kitbox-tls-'));
const fake={ssid:'fk-test',psk:'not-a-real-pass',host:'192.0.2.40',port:18406};

test('registry is private, outside the repo, and revocable',()=>{
 const dir=scratch();
 try{
  const a=createDevice(dir),b=createDevice(dir);
  assert.notEqual(a.id,b.id);
  assert.match(a.key,/^[0-9a-f]{64}$/);
  assert.equal(statSync(dir).mode&0o777,0o700);
  assert.equal(statSync(join(dir,'devices.json')).mode&0o777,0o600);
  assert.equal(lookupKey(a.id,dir).toString('hex'),a.key);
  assert.equal(lookupKey('../etc/passwd',dir),null);
  assert.equal(lookupKey('0'.repeat(16),dir),null);
  assert.equal(revokeDevice(a.id,dir),true);
  assert.equal(lookupKey(a.id,dir),null);
  assert.equal(lookupKey(b.id,dir).toString('hex'),b.key);
  assert.throws(()=>pairingDir({KITBOX_PAIRING_DIR:new URL('../../docs',import.meta.url).pathname}),/outside the repository/);
 }finally{rmSync(dir,{recursive:true,force:true})}
});

test('pair frames are ASCII, bounded and validated',()=>{
 const id='0123456789abcdef',key='ab'.repeat(32);
 const frames=pairFrames({...fake,id,key});
 assert.equal(frames.length,6);
 for(const f of frames){assert.match(f,/^KB5 [ -~]+\n$/);assert.ok(f.length<=300)}
 assert.equal(frames[0],'KB5 SSID '+Buffer.from('fk-test').toString('hex')+'\n');
 assert.equal(frames[4],'KB5 HOST 192.0.2.40 18406\n');
 for(const bad of [{ssid:''},{ssid:'x'.repeat(33)},{psk:'short'},{psk:'x'.repeat(64)},{id:'ABC'},{key:'00'},
   {host:'256.1.1.1'},{host:'1.2.3'},{host:'0.0.0.0'},{port:80},{port:70000},{port:1.5}])
  assert.throws(()=>pairFrames({...fake,id,key,...bad}));
});

test('host frames are accepted by the firmware parser and its limits agree',()=>{
 const dir=scratch();
 try{
  writeFileSync(join(dir,'feed.c'),`#include "wifi_pair.h"
#include <stdio.h>
int main(void){char line[400];uint32_t t=1;wifi_pair p={0};wifi_creds c;wifi_pair_open(&p,0);
while(fgets(line,sizeof line,stdin)){line[strcspn(line,"\\n")]=0;printf("%d\\n",wifi_pair_line(&p,line,t++,&c));
 if(!p.open&&!strcmp(line,"KB5 COMMIT"))break;}
return 0;}`);
  const cc=spawnSync('cc',['-std=c11','-Wall','-Wextra','-Werror',new URL('../main',import.meta.url).pathname.replace(/^/,'-I'),join(dir,'feed.c'),'-o',join(dir,'feed')]);
  assert.equal(cc.status,0,String(cc.stderr));
  const id='0123456789abcdef',key='cd'.repeat(32);
  const run=input=>spawnSync(join(dir,'feed'),{input:input.join('')}).stdout.toString().trim().split('\n').map(Number);
  // WIFI_PAIR_STAGED=2, COMMITTED=3
  assert.deepEqual(run(pairFrames({...fake,id,key})),[2,2,2,2,2,3]);
  // Longest legal SSID and password still fit and commit.
  assert.deepEqual(run(pairFrames({...fake,ssid:'s'.repeat(32),psk:'p'.repeat(63),id,key})),[2,2,2,2,2,3]);
 }finally{rmSync(dir,{recursive:true,force:true})}
});

function bridge(keys,extra={}){
 let t=1000;
 const bound=startTlsBridge({port:0,bind:'127.0.0.1',tickMs:20,now:()=>t,
  snapshot:()=>({state:'working',seconds:3}),keyFor:id=>keys[id]??null,...extra});
 return new Promise(res=>bound.server.on('listening',()=>res({...bound,port:bound.server.address().port,advance:ms=>{t+=ms}})));
}
function panel(port,identity,keyHex,{ready=true,ciphers=CIPHERS}={}){
 return new Promise(resolve=>{
  const out={data:'',closed:false,error:null};
  const s=tls.connect({port,host:'127.0.0.1',ciphers,minVersion:'TLSv1.2',maxVersion:'TLSv1.2',
   checkServerIdentity:()=>undefined,pskCallback:()=>({psk:Buffer.from(keyHex,'hex'),identity})},()=>{
    out.cipher=s.getCipher().name;
    if(ready)s.write('KB1 READY\n');
    resolve({s,out});
   });
  s.on('data',d=>out.data+=d);
  s.on('close',()=>{out.closed=true});
  s.on('error',e=>{out.error=e;resolve({s,out})});
 });
}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));

test('authenticated panel gets frames only after its READY line',async()=>{
 const key='11'.repeat(32),id='aaaaaaaaaaaaaaaa';
 const b=await bridge({[id]:Buffer.from(key,'hex')});
 try{
  const {s,out}=await panel(b.port,id,key,{ready:false});
  await sleep(100);assert.equal(out.data,'');
  s.write('KB1 READY\n');await sleep(100);
  assert.match(out.data,/^KB1 [0-9a-f]{8} W 3\n/);
  assert.match(out.cipher,/^(ECDHE-PSK-AES128-CBC-SHA256|DHE-PSK-AES128-GCM-SHA256)$/);
  s.destroy();
 }finally{await new Promise(r=>b.close(r))}
});

test('the panel suite works and plain PSK without forward secrecy is refused',async()=>{
 const key='22'.repeat(32),id='bbbbbbbbbbbbbbbb';
 const b=await bridge({[id]:Buffer.from(key,'hex')});
 try{
  const ok=await panel(b.port,id,key,{ciphers:'ECDHE-PSK-AES128-CBC-SHA256'});
  assert.equal(ok.out.cipher,'ECDHE-PSK-AES128-CBC-SHA256');ok.s.destroy();
  const bad=await panel(b.port,id,key,{ciphers:'PSK-AES128-GCM-SHA256'});
  assert.ok(bad.out.error);bad.s.destroy();
 }finally{await new Promise(r=>b.close(r))}
});

test('wrong key, unknown identity and revoked identity never receive frames',async()=>{
 const key='22'.repeat(32),id='bbbbbbbbbbbbbbbb',keys={[id]:Buffer.from(key,'hex')};
 const b=await bridge(keys);
 try{
  const wrong=await panel(b.port,id,'33'.repeat(32));
  await sleep(100);assert.ok(wrong.out.error||wrong.out.closed);assert.equal(wrong.out.data,'');
  const unknown=await panel(b.port,'cccccccccccccccc',key);
  await sleep(100);assert.ok(unknown.out.error||unknown.out.closed);assert.equal(unknown.out.data,'');
  assert.equal(b.clients(),0);
  const ok=await panel(b.port,id,key);await sleep(100);
  assert.match(ok.out.data,/^KB1 /);assert.equal(b.clients(),1);
  delete keys[id]; // revocation cuts the live connection
  await sleep(100);assert.equal(ok.out.closed,true);assert.equal(b.clients(),0);
 }finally{await new Promise(r=>b.close(r))}
});

test('a reconnect replaces the old connection; silent and oversized input is bounded',async()=>{
 const key='44'.repeat(32),id='dddddddddddddddd';
 const b=await bridge({[id]:Buffer.from(key,'hex')});
 try{
  const first=await panel(b.port,id,key);await sleep(60);
  const second=await panel(b.port,id,key);await sleep(100);
  assert.equal(first.out.closed,true);assert.equal(b.clients(),1);
  // An oversized line is dropped whole and cannot count as READY or SEEN.
  second.s.write('KB1 SEEN '+'a'.repeat(200)+'\n');
  await sleep(60);
  // No traffic from the panel for the idle period closes the link.
  b.advance(11000);await sleep(80);
  assert.equal(second.out.closed,true);assert.equal(b.clients(),0);
 }finally{await new Promise(r=>b.close(r))}
});

test('listener refuses a non-LAN bind',()=>{
 assert.throws(()=>startTlsBridge({port:0,bind:'0.0.0.0',snapshot:()=>({})}),/KITBOX_LAN_SUBNET/);
});

test('LAN access requires an explicit private /24 and limits clients to it',()=>{
 assert.equal(inConfiguredLan('10.42.0.4', '10.42.0.0/24'), true);
 for(const [address,subnet] of [['10.42.1.4','10.42.0.0/24'],['10.42.0.4',''],
  ['10.42.0.4','10.42.0.4/24'],['203.0.113.4','203.0.113.0/24'],
  ['10.42.0.4','10.42.0.0/16'],['10.42.0.999','10.42.0.0/24']])
  assert.equal(inConfiguredLan(address,subnet), false);
});
