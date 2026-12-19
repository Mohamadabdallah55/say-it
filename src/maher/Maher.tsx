import {useEffect,useRef,useState} from 'react';
import {ArrowRight,Volume2,VolumeX,Undo2,BookOpen,X,PanelLeft,QrCode,Smartphone,ChevronLeft,RotateCcw} from 'lucide-react';
import {FullscreenButton} from '../components/arena/FullscreenButton';
import {advance,create,segments,type Action,type Match} from './engine';
import {Desk,Stage} from './Studio';
import {Emblem} from './Emblem';
import {useJudge,type Command} from './useJudge';
import {Theater,Finale} from './Theater';
import './maher.css';
import './broadcast.css';
import './cinema.css';
import {Opening,Resume} from './Opening';

const saveKey='maher.match.1';
function restore():Match|null{
  try{return JSON.parse(localStorage.getItem(saveKey)||'null')}catch{return null}
}
const num=(i:number)=>i.toLocaleString('ar-EG');

function Setup({start}:{start:(names:Match['names'])=>void}){
  return <form className="mj-setup" onSubmit={e=>{
    e.preventDefault();
    const fields=new FormData(e.currentTarget);
    start([String(fields.get('first')).trim()||'المتسابق الأول',String(fields.get('second')).trim()||'المتسابق الثاني']);
  }}>
    <h2>إعداد المواجهة</h2>
    <p>الأسماء اختيارية</p>
    <label><i/>الأول<input name="first" maxLength={20} placeholder="المتسابق الأول"/></label>
    <label><i/>الثاني<input name="second" maxLength={20} placeholder="المتسابق الثاني"/></label>
    <button className="win">ابدأ المواجهة <ChevronLeft/></button>
  </form>
}

