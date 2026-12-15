import {spawn} from 'node:child_process';
import {panelLink} from './link.mjs';

// Opt-in only. A path is local configuration, never an HTTP parameter.
export function startPanel(device,snapshot,briefFor=null){
 if(!device)return ()=>null;
 const virtual=/^\/dev\/pts\/\d+$/.test(device);
 if(!virtual&&!/^\/dev\/serial\/by-id\/usb-1a86_USB_Single_Serial_[A-Za-z0-9]+-if00$/.test(device))throw Error('Expected an identified KitBox adapter');
 const child=spawn('socat',['-',`${device},rawer,clocal=1,ispeed=115200,ospeed=115200`],{stdio:['pipe','pipe','ignore'],env:{PATH:'/usr/bin:/bin'}});
 const link=panelLink();let tail='',dropped=false,closed=false;
 const tick=()=>{
  const p=snapshot();
  const line=link.frame(p,Date.now(),briefFor?.(p));
  if(line&&child.stdin.writable&&!child.stdin.writableNeedDrain)child.stdin.write(line);
 };
 const timer=setInterval(tick,750);
 function stop(){closed=true;clearInterval(timer);child.kill()}
 child.on('error',stop);child.on('exit',stop);child.stdin.on('error',stop);
 process.once('exit',stop);
 child.stdout.on('data',data=>{
  for(const byte of data){
   if(byte===10){
    if(!dropped)link.receive(tail.replace(/\r$/,''));
    tail='';dropped=false;
   }else if(tail.length<48)tail+=String.fromCharCode(byte);
   else dropped=true;
  }
 });
 return ()=>({transport:virtual?'virtual':'usb',status:closed?'offline':link.status()});
}
