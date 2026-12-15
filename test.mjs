import test from 'node:test';
import assert from 'node:assert/strict';
import {isLogin,check} from './server.mjs';
test('only a login redirect counts',()=>{assert.ok(isLogin(302,'/login?next=%2F')); for(const [s,l] of [[500,'/login'],[302,'/other'],[302,'/loginfake'],[200,null]]) assert.equal(isLogin(s,l),false)});
test('failed probe is unknown',async()=>assert.deepEqual(await check(async()=>{throw Error('offline')},false),{login:false,usb:false}));
