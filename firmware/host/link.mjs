import {randomBytes} from 'node:crypto';
// An acknowledgement is a receipt, never authority to perform an action.
export function panelLink(){
 let observerReady=-Infinity, errorReady=-Infinity, profileReady=-Infinity, observerFrame=false, profileFrame=false;
 const codes=new Map([['working','W'],['finished','R'],['failed','F'],['interrupted','I']]);
 const categories=new Map([['file','F'],['search','S'],['web','B'],['run','R'],['edit','E'],['generic','G'],['multiple','M']]);
 let last=-Infinity,token='',state='',seen=false,previous=0,card='';
 function status(now=Date.now()){
  if(now-last>=4000){token='';seen=false;observerFrame=false;profileFrame=false;return 'offline'}
  return seen?'seen':'linked';
 }
 return {status,receive(line,now=Date.now()){
  const connected=status(now)!=='offline';
  if(line==='KB1 READY')last=now;
  else if(line==='KB3 READY'){if(now-observerReady>=4000)observerFrame=false;last=observerReady=now;}
  else if(line==='KB3 ERROR READY')errorReady=now;
  else if(line==='KB4 READY'){if(now-profileReady>=4000)profileFrame=false;last=profileReady=now;}
  else if(connected&&token&&state!=='U'&&line===`KB1 SEEN ${token}`)seen=true;
 },frame(p,now=Date.now(),brief=null){
  if(status(now)==='offline')return null;
  const seconds=Number.isSafeInteger(p.seconds)?Math.min(99999,Math.max(0,p.seconds)):0;
  if(p.profilePanel&&now-profileReady<4000){
   token='';seen=false;observerFrame=false;
   const link=p.connection==='all'?'A':p.connection==='some'?'S':'N';
   const tracking=p.tracking==='current'?'C':p.tracking==='limited'?'L':'I';
   const count=Number.isSafeInteger(p.active)&&p.active>=0&&p.active<=4096?p.active:4097;
   const age=Number.isSafeInteger(p.workingSeconds)?Math.min(99999,Math.max(0,p.workingSeconds)):0;
   const category=count===1?categories.get(p.category)??'-':'-';
   const tools=category==='M'?Math.min(128,Math.max(2,p.count|0)):0;
   const cards=p.candidates.filter(c=>/^[ARFI]$/.test(c.kind)&&/^(?!0{16})[0-9a-f]{16}$/.test(c.token)).slice(0,16);
   const cue=profileFrame&&p.cue&&cards[0]?.token===p.card&&(cards[0].kind!=='F'||now-errorReady<4000);
   profileFrame=true;
   return `KB4 ${link} ${tracking} ${count} ${age} ${category} ${tools} ${Number(Boolean(p.overflow))} ${Number(Boolean(cue))} ${cards.map(c=>c.kind+c.token).join('')||'-'}\n`;
  }
  profileFrame=false;
  if(p.observer&&!p.profilePanel&&now-observerReady<4000){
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
  const code=(p.profilePanel?p.active>0:p.state==='working')?'W':p.state==='finished'?'R':'U';
  const legacySeconds=p.profilePanel&&code==='W'?p.workingSeconds:seconds;
  // Input only from an explicit trusted producer, never p.summary or an HTTP body.
  const valid=code==='R' && Number.isSafeInteger(brief?.expires) && brief.expires>now &&
    brief.expires<=now+300000 && Array.isArray(brief.lines) && brief.lines.length===2 &&
    brief.lines.every(s=>typeof s==='string' && /^[ -~]{1,36}$/.test(s) && s.trim() && !s.includes('|'));
  const next=valid?brief.lines.join('|'):'';
  if(!token||state!==code||legacySeconds<previous||card!==next){
   do{token=randomBytes(4).toString('hex')}while(token==='00000000');
   state=code;seen=false;card=next;
  }
  previous=legacySeconds;
  if(card)return `KB2 ${token} R ${seconds} ${card}\n`;
  return `KB1 ${token} ${code} ${legacySeconds}\n`;
 }};
}
