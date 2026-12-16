import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {createHash} from 'node:crypto';

test('packaged JavaScript without WebAssembly matches LVGL pixels and touch',()=>{
 const page=readFileSync('build/kitbox-panel.html','utf8');
 const script=page.split('<script id="compat">')[1]?.split('</script>')[0];
 assert.ok(script,'missing compatibility runtime');
 const js=runInNewContext(script+';createCompat()', {WebAssembly:undefined});
 const wasm=new WebAssembly.Instance(new WebAssembly.Module(readFileSync(process.env.PANEL_WASM)),{}).exports;
 function run(x){
  x._initialize();const addr=x.begin();
  new Uint8Array(x.memory.buffer,x.input(),112).set(Buffer.from('KB1 12345678 W 0\0'));
  x.deliver();x.advance(40);x.advance(40);
  const pixels=new Uint16Array(x.memory.buffer,addr,480*480);
  assert.ok(new Set(pixels).size>10);
  const hash=createHash('sha256').update(pixels).digest('hex');
  assert.equal(x.touch(350,430),0x12345678);
  assert.equal(x.soundCue(),1);
  x.touch(105,420);
  assert.equal(x.capturing(),1);
  const pcm=new Int16Array(x.memory.buffer,x.pcm(),512);
  pcm.fill(1000);
  x.signal();
  x.advance(50);
  assert.equal(x.mic(),1);
  x.touch(105,420);
  assert.equal(x.mic(),0);
  const deliver=line=>{
   const data=Buffer.from(line+'\0');
   new Uint8Array(x.memory.buffer,x.input(),data.length).set(data);
   x.deliver();x.advance(50);
   assert.equal(x.cardValid(),1);
  };
  x.soundCue();
  deliver('KB4 A L 2 8 - 0 0 0 A1111111111111111A2222222222222222');
  x.touch(350,430);
  assert.equal(x.soundCue(),1);
  x.touch(350,430);
  assert.equal(x.soundCue(),1);
  x.touch(350,430);
  assert.equal(x.soundCue(),0);
  return hash;
 }
 assert.equal(run(js),run(wasm));
});
