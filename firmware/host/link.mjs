import {randomBytes} from 'node:crypto';
// An acknowledgement is a receipt, never authority to perform an action.
export function panelLink(){
 let observerReady=-Infinity, errorReady=-Infinity, observerFrame=false;
 const codes=new Map([['working','W'],['finished','R'],['failed','F'],['interrupted','I']]);
 const categories=new Map([['file','F'],['search','S'],['web','B'],['run','R'],['edit','E'],['generic','G'],['multiple','M']]);
 let last=-Infinity,token='',state='',seen=false,previous=0,card='';
 function status(now=Date.now()){
  if(now-last>=4000){token='';seen=false;observerFrame=false;return 'offline'}
  return seen?'seen':'linked';
 }
 return {status,receive(line,now=Date.now()){
  const connected=status(now)!=='offline';
  if(line==='KB1 READY')last=now;
  else if(line==='KB3 READY'){if(now-observerReady>=4000)observerFrame=false;last=observerReady=now;}
  else if(line==='KB3 ERROR READY')errorReady=now;
  else if(connected&&token&&state!=='U'&&line===`KB1 SEEN ${token}`)seen=true;
 },frame(p,now=Date.now(),brief=null){
  if(status(now)==='offline')return null;
  const seconds=Number.isSafeInteger(p.seconds)?Math.min(99999,Math.max(0,p.seconds)):0;
  if(p.observer&&now-observerReady<4000){
   token='';seen=false;
   const code=codes.get(p.state)??'U';
   const card=typeof p.card==='string'&&/^[0-9a-f]{16}$/.test(p.card)?p.card:'0000000000000000';
   const category=code==='W'?categories.get(p.category)??'-':'-';
   const activity=category==='M'?Math.min(128,Math.max(2,p.count|0)):0;
   const alert=card!=='0000000000000000'&&code==='W'&&p.attention;
   const cue=observerFrame&&(alert||code==='R'||(code==='F'&&now-errorReady<4000))&&p.cue?1:0;
   observerFrame=true;
   return `KB3 ${code} ${seconds} ${category} ${activity} ${alert?1:0} ${card} ${cue}\n`;
  }
  observerFrame=false;
  const code=p.state==='working'?'W':p.state==='finished'?'R':'U';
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
