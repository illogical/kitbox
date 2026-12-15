import {DatabaseSync} from 'node:sqlite';
import {join} from 'node:path';

// Only local metadata. Never serialize a database row or pass through tool names.
const labels=new Map(Object.entries({read_file:'File read',search_files:'File search',terminal:'Terminal',execute_code:'Code execution',patch:'File edit',write_file:'File write',browser_exec:'Browser check',web_search:'Web search',skill_view:'Skill lookup',vision_analyze:'Image review',web_extract:'Page read',delegate_task:'Delegation'}));
const actions=new Map(Object.entries({
 read_file:'Reading a file',search_files:'Searching files',terminal:'Using terminal',
 execute_code:'Running code',patch:'Editing a file',write_file:'Writing a file',
 browser_exec:'Checking browser',web_search:'Searching web',web_extract:'Reading a page',
 skill_view:'Reading a guide',delegate_task:'Delegating work',vision_analyze:'Viewing image'
}));
const unknown=()=>({state:'unknown'});
const resultLabel=name=>labels.get(name)??'Tool activity';
// One SQLite snapshot for both the live indicator and the recent results.
function history(row,origin){
 if(origin==null)return [];
 return JSON.parse(row.recent).map(([name,at])=>({label:resultLabel(name),offset:Math.max(0,Math.floor(at-origin))}));
}
export function observer(db,id){
 const snapshot=db.prepare(`SELECT l.acquired_at, l.expires_at, m.timestamp, m.role, m.finish_reason, u.timestamp AS began,
 (SELECT json_group_array(json_array(tool_name,timestamp)) FROM (
    SELECT tool_name,timestamp FROM messages WHERE session_id=$id AND role='tool'
     AND id<=m.id AND timestamp>=coalesce(l.acquired_at,u.timestamp)
     AND (l.acquired_at IS NOT NULL OR id>u.id)
    ORDER BY id DESC LIMIT 6
 )) AS recent,
 (SELECT count(*) FROM messages WHERE session_id=$id AND role='tool' AND id>u.id AND id<m.id) AS tools,
 (SELECT CASE WHEN count(*)>1 THEN count(*) ELSE json_extract(c.value,'$.function.name') END
  FROM messages batch, json_each(batch.tool_calls) c
  WHERE batch.id=(SELECT id FROM messages WHERE session_id=$id AND role='assistant'
    AND timestamp>=l.acquired_at ORDER BY id DESC LIMIT 1)
  AND batch.finish_reason='tool_calls' AND json_extract(c.value,'$.id') IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM messages t WHERE t.session_id=$id AND t.id>batch.id
    AND t.role='tool' AND t.tool_call_id=json_extract(c.value,'$.id'))) AS pending,
 (SELECT tool_name FROM messages WHERE session_id=$id AND role='tool' AND timestamp>=l.acquired_at ORDER BY id DESC LIMIT 1) AS tool
 FROM (SELECT 1) AS anchor LEFT JOIN session_turn_leases l ON l.conversation_id=$id
 LEFT JOIN messages m ON m.id=(SELECT id FROM messages WHERE session_id=$id ORDER BY id DESC LIMIT 1)
 LEFT JOIN messages u ON u.id=CASE WHEN m.finish_reason='stop' THEN
 (SELECT id FROM messages WHERE session_id=$id AND role='user' AND id<m.id ORDER BY id DESC LIMIT 1) END`);
 // Observe renewals, not just a future expiry (an abandoned lease can linger).
 let turn,expiry,renewed=-Infinity,observed=-Infinity;
 return (now=Date.now()/1000)=>{
  try {
   const row=snapshot.get({$id:id});
   const {acquired_at:start,expires_at:end,timestamp:ts}=row;
   if(start==null||start!==turn||now<observed||now-observed>75||end<expiry)renewed=-Infinity;
   else if(end>expiry&&expiry>observed)renewed=now;
   turn=start;expiry=end;observed=now;
   if(start!=null){
    const last=Math.max(start,ts??0);
    if(!(end>now && last<=now+2))return unknown();
    if(now-last>=75){
     if(now-renewed>=75)return unknown();
     return {state:'working',seconds:Math.floor(now-start),last:null,recent:[]};
    }
    const current=Number.isInteger(row.pending)?`${row.pending} tool requests`:actions.get(row.pending)??'Using a tool';
    return {state:'working',...(row.pending?{current}:{}),seconds:Math.max(0,Math.floor(now-start)),last:row.tool?resultLabel(row.tool):null,recent:history(row,start)};
   }
   if(row.role==='assistant' && row.finish_reason==='stop' && ts<=now && now-ts<900)
    return {state:'finished',recent:history(row,row.began),seconds:Math.floor(now-ts),...(row.began!=null&&row.began<=ts?{duration:Math.round(ts-row.began),tools:row.tools}:{})};
  } catch { /* Never expose SQLite errors or a stale success. */ }
  return unknown();
 };
}
export function connect(env=process.env){
 if(!env.KITBOX_SESSION || !env.HERMES_HOME)return ()=>({state:'disabled'});
 try{
  const db=new DatabaseSync(join(env.HERMES_HOME,'state.db'),{readOnly:true,timeout:50});
  db.exec('PRAGMA query_only=ON; PRAGMA trusted_schema=OFF');
  return observer(db,env.KITBOX_SESSION);
 } catch { console.warn('Presence unavailable: check profile and schema');return unknown; }
}
