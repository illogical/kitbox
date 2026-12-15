import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {observer} from './presence.mjs';
function fixture(){
 const db=new DatabaseSync(':memory:');
 db.exec(`CREATE TABLE session_turn_leases(conversation_id,acquired_at,expires_at);
 CREATE TABLE messages(id INTEGER PRIMARY KEY,session_id,role,finish_reason,tool_name,timestamp);
 INSERT INTO session_turn_leases VALUES('other',95,300);
 INSERT INTO messages VALUES(1,'other','assistant','tool_calls',NULL,99);`);
 db.exec(`ALTER TABLE messages ADD COLUMN tool_calls; ALTER TABLE messages ADD COLUMN tool_call_id`);
 return {db,read:observer(db,'here')};
}
test('only the paired session; overlap cannot affect it',()=>{
 const {db,read}=fixture();assert.equal(read(100).state,'unknown');
 db.exec(`INSERT INTO messages(id,session_id,role,timestamp) VALUES(0,'here','user',90)`);
 db.exec(`INSERT INTO session_turn_leases VALUES('here',90,390);INSERT INTO messages(id,session_id,role,finish_reason,tool_name,timestamp) VALUES(2,'here','tool',NULL,'read_file',99)`);
 assert.deepEqual(read(100),{state:'working',seconds:10,last:'File read',recent:[{label:'File read',offset:9}]});
 db.exec(`DELETE FROM session_turn_leases WHERE conversation_id='here'`);assert.equal(read(100).state,'unknown');
 db.exec(`INSERT INTO messages(id,session_id,role,finish_reason,tool_name,timestamp) VALUES(3,'here','assistant','stop',NULL,101)`);assert.deepEqual(read(102),{state:'finished',seconds:1,duration:11,tools:1,recent:[{label:'File read',offset:9}]});
 db.exec(`INSERT INTO session_turn_leases VALUES('here',103,403)`);assert.equal(read(104).state,'working');
});
test('stale, expired, interrupted, missing DB and unrecognized tools fail safely',()=>{
 const {db,read}=fixture();db.exec(`INSERT INTO session_turn_leases VALUES('here',90,390);INSERT INTO messages(id,session_id,role,finish_reason,tool_name,timestamp) VALUES(2,'here','tool',NULL,'secret',99)`);
 assert.deepEqual(read(100),{state:'working',seconds:10,last:'Tool activity',recent:[{label:'Tool activity',offset:9}]});
 assert.equal(read(180).state,'unknown');assert.equal(read(400).state,'unknown');
 db.exec(`DELETE FROM session_turn_leases;INSERT INTO messages(id,session_id,role,finish_reason,tool_name,timestamp) VALUES(3,'here','assistant','cancelled',NULL,102)`);assert.equal(read(103).state,'unknown');db.close();assert.equal(read(104).state,'unknown');
});
test('only outstanding calls from this turn; no arguments or unknown names escape',()=>{
 const {db,read}=fixture();
 db.exec(`INSERT INTO session_turn_leases VALUES('here',90,390);
 INSERT INTO messages VALUES(2,'here','assistant','tool_calls',NULL,98,'[{"id":"a","function":{"name":"terminal","arguments":"private"}},{"id":"b","function":{"name":"read_file"}}]',NULL)`);
 assert.equal(read(100).current,'2 tool requests');
 db.exec(`INSERT INTO messages VALUES(3,'other','tool',NULL,'terminal',99,NULL,'a');
 INSERT INTO messages VALUES(4,'here','tool',NULL,'read_file',99,NULL,'b')`);
 assert.deepEqual(read(100),{state:'working',seconds:10,last:'File read',current:'Using terminal',recent:[{label:'File read',offset:9}]});
 db.exec(`INSERT INTO messages VALUES(5,'here','tool',NULL,'terminal',100,NULL,'a')`);
 assert.equal(read(101).current,undefined);
 db.exec(`INSERT INTO messages VALUES(6,'here','assistant','tool_calls',NULL,101,'[{"id":"c","function":{"name":"private"}}]',NULL)`);
 assert.equal(read(102).current,'Using a tool');
 db.exec(`UPDATE session_turn_leases SET acquired_at=103`);assert.equal(read(104).current,undefined);
});
test('recent activity: newest six results, even between polls; scoped, redacted and expired',()=>{
 const {db}=fixture();const read=observer(db,'here');
 db.exec(`INSERT INTO session_turn_leases VALUES('here',90,390);
 INSERT INTO messages VALUES(2,'here','tool',NULL,'web_search',78,NULL,NULL),
 (3,'here','user',NULL,NULL,90,NULL,NULL),
 (4,'other','tool',NULL,'patch',93,NULL,NULL)`);
 assert.deepEqual(read(94).recent,[]);
 const insert=db.prepare(`INSERT INTO messages(session_id,role,tool_name,timestamp) VALUES('here','tool',?,?)`);
 for(const name of ['web_search','read_file','patch','browser_exec','terminal','private-name','execute_code'])insert.run(name,95);
 const expected=['Code execution','Tool activity','Terminal','Browser check','File edit','File read'].map(label=>({label,offset:5}));
 assert.deepEqual(read(96).recent,expected);
 assert.deepEqual(read(97).recent,expected);
 assert.equal(read(180).recent,undefined);
 db.exec(`DELETE FROM session_turn_leases; INSERT INTO messages(session_id,role,finish_reason,timestamp) VALUES('here','assistant','stop',100)`);
 assert.deepEqual(read(101).recent,expected);
 assert.equal(read(1001).recent,undefined);
 db.exec(`INSERT INTO session_turn_leases VALUES('here',103,403)`);
 assert.deepEqual(read(105).recent,[]);
});
test('observed lease renewals sustain a silent turn, not a static lease or stale tool',()=>{
 const {db,read}=fixture();db.exec(`INSERT INTO session_turn_leases VALUES('here',90,390); INSERT INTO messages VALUES(2,'here','assistant','tool_calls',NULL,95,'[{"id":"a","function":{"name":"terminal"}}]',NULL)`);
 assert.equal(read(100).state,'working');db.exec(`UPDATE session_turn_leases SET expires_at=450 WHERE conversation_id='here'`);
 read(150);assert.deepEqual(read(189),{state:'working',seconds:99,last:null,recent:[]});
 assert.equal(read(226).state,'unknown');assert.equal(read(451).state,'unknown');
});
