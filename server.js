import http from 'node:http';
import { randomBytes, randomInt, createHash, timingSafeEqual } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync, renameSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import QRCode from 'qrcode';

const root = dirname(fileURLToPath(import.meta.url));
const dataFile = process.env.DATA_FILE || join(root, 'data', 'rooms.json');
const stocks = [
  {id:'AAPL',name:'אפל',icon:'📱',price:200,sector:'טלפונים ומחשבים'},
  {id:'RBLX',name:'רובלוקס',icon:'🎮',price:100,sector:'משחקים'},
  {id:'DIS',name:'דיסני',icon:'🎬',price:150,sector:'סרטים ופארקים'},
  {id:'NKE',name:'נייקי',icon:'👟',price:80,sector:'ספורט'},
  {id:'TSLA',name:'טסלה',icon:'🚗',price:250,sector:'רכבים חשמליים'},
  {id:'MCD',name:'מקדונלד׳ס',icon:'🍔',price:120,sector:'מסעדות'}
];
const rounds = [
  {title:'הפתעות בעולם הטכנולוגיה',news:[{id:'AAPL',text:'אפל משיקה טלפון חדש ומיליוני אנשים עומדים בתור.'},{id:'RBLX',text:'תקלה גדולה ברובלוקס: המשחק לא זמין במשך שבוע.'}],changes:[20,-25,5,-3,8,2]},
  {title:'הקיץ הגדול',news:[{id:'DIS',text:'סרט של דיסני שובר שיאי צפייה ברחבי העולם.'},{id:'NKE',text:'כוכב כדורגל חותם על שיתוף פעולה עם נייקי.'}],changes:[-5,8,22,15,-8,4]},
  {title:'תחרות והמצאות',news:[{id:'TSLA',text:'טסלה מציגה מכונית זולה במיוחד.'},{id:'MCD',text:'סערה גדולה מאלצת רשת מסעדות לסגור סניפים זמנית.'}],changes:[4,12,-5,2,30,-12]},
  {title:'ציפיות מול מציאות',news:[{id:'AAPL',text:'אפל מוכרת הרבה טלפונים, אבל פחות ממה שהמשקיעים ציפו.'},{id:'RBLX',text:'משחק חדש ברובלוקס הופך ללהיט עולמי.'}],changes:[-12,25,4,-6,-7,9]},
  {title:'יום סוער בבורסה',news:[{id:null,text:'חששות מהאטה כלכלית מובילים לירידות בשוק. לא כל החברות מגיבות באותה צורה.'},{id:'MCD',text:'מקדונלד׳ס מפתיעה עם מכירות גבוהות מהצפוי.'}],changes:[-9,-18,-8,-12,-20,7]}
];
const cashStart=10000;
const defaultSeconds=120;
const adminPassword=process.env.ADMIN_PASSWORD || randomBytes(16).toString('base64url');
if(!process.env.ADMIN_PASSWORD) console.log('Temporary admin password (set ADMIN_PASSWORD to make it permanent): '+adminPassword);
const hash=v=>createHash('sha256').update(v).digest();
const adminHash=hash(adminPassword);
const attempts=new Map();
function checkPassword(req,password){
  const now=Date.now(), ip=req.socket.remoteAddress+'|'+String(req.headers['x-forwarded-for']||'').split(',').pop().trim();
  if(attempts.size>1000)for(const [k,v] of attempts)if(v.until<now)attempts.delete(k);
  const entry=attempts.get(ip);
  if(entry&&entry.until>now&&entry.n>=8)throw err('יותר מדי ניסיונות. נסו שוב בעוד 5 דקות.',429);
  if(typeof password!=='string'||password.length>1024||!timingSafeEqual(hash(password),adminHash)){
    if(!entry||entry.until<=now)attempts.set(ip,{n:1,until:now+300000});else entry.n++;
    throw err('סיסמת המנחה שגויה',403);
  }
  attempts.delete(ip);
}
const rooms = new Map();
try { for(const [key,value] of Object.entries(JSON.parse(readFileSync(dataFile,'utf8')))) rooms.set(key,{duration:defaultSeconds,deadline:null,...value}); } catch(e) { if(e.code!=='ENOENT') throw e; }
function save(){mkdirSync(dirname(dataFile),{recursive:true});writeFileSync(dataFile+'.tmp',JSON.stringify(Object.fromEntries(rooms)));renameSync(dataFile+'.tmp',dataFile);}
const token=()=>randomBytes(24).toString('hex');
const err=(message,status=400)=>Object.assign(new Error(message),{status});
function createRoom(duration){if(!Number.isInteger(duration)||duration<15||duration>300)throw err('בחרו משך סבב של 15 עד 300 שניות');let code;do{code=String(randomInt(100000,1000000));}while(rooms.has(code));const room={code,admin:token(),phase:'lobby',round:0,prices:stocks.map(s=>s.price),previous:stocks.map(s=>s.price),teams:[],created:Date.now(),duration,deadline:null};rooms.set(code,room);save();return room;}
function getRoom(code){const r=rooms.get(code);if(!r)throw err('החדר לא נמצא. בדקו את הקוד.',404);return r;}
function value(r,t){return t.cash+t.holdings.reduce((v,q,i)=>v+q*r.prices[i],0);}
function view(r,t){expire(r);const event=['reveal','finished'].includes(r.phase)?rounds[r.round-1]:null;return {code:r.code,round:r.round,total:rounds.length,phase:r.phase,duration:r.duration,deadline:r.deadline,serverTime:Date.now(),stocks:stocks.map((s,i)=>({...s,price:r.prices[i],change:Math.round((r.prices[i]/r.previous[i]-1)*100)})),news:event?{title:event.title,items:event.news}:null,teams:r.teams.map(x=>({name:x.name,value:value(r,x),ready:x.ready})).sort((a,b)=>b.value-a.value),team:t?{name:t.name,cash:t.cash,holdings:t.holdings,value:value(r,t),ready:t.ready}:null};}
function team(r,auth){return r.teams.find(t=>t.token===auth);}
function host(r,auth){if(auth!==r.admin)throw err('אין הרשאת ניהול',403);}
function joinRoom(r,name){if(r.phase!=='lobby')throw err('המשחק כבר התחיל');name=String(name??'').trim().replace(/\s+/g,' ');if(!name||name.length>30)throw err('בחרו שם קבוצה עד 30 תווים');if(r.teams.length>=20)throw err('החדר מלא');if(r.teams.some(x=>x.name.toLowerCase()===name.toLowerCase()))throw err('שם הקבוצה כבר תפוס');const t={name,token:token(),cash:cashStart,holdings:stocks.map(()=>0),ready:false};r.teams.push(t);save();return t;}
function openTrade(r){r.phase='trade';r.deadline=Date.now()+r.duration*1000;r.teams.forEach(t=>t.ready=false);}
function reveal(r){r.previous=[...r.prices];r.prices=r.prices.map((p,i)=>Math.max(1,Math.round(p*(100+rounds[r.round-1].changes[i])/100)));r.phase=r.round===rounds.length?'finished':'reveal';r.deadline=null;}
function expire(r){if(r.phase==='trade'&&r.deadline&&Date.now()>=r.deadline){reveal(r);save();}}
function advance(r,b){expire(r);if(b.round!==r.round||b.phase!==r.phase)throw err('מצב המשחק השתנה. נסו שוב.',409);
if(r.phase==='lobby'){if(!r.teams.length)throw err('יש להמתין להצטרפות של לפחות קבוצה אחת');r.round=1;openTrade(r);}
else if(r.phase==='trade'){reveal(r);}
else if(r.phase==='reveal'){r.round++;openTrade(r);}else throw err('המשחק הסתיים');save();}
const clock=setInterval(()=>{for(const r of rooms.values())expire(r);},500);clock.unref();
function trade(r,t,b){expire(r);if(!t)throw err('יש להצטרף לקבוצה',403);if(r.phase!=='trade'||t.ready)throw err('המסחר סגור או שכבר אישרתם');if(b.round!==r.round)throw err('הסבב השתנה. נסו שוב.');const i=stocks.findIndex(s=>s.id===b.id);const q=b.quantity;if(i<0||!Number.isSafeInteger(q)||q<1||q>10000||!['buy','sell'].includes(b.side))throw err('פעולה לא תקינה');const cost=r.prices[i]*q;if(b.side==='buy'){if(cost>t.cash)throw err('אין מספיק מזומן');t.cash-=cost;t.holdings[i]+=q;}else{if(q>t.holdings[i])throw err('אין מספיק מניות למכירה');t.cash+=cost;t.holdings[i]-=q;}save();}
async function body(req){let s='';for await(const c of req){s+=c;if(s.length>8192)throw err('בקשה גדולה מדי',413);}try{return JSON.parse(s||'{}');}catch{throw err('בקשה לא תקינה');}}
function json(res,code,data){res.writeHead(code,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(data));}
const staticFiles={'/':'index.html','/player':'index.html','/host':'index.html','/dashboard':'index.html','/app.js':'app.js','/style.css':'style.css'};
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8'};
const server=http.createServer(async(req,res)=>{try{
  const path=new URL(req.url,'http://localhost').pathname;
  if(path==='/api/version'&&req.method==='GET')return json(res,200,{version:'2.0.0',features:['admin-password','qr','round-timer','fullscreen']});
  if(req.method==='GET'&&staticFiles[path]){const f=staticFiles[path];res.writeHead(200,{'Content-Type':mime[f.slice(f.lastIndexOf('.'))],'Cache-Control':'no-cache'});return res.end(readFileSync(join(root,'public',f)));}
  if(path==='/api/rooms'&&req.method==='POST'){const b=await body(req);checkPassword(req,b.password);const r=createRoom(b.duration??defaultSeconds);return json(res,201,{code:r.code,token:r.admin});}
  const m=path.match(/^\/api\/rooms\/(\d{6})(?:\/(join|trade|ready|advance|resume|qr))?$/);
  if(!m)throw err('לא נמצא',404);const r=getRoom(m[1]);const auth=(req.headers.authorization||'').replace(/^Bearer /,'');const t=team(r,auth);
  if(req.method==='GET'&&!m[2])return json(res,200,view(r,t));
  if(req.method==='GET'&&m[2]==='qr'){
    const origin=process.env.PUBLIC_BASE_URL||process.env.RENDER_EXTERNAL_URL||'http://'+req.headers.host;
    const url=new URL('/player?code='+r.code,origin);
    if(!['http:','https:'].includes(url.protocol))throw err('כתובת לא תקינה');
    const png=await QRCode.toBuffer(url.toString(),{type:'png',width:420,margin:3,errorCorrectionLevel:'M'});
    res.writeHead(200,{'Content-Type':'image/png','Cache-Control':'public, max-age=300'});return res.end(png);
  }
  if(req.method!=='POST')throw err('פעולה לא נתמכת',405);
  const b=await body(req);expire(r);
  if(m[2]==='resume'){checkPassword(req,b.password);return json(res,200,{code:r.code,token:r.admin});}
  if(m[2]==='join'){const x=joinRoom(r,b.name);return json(res,201,{token:x.token,state:view(r,x)});}
  if(m[2]==='trade')trade(r,t,b);
  else if(m[2]==='ready'){if(!t||r.phase!=='trade'||b.round!==r.round)throw err('לא ניתן לאשר כרגע');t.ready=true;save();}
  else if(m[2]==='advance'){host(r,auth);advance(r,b);}
  else throw err('פעולה לא נתמכת',405);
  return json(res,200,view(r,t));
}catch(e){if(!e.status)console.error(e);return json(res,e.status||500,{error:e.status?e.message:'אירעה שגיאה בשרת'});}});
server.listen(Number(process.env.PORT||3000),'0.0.0.0',()=>console.log('Stock game listening on '+server.address().port));
