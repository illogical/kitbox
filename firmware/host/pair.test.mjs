import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {pairFrames} from './pairing.mjs';
import {sendPairing} from './pair.mjs';

// Two linked pseudo-terminals stand in for the cable. Secrets are synthetic.
async function cable(){
 const link=spawn('socat',['-d','-d','pty,raw,echo=0','pty,raw,echo=0'],{stdio:['ignore','ignore','pipe']});
 let log='';
 const ptys=await new Promise((resolve,reject)=>{
  link.stderr.on('data',d=>{log+=d;const m=[...log.matchAll(/PTY is (\/dev\/pts\/\d+)/g)].map(x=>x[1]);if(m.length===2)resolve(m)});
  link.on('error',reject);
 });
 return {host:ptys[0],panel:ptys[1],close:()=>link.kill()};
}
function fakePanel(device,answer){
 const child=spawn('socat',['-',`${device},rawer`],{stdio:['pipe','pipe','ignore']});
 const lines=[];let tail='';
 child.stdout.on('data',d=>{
  tail+=d;
  let i;
  while((i=tail.indexOf('\n'))>=0){
   const line=tail.slice(0,i);tail=tail.slice(i+1);lines.push(line);
   if(line==='KB5 COMMIT'&&answer)child.stdin.write(answer+'\n');
  }
 });
 return {lines,close:()=>child.kill()};
}
const frames=()=>pairFrames({ssid:'fk-test',psk:'not-a-real-pass',host:'192.168.7.40',port:18406,id:'0123456789abcdef',key:'ef'.repeat(32)});

test('pairing sends the frames in order and resolves on KB5 OK',async()=>{
 const c=await cable();const p=fakePanel(c.panel,'KB5 OK');
 try{
  await sendPairing(c.host,frames());
  assert.deepEqual(p.lines.map(l=>l.split(' ')[1]),['SSID','PSK','ID','KEY','HOST','COMMIT']);
 }finally{p.close();c.close()}
});

test('pairing fails visibly on KB5 FAIL and on silence',async()=>{
 let c=await cable(),p=fakePanel(c.panel,'KB5 FAIL');
 try{await assert.rejects(sendPairing(c.host,frames()),/rejected/)}finally{p.close();c.close()}
 c=await cable();p=fakePanel(c.panel,null);
 try{await assert.rejects(sendPairing(c.host,frames(),{timeoutMs:300}),/pairing window/)}finally{p.close();c.close()}
});

test('pairing refuses an arbitrary path',()=>{
 assert.throws(()=>sendPairing('/dev/ttyS0',frames()),/identified KitBox adapter/);
 assert.throws(()=>sendPairing('/etc/passwd',frames()),/identified KitBox adapter/);
});
