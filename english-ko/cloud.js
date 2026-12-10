import {createFamilyAuthClient} from '../preview-v4/src/shared/sync/family-auth-client.js';
import {deriveFamilyCredentials,loadFamilyCode} from '../preview-v4/src/shared/family/family-code-credentials.js';
function integer(v){return Number.isSafeInteger(v)&&v>=0&&v<=10000000?v:0}
function summaryOf(s){
  const kinds=['match','spell','dictLetter','dictWord'],skills=kinds.map(()=>[0,0]),letters=Array.from({length:5},()=>[0,0]);
  for(const a of Array.isArray(s.records)?s.records:[]){const k=kinds.indexOf(a.kind);if(k<0||!Number.isInteger(a.i)||a.i<0||a.i>4||typeof a.correct!=='boolean')continue;skills[k][1]++;letters[a.i][1]++;if(a.correct){skills[k][0]++;letters[a.i][0]++;}}
  return {visits:integer(s.visits),started:integer(s.started),completed:integer(s.completed),attempts:integer(s.attempts),errors:integer(s.errors),skipped:integer(s.skipped),writing:Array.isArray(s.trace)?integer(s.trace.length):0,seconds:integer(s.timeSec),stage:s.run?.finished?6:(s.run&&Number.isInteger(s.run.stage)&&s.run.stage>=0&&s.run.stage<6?s.run.stage:-1),skills,letters};
}
function collectLatest(rows){
  const byDevice=new Map();
  const validPair=p=>Array.isArray(p)&&p.length===2&&p.every(x=>Number.isSafeInteger(x)&&x>=0&&x<=10000000)&&p[0]<=p[1];
  for(const row of Array.isArray(rows)?rows:[]){
    if(row?.learnerId!=='khaled'||row.skillId!=='english-ko-v1'||row.type!=='english-ko-device-progress-v1')continue;
    const p=row.payload;if(!p||p.v!==1||typeof p.device!=='string'||!/^[a-f0-9]{32}$/.test(p.device)||!Number.isSafeInteger(p.rev)||p.rev<1||!Number.isFinite(Date.parse(row.createdAt)))continue;
    const x=p.stats,keys=['visits','started','completed','attempts','errors','skipped','writing','seconds'];
    if(!x||!keys.every(k=>Number.isSafeInteger(x[k])&&x[k]>=0&&x[k]<=10000000)||x.completed>x.started||x.errors>x.attempts||!Number.isInteger(x.stage)||x.stage< -1||x.stage>6||!Array.isArray(x.skills)||x.skills.length!==4||!x.skills.every(validPair)||!Array.isArray(x.letters)||x.letters.length!==5||!x.letters.every(validPair))continue;
    const prev=byDevice.get(p.device);if(!prev||p.rev>prev.rev)byDevice.set(p.device,{rev:p.rev,at:row.createdAt,stats:x});
  }
  const values=[...byDevice.values()];const stats=summaryOf({});for(const {stats:x} of values){for(const k of ['visits','started','completed','attempts','errors','skipped','writing','seconds'])stats[k]+=x[k];for(const k of ['skills','letters'])x[k].forEach((p,i)=>{stats[k][i][0]+=p[0];stats[k][i][1]+=p[1]});}
  values.sort((a,b)=>Date.parse(b.at)-Date.parse(a.at));stats.stage=values[0]?.stats.stage??-1;
  return {devices:values.length,at:values[0]?.at||null,stats};
}
const B=window.englishKO, readonly=B.readonly, META='english-ko-cloud-meta-v1', CODE='english-ko-cloud-code-v1', TOKEN='english-ko-cloud-session-v1';
const skill='english-ko-v1',type='english-ko-device-progress-v1';
const read=(k,fallback)=>{try{return JSON.parse(localStorage.getItem(k)||'null')??fallback}catch{return fallback}};
const store=(k,v)=>{localStorage.setItem(k,JSON.stringify(v))};
let meta=read(META,{}),remembered=read(CODE,''),active=false,busy=false,timer=0,lastTry=0,report=null,message='لم يتم ربط حساب العائلة.',loggedIn=false,account='',polling=false;
const adapter={getItem(){return sessionStorage.getItem(TOKEN)},setItem(_k,v){sessionStorage.setItem(TOKEN,v)},removeItem(){sessionStorage.removeItem(TOKEN)}};
const auth=createFamilyAuthClient({storage:adapter});
function makeDevice(){return Array.from(crypto.getRandomValues(new Uint8Array(16)),v=>v.toString(16).padStart(2,'0')).join('')}
function status(s){message=s;const el=document.getElementById('koCloudStatus');if(el)el.textContent=s;const badge=document.getElementById('koCloudBadge');if(badge)badge.textContent=s}
function safeError(e){return e?.status===401?'رمز العائلة غير صحيح أو انتهت الجلسة.':e?.status===429?'محاولات كثيرة؛ جرّب لاحقًا.':e?.status===403?'الحساب لا يملك صلاحية حفظ تقدم خالد.':'تعذر الاتصال بالخدمة. التقدم محفوظ على الجهاز.'}
function persist(v){store(META,v);meta=v}
function ownerOK(email){return !meta.owner||meta.owner===email}
function connectView(){
  B.go('cloud');const saved=Boolean(loadFamilyCode()||remembered);
  B.app().innerHTML='<section class="card"><h2>'+(readonly?'متابعة خالد من جوالك':'ربط تدريب خالد بالعائلة')+'</h2><p id="koCloudStatus" role="status"></p><div id="koCloudForm"><p>استخدم رمز العائلة نفسه في مشروع تعليم العائلة. لا تحتاج حسابًا جديدًا.</p><label for="koCode">رمز العائلة (6 خانات)</label><input id="koCode" type="password" maxlength="6" autocapitalize="characters" autocomplete="off" placeholder="••••••" style="font-size:23px"><label style="display:flex;align-items:center;justify-content:center;gap:8px"><input id="koRemember" type="checkbox" '+(readonly?'':'checked')+' style="width:20px;min-height:20px;margin:0">تذكر الرمز على هذا الجهاز</label><button class="primary full" id="koLogin">ربط العائلة</button>'+(saved?'<button class="full" id="koSaved">استخدام الرمز المحفوظ</button>':'')+'</div><div id="koCloudActions" hidden><button class="primary full" id="koRefresh">تحديث النتائج</button><button class="full" id="koLogout">فصل الاتصال في هذه اللعبة</button></div><div id="koCloudReport"></div>'+(readonly?'':'<a class="btn full" style="display:block" href="?parent=1">رابط متابعة ولي الأمر</a><button class="full" onclick="home()">الرجوع للتدريب</button>')+'</section>';
  document.getElementById('koCloudStatus').textContent=message;
  document.getElementById('koLogin').onclick=()=>login(document.getElementById('koCode').value,document.getElementById('koRemember').checked);
  const el=document.getElementById('koSaved');if(el)el.onclick=()=>login(remembered||loadFamilyCode(),document.getElementById('koRemember').checked);
  document.getElementById('koRefresh').onclick=()=>refresh(true);
  document.getElementById('koLogout').onclick=disconnect;
  renderReport();
  if(loggedIn)refresh(false);
}
function renderReport(){
  const root=document.getElementById('koCloudReport');if(!root)return;
  document.getElementById('koCloudForm').hidden=loggedIn;document.getElementById('koCloudActions').hidden=!loggedIn;
  if(!loggedIn){root.textContent='';return}
  if(!report){root.textContent='لم تُقرأ النتائج بعد.';return}
  const s=report.stats,skillNames=['تمييز الحروف','ترتيب الكلمات','إملاء الحروف','إملاء الكلمات'],stageNames=['الاستماع','الكتابة','اختيار الحرف','ترتيب الكلمات','إملاء الحروف','إملاء الكلمات','مكتملة'];
  const total=s.skills.reduce((n,p)=>n+p[1],0),correct=s.skills.reduce((n,p)=>n+p[0],0),at=report.at?new Date(report.at).toLocaleString('ar-SA'):'لا توجد بيانات بعد';
  root.innerHTML='<hr><h3>نتائج جميع الأجهزة المرتبطة</h3><p class="muted">آخر نشاط وصل للخادم: '+at+' • الأجهزة: '+report.devices+'</p><div class="stats"><div><strong>'+s.visits+'</strong>الدخول</div><div><strong>'+s.started+'</strong>الجلسات</div><div><strong>'+s.completed+'</strong>المكتملة</div></div><p>المحاولات: '+s.attempts+' • الأخطاء: '+s.errors+' • غير مقاسة: '+s.skipped+'</p><p>صحيح أول مرة: '+correct+' / '+total+' • وقت التدريب: '+Math.round(s.seconds/60)+' دقيقة</p><p>آخر مرحلة: '+(stageNames[s.stage]||'لم يبدأ')+' • محاولات الكتابة: '+s.writing+'</p>'+s.skills.map((p,i)=>'<div class="metric"><div class="top"><b>'+skillNames[i]+'</b><small>'+(p[1]?p[0]+'/'+p[1]:'لم يُختبر')+'</small></div><div class="meter"><i style="width:'+(p[1]?Math.round(p[0]/p[1]*100):0)+'%"></i></div></div>').join('')+'<table><thead><tr><th>الحرف</th><th>صحيح أول مرة</th><th>مُقاسة</th></tr></thead><tbody>'+s.letters.map((p,i)=>'<tr><td dir="ltr">'+['K k','L l','M m','N n','O o'][i]+'</td><td>'+p[0]+'</td><td>'+p[1]+'</td></tr>').join('')+'</tbody></table><p class="muted">تتحدث النتائج كل 30 ثانية عند فتح هذه الصفحة واتصال جهاز التدريب. وقت التدريب تقديري من نشاط الشاشة.</p>';
}
async function login(value,remember,automatic=false){
  if(busy)return;busy=true;
  try{
    if(!/^[A-Za-z0-9]{6}$/.test(String(value||'').trim()))throw Error('bad_code');
    const credentials=await deriveFamilyCredentials(String(value).trim());
    if(!readonly&&!ownerOK(credentials.email)){status('هذا الجهاز مرتبط بعائلة أخرى؛ لم تُرسل أي نتائج.');return}
    status('جاري الاتصال بحساب العائلة...');
    const response=await auth.login(credentials.email,credentials.password);
    if(!response?.learners?.some(l=>l.slug==='khaled')){adapter.removeItem();throw Object.assign(Error('learner_not_owned'),{status:403})}
    account=credentials.email;loggedIn=true;active=!readonly;report=null;
    if(!readonly){if(!meta.owner||!meta.device)persist({...meta,owner:account,device:meta.device||makeDevice(),rev:meta.rev||0});}
    if(remember){store(CODE,credentials.code);remembered=credentials.code}else if(!automatic){localStorage.removeItem(CODE);remembered=''}
    const codeInput=document.getElementById('koCode');if(codeInput)codeInput.value='';
    status('تم تسجيل الدخول إلى حساب العائلة.');renderReport();
  }catch(e){loggedIn=false;active=false;account='';adapter.removeItem();status(e.message==='bad_code'?'اكتب رمز العائلة المكوّن من 6 أحرف أو أرقام.':safeError(e));renderReport()}
  finally{busy=false}
  if(loggedIn){if(!readonly)await flush();await refresh(false)}
}
async function disconnect(){
  active=false;loggedIn=false;account='';report=null;clearTimeout(timer);localStorage.removeItem(CODE);remembered='';
  try{await auth.logout()}catch{try{adapter.removeItem()}catch{}}
  status('تم فصل الاتصال. التقدم المحلي محفوظ.');renderReport();
}
async function flush(){
  if(readonly||!active||busy||!loggedIn||!ownerOK(account)||!meta.device||navigator.onLine===false)return;
  busy=true;lastTry=Date.now();
  try{
    const stats=summaryOf(B.read());const signature=JSON.stringify(stats);
    if(meta.sent===signature){status('تمت مزامنة تقدم خالد.');return}
    const rev=Math.max(Date.now(),integer(meta.rev)>0?meta.rev+1:(Number.isSafeInteger(meta.rev)?meta.rev+1:1));
    const sentAccount=account;
    persist({...meta,rev});
    await auth.request('/v1/sync/evidence',{method:'POST',body:{evidence:[{evidenceId:'ko-'+meta.device+'-'+rev,learnerId:'khaled',skillId:skill,type,createdAt:new Date().toISOString(),payload:{v:1,device:meta.device,rev,stats}}]}});
    if(active&&account===sentAccount){persist({...meta,sent:signature});status('تمت مزامنة تقدم خالد.')}
  }catch(e){if(e?.status===401){active=false;loggedIn=false;report=null;renderReport()}status(safeError(e))}
  finally{busy=false}
  if(active&&meta.sent!==JSON.stringify(summaryOf(B.read())))schedule();
}
function schedule(){if(!active||readonly)return;clearTimeout(timer);timer=setTimeout(()=>flush(),Math.max(1000,10000-(Date.now()-lastTry)))}
async function refresh(force=false){
  if(!loggedIn||polling)return;if(force&&!readonly)await flush();polling=true;
  try{
    const snap=await auth.request('/v1/sync/snapshot');report=collectLatest(snap?.evidence);status('آخر تحديث: '+new Date().toLocaleTimeString('ar-SA'));renderReport();
  }catch(e){if(e?.status===401){active=false;loggedIn=false;report=null;renderReport()}status(safeError(e))}
  finally{polling=false}
}
window.cloudPanel=connectView;window.englishKoSchedule=schedule;
if(readonly)connectView();
if(remembered)login(remembered,true,true);
else if(!readonly&&meta.owner&&loadFamilyCode())login(loadFamilyCode(),false,true);
window.addEventListener('online',()=>{if(!loggedIn&&remembered)login(remembered,true,true);else if(active)schedule();else if(loggedIn)refresh(false)});
document.addEventListener('visibilitychange',()=>{if(!document.hidden){if(active)schedule();if(loggedIn&&document.getElementById('koCloudReport'))refresh(false)}});
setInterval(()=>{if(active&&!busy&&meta.sent!==JSON.stringify(summaryOf(B.read())))schedule();if(!document.hidden&&loggedIn&&document.getElementById('koCloudReport'))refresh(false)},30000);
