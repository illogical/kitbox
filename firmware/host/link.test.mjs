import {test} from 'node:test';
import assert from 'node:assert/strict';
import {panelLink} from './link.mjs';
test('no command before handshake, scoped touch receipt only, expire on disconnect',()=>{
 const link=panelLink(); const p={state:'working',seconds:3,current:'private'};
 assert.equal(link.frame(p,100),null);
 link.receive('KB1 READY',110);
 const first=link.frame(p,120);assert.match(first,/^KB1 [a-f0-9]{8} W 3\n$/);
 const token=first.split(' ')[1];
 link.receive('KB1 SEEN invalid',130);assert.equal(link.status(140),'linked');
 link.receive('KB1 SEEN '+token,150);assert.equal(link.status(160),'seen');
 assert.equal(link.frame({...p,seconds:4},200).split(' ')[1],token);
 assert.notEqual(link.frame({state:'finished',seconds:1},220).split(' ')[1],token);
 link.receive('KB1 SEEN '+token,230);assert.equal(link.status(240),'linked');
 assert.equal(link.status(5200),'offline');assert.equal(link.frame(p,5200),null);
});
test('KB2 is opt-in, bounded, sanitized, fresh and scoped to one reply',()=>{
 const link=panelLink();link.receive('KB1 READY',100);
 const p={state:'finished',seconds:1,summary:'never from a transcript'};
 const brief={lines:['Both firmware builds passed.','Your board is still untouched.'],expires:2000};
 assert.match(link.frame(p,110),/^KB1 /);
 assert.match(link.frame({...p,state:'working'},110,brief),/^KB1 /);
 const frame=link.frame(p,120,brief);
 assert.match(frame,/^KB2 [0-9a-f]{8} R 1 Both firmware builds passed[.]\|Your board is still untouched[.]\n$/);
 const receipt='KB1 SEEN '+frame.split(' ')[1];link.receive(receipt,140);
 assert.equal(link.status(150),'seen');
 assert.match(link.frame(p,2100,brief),/^KB1 /);
 link.receive(receipt,2110);assert.equal(link.status(2120),'linked');
 for(const bad of ['','\n','abc|xyz','a'.repeat(37),'🌐','KB1 READY\r']){
  assert.match(link.frame(p,2200,{lines:['A',bad],expires:3000}),/^KB1 /);
 }
});

test('profile candidates and cues require KB4 without changing old bridge behavior',()=>{
 const link=panelLink();
 const token='a'.repeat(16);
 const p={observer:true,profilePanel:true,state:'working',active:2,workingSeconds:7,
  connection:'all',tracking:'limited',candidates:[{kind:'A',token}],card:token,cue:true};
 link.receive('KB3 READY',0);
 assert.match(link.frame(p,1),/^KB1 [0-9a-f]{8} W /);
 link.receive('KB4 READY',2);
 assert.equal(link.frame(p,3),`KB4 A L 2 7 - 0 0 0 A${token}\n`);
 assert.equal(link.frame(p,4),`KB4 A L 2 7 - 0 0 1 A${token}\n`);
 assert.match(link.frame({observer:true,state:'working'},5),/^KB3 W /);
 link.receive('KB1 READY',4003);
 assert.match(link.frame(p,4004),/^KB1 /);
});
