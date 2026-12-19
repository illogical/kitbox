import {spawn} from 'node:child_process';
import {pairFrames,createDevice,pairingDir,revokeDevice} from './pairing.mjs';

// One-time USB pairing. Stop the bridge that owns the cable first, and open the
// pairing window on the panel. The Wi-Fi password is read from a hidden prompt:
// never from arguments, the environment, files or chat.
const DEVICE=/^(\/dev\/pts\/\d+|\/dev\/serial\/by-id\/usb-1a86_USB_Single_Serial_[A-Za-z0-9]+-if00)$/;

function ask(question,{hidden=false}={}){
 return new Promise((resolve,reject)=>{
  const {stdin,stdout}=process;
  if(!stdin.isTTY)return reject(Error('Run this in a terminal; secrets are never read from pipes'));
  stdout.write(question);
  let value='';
  stdin.setRawMode(true);stdin.resume();stdin.setEncoding('utf8');
  const done=fn=>arg=>{stdin.setRawMode(false);stdin.pause();stdin.off('data',onData);stdout.write('\n');fn(arg)};
  const finish=done(resolve),abort=done(reject);
  function onData(chunk){
   for(const ch of chunk){
    if(ch==='\r'||ch==='\n')return finish(value);
    if(ch==='\u0003')return abort(Error('Cancelled'));
    if(ch==='\u007f'||ch==='\b'){if(value.length){value=value.slice(0,-1);if(!hidden)stdout.write('\b \b')}}
    else if(ch>=' '){value+=ch;if(!hidden)stdout.write(ch)}
   }
  }
  stdin.on('data',onData);
 });
}

// Holds the port open from before the pairing window opens. Opening a USB
// serial port can reset the panel and close a RAM-only window, so this happens
// first and the window is opened afterwards.
export function openPanel(device,{spawnFn=spawn}={}){
 if(!DEVICE.test(device))throw Error('Expected an identified KitBox adapter or a test pseudo-terminal');
 const child=spawnFn('socat',['-',`${device},rawer,clocal=1,hupcl=0,ispeed=115200,ospeed=115200`],{stdio:['pipe','pipe','ignore'],env:{PATH:'/usr/bin:/bin'}});
 const watchers=new Set();let buffer='',failed=null;
 child.on('error',e=>{failed=e;for(const w of watchers)w.fail(e)});
 child.stdout.on('data',d=>{
  buffer+=d;
  let i;
  while((i=buffer.indexOf('\n'))>=0){
   const line=buffer.slice(0,i).replace(/\r$/,'');buffer=buffer.slice(i+1);
   for(const w of watchers)w.line(line);
  }
  buffer=buffer.slice(-256);
 });
 // Resolves with the first line the callback maps to a value; rejects on timeout.
 const wait=(pick,timeoutMs,timeoutError)=>new Promise((resolve,reject)=>{
  if(failed)return reject(failed);
  const w={line:l=>{const r=pick(l);if(r!==undefined)finish(()=>resolve(r))},fail:e=>finish(()=>reject(e))};
  const timer=setTimeout(()=>finish(()=>reject(timeoutError)),timeoutMs);
  const finish=fn=>{clearTimeout(timer);watchers.delete(w);fn()};
  watchers.add(w);
 });
 return {
  // The panel announces itself about once a second when it is running.
  ready:(timeoutMs=6000)=>wait(l=>/ READY$/.test(l)?true:undefined,timeoutMs,Error('The panel is not talking. Is the bridge stopped and the cable connected?')),
  pair:(frames,timeoutMs=8000)=>{
   const answer=wait(l=>l==='KB5 OK'?'ok':l==='KB5 FAIL'?'fail':undefined,timeoutMs,Error('No answer from the panel. Is the pairing window open?'))
    .then(r=>{if(r==='fail')throw Error('The panel rejected the pairing. Reopen the window and retry.')});
   for(const f of frames)child.stdin.write(f);
   return answer;
  },
  close:()=>child.kill()
 };
}

export function sendPairing(device,frames,{timeoutMs=8000,spawnFn=spawn}={}){
 const panel=openPanel(device,{spawnFn});
 return panel.pair(frames,timeoutMs).finally(panel.close);
}

if(import.meta.main){
 const [device,host,portText='18406']=process.argv.slice(2);
 if(!device||!host){console.error('Usage: node firmware/host/pair.mjs <adapter> <host-ipv4> [port]');process.exit(2)}
 try{
  const ssid=await ask('Wi-Fi name: ');
  const psk=await ask('Wi-Fi password (hidden): ',{hidden:true});
  const dir=pairingDir();
  // Validate before creating an identity so a typo leaves no orphan.
  pairFrames({ssid,psk,host,port:Number(portText),id:'0'.repeat(16),key:'0'.repeat(64)});
  const panel=openPanel(device);
  try{
   // Opening the port may restart the panel; wait until it is running again.
   await panel.ready();await new Promise(r=>setTimeout(r,3000));await panel.ready();
   await ask('On the panel tap the version text, then Wi-Fi. When the button says Pairing, press Enter: ');
   const {id,key}=createDevice(dir);
   try{await panel.pair(pairFrames({ssid,psk,host,port:Number(portText),id,key}))}
   catch(e){revokeDevice(id,dir);throw e}
   console.log(`Paired. Device ${id.slice(0,4)}… stored in ${dir}. Restart the bridge.`);
  }finally{panel.close()}
 }catch(e){console.error(e.message);process.exitCode=1}
}
