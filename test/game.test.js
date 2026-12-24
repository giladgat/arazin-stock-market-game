import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
test('full five-round classroom session',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'stock-game-'));
 const server=spawn(process.execPath,['server.js'],{env:{...process.env,PORT:'0',DATA_FILE:join(dir,'room.json')},stdio:['ignore','pipe','inherit']});
 try{
  const port=await new Promise((resolve,reject)=>{server.stdout.on('data',d=>{const m=String(d).match(/listening on (\d+)/);if(m)resolve(m[1]);});server.on('error',reject);server.on('exit',()=>reject(Error('server exited')));});
  const base='http://127.0.0.1:'+port;
  const req=async(path,data,token)=>{const r=await fetch(base+'/api/rooms'+path,{method:data===undefined?'GET':'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},...(data===undefined?{}:{body:JSON.stringify(data)})});return [r.status,await r.json()];};
  const [created,room]=await req('',{});assert.equal(created,201);const path='/'+room.code;
  const [,a]=await req(path+'/join',{name:'הכרישים'});const [,b]=await req(path+'/join',{name:'הנמרים'});assert.equal(a.state.team.cash,10000);
  assert.equal((await req(path+'/advance',{},a.token))[0],403);
  assert.equal((await req(path+'/advance',{},room.token))[1].phase,'trade');
  assert.equal((await req(path+'/trade',{id:'AAPL',side:'buy',quantity:100,round:1},a.token))[0],400);
  assert.equal((await req(path+'/trade',{id:'AAPL',side:'buy',quantity:50,round:1},a.token))[1].team.cash,0);
  assert.equal((await req(path+'/trade',{id:'RBLX',side:'buy',quantity:100,round:1},b.token))[1].team.cash,0);
  assert.equal((await req(path+'/ready',{round:1},a.token))[1].team.ready,true);
  assert.equal((await req(path+'/trade',{id:'AAPL',side:'sell',quantity:1,round:1},a.token))[0],400);
  const [,reveal]=await req(path+'/advance',{},room.token);assert.equal(reveal.phase,'reveal');assert.equal(reveal.teams[0].value,12000);assert.equal(reveal.teams[1].value,7500);assert.ok(reveal.news);
  assert.equal((await req(path))[1].team,null);
  assert.equal((await req(path+'/advance',{},room.token))[1].round,2);
  assert.equal((await req(path+'/trade',{id:'AAPL',side:'sell',quantity:10,round:2},a.token))[1].team.cash,2400);
  for(let i=2;i<=5;i++){const [,s]=await req(path+'/advance',{},room.token);assert.equal(s.round,i);if(i<5)await req(path+'/advance',{},room.token);else assert.equal(s.phase,'finished');}
  assert.equal((await req(path+'/advance',{},room.token))[0],400);
  for(const route of ['/','/player','/host','/dashboard']){const response=await fetch(base+route);assert.equal(response.status,200);assert.match(await response.text(),/lang="he" dir="rtl"/);}
 }finally{server.kill();await new Promise(r=>server.once('exit',r));rmSync(dir,{recursive:true,force:true});}
});
