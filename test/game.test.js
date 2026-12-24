import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const password='local-test-only-not-production';
async function withServer(fn){
 const dir=mkdtempSync(join(tmpdir(),'stock-game-'));
 const server=spawn(process.execPath,['server.js'],{env:{...process.env,PORT:'0',DATA_FILE:join(dir,'room.json'),ADMIN_PASSWORD:password},stdio:['ignore','pipe','inherit']});
 try{
  const port=await new Promise((resolve,reject)=>{server.stdout.on('data',d=>{const m=String(d).match(/listening on (\d+)/);if(m)resolve(m[1]);});server.on('error',reject);server.on('exit',()=>reject(Error('server exited')));});
  const base='http://127.0.0.1:'+port;
  const req=async(path,data,token)=>{const r=await fetch(base+'/api/rooms'+path,{method:data===undefined?'GET':'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},...(data===undefined?{}:{body:JSON.stringify(data)})});return [r.status,await r.json()];};
  await fn(req,base);
 }finally{server.kill();await new Promise(r=>server.once('exit',r));rmSync(dir,{recursive:true,force:true});}
}
test('password, QR, recovery and complete five-round classroom session',async()=>withServer(async(req,base)=>{
 assert.equal((await req('',{}))[0],403);
 assert.equal((await req('',{password:'wrong'}))[0],403);
 assert.equal((await req('',{password,duration:3}))[0],400);
 const [created,room]=await req('',{password,duration:120});assert.equal(created,201);const path='/'+room.code;
 assert.equal((await req(path+'/resume',{password:'wrong'}))[0],403);
 assert.equal((await req(path+'/resume',{password}))[1].token,room.token);
 const qr=await fetch(base+'/api/rooms'+path+'/qr');assert.equal(qr.headers.get('content-type'),'image/png');const png=Buffer.from(await qr.arrayBuffer());assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');assert.ok(png.length>1000);
 const [,a]=await req(path+'/join',{name:'הכרישים'});const [,b]=await req(path+'/join',{name:'הנמרים'});assert.equal(a.state.team.cash,10000);
 const advance=(round,phase,token=room.token)=>req(path+'/advance',{round,phase},token);
 assert.equal((await advance(0,'lobby',a.token))[0],403);
 const [,start]=await advance(0,'lobby');assert.equal(start.phase,'trade');assert.equal(start.duration,120);assert.ok(start.deadline>start.serverTime);
 assert.equal((await advance(0,'lobby'))[0],409);
 assert.equal((await req(path+'/trade',{id:'AAPL',side:'buy',quantity:100,round:1},a.token))[0],400);
 assert.equal((await req(path+'/trade',{id:'AAPL',side:'buy',quantity:50,round:1},a.token))[1].team.cash,0);
 assert.equal((await req(path+'/trade',{id:'RBLX',side:'buy',quantity:100,round:1},b.token))[1].team.cash,0);
 assert.equal((await req(path+'/ready',{round:1},a.token))[1].team.ready,true);
 assert.equal((await req(path+'/trade',{id:'AAPL',side:'sell',quantity:1,round:1},a.token))[0],400);
 const [,reveal]=await advance(1,'trade');assert.equal(reveal.phase,'reveal');assert.equal(reveal.deadline,null);assert.equal(reveal.teams[0].value,12000);assert.equal(reveal.teams[1].value,7500);assert.ok(reveal.news);
 assert.equal((await req(path))[1].team,null);
 assert.equal((await advance(1,'reveal'))[1].round,2);
 assert.equal((await req(path+'/trade',{id:'AAPL',side:'sell',quantity:10,round:2},a.token))[1].team.cash,2400);
 for(let i=2;i<=5;i++){const [,s]=await advance(i,'trade');assert.equal(s.round,i);if(i<5)await advance(i,'reveal');else assert.equal(s.phase,'finished');}
 assert.equal((await advance(5,'finished'))[0],400);
 for(const route of ['/','/player','/host','/dashboard']){const response=await fetch(base+route);assert.equal(response.status,200);assert.match(await response.text(),/lang="he" dir="rtl"/);}
 const app=await (await fetch(base+'/app.js')).text();assert.match(app,/requestFullscreen/);
}));
test('timer expires on server and rejects late trades',async()=>withServer(async(req)=>{
 const [,room]=await req('',{password,duration:15});const path='/'+room.code;
 const [,a]=await req(path+'/join',{name:'בדיקת שעון'});
 const [,s]=await req(path+'/advance',{round:0,phase:'lobby'},room.token);
 assert.equal(s.phase,'trade');assert.ok(s.deadline>s.serverTime);
 await new Promise(r=>setTimeout(r,Math.max(0,s.deadline-Date.now())+650));
 const [,state]=await req(path,undefined,a.token);assert.equal(state.phase,'reveal');assert.equal(state.deadline,null);
 assert.equal((await req(path+'/trade',{id:'AAPL',side:'buy',quantity:1,round:1},a.token))[0],400);
 assert.equal((await req(path+'/advance',{round:1,phase:'trade'},room.token))[0],409);
 const [,next]=await req(path+'/advance',{round:1,phase:'reveal'},room.token);assert.equal(next.phase,'trade');assert.equal(next.round,2);
}));
