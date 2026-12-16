import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const bytes=readFileSync(process.env.PANEL_WASM||new URL('./panel.wasm',import.meta.url));
const wasm=new WebAssembly.Module(bytes);
function boot(){
 const x=new WebAssembly.Instance(wasm,{}).exports;
 x._initialize();const address=x.begin();
 function send(line){const raw=new TextEncoder().encode(line+'\0');assert.ok(raw.length<=112);new Uint8Array(x.memory.buffer,x.input(),raw.length).set(raw);x.deliver();x.advance(50)}
 function image(){return createHash('sha256').update(new Uint8Array(x.memory.buffer,address,480*480*2)).digest('hex')}
 return {x,send,image};
}
const card='KB2 12345678 R 0 The new panel is ready.|No hardware was changed.';
test('no host imports; real LVGL hit testing and diagnostics never grant permission',()=>{
 assert.deepEqual(WebAssembly.Module.imports(wasm),[]);
 const {x,send,image}=boot();assert.equal(x.touch(350,430),0);
 send(card);const a=image();x.advance(100);x.advance(50);assert.notEqual(image(),a);
 assert.equal(x.touch(5,5),0);
 assert.equal(x.touch(230,145),0);
 assert.equal(x.view(),0);
 assert.equal(x.touch(370,35),0);
 assert.equal(x.view(),1);
 assert.equal(x.touch(350,430),0);assert.equal(x.view(),0);
 assert.equal(x.touch(350,430),0x12345678);assert.equal(x.touch(350,430),0);
 send(card);assert.equal(x.touch(350,430),0);send('KB1 aabbccdd W 8');assert.equal(x.touch(350,430)>>>0,0xaabbccdd);
});
test('invalid summaries cannot create active state; stale touch rejected',()=>{
 const {x,send}=boot();
 for(const line of [card.replace(' R ',' W '),card+'|Third line',card.replace('panel','\t'),card.replace('The new panel is ready.','W'.repeat(36)),card.replace(' R 0 ',' R 123456 '),'KB1 00000000 R 2']){
  send(line);assert.equal(x.touch(350,430),0,line);
 }
 send(card);x.advance(4300);assert.equal(x.touch(350,430),0);
});
test('reject oversized glyphs even after a valid card without invalidating the last card',()=>{
 const {x,send}=boot();send(card);assert.equal(x.cardValid(),1);
 send('KB2 99999999 R 9 '+ 'W'.repeat(35)+'|This does not fit');
 assert.equal(x.cardValid(),0);assert.equal(x.touch(350,430),0x12345678);
});
test('synthetic mic starts off, follows local touch, and clears after link loss',()=>{
 const {x,send}=boot();
 send('KB1 12345678 W 0');
 const pcm=new Int16Array(x.memory.buffer,x.pcm(),512);
 function sample(){
  for(let i=0;i<512;i++)pcm[i]=Math.round(4200*Math.sin(Math.PI*2*32*i/512));
  x.signal();
  x.advance(50);
 }
 sample();
 assert.equal(x.mic(),0);
 assert.equal(x.level(),0);
 assert.ok(pcm.every(v=>v===0));
 assert.equal(x.touch(105,420),0);
 assert.equal(x.capturing(),1);
 assert.equal(x.soundCue(),1);
 sample();
 assert.equal(x.mic(),1);
 assert.ok(x.level()>0);
 assert.ok(pcm.every(v=>v===0));
 assert.equal(x.touch(105,420),0);
 assert.equal(x.mic(),0);
 assert.equal(x.level(),0);
 x.soundCue();
 x.touch(105,420);
 sample();
 assert.equal(x.mic(),1);
 x.advance(4300);
 assert.equal(x.mic(),0);
 assert.equal(x.capturing(),0);
 assert.equal(x.level(),0);
 send('KB1 abcdef12 W 0');
 sample();
 assert.equal(x.mic(),0);
});
test('replay queues the same cue once and the Settings mute clears it',()=>{
 const {x,send}=boot();
 send('KB3 W 0 - 0 0 0000000000000000 0');
 const attention='KB3 W 6 G 0 1 0000000000000001 1';
 send(attention);
 assert.equal(x.soundCue(),3);
 send(attention);
 assert.equal(x.soundCue(),0);
 x.advance(4100);
 send('KB3 W 10 - 0 0 0000000000000000 0');
 send('KB3 R 0 - 0 0 0000000000000002 1');
 assert.equal(x.soundCue(),2);
 const failure='KB3 F 0 - 0 0 0000000000000004 1';
 send(failure);
 assert.equal(x.soundCue(),4);
 send(failure);
 assert.equal(x.soundCue(),0);
 x.touch(370,35);
 assert.equal(x.soundCue(),1);
 x.touch(350,230);
 assert.equal(x.muted(),1);
 x.touch(350,430);
 assert.equal(x.soundCue(),0);
 x.advance(4100);
 send('KB3 W 0 - 0 0 0000000000000000 0');
 send('KB3 W 6 G 0 1 0000000000000003 1');
 assert.equal(x.soundCue(),0);
 x.touch(370,35);
 x.touch(350,230);
 assert.equal(x.muted(),0);
 x.touch(350,430);
 assert.equal(x.soundCue(),1);
});

test('negotiated profile frames advance two local cards without receipts or promoted cues',()=>{
 const {x,send}=boot();
 send('KB4 A L 2 7 - 0 0 0 -');
 const cards='KB4 A L 2 8 - 0 0 1 A1111111111111111A2222222222222222';
 send(cards);
 assert.equal(x.cardValid(),1);
 assert.equal(x.soundCue(),3);
 assert.equal(x.touch(350,430),0);
 assert.equal(x.soundCue(),1);
 send(cards);
 assert.equal(x.soundCue(),0);
 assert.equal(x.touch(350,430),0);
 assert.equal(x.soundCue(),1);
 send(cards);
 assert.equal(x.touch(350,430),0);
 assert.equal(x.soundCue(),0);
 x.advance(4300);
 send(cards);
 assert.equal(x.soundCue(),0);
});
