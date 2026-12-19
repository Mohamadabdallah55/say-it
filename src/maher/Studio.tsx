import gsap from 'gsap';
import {Emblem} from "./Emblem";
import {useEffect,useLayoutEffect,useRef} from 'react';
import {Check,X,ArrowLeft,ArrowRight,BellRing,Plus,Minus,Eye,Undo2,BookOpen,ChevronLeft} from 'lucide-react';
import {bank,counts,current,examples,key,quiz,segments,type Action,type Match,type Verse} from './engine';

const players=[0,1] as const;
const num=(i:number)=>i.toLocaleString('ar-EG');

function Recitation({m,q}:{m:Match;q:Verse}){
  const page=useRef<HTMLDivElement>(null);
  const through=m.index+Number(m.revealed);
  useEffect(()=>{
    const el=page.current;
    const cursor=el?.querySelector<HTMLElement>('[data-current]');
    if(el&&cursor)el.scrollTo({top:cursor.offsetTop-el.clientHeight*.32,
      behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
  },[through,q.s]);
  return <div className="mh-page" ref={page} tabIndex={0} aria-label={'سورة '+q.name}>
    {Array.from({length:q.last},(_,i)=>{
      const v=i+1;
      const hidden=v>through;
      return <span key={v} data-current={v===Math.max(1,through)||undefined}
        aria-hidden={hidden} className={hidden?'unread':'recited'}>
        {bank.get(q.s+':'+v)?.aya} ﴿{num(v)}﴾{' '}
      </span>
    })}
  </div>
}

export function Stage({m}:{m:Match}){
  const q=current(m),prompt=q&&quiz(m,q);
  const result=m.phase==='result',race=m.stage===1||m.stage===4;
  const active=result?null:race?m.locked:m.turn;
  const last=m.stage===0&&m.feedback==='صح'?bank.get(m.marked.at(-1)??''):undefined;
  const stage=useRef<HTMLElement>(null);
  const lastScores=useRef(m.scores);
  useLayoutEffect(()=>{
    const old=lastScores.current;
    lastScores.current=m.scores;
    if(matchMedia('(prefers-reduced-motion: reduce)').matches)return;
    const ctx=gsap.context(()=>{
      stage.current?.querySelectorAll<HTMLElement>('.mh-player').forEach((el,i)=>{
        const diff=m.scores[i]-old[i];
        if(!diff)return;
        const delta=el.querySelector('output')!;
        delta.textContent=(diff>0?'+':'−')+num(Math.abs(diff));
        gsap.timeline().fromTo(delta,{opacity:0,y:14},{opacity:1,y:0,duration:.24})
          .to(delta,{opacity:0,y:-22,duration:.38},'+=.62');
        gsap.from(el.querySelector('b'),{scale:1.28,duration:.65,ease:'back.out(2)'});
      });
    },stage);
    return ()=>ctx.revert();
  },[m.scores[0],m.scores[1]]);
  useLayoutEffect(()=>{
    if(matchMedia('(prefers-reduced-motion: reduce)').matches)return;
    const ctx=gsap.context(()=>{
      const tl=gsap.timeline({defaults:{duration:.45,ease:'power3.out'}});
      tl.from('.mh-cap',{opacity:0,y:10}).from('article',{opacity:0,y:18},.08);
    },stage);
    return ()=>ctx.revert();
  },[m.stage,m.round,m.phase]);
  return <section ref={stage} className="mh-stage" data-stage={m.stage}>
    <header>
      {players.map(i=><div key={i} className={'mh-player '+(active===i?'on':'')}>
        <b>{num(m.scores[i])}<output dir="ltr" aria-hidden="true"/></b>
        <div><strong>{m.names[i]}</strong>
        {m.stage===0&&<small aria-label={num(m.hits[i])+' أخطاء'}>{[0,1,2].map(j=><i key={j} className={m.hits[i]>j?'bad':''}>{m.hits[i]>j&&<X/>}</i>)}</small>}
        {m.stage===0&&!result&&m.feedback&&m.turn!==i&&<small className={m.feedback==='صح'?'mh-good':'mh-fault'}>{m.feedback==='صح'?<Check/>:<X/>}{m.feedback}</small>}
        {m.stage===2&&<small className="mj-attempts" aria-label={num(m.hits[i])+' صحيحة من ٦'}>
          {Array.from({length:6},(_,j)=>{
            const index=i*6+j;
            const verdict=m.marked[index];
            return <i key={j} data-active={!result&&index===m.index&&!verdict}
              className={verdict==='صح'?'correct':verdict?'bad':''}>
              {verdict==='صح'?<Check/>:verdict?<X/>:num(j+1)}
            </i>
          })}
        </small>}</div>
      </div>)}
      <div className="mh-brand"><Emblem/><div>{segments.map(([s],i)=><i key={s} className={i<=m.stage?'lit':''}/>)}</div></div>
    </header>
    <div className="mh-floor" key={[m.stage,m.round,m.stage===3?0:m.index].join('-')}>
      <div className="mh-cap">{m.round>=counts[m.stage]?'سؤال فاصل':segments[m.stage][0]+'　'+num(m.round+1)+' / '+num(counts[m.stage])}</div>
      {!result&&<div className="mh-turn" data-waiting={active===null} key={active}>{active===null?<><BellRing/> بانتظار الجرس</>:
        <>{m.miss!==null?'انتقلت الفرصة إلى ':'الدور على '}{m.names[active]}</>}
      </div>}

      <article aria-live="polite">
        {result&&<h2 className="mh-result">{m.message}</h2>}
        {m.stage===3&&q&&prompt?<><p>{prompt.label} · {prompt.clue}</p>
          <Recitation q={q} m={m}/></>:!result&&(
          m.stage===0?<><p>اذكر آية تبدأ بعبارة</p><h2>«{m.themes[m.round]}»</h2>
            {last&&<div className="mh-aya">{last.aya} ﴿{num(last.v)}﴾ · {last.name}</div>}
            <small>أول ٣٧ آية من السور ١ إلى ١٠٠ · الإجابات الصحيحة {num(m.marked.length)}</small></>:
            prompt&&<><p>{prompt.label}</p>{!m.revealed&&<div className="mh-aya">{prompt.clue}</div>}</>
        )}
        {m.revealed&&q&&prompt&&m.stage!==3&&<div className="mh-proof">
          <b>{m.stage===2&&m.marked.at(-1)+' · '}{prompt.answer}</b>
          <div className="mh-aya">{q.aya}</div><small>سورة {q.name} · الآية {num(q.v)} · ترتيل</small>
        </div>}
      </article>
    </div>
  </section>
}

export function Desk({m,act,undo,canUndo}:{m:Match;act:(a:Action)=>void;undo:()=>void;canUndo:boolean}){
  const q=current(m),prompt=q&&quiz(m,q);
  const race=m.stage===1||m.stage===4;
  const active=race?m.locked:m.turn;
  const next=m.phase==='result'||(m.stage===2&&m.revealed);
  return <aside className="mh-desk" aria-label="لوحة الحكم">
    <div className="mh-desk-head"><h3>لوحة الحكم</h3><button onClick={undo} disabled={!canUndo}><Undo2/> تراجع</button></div>
    <div className="mh-scroll" key={m.stage+"-"+m.round+"-"+m.index}>
      <small>الفقرة {num(m.stage+1)} · {segments[m.stage][0]}</small>
      <p>{segments[m.stage][1]}</p>
      {prompt&&q?<section className="mh-answer">
        <small><BookOpen/> سورة {q.name} · الآية {num(q.v)} · ص {num(q.page)}</small>
        <h3>{prompt.label}</h3>
        <div>{q.aya}</div>
        {m.stage===3&&q.v<q.last&&<><small>التالية · {num(q.v+1)}</small><div>{bank.get(q.s+':'+(q.v+1))?.aya}</div></>}
        {m.stage!==3&&<strong>الجواب　{prompt.answer}</strong>}
      </section>:<section>
        <h3>آيات تبدأ بـ «{m.themes[m.round]}»</h3>
        <p>اضغط الآية لتسجيلها وعرضها، أو احكم شفهيًا بزر «صحيح».</p>
        <div className="mh-choices" key={m.round}>
          {examples(m.themes[m.round]).map(v=>{
            const used=m.marked.includes(key(v));
            return <button key={key(v)} disabled={used||next} onClick={()=>act({verse:key(v)})}>
              <small>{used&&<Check/>}{v.name} · {num(v.v)}</small>{v.aya}
            </button>
          })}
        </div>
      </section>}
      <details><summary>تصحيح النقاط</summary>
        {players.map(i=><div className="mh-adjust" key={i}>{m.names[i]}
          <button aria-label={'خصم من '+m.names[i]} disabled={!m.scores[i]} onClick={()=>act({player:i,delta:-1})}><Minus/></button>
          {num(m.scores[i])}<button aria-label={'زيادة لـ'+m.names[i]} onClick={()=>act({player:i,delta:1})}><Plus/></button>
        </div>)}
      </details>
    </div>
    <footer>
      <h3>{next?m.phase==='result'?m.message:m.marked.at(-1):active===null?'من ضغط أولًا؟':m.names[active]}</h3>
      <div>
        {next?<button className="win" onClick={()=>act('next')}>متابعة <ChevronLeft/></button>:
          m.stage===2?<><button onClick={()=>act('right')}><ArrowRight/> يمين</button><button onClick={()=>act('left')}>يسار <ArrowLeft/></button></>:
          race&&active===null?<>{players.map(i=><button key={i} onClick={()=>act(i)}><BellRing/>{m.names[i]} <kbd>{i?'A':'L'}</kbd></button>)}</>:
          <><button className="mh-ok" onClick={()=>act('yes')}><Check/>صحيح</button>
          <button className="mh-no" onClick={()=>act('no')}><X/>{race&&!m.revealed&&m.miss===null?'خطأ ونقل':'خطأ'}</button></>}
      </div>
      {!next&&race&&(active===null?<button onClick={()=>act('pass')}>لا أحد</button>:!m.revealed&&<button onClick={()=>act('reveal')}><Eye/> كشف للجمهور وإنهاء النقل</button>)}
    </footer>
  </aside>
}
