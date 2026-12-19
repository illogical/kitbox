import {spawnSync} from 'node:child_process';
import {writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {panelLink} from './link.mjs';
const out=process.env.OUT;
const url=process.env.KITBOX_PRESENCE_BRIDGE_URL??'http://127.0.0.1:18404/presence';
const p=await (await fetch(url,{signal:AbortSignal.timeout(3000)})).json();
assert.ok(['working','finished'].includes(p.state),'requires a current or recently completed live turn');
function run(input){
 const result=spawnSync(out+'/panel',[],{input,timeout:5000,maxBuffer:8000000});
 assert.equal(result.status,0,String(result.error??result.signal));return result;
}
const link=panelLink();link.receive(run('').stdout.toString().trim());
const frame=link.frame(p);assert.ok(frame);
const result=run(frame+'frame\nframe\ntap\nframe\ntimeout\ntap\nframe\n');
const receipts=result.stdout.toString().split('\n').filter(s=>s.startsWith('KB1 SEEN '));
assert.equal(receipts.length,1);link.receive(receipts[0]);assert.equal(link.status(),'seen');
const size=480*480*2;assert.equal(result.stderr.length,4*size);
assert.notDeepEqual(result.stderr.subarray(0,size),result.stderr.subarray(size,2*size));
assert.ok(!run('KB1 abcdef12 W 999999\ntap\n').stdout.includes('SEEN'));
writeFileSync(out+'/frames.rgb565',result.stderr);
console.log('Live:',p.state,p.seconds,'seconds. RGB565 animation changed; pointer (350,430):',link.status(),'; no receipt after timeout or malformed frame.');
