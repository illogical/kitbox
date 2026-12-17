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

// Sends the frames and waits for the panel's single-line answer.
export function sendPairing(device,frames,{timeoutMs=8000,spawnFn=spawn}={}){
 if(!DEVICE.test(device))throw Error('Expected an identified KitBox adapter or a test pseudo-terminal');
 return new Promise((resolve,reject)=>{
  const child=spawnFn('socat',['-',`${device},rawer,clocal=1,ispeed=115200,ospeed=115200`],{stdio:['pipe','pipe','ignore'],env:{PATH:'/usr/bin:/bin'}});
  let buffer='';
  const end=(fn,arg)=>{clearTimeout(timer);child.kill();fn(arg)};
  const timer=setTimeout(()=>end(reject,Error('No answer from the panel. Is the pairing window open?')),timeoutMs);
  child.on('error',e=>end(reject,e));
  child.stdout.on('data',d=>{
   buffer=(buffer+d).slice(-256);
   for(const line of buffer.split('\n')){
    if(line.replace(/\r$/,'')==='KB5 OK')return end(resolve);
    if(line.replace(/\r$/,'')==='KB5 FAIL')return end(reject,Error('The panel rejected the pairing. Reopen the window and retry.'));
   }
  });
  for(const f of frames)child.stdin.write(f);
 });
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
  const {id,key}=createDevice(dir);
  try{await sendPairing(device,pairFrames({ssid,psk,host,port:Number(portText),id,key}))}
  catch(e){revokeDevice(id,dir);throw e}
  console.log(`Paired. Device ${id.slice(0,4)}… stored in ${dir}. Restart the bridge.`);
 }catch(e){console.error(e.message);process.exitCode=1}
}
