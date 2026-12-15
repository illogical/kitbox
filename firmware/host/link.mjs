import {randomBytes} from 'node:crypto';
// An acknowledgement is a receipt, never authority to perform an action.
export function panelLink(){
 let last=-Infinity,token='',state='',seen=false,previous=0,card='';
 function status(now=Date.now()){
  if(now-last>=4000){token='';seen=false;return 'offline'}
  return seen?'seen':'linked';
 }
 return {status,receive(line,now=Date.now()){
  const connected=status(now)!=='offline';
  if(line==='KB1 READY')last=now;
  else if(connected&&token&&state!=='U'&&line===`KB1 SEEN ${token}`)seen=true;
 },frame(p,now=Date.now(),brief=null){
  if(status(now)==='offline')return null;
  const code=p.state==='working'?'W':p.state==='finished'?'R':'U';
  const seconds=Number.isSafeInteger(p.seconds)?Math.min(99999,Math.max(0,p.seconds)):0;
  // Input only from an explicit trusted producer, never p.summary or an HTTP body.
  const valid=code==='R' && Number.isSafeInteger(brief?.expires) && brief.expires>now &&
    brief.expires<=now+300000 && Array.isArray(brief.lines) && brief.lines.length===2 &&
    brief.lines.every(s=>typeof s==='string' && /^[ -~]{1,36}$/.test(s) && s.trim() && !s.includes('|'));
  const next=valid?brief.lines.join('|'):'';
  if(!token||state!==code||seconds<previous||card!==next){
   do{token=randomBytes(4).toString('hex')}while(token==='00000000');
   state=code;seen=false;card=next;
  }
  previous=seconds;
  if(card)return `KB2 ${token} R ${seconds} ${card}\n`;
  return `KB1 ${token} ${code} ${seconds}\n`;
 }};
}
