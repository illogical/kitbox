import tls from 'node:tls';
import {lookupKey} from './pairing.mjs';
import {panelLink} from './link.mjs';
import {inConfiguredLan} from './network.mjs';

// Mutual authentication comes from a per-device TLS pre-shared key, so there are
// no certificates and no clock. DHE keeps traffic secret if a key later leaks.
// Forward-secret suites only. The panel's mbedTLS has no DHM, so ECDHE-PSK is the
// one it can use; DHE stays for other clients such as Node or OpenSSL.
export const CIPHERS='ECDHE-PSK-AES128-CBC-SHA256:DHE-PSK-AES128-GCM-SHA256';
const MAX_LINE=48,MAX_CLIENTS=4,IDLE_MS=10000;

// Opt-in listener, never reachable from an HTTP route. The caller supplies the
// same snapshot and brief sources used for the USB path.
export function startTlsBridge({port,bind,snapshot,briefFor=null,keyFor=lookupKey,tickMs=750,now=Date.now}){
 if(bind!=='127.0.0.1'&&!inConfiguredLan(bind))throw Error('Expected loopback or an address in KITBOX_LAN_SUBNET');
 const live=new Map();
 const server=tls.createServer({
  ciphers:CIPHERS,minVersion:'TLSv1.2',maxVersion:'TLSv1.2',
  pskCallback:(socket,identity)=>{const key=keyFor(identity);if(key)socket.kbIdentity=identity;return key??null},
 },socket=>{
  const id=socket.kbIdentity;
  if(!id||live.size>=MAX_CLIENTS&&!live.has(id)){socket.destroy();return}
  // One live connection per device; a reconnect replaces the stale one.
  live.get(id)?.destroy();
  live.set(id,socket);
  const link=panelLink();let tail='',dropped=false,seen=now();
  const close=()=>{clearInterval(timer);if(live.get(id)===socket)live.delete(id);socket.destroy()};
  const timer=setInterval(()=>{
   // A revoked identity is cut off without waiting for the next reconnect.
   if(!keyFor(id)||now()-seen>IDLE_MS)return close();
   const line=link.frame(snapshot(),now(),briefFor?.(snapshot()));
   if(!line)return;
   if(socket.writableNeedDrain)return close();
   socket.write(line);
  },tickMs);
  socket.setNoDelay(true);
  socket.on('error',close);socket.on('close',close);
  socket.on('data',data=>{
   seen=now();
   for(const byte of data){
    if(byte===10){
     if(!dropped)link.receive(tail.replace(/\r$/,''),now());
     tail='';dropped=false;
    }else if(tail.length<MAX_LINE)tail+=String.fromCharCode(byte);
    else dropped=true;
   }
  });
 });
 server.on('tlsClientError',()=>{});
 server.listen(port,bind);
 return {server,clients:()=>live.size,close:cb=>{for(const s of live.values())s.destroy();server.close(cb)}};
}
