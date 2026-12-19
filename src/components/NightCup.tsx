import {useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {Trophy,X} from 'lucide-react';
import {cupKey, readCup, standings, type Cup,type Standing} from '../game/night';
import './premiere.css';

export function ShareResult({teams,title}:{teams:Standing[];title:string}) {
  function save(){
    const canvas=document.createElement('canvas');
    canvas.width=1080; canvas.height=640+teams.length*118;
    const ctx=canvas.getContext('2d')!;
    const bg=ctx.createLinearGradient(0,0,1080,canvas.height);
    bg.addColorStop(0,'#472850');bg.addColorStop(1,'#0a0a19');
    ctx.fillStyle=bg;ctx.fillRect(0,0,1080,canvas.height);
    ctx.strokeStyle='#eec685';ctx.lineWidth=3;ctx.strokeRect(40,40,1000,canvas.height-80);
    ctx.direction='rtl';ctx.textAlign='center';ctx.fillStyle='#f6d195';
    ctx.font='bold 48px sans-serif';ctx.fillText(title,540,168,880);
    ctx.font='bold 84px sans-serif';
    ctx.fillText(teams.filter(t=>t.score===teams[0].score).map(t=>t.name).join(' و '),540,335,860);
    teams.forEach((t,i)=>{
      const y=480+i*118;
      ctx.fillStyle=t.color;ctx.fillRect(935,y-48,10,55);
      ctx.fillStyle='#fff';ctx.font='bold 46px sans-serif';ctx.textAlign='right';ctx.fillText(t.name,900,y,630);
      ctx.textAlign='left';ctx.fillText(String(t.score),135,y);
    });
    ctx.fillStyle='#eec685';ctx.textAlign='center';ctx.fillText('يمكن هاي',540,canvas.height-105);
    const link=document.createElement('a');link.download='yemken-hay.png';link.href=canvas.toDataURL();link.click();
  }
  return <button onClick={save}>تحميل بطاقة النتيجة</button>
}

export function NightCup({links}:{links:Record<string,string|null>}) {
  const dialog=useRef<HTMLDialogElement>(null);
  const [cup,setCup]=useState(readCup);
  const [names,setNames]=useState(['الفريق الأول','الفريق الثاني']);
  const [games,setGames]=useState(Object.keys(links).filter(k=>links[k]));
  const [warning,setWarning]=useState('');
  const [reset,setReset]=useState(false);
  function commit(next:Cup|null){
    setCup(next);setReset(false);
    try {if(next)localStorage.setItem(cupKey,JSON.stringify(next));else localStorage.removeItem(cupKey);setWarning('')}
    catch {setWarning('الحفظ غير متاح، أبقِ الصفحة مفتوحة')}
  }
  const table=cup?standings(cup.names,cup.results):[];
  const game=cup?.games[cup.results.length];
  const url=game?links[game]:null;
  const href=url&&cup?.names.length===2&&['حروف النخبة','كود نيمز','تحدي 30 ثانية'].includes(game!)
    ?url.split('#')[0]+'#'+new URLSearchParams({cupA:cup.names[0],cupB:cup.names[1]}):url;
  return <>
    <button className="cup-trigger" onClick={()=>dialog.current?.showModal()}><Trophy size={16}/>بطولة الليلة</button>
    {createPortal(<dialog dir="rtl" className="night-cup" ref={dialog} aria-label="بطولة الليلة">
      <header><h2>بطولة الليلة</h2><button aria-label="إغلاق" onClick={()=>dialog.current?.close()}><X size={18}/></button></header>
      {warning && <p role="alert">{warning}</p>}
      {!cup?<form onSubmit={e=>{e.preventDefault();commit({names:names.map(n=>n.trim()),games,results:[]})}}>
        <h3>مين بلعب؟</h3>
        {names.map((n,i)=><input key={i} aria-label={'اسم الفريق '+(i+1)} maxLength={24} value={n} onChange={e=>setNames(names.map((s,j)=>j===i?e.target.value:s))}/>)}
        <div>{names.length<4&&<button type="button" onClick={()=>setNames([...names,'الفريق '+(names.length+1)])}>إضافة فريق</button>}
        {names.length>2&&<button type="button" onClick={()=>setNames(names.slice(0,-1))}>حذف الأخير</button>}</div>
        <h3>اختار الألعاب بترتيب اللعب</h3>
        <div>{Object.keys(links).map(k=><button key={k} type="button" disabled={!links[k]} aria-pressed={games.includes(k)} onClick={()=>setGames(games.includes(k)?games.filter(x=>x!==k):[...games,k])}>{games.includes(k)?(games.indexOf(k)+1)+' · ':''}{k}</button>)}</div>
        <button className="gold" disabled={!games.length||names.some(n=>!n.trim())||new Set(names.map(s=>s.trim())).size!==names.length}>ابدأ البطولة</button>
      </form>:<>
        {table.map(t=><p key={t.index} style={{borderInlineStart:'5px solid '+t.color}}>{t.name}<b>{t.score}</b></p>)}
        {game?<><h3>الجولة {cup.results.length+1} من {cup.games.length}</h3>
        <a target="_blank" rel="noopener" className="gold" href={href||undefined}>العب {game}</a>
        {cup.names.length>2&&['حروف النخبة','كود نيمز','تحدي 30 ثانية'].includes(game)&&<small>اختار فريقين لهالمواجهة من إعدادات اللعبة.</small>}
        <small>بعد المباراة ارجع لهون وسجّل النتيجة. الفوز ٣ نقاط والتعادل نقطة للكل.</small>
        <div>{table.map(t=><button key={t.index} onClick={()=>commit({...cup,results:[...cup.results,t.index]})}>فاز {t.name}</button>)}<button onClick={()=>commit({...cup,results:[...cup.results,-1]})}>تعادل</button></div></>:<>
          <h3>{table[0].score===table[1].score?'تعادل على الصدارة':'بطل الليلة · '+table[0].name}</h3>
          <ShareResult teams={table} title="بطولة الليلة"/>
        </>}
        <hr/>
        {!!cup.results.length&&<button onClick={()=>commit({...cup,results:cup.results.slice(0,-1)})}>تراجع عن آخر نتيجة</button>}
        <button onClick={()=>reset?commit(null):setReset(true)}>{reset?'تأكيد مسح النتائج':'بطولة جديدة'}</button>
        {reset&&<button onClick={()=>setReset(false)}>إلغاء</button>}
      </>}
    </dialog>,document.body)}
  </>
}
