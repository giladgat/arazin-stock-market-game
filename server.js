import http from 'node:http';
import { randomBytes, randomInt } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync, renameSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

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
const rooms = new Map();
try { for(const [key,value] of Object.entries(JSON.parse(readFileSync(dataFile,'utf8')))) rooms.set(key,value); } catch(e) { if(e.code!=='ENOENT') throw e; }
function save(){mkdirSync(dirname(dataFile),{recursive:true});writeFileSync(dataFile+'.tmp',JSON.stringify(Object.fromEntries(rooms)));renameSync(dataFile+'.tmp',dataFile);}
const token=()=>randomBytes(24).toString('hex');
const err=(message,status=400)=>Object.assign(new Error(message),{status});
function createRoom(){let code;do{code=String(randomInt(100000,1000000));}while(rooms.has(code));const room={code,admin:token(),phase:'lobby',round:0,prices:stocks.map(s=>s.price),previous:stocks.map(s=>s.price),teams:[],created:Date.now()};rooms.set(code,room);save();return room;}
function getRoom(code){const r=rooms.get(code);if(!r)throw err('החדר לא נמצא. בדקו את הקוד.',404);return r;}
function value(r,t){return t.cash+t.holdings.reduce((v,q,i)=>v+q*r.prices[i],0);}
function view(r,t){const event=['reveal','finished'].includes(r.phase)?rounds[r.round-1]:null;return {code:r.code,round:r.round,total:rounds.length,phase:r.phase,stocks:stocks.map((s,i)=>({...s,price:r.prices[i],change:Math.round((r.prices[i]/r.previous[i]-1)*100)})),news:event?{title:event.title,items:event.news}:null,teams:r.teams.map(x=>({name:x.name,value:value(r,x),ready:x.ready})).sort((a,b)=>b.value-a.value),team:t?{name:t.name,cash:t.cash,holdings:t.holdings,value:value(r,t),ready:t.ready}:null};}
function team(r,auth){return r.teams.find(t=>t.token===auth);}
function host(r,auth){if(auth!==r.admin)throw err('אין הרשאת ניהול',403);}
function joinRoom(r,name){if(r.phase!=='lobby')throw err('המשחק כבר התחיל');name=String(name??'').trim().replace(/\s+/g,' ');if(!name||name.length>30)throw err('בחרו שם קבוצה עד 30 תווים');if(r.teams.length>=20)throw err('החדר מלא');if(r.teams.some(x=>x.name.toLowerCase()===name.toLowerCase()))throw err('שם הקבוצה כבר תפוס');const t={name,token:token(),cash:cashStart,holdings:stocks.map(()=>0),ready:false};r.teams.push(t);save();return t;}
function advance(r){if(r.phase==='lobby'){if(!r.teams.length)throw err('יש להמתין להצטרפות של לפחות קבוצה אחת');r.round=1;r.phase='trade';}
else if(r.phase==='trade'){r.previous=[...r.prices];r.prices=r.prices.map((p,i)=>Math.max(1,Math.round(p*(100+rounds[r.round-1].changes[i])/100)));r.phase=r.round===rounds.length?'finished':'reveal';}
else if(r.phase==='reveal'){r.round++;r.phase='trade';r.teams.forEach(t=>t.ready=false);}else throw err('המשחק הסתיים');save();}
function trade(r,t,b){if(!t)throw err('יש להצטרף לקבוצה',403);if(r.phase!=='trade'||t.ready)throw err('המסחר סגור או שכבר אישרתם');if(b.round!==r.round)throw err('הסבב השתנה. נסו שוב.');const i=stocks.findIndex(s=>s.id===b.id);const q=b.quantity;if(i<0||!Number.isSafeInteger(q)||q<1||q>10000||!['buy','sell'].includes(b.side))throw err('פעולה לא תקינה');const cost=r.prices[i]*q;if(b.side==='buy'){if(cost>t.cash)throw err('אין מספיק מזומן');t.cash-=cost;t.holdings[i]+=q;}else{if(q>t.holdings[i])throw err('אין מספיק מניות למכירה');t.cash+=cost;t.holdings[i]-=q;}save();}
async function body(req){let s='';for await(const c of req){s+=c;if(s.length>8192)throw err('בקשה גדולה מדי',413);}try{return JSON.parse(s||'{}');}catch{throw err('בקשה לא תקינה');}}
function json(res,code,data){res.writeHead(code,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(data));}
const staticFiles={'/':'index.html','/player':'index.html','/host':'index.html','/dashboard':'index.html','/app.js':'app.js','/style.css':'style.css'};
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8'};
const server=http.createServer(async(req,res)=>{try{
  const path=new URL(req.url,'http://localhost').pathname;
  if(req.method==='GET'&&staticFiles[path]){const f=staticFiles[path];res.writeHead(200,{'Content-Type':mime[f.slice(f.lastIndexOf('.'))],'Cache-Control':'no-cache'});return res.end(readFileSync(join(root,'public',f)));}
  if(path==='/api/rooms'&&req.method==='POST'){const r=createRoom();return json(res,201,{code:r.code,token:r.admin});}
  const m=path.match(/^\/api\/rooms\/(\d{6})(?:\/(join|trade|ready|advance))?$/);
  if(!m)throw err('לא נמצא',404);const r=getRoom(m[1]);const auth=(req.headers.authorization||'').replace(/^Bearer /,'');const t=team(r,auth);
  if(req.method==='GET'&&!m[2])return json(res,200,view(r,t));
  if(req.method!=='POST')throw err('פעולה לא נתמכת',405);
  const b=await body(req);
  if(m[2]==='join'){const x=joinRoom(r,b.name);return json(res,201,{token:x.token,state:view(r,x)});}
  if(m[2]==='trade')trade(r,t,b);
  else if(m[2]==='ready'){if(!t||r.phase!=='trade'||b.round!==r.round)throw err('לא ניתן לאשר כרגע');t.ready=true;save();}
  else if(m[2]==='advance'){host(r,auth);advance(r);}
  else throw err('פעולה לא נתמכת',405);
  return json(res,200,view(r,t));
}catch(e){if(!e.status)console.error(e);return json(res,e.status||500,{error:e.status?e.message:'אירעה שגיאה בשרת'});}});
server.listen(Number(process.env.PORT||3000),'0.0.0.0',()=>console.log('Stock game listening on '+server.address().port));
