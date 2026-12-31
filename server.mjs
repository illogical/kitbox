import {startPanel} from './firmware/host/serial.mjs';
import {startTlsBridge} from './firmware/host/tls_bridge.mjs';
import {inConfiguredLan} from './firmware/host/network.mjs';
import {connectObserver,publicPresence,publicProfilePresence} from './observer.mjs';
import {connectProfileObserver} from './profile-observer.mjs';
import {readWebhooks,startWebhooks} from './webhooks.mjs';
import {createServer} from 'node:http';
import {readdirSync,readFileSync} from 'node:fs';
export const isLogin=(s,l)=>s===302 && /^\/login(?:\?|$)/.test(l??'');
function adapter(){try{return readdirSync('/dev/serial/by-id').some(n=>n.startsWith('usb-1a86_USB_Single_Serial_'))}catch{return false}}
export async function check(probe=fetch,usb=adapter()){
 let login=false;
 try{let r=await probe('http://127.0.0.1:9120/',{redirect:'manual',signal:AbortSignal.timeout(1800)}); login=isLogin(r.status,r.headers.get('location')); await r.body?.cancel()}catch{}
 return {login,usb};
}
if(import.meta.main){
 const bind=process.argv[2]??'127.0.0.1';
 if(bind!=='127.0.0.1'&&!inConfiguredLan(bind))throw Error('Expected loopback or an address in KITBOX_LAN_SUBNET');
 const agent=['Kit','Developer','Planner'].includes(process.env.KITBOX_AGENT)?process.env.KITBOX_AGENT:'Kit';
 const provider=process.env.KITBOX_PRESENCE_PROVIDER??'none';
 if(provider==='sqlite'||(provider==='none'&&process.env.KITBOX_SESSION))
  throw Error('SQLite presence has been retired; configure the Hermes observer');
 if(!['none','observer','profile'].includes(provider))throw Error('Expected none, observer or profile presence provider');
 if(provider==='profile'&&process.env.KITBOX_SESSION)throw Error('Profile provider cannot be paired to a session');
 const webhooks=process.env.KITBOX_WEBHOOKS_FILE?readWebhooks(process.env.KITBOX_WEBHOOKS_FILE):null;
 if(webhooks&&(provider!=='profile'||agent!=='Kit'))throw Error('Webhooks need the profile presence provider and the Kit agent');
 if(webhooks&&process.env.KITBOX_PROFILE_SIMULATION==='1')throw Error('Webhooks never send simulated activity');
 const observe=provider==='observer'?connectObserver():provider==='profile'?connectProfileObserver():null;
 const hooks=webhooks&&startWebhooks(observe,webhooks);
 if(observe){
  const stop=()=>{hooks?.stop();observe.close(()=>process.exit(0))};
  process.once('SIGTERM',stop);process.once('SIGINT',stop);
 }
 const snapshot=observe??(()=>({state:'disabled'}));
 const panel=startPanel(process.env.KITBOX_SERIAL,provider==='profile'?observe.panel:snapshot);
 // Opt-in authenticated Wi-Fi transport; shares the bind rule and snapshot source.
 if(process.env.KITBOX_TLS_PORT){
  const tlsPort=Number(process.env.KITBOX_TLS_PORT);
  if(!Number.isInteger(tlsPort)||tlsPort<1024||tlsPort>65535||tlsPort===18404||tlsPort===18405)throw Error('Expected a free KITBOX_TLS_PORT');
  startTlsBridge({port:tlsPort,bind,snapshot:provider==='profile'?observe.panel:snapshot});
 }
 const port=bind==='127.0.0.1'&&process.env.KITBOX_LINK_TEST==='1'?18405:18404;
 const simulated=port===18405&&provider==='profile'&&process.env.KITBOX_PROFILE_SIMULATION==='1';
 let nativePage;
 try{nativePage=readFileSync(new URL('build/kitbox-panel.html',import.meta.url))}
 catch(err){if(err.code!=='ENOENT')throw err}
 createServer(async(req,res)=>{
 res.setHeader('Cache-Control','no-store');res.setHeader('Permissions-Policy','microphone=(), camera=()');
 if(req.headers.host!==`${bind}:${port}`||(bind!=='127.0.0.1'&&!inConfiguredLan(req.socket.remoteAddress))||req.method!=='GET'){res.writeHead(403).end();return}
 if(req.url==='/'||req.url==='/panel'){
  if(!nativePage){
   res.writeHead(503,{'Content-Type':'text/plain; charset=utf-8'})
    .end('KitBox panel is unavailable. Build it with make panel-lab and restart the server.');
   return;
  }
  res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'none'; script-src 'unsafe-inline' 'wasm-unsafe-eval'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'self'; base-uri 'none'"}).end(nativePage);
 }
 else if(req.url==='/presence'){
  const p=snapshot();
  const activity=provider==='profile'?publicProfilePresence(p):publicPresence(p);
  if(simulated)activity.simulated=true;
  res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify({agent,...activity,panel:panel()}));
 }
 else if(req.url==='/status')res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify(await check()));
 else res.writeHead(404).end();
 }).listen(port,bind,()=>console.log(`http://${bind}:${port}/`));
}
