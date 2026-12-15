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
  return hash;
 }
 assert.equal(run(js),run(wasm));
});