export default function Maher({onBack}:{onBack:()=>void}){
  const remote=new URLSearchParams(location.hash.slice(1)).get('judge')||null;
  const [local,setMatch]=useState<Match|null>(null);
  const [saved,setSaved]=useState(()=>{
    const last=remote?null:restore();
    return last&&['intro','play','result'].includes(last.phase)&&segments[last.stage]&&
      Array.isArray(last.names)&&last.names.length===2&&Array.isArray(last.scores)?last:null;
  });
  const [preview,setPreview]=useState(0);
  const [desk,showDesk]=useState(false);
  const [modal,open]=useState(new URLSearchParams(location.search).get('rules')?'rules':'');
  const [volume,toggle]=useState(true);
  const [silent,setSilent]=useState(false);
  const video=useRef<HTMLVideoElement>(null);
  const audio=useRef<AudioContext|null>(null);
  const history=useRef<Match[]>([]);
  const previous=useRef<Match|null>(null);
  const dialog=useRef<HTMLDialogElement>(null);
  const link=useJudge(remote,{match:local,saved,canUndo:!!history.current.length,sound:volume},apply);
  const m=remote?link.state?.match:local;
  const sound=remote?link.state?.sound:volume;
  const canUndo=remote?!!link.state?.canUndo:!!history.current.length;
  const split=!remote&&desk&&m&&(m.phase==='play'||m.phase==='result');
  useEffect(()=>{
    if(remote||!local)return;
    try{localStorage.setItem(saveKey,JSON.stringify(local))}catch{}
  },[local,remote]);
  useEffect(()=>{if(modal)dialog.current?.showModal();else dialog.current?.close()},[modal]);
  useEffect(()=>{if(link.connected){showDesk(false);open('')}},[link.connected]);
  useEffect(()=>()=>{audio.current?.close()},[]);
  function chime(notes:number[]){
    if(!volume||!window.AudioContext||(!audio.current&&!navigator.userActivation?.hasBeenActive))return;
    const ctx=audio.current??=new AudioContext();
    void ctx.resume();
    notes.forEach((hz,i)=>{
      const osc=ctx.createOscillator(),gain=ctx.createGain(),t=ctx.currentTime+i*.095;
      osc.frequency.value=hz;gain.gain.setValueAtTime(.001,t);
      gain.gain.exponentialRampToValueAtTime(.11,t+.008);
      gain.gain.exponentialRampToValueAtTime(.0001,t+.83);
      osc.connect(gain).connect(ctx.destination);osc.start(t);osc.stop(t+.85);
    });
  }
  function apply(a:Command){
    if(remote)return;
    if(a==='sound'){toggle(!volume);return}
    if(a==='undo'){if(history.current.length)setMatch(history.current.pop()!);return}
    if(a==='resume'){
      if(!local&&saved){setMatch(saved);setSaved(null);showDesk(!link.connected)}
      return;
    }
    if(a==='reset'){
      previous.current=local;history.current=[];setMatch(null);setSaved(null);showDesk(false);
      try{localStorage.removeItem(saveKey)}catch{}
      return;
    }
    if(typeof a==='object'&&'names' in a){
      if(local&&local.phase!=='final')return;
      history.current=[];chime([330,494]);setMatch(create(a.names,local??saved??previous.current??undefined));setSaved(null);return;
    }
    if(!local)return;
    const next=advance(local,a);
    if(next===local)return;
    if(local.phase==='play'||(typeof a==='object'&&'player' in a))history.current=[...history.current.slice(-39),local];
    if(typeof a==='number')chime([988,1480]);
    else if(next.phase==='result')chime([392,494,587,784]);
    else if(next.phase==='final')chime([392,523,659,784,1047]);
    else if(a==='no')chime([196,147]);
    else if(a==='yes')chime([587,784]);
    setMatch(next);
  }
  const command=remote?link.send:apply;
  function start(names:Match['names']){
    if(!remote&&!link.connected)showDesk(true);
    open('');command({names});
  }
  function act(a:Action){command(a)}
  const undo=()=>command('undo');
  useEffect(()=>{
    if(!m||m.phase!=='play'||(m.stage!==1&&m.stage!==4)||modal||m.locked!==null)return;
    function press(e:KeyboardEvent){
      if(e.repeat||e.ctrlKey||e.altKey||e.metaKey)return;
      if(e.code==='KeyA'||e.code==='KeyL')act(e.code==='KeyL'?0:1);
    }
    window.addEventListener('keydown',press);
    return ()=>window.removeEventListener('keydown',press);
  },[m,modal,sound,link.connected]);
  useEffect(()=>{
    const el=video.current;
    if(!el){setSilent(false);return}
    // A remote start is not a user gesture in the projector browser.
    setSilent(false);
    el.play().catch(()=>{if(el===video.current){el.muted=true;setSilent(true);el.play().catch(()=>apply('start'))}});
  },[m?.phase,m?.stage]);
  const qr=link.qr&&<img src={link.qr} alt="امسح للاتصال بلوحة الحكم"/>;
  const controls=m&&<Desk m={m} act={act} undo={undo} canUndo={canUndo}/>;
  const replay=m&&<div className="mh-actions"><button className="win" onClick={()=>start(m.names)}>إعادة المواجهة</button><button onClick={()=>open('log')}>تفاصيل النقاط</button></div>;
  return <main dir="rtl" className={'mh '+(remote?'mj-phone':'mj-screen')+(split?' mh-split':'')+(!remote&&!m?' mj-lobby':'')}>
    {!remote&&<Theater match={local}/>}
    <nav>
      {!remote&&<button aria-label="كل الألعاب" onClick={onBack}><ArrowRight/></button>}
      {remote&&<strong>لوحة الحكم</strong>}
      {m&&(remote||desk)&&<button aria-label="مواجهة جديدة" onClick={()=>open('reset')}><RotateCcw/></button>}
      {canUndo&&m?.phase==='final'&&<button aria-label="تراجع" onClick={undo}><Undo2/></button>}
      <button aria-label="القواعد" onClick={()=>open('rules')}><BookOpen/></button>
      <button aria-label={sound&&!silent?'كتم الصوت':'تشغيل الصوت'} onClick={()=>{
        if(silent&&video.current&&sound){video.current.muted=false;setSilent(false)}
        else command('sound');
      }}>{sound&&!silent?<Volume2/>:<VolumeX/>}{silent&&m?.phase==='intro'&&'تشغيل الصوت'}</button>
      {!remote&&<FullscreenButton onError={msg=>window.alert(msg)}/>}
      {!remote&&(m?.phase==='play'||m?.phase==='result')&&<button aria-label="لوحة الحكم"  aria-pressed={desk} onClick={()=>showDesk(!desk)}><PanelLeft/></button>}
      <span/>
      {!remote&&(link.connected?<button className="mj-online" onClick={()=>open('pair')}><i/>الحكم متصل</button>:
        <button className={'mj-code'+(m?' compact':'')} onClick={()=>open('pair')}>{qr||<QrCode/>}<span>تحكّم بالجوال</span></button>)}
    </nav>
    {remote?(!link.connected||!link.state?<section className="mj-wait"><Emblem/><h3>{link.status}</h3><p>تأكّد أن شاشة الجمهور مفتوحة وعلى نفس الشبكة.</p></section>:
      !m?<>{link.state.saved&&<Resume saved={link.state.saved} resume={()=>command('resume')}/>}<Setup start={start}/></>:m.phase==='intro'?<section className="mj-wait"><Emblem/><h2>{segments[m.stage][0]}</h2><button onClick={()=>act('start')}>تخطّي الفاصل</button></section>:
      m.phase==='final'?<section className="mj-wait"><h2>نهاية المواجهة</h2>{replay}</section>:
      <><div className="mj-mini">{m.names.map((name,i)=><b key={i}>{name}　{num(m.scores[i])}</b>)}</div>{controls}</>):
      !m?<Opening connected={link.connected} saved={saved} resume={()=>command('resume')}
        setup={()=>open('setup')} preview={i=>{setPreview(i);open('preview')}}/>:m.phase==='intro'?<section className="mh-film">
        <video key={m.stage} ref={video} muted={!volume} playsInline src={'/maher/'+m.stage+'.mp4'} onEnded={()=>act('start')} onError={()=>act('start')}/>
        <button onClick={()=>act('start')}>تخطّي الفاصل</button>
      </section>:m.phase==='final'?<Finale match={m}>{!link.connected&&replay}</Finale>:<div className="mh-studio"><Stage m={m}/>{split&&controls}</div>}
    <dialog ref={dialog} onCancel={()=>open('')}>
      <button aria-label="إغلاق" onClick={()=>open('')}><X/></button>
      {modal==='preview'?<section className="mj-preview">
        <video key={preview} src={'/maher/'+preview+'.mp4'} autoPlay playsInline controls muted={!sound}/>
        <h3>{segments[preview][0]} · {segments[preview][2]}</h3><p>{segments[preview][1]}</p>
      </section>:modal==='setup'?<Setup start={start}/>:modal==='pair'?<div className="mj-pair">
        <Smartphone/><h2>جهاز الحكم</h2>
        {link.connected?<p>الجهاز متصل ويتحكّم بالمواجهة.</p>:<>{qr}<p>{qr?'امسح الرمز بكاميرا الهاتف على نفس الشبكة. أول جهاز يتصل يستلم التحكّم.':link.status}</p></>}
        <button onClick={()=>{link.rotate();open('')}}>{link.connected?'فصل الحكم وتجديد الرمز':'تجديد الرمز'}</button>
      </div>:modal==='rules'?<><h2>نظام المواجهة</h2><p>امسح الرمز بهاتف الحكم أو ابدأ من نفس الجهاز. اضغط اسم أي فقرة لمعاينتها قبل البدء. في «ماذا تعرف» اختيار الآية يمنع تكرارها، وعند التحكيم الشفهي يتابع الحكم التكرار بنفسه. للجرس استخدم L لليمين وA لليسار.</p>
        {segments.map(([s,r,c])=><div key={s}><h3>{s} · {c}</h3><p>{r}</p></div>)}
        <small>الآيات من ترتيل ضمن مجموعة مختارة. ترقيم الصفحات وفق مصحف المدينة برواية حفص.</small></>:
      modal==='reset'?<><p>إنهاء المواجهة الحالية وبدء مواجهة جديدة؟</p><button className="win" onClick={()=>{command('reset');open('')}}>إنهاء المواجهة</button></>:
      modal==='log'&&m?.log.map((s,i)=><p key={i}>{s}</p>)}
    </dialog>
  </main>
}
