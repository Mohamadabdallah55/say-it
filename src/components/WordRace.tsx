import { PartySetup, PartyHeader, Option, Launch } from './PartyControls';
import {useEffect,useRef,useState} from 'react';
import QRCode from 'qrcode';
import {Check,Copy,Flag,Link2,Plus,Trophy,Users,X} from 'lucide-react';
import {DEFAULT_WORD_CONFIG,DEFAULT_COLUMNS,validAnswer, type WordConfig,type Cell} from '../game/wordRace';

type Player={id:string;name:string;score:number;removed:boolean;online:boolean;filled:number;finished:boolean;away?:boolean;awayMs?:number;awayCount?:number};
type Game={phase:'letter'|'write'|'review'|'scores'|'final';index:number;total:number;letter:string;deadline:number|null;stopper:string|null;selector:string;available:string[];own:string[];ownSeq:number;column:number;cells?:Record<string,Cell[]>;objections?:{player:string;target:string;column:number}[];detail?:Record<string,number[]>;points?:Record<string,number>;roundPoints?:Record<string,number>;penalty?:boolean};
type Room={code:string;me:string;host:string;players:Player[];config:WordConfig;revision:number;serverNow:number;game:Game|null};
type Session={code:string;token:string};
const KEY='yh-word-session-v1';
const DRAFT_KEY='yh-word-draft-v1';
function restoreDraft(key:string):{row:string[];dirty:boolean}|null{try{const d=JSON.parse(sessionStorage.getItem(DRAFT_KEY)||'null');return d?.key===key&&Array.isArray(d.row)&&d.row.every((v:unknown)=>typeof v==='string')?d:null;}catch{return null;}}
function cacheDraft(key:string,row:string[],dirty:boolean){try{sessionStorage.setItem(DRAFT_KEY,JSON.stringify({key,row,dirty}));}catch{}}
const panel='party-panel word-panel rounded-3xl p-4 sm:p-6 space-y-4';
const button='word-button rounded-xl px-4 py-3 font-black disabled:opacity-40';
const gold=button+' word-gold';
const field='w-full min-w-0 rounded-xl border-2 border-[#243359] bg-white p-3 font-bold';
function cached():Session|null{try{return JSON.parse(sessionStorage.getItem(KEY)||'null');}catch{return null;}}
function store(s:Session|null){try{s?sessionStorage.setItem(KEY,JSON.stringify(s)):sessionStorage.removeItem(KEY);}catch{}}
class ApiError extends Error{constructor(message:string,public status:number){super(message);}}
async function api(path:string,body?:unknown,s?:Session){
 const res=await fetch('/api/words'+path,{method:body===undefined?'GET':'POST',cache:'no-store',signal:AbortSignal.timeout(10000),headers:{'Content-Type':'application/json',...(s?{'X-Word-Token':s.token}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 const data=await res.json();if(!res.ok)throw new ApiError(data.error||'تعذر الاتصال.',res.status);return data;
}
export function WordRace({onBack}:{onBack:()=>void}){
 const initial=new URLSearchParams(window.location.search).get('join')||'';
 const [session,setSession]=useState<Session|null>(()=>{const s=cached();return s&&(!initial||s.code===initial.toUpperCase())?s:null;});
 const [room,setRoom]=useState<Room|null>(null),[mode,setMode]=useState<'create'|'join'>(initial?'join':'create'),[name,setName]=useState(''),[code,setCode]=useState(initial);
 const [config,setConfig]=useState<WordConfig>(()=>({...DEFAULT_WORD_CONFIG,columns:[...DEFAULT_COLUMNS]}));
 const [custom,setCustom]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false),[saving,setSaving]=useState(false),[connected,setConnected]=useState(true),[rules,setRules]=useState(()=>new URLSearchParams(window.location.search).get('rules')==='1');
 const [draft,setDraft]=useState<string[]>([]),[saved,setSaved]=useState(true),[clock,setClock]=useState(Date.now()),[offset,setOffset]=useState(0),[merge,setMerge]=useState<string|null>(null),[qr,setQr]=useState(''),[copied,setCopied]=useState(false);
 const pending=useRef(false),generation=useRef(0),queuedFinish=useRef(false),draftRef=useRef<string[]>([]),seq=useRef(0),dirty=useRef(false),keyRef=useRef(''),live=useRef<Room|null>(null),fields=useRef<(HTMLInputElement|null)[]>([]);
 const game=room?.game,host=!!room&&room.host===room.me,me=room?.players.find(p=>p.id===room.me);
 const canSelectLetter=!!room&&!!game&&(room.me===game.selector||(host&&!room.players.some(p=>p.id===game.selector&&p.online)));
 const receive=(r:Room)=>{if(live.current&&live.current.code===r.code&&r.revision<live.current.revision)return;live.current=r;setRoom(r);setClock(Date.now());setOffset(r.serverNow-Date.now());setConnected(true);const g=r.game,key=g?r.code+':'+r.me+':'+g.index:'';if(g&&key!==keyRef.current){queuedFinish.current=false;keyRef.current=key;const local=restoreDraft(key);const recover=!!local?.dirty&&g.phase==='write'&&!r.players.find(p=>p.id===r.me)?.finished&&local.row.length===g.own.length;const row=recover?local!.row:[...g.own];draftRef.current=row;setDraft(row);seq.current=g.ownSeq;dirty.current=recover;setSaved(!recover);cacheDraft(key,row,recover);}else if(g){seq.current=Math.max(seq.current,g.ownSeq);}};
 useEffect(()=>{store(session);if(!session)return;let cancelled=false,fetching=false;const pull=async()=>{if(cancelled||fetching||pending.current)return;fetching=true;try{const r=await api('/'+session.code,undefined,session);if(!cancelled)receive(r);}catch(e){if(!cancelled){setConnected(false);if(e instanceof ApiError&&[403,404].includes(e.status)){setError(e.message);generation.current++;queuedFinish.current=false;setSession(null);setRoom(null);live.current=null;}}}finally{fetching=false;}};void pull();const timer=window.setInterval(pull,1400);window.addEventListener('online',pull);return()=>{cancelled=true;window.clearInterval(timer);window.removeEventListener('online',pull);};},[session]);
 useEffect(()=>{if(game?.phase!=='write'||!session)return;
 const report=()=>{void fetch('/api/words/'+session.code+'/presence',{method:'POST',keepalive:true,headers:{'Content-Type':'application/json','X-Word-Token':session.token},body:JSON.stringify({index:game.index,visible:!document.hidden})}).catch(()=>{});};
 report();document.addEventListener('visibilitychange',report);return()=>document.removeEventListener('visibilitychange',report);
 },[game?.phase,game?.index,session]);
 useEffect(()=>{if(game?.phase!=='write')return;const timer=window.setInterval(()=>setClock(Date.now()),200);return()=>window.clearInterval(timer);},[game?.phase]);
 const remaining=game?.deadline?Math.max(0,Math.ceil((game.deadline-clock-offset)/1000)):0;
 const invite=room?window.location.origin+'/?words=1&join='+room.code:'';
 useEffect(()=>{let cancelled=false;if(invite&&!game){QRCode.toDataURL(invite,{width:176,margin:1}).then(v=>{if(!cancelled)setQr(v);}).catch(()=>{});}return()=>{cancelled=true;};},[invite,!!game]);
 useEffect(()=>{setMerge(null);},[game?.index,game?.column,game?.phase]);
 async function action(type:string,data:Record<string,unknown>={}){
  const r=live.current;if(!session||!r||pending.current)return false;
  const requestGeneration=generation.current;
  pending.current=true;if(type==='save')setSaving(true);else setBusy(true);setError('');
  const body={action:type,actionId:crypto.randomUUID(),index:r.game?.index,phase:r.game?.phase,...data};
  try{let result;try{result=await api('/'+session.code+'/action',body,session);}catch(e){if(e instanceof ApiError)throw e;result=await api('/'+session.code+'/action',body,session);}if(requestGeneration!==generation.current)return false;receive(result);return true;}
  catch(e){if(requestGeneration!==generation.current)return false;if(type!=='save')setError(e instanceof Error?e.message:'تعذر تنفيذ الإجراء.');if(!(e instanceof ApiError))setConnected(false);return false;}
  finally{pending.current=false;if(type==='save')setSaving(false);else setBusy(false);}
 }
 const save=async()=>{const r=live.current;if(!dirty.current||pending.current||!connected||r?.game?.phase!=='write'||r.players.find(p=>p.id===r.me)?.finished)return;const row=[...draftRef.current],n=++seq.current,key=keyRef.current;const ok=await action('save',{row,seq:n});if(ok&&key===keyRef.current&&draftRef.current.every((v,i)=>v===row[i])){dirty.current=false;setSaved(true);cacheDraft(keyRef.current,row,false);}if(queuedFinish.current&&key===keyRef.current){queuedFinish.current=false;void finish();}};
 useEffect(()=>{if(game?.phase!=='write'||!session)return;const timer=window.setInterval(()=>void save(),250);return()=>window.clearInterval(timer);},[game?.phase,session,connected]);
 function change(i:number,v:string){const row=[...draftRef.current];row[i]=v.slice(0,100);draftRef.current=row;setDraft(row);dirty.current=true;setSaved(false);cacheDraft(keyRef.current,row,true);}
 async function finish(){const current=live.current?.game;if(current?.phase!=='write'||!draftRef.current.every(v=>validAnswer(v,current.letter)))return;if(pending.current){queuedFinish.current=true;return;}const ok=await action('finish',{row:[...draftRef.current],seq:++seq.current});if(ok){dirty.current=false;setSaved(true);cacheDraft(keyRef.current,draftRef.current,false);}}
 async function enter(){if(pending.current)return;setBusy(true);setError('');pending.current=true;try{const r=await api(mode==='create'?'/create':'/join',{name,config,code});receive(r);setSession({code:r.code,token:r.token});}catch(e){setError(e instanceof Error?e.message:'تعذر فتح الغرفة.');}finally{pending.current=false;setBusy(false);}}
 function leave(){if(room&&!window.confirm('مغادرة الغرفة على هذا الجهاز؟'))return;generation.current++;queuedFinish.current=false;store(null);try{sessionStorage.removeItem(DRAFT_KEY);}catch{}setSession(null);setRoom(null);live.current=null;keyRef.current='';setError('');setConnected(true);}
 const toggle=(c:string)=>setConfig(old=>({...old,columns:old.columns.includes(c)?old.columns.filter(x=>x!==c):[...old.columns,c].slice(0,10)}));
 const label=(id:string)=>room?.players.find(p=>p.id===id)?.name??'لاعب';
 const col=game?.column??0,reviewRows=room?.players.filter(p=>game?.cells?.[p.id])??[];
 return <div data-phase={game?.phase} className="party-game word-game min-h-screen p-3 sm:p-6" dir="rtl"><main className={'mx-auto space-y-4 '+(game?'max-w-3xl':'max-w-5xl')}>
  <PartyHeader game="words" compact={!!room||!!session} rules={rules} onRules={()=>setRules(x=>!x)}
    onBack={()=>{if(!room||window.confirm('العودة إلى ساحة الألعاب؟'))onBack();}}/>
  {rules&&<section className={panel}><h2 className="font-black text-xl">القواعد</h2><p>من لاعبين إلى 12. اختاروا الأعمدة والحرف، واكتبوا إجابة في كل خانة. أول لاعب يكمل السطر يوقف الجولة بعد خمس ثوانٍ، أو ينتهي المؤقت.</p><p>الإجابة الصحيحة غير المكررة 10، والمكررة 5، والخاطئة أو الفارغة 0. إن فُعّلت مكافأة الانفراد فالإجابة الصحيحة الوحيدة في العمود 20. المضيف يراجع الإجابات ويحل الاعتراضات ويعتمد النقاط.</p><p>أ، إ، آ تعامل كالألف. «ال» تُحسب ألفًا. لا يتكرر الحرف حتى تنتهي الحروف المتاحة. الغرف خاصة برمز دعوة. عند مغادرة تبويب اللعبة أثناء الكتابة، يظهر مؤشر بعد ثلاث ثوانٍ، ولا يُستخدم كدليل تلقائي على الغش.</p></section>}
  {error&&<p role="alert" className="rounded-xl bg-red-50 border-2 border-red-700 p-3 text-red-900 font-bold">{error}<button className="float-left" onClick={()=>setError('')} aria-label="إغلاق"><X size={18}/></button></p>}
  {!connected&&session&&<p role="status" className="rounded-xl bg-amber-100 p-3 font-bold">انقطع الاتصال، نحاول استعادته. الكتابة تبقى على جهازك حتى يعود الاتصال.</p>}
  {session&&!room&&<section className={panel}><p>جاري استعادة الغرفة…</p><button className={button} onClick={leave}>إلغاء</button></section>}
  {!room&&!session&&<PartySetup title="غرفة اللعب" joining={mode==='join'}>
    <section className="party-box" key="players">

      <div className="party-options">
        <Option selected={mode==='create'} label="أنشئ غرفة" onClick={()=>setMode('create')}/>
        <Option selected={mode==='join'} label="انضم برمز" onClick={()=>setMode('join')}/>
      </div>
      <label>اسمك المستعار
        <input className={field} maxLength={24} value={name} onChange={e=>setName(e.target.value)} placeholder="اسم اللاعب"/>
      </label>
      {mode==='join' ? <label>رمز الغرفة
        <input dir="ltr" className={field} value={code} maxLength={10} onChange={e=>setCode(e.target.value.toUpperCase())}/>
      </label> : <>
        <h3>خانات الإجابة <small dir="ltr">{config.columns.length} / 10</small></h3>
        <div className="party-options word-columns">
          {[...new Set([...DEFAULT_COLUMNS,...config.columns])].map(c=>
            <Option mark key={c} selected={config.columns.includes(c)} label={c} onClick={()=>toggle(c)}/>)}
        </div>
        <form className="party-row" onSubmit={e=>{
          e.preventDefault();
          if (!custom.trim() || config.columns.length>=10) return;
          if (!config.columns.includes(custom.trim())) toggle(custom.trim());
          setCustom('');
        }}>
          <input className={field} placeholder="عمود من اختيارك" aria-label="عمود من اختيارك" value={custom} maxLength={24} onChange={e=>setCustom(e.target.value)}/>
          <button disabled={!custom.trim()||config.columns.length>=10} aria-label="إضافة عمود"><Plus size={19}/></button>
        </form>
        {config.columns.length<2&&<p role="status">اختَر خانتين على الأقل.</p>}
      </>}
      <p>شارك رمز الغرفة مع الأشخاص الذين تعرفهم فقط.</p>
    </section>
    {mode==='create'&&<section className="party-box" key="settings">

      <h3>اختيار الحرف</h3>
      <div className="party-options">
        <Option selected={config.selection==='turn'} label="بالتناوب" onClick={()=>setConfig({...config,selection:'turn'})}/>
        <Option selected={config.selection==='random'} label="عشوائي" onClick={()=>setConfig({...config,selection:'random'})}/>
      </div>
      <h3>عدد الجولات <small>حرف لكل لاعب في الجولة</small></h3>
      <div className="party-options">{[1,2,3].map(n=><Option key={n} selected={config.cycles===n} label={String(n)} onClick={()=>setConfig({...config,cycles:n})}/>)}</div>
      <h3>وقت الحرف</h3>
      <div className="party-options">{[30,60,90,120,180].map(n=><Option key={n} selected={config.seconds===n} label={n+' ث'} onClick={()=>setConfig({...config,seconds:n})}/>)}</div>
      <label className="party-switch">مكافأة الانفراد · 20 نقطة<input type="checkbox" checked={config.soloBonus} onChange={e=>setConfig({...config,soloBonus:e.target.checked})}/></label>
      <label className="party-switch">تفعيل الحروف الصعبة<input type="checkbox" checked={config.allLetters} onChange={e=>setConfig({...config,allLetters:e.target.checked})}/></label>
    </section>}
    <Launch summary="من لاعبين إلى 12 لاعبًا" disabled={busy||!name.trim()||(mode==='create'?config.columns.length<2:!code.trim())}
      onClick={enter} label={busy?'جاري الاتصال…':mode==='create'?'أنشئ الغرفة':'انضم'}/>
  </PartySetup>}
  {room&&!game&&<section className={panel}><h2 className="text-2xl font-black">غرفة الانتظار</h2><div className="flex flex-wrap items-center justify-center gap-4"><div className="text-center"><p>رمز الغرفة</p><strong className="text-3xl tracking-widest" dir="ltr">{room.code}</strong></div>{qr&&<img src={qr} alt="رمز QR للانضمام للغرفة" width={176} height={176} className="rounded-xl border-2 border-[#243359]"/>}</div><input className={field} readOnly value={invite} dir="ltr"/><button className={button} onClick={async()=>{try{await navigator.clipboard.writeText(invite);setCopied(true);}catch{setError('انسخ الرابط الظاهر.');}}}><Copy size={16} className="inline ml-2"/>{copied?'تم النسخ':'انسخ رابط الدعوة'}</button><h3 className="font-black"><Users size={18} className="inline ml-2"/>اللاعبون <bdi dir="ltr">{room.players.length}/12</bdi></h3>{room.players.map(p=><div key={p.id} className="flex items-center justify-between rounded-xl bg-white p-3"><b>{p.name}{p.id===room.host?' · المضيف':''}</b><span>{p.online?'متصل':'غير متصل'}</span></div>)}{host?<button className={gold+' w-full'} disabled={busy||room.players.filter(p=>!p.removed).length<2} onClick={()=>action('start')}>ابدأ المباراة</button>:<p>بانتظار المضيف.</p>}<button className={button} onClick={leave}>مغادرة الغرفة</button></section>}
  {room&&game&&<><div className="party-round flex flex-wrap items-center justify-between gap-2 font-black"><span className="word-chip">الحرف <bdi dir="ltr">{game.index} / {game.total}</bdi></span><span className="word-chip">الجولة <bdi dir="ltr">{Math.ceil(game.index/room.players.length)} / {room.config.cycles}</bdi></span></div>
   {game.phase==='letter'&&<section className={panel}><h2 className="text-center font-black text-2xl">دور {label(game.selector)} لاختيار الحرف</h2><div className="letter-pool grid grid-cols-5 sm:grid-cols-7 gap-2">{game.available.map((l,i)=><button key={l} style={{animationDelay:i*16+"ms"}} className={gold+' text-2xl'} disabled={busy||!connected||!canSelectLetter} onClick={()=>action('letter',{letter:l})}>{l}</button>)}</div></section>}
   {game.phase==='write'&&<div className="word-live"><section className={panel}><div className="flex items-center justify-between"><span className="word-letter" key={game.letter}>{game.letter}</span><div className="text-left"><p className="text-xs font-bold">{game.stopper?'انتهى '+label(game.stopper)+' من الكتابة':'الوقت المتبقي'}</p><strong className={'text-4xl tabular-nums '+(remaining<=10?'text-red-700':'')}>{Math.floor(remaining/60)}:{String(remaining%60).padStart(2,'0')}</strong></div></div><progress className="party-progress" data-urgent={remaining<=10} aria-label="الوقت المتبقي" value={remaining} max={room.config.seconds}/><div className="grid grid-cols-1 sm:grid-cols-2 gap-3">{room.config.columns.map((c,i)=><label key={c} className="word-slot font-black" data-filled={validAnswer(draft[i]??"",game.letter)}>{c}<input ref={el=>{fields.current[i]=el;}} aria-invalid={!!draft[i]?.trim()&&!validAnswer(draft[i],game.letter)} className={field+' mt-1'} value={draft[i]??''} maxLength={100} disabled={!!me?.finished||remaining===0} autoComplete="off" placeholder={'كلمة بحرف '+game.letter} onChange={e=>change(i,e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();fields.current[i+1]?.focus();}}}/></label>)}</div><div className="flex justify-between text-sm font-bold"><span><bdi dir="ltr">{draft.filter(x=>validAnswer(x,game.letter)).length}/{room.config.columns.length}</bdi> خانات بالحرف المطلوب</span><span>{saved?'محفوظ':!connected?'بانتظار الاتصال':saving?'جاري الحفظ…':'لم يُحفظ بعد'}</span></div><button className={gold+' w-full text-xl'} disabled={busy||!connected||!!me?.finished||remaining===0||draft.length!==room.config.columns.length||!draft.every(v=>validAnswer(v,game.letter))} onClick={finish}>{me?.finished?'تم تسليم إجاباتك':'خلصت!'}</button>{host&&<button className={button} disabled={busy} onClick={()=>{if(window.confirm('إنهاء الكتابة للجميع الآن؟'))void action('stop');}}>إنهاء الوقت</button>}</section>
    <section className={panel+" word-standings"}><h3 className="font-black">تقدّم اللاعبين</h3>{room.players.filter(p=>!p.removed).map(p=><div key={p.id} className="flex items-center gap-2"><b className="flex-1">{p.name}{p.away&&<span className="mr-1 text-xs text-red-700">خارج اللعبة الآن</span>}{!p.away&&!!p.awayCount&&<span className={'mr-1 text-xs '+((p.awayMs??0)>=10000?'text-red-700':'text-amber-700')}>غادر {p.awayCount} · {Math.floor((p.awayMs??0)/1000)} ث</span>}</b><div className="flex gap-1">{room.config.columns.map((_,i)=><span key={i} className={'w-3 h-3 rounded-sm '+(i<p.filled?'bg-emerald-500':'bg-slate-200')}/>)}</div><span className="text-xs">{p.finished?'سلّم':p.filled+'/'+room.config.columns.length}</span></div>)}</section></div>}
   {game.phase==='review'&&<section className={panel}><div className="flex justify-between items-center"><h2 className="text-2xl font-black">التصحيح: {room.config.columns[col]}</h2><span className="word-letter text-xl">{game.letter}</span></div><div className="flex flex-wrap gap-2">{room.config.columns.map((c,i)=><button key={c} className={button+(col===i?' word-gold':'')} disabled={!host||busy} onClick={()=>action('column',{column:i})}>{c}</button>)}</div><p className="text-sm">التطابق والحرف محسوبان آليًا. المضيف يتأكد من صحة المعنى. مغادرة الصفحة ليست دليلًا على الغش ولا تخصم نقاطًا تلقائيًا.</p>{reviewRows.map(p=>{const cell=game.cells![p.id][col],objections=game.objections?.filter(o=>o.target===p.id&&o.column===col)??[];return <div key={p.id} className="word-review rounded-2xl p-3 space-y-2"><div className="flex items-center justify-between gap-2"><span className="text-xs font-bold">{p.name}{!!p.awayCount&&<small className="block text-amber-700">غادر {p.awayCount} · {Math.floor((p.awayMs??0)/1000)} ث</small>}</span><strong className={'text-xl '+(!cell.accepted?'line-through text-slate-500':'')}>{cell.text||'—'}</strong><b className="word-score">{game.detail?.[p.id]?.[col]??0}</b></div>{objections.length>0&&<p className="text-red-700 text-sm font-bold">{objections.length} اعتراض · {objections.map(o=>label(o.player)).join('، ')}</p>}<div className="flex flex-wrap gap-2">{host?<><button className={button} disabled={busy||!cell.text} onClick={()=>action('accept',{target:p.id,column:col,accepted:true})}><Check size={15} className="inline"/> قبول</button><button className={button} disabled={busy} onClick={()=>action('accept',{target:p.id,column:col,accepted:false})}>رفض</button><button className={button+(merge===p.id?' word-gold':'')} disabled={busy||!cell.text} onClick={()=>{if(merge&&merge!==p.id){void action('merge',{target:merge,other:p.id,column:col});setMerge(null);}else setMerge(merge===p.id?null:p.id);}}><Link2 size={15} className="inline"/> {merge&&merge!==p.id?'طابق معها':'مطابقة'}</button><button className={button} disabled={busy||!cell.text} onClick={()=>action('split',{target:p.id,column:col})}>فصل</button></>:p.id!==room.me&&<button className={button} disabled={busy||objections.some(o=>o.player===room.me)} onClick={()=>action('object',{target:p.id,column:col})}><Flag size={15} className="inline"/> اعتراض</button>}</div></div>;})}{host&&<><div className="flex gap-2">{col>0&&<button className={button} onClick={()=>action('column',{column:col-1})}>السابق</button>}{col<room.config.columns.length-1&&<button className={gold+' flex-1'} onClick={()=>action('column',{column:col+1})}>العمود التالي</button>}</div>{game.stopper&&<label className="flex gap-2"><input type="checkbox" checked={!!game.penalty} onChange={e=>action('penalty',{enabled:e.target.checked})}/> خصم 20 من {label(game.stopper)} إذا ثبتت إجابات غير جادة</label>}<button className={gold+' w-full'} disabled={busy||!!game.objections?.length} onClick={()=>{if(window.confirm('اعتماد نقاط هذا الحرف؟'))void action('finalize');}}>اعتماد النقاط</button></>}</section>}
   {['scores','final'].includes(game.phase)&&<section className={panel+' text-center'}><Trophy className="mx-auto text-[#bf850a]" size={46}/><h2 className="text-3xl font-black">{game.phase==='final'?'أبطال هات كلمة':'ترتيب اللاعبين'}</h2>{room.players.slice().sort((a,b)=>b.score-a.score).map((p,_,ranking)=><div key={p.id} style={{animationDelay:_*55+"ms"}} className="party-rank" data-leading={p.score===ranking[0].score}><span>{ranking.findIndex(row=>row.score===p.score)+1}</span><b className="flex-1 text-right">{p.name}{p.removed?' (غادر)':''}</b>{game.phase==='scores'&&<span className="text-sm" dir="ltr">{(game.roundPoints?.[p.id]??0)>0?"+":""}{game.roundPoints?.[p.id]??0}</span>}<strong>{p.score} نقطة</strong></div>)}{host&&game.phase==='scores'&&<button className={gold+' w-full'} disabled={busy} onClick={()=>action('next')}>{game.index>=game.total?'النتيجة النهائية':'الحرف التالي'}</button>}{game.phase==='final'&&<button className={gold+' w-full'} onClick={leave}>مباراة جديدة</button>}</section>}
   {host&&['letter','write','scores'].includes(game.phase)&&room.players.filter(p=>!p.removed).length>2&&room.players.some(p=>!p.online&&!p.removed&&p.id!==room.me)&&<section className={panel}><h3 className="font-black">اللاعبون غير المتصلين</h3>{room.players.filter(p=>!p.online&&!p.removed&&p.id!==room.me).map(p=><button key={p.id} className={button} onClick={()=>{if(window.confirm('إخراج '+p.name+' مع حفظ نقاطه؟'))void action('remove',{target:p.id});}}>إخراج {p.name}</button>)}</section>}
   <button className={button+" party-leave"} onClick={leave}>مغادرة المباراة</button>
  </>}
 </main></div>;
}
