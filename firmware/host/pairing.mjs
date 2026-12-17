import {randomBytes} from 'node:crypto';
import {chmodSync,existsSync,mkdirSync,readFileSync,renameSync,writeFileSync} from 'node:fs';
import {homedir} from 'node:os';
import {dirname,join,resolve,sep} from 'node:path';
import {fileURLToPath} from 'node:url';

const repo=resolve(dirname(fileURLToPath(import.meta.url)),'../..');
const hex=b=>Buffer.from(b).toString('hex');

// Pairing material lives outside the checkout, readable only by its owner.
export function pairingDir(env=process.env){
 const dir=resolve(env.KITBOX_PAIRING_DIR??join(env.XDG_CONFIG_HOME??join(homedir(),'.config'),'kitbox'));
 if(dir===repo||dir.startsWith(repo+sep))throw Error('Pairing material must stay outside the repository');
 return dir;
}
function read(dir){
 const file=join(dir,'devices.json');
 if(!existsSync(file))return {devices:{}};
 const data=JSON.parse(readFileSync(file,'utf8'));
 if(!data||typeof data.devices!=='object')throw Error('Unreadable device registry');
 return data;
}
function write(dir,data){
 mkdirSync(dir,{recursive:true,mode:0o700});chmodSync(dir,0o700);
 const file=join(dir,'devices.json'),tmp=file+'.tmp';
 writeFileSync(tmp,JSON.stringify(data),{mode:0o600});chmodSync(tmp,0o600);renameSync(tmp,file);
}
export function createDevice(dir=pairingDir()){
 const data=read(dir);let id;
 do{id=hex(randomBytes(8))}while(data.devices[id]);
 const key=hex(randomBytes(32));
 data.devices[id]={key,created:Date.now(),revoked:false};
 write(dir,data);
 return {id,key};
}
export function revokeDevice(id,dir=pairingDir()){
 const data=read(dir);
 if(!data.devices[id])return false;
 data.devices[id].revoked=true;write(dir,data);return true;
}
// Returns the key bytes for an active identity, else null.
export function lookupKey(id,dir=pairingDir()){
 if(typeof id!=='string'||!/^[0-9a-f]{16}$/.test(id))return null;
 const d=read(dir).devices[id];
 return d&&!d.revoked&&/^[0-9a-f]{64}$/.test(d.key)?Buffer.from(d.key,'hex'):null;
}

// ASCII-only frames that match firmware/main/wifi_pair.h.
export function pairFrames({ssid,psk,id,key,host,port}){
 const s=Buffer.from(ssid,'utf8'),p=Buffer.from(psk,'utf8');
 if(s.length<1||s.length>32)throw Error('SSID must be 1-32 bytes');
 if(p.length<8||p.length>63)throw Error('Wi-Fi password must be 8-63 bytes');
 if(!/^[0-9a-f]{16}$/.test(id)||!/^[0-9a-f]{64}$/.test(key))throw Error('Invalid device identity');
 const octets=String(host).split('.');
 if(octets.length!==4||!octets.every(o=>/^\d{1,3}$/.test(o)&&+o<=255)||+octets[0]===0&&octets.every(o=>+o===0))
  throw Error('Host must be an IPv4 address');
 if(!Number.isInteger(port)||port<1024||port>65535)throw Error('Port must be 1024-65535');
 return [`KB5 SSID ${hex(s)}`,`KB5 PSK ${hex(p)}`,`KB5 ID ${id}`,`KB5 KEY ${key}`,`KB5 HOST ${host} ${port}`,'KB5 COMMIT'].map(l=>l+'\n');
}
