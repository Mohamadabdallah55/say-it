import {useLayoutEffect,useRef} from 'react';
import gsap from 'gsap';
import {ArrowLeft,Play} from 'lucide-react';
import {Emblem} from './Emblem';
import {segments} from './engine';
import type {Snapshot} from './useJudge';
import './opening.css';

type Saved=NonNullable<Snapshot['saved']>;
export function Resume({saved,resume}:{saved:Saved;resume:()=>void}){
  return <button className="mj-resume" onClick={resume}>
    <Play size={16} fill="currentColor"/>
    <span>استئناف المواجهة · {segments[saved.stage][0]}
      <small>{saved.names[0]}　{saved.scores[0]} — {saved.scores[1]}　{saved.names[1]}</small>
    </span>
  </button>
}

type Props={connected:boolean;saved:Saved|null;resume:()=>void;setup:()=>void;preview:(i:number)=>void};
export function Opening({connected,saved,resume,setup,preview}:Props){
  const root=useRef<HTMLElement>(null);
  useLayoutEffect(()=>{
    if(matchMedia('(prefers-reduced-motion: reduce)').matches)return;
    const ctx=gsap.context(()=>{
      gsap.timeline({defaults:{ease:'power3.out'}})
        .from('.mj-dial',{opacity:0,y:26,scale:.72,rotation:-12,duration:1.12},.05)
        .from('.mj-opening-title',{opacity:0,y:9,duration:.55},.5)
        .from('.mj-launch',{opacity:0,y:15,duration:.48},.67)
        .from('.mj-chapters button',{opacity:0,y:12,duration:.44,stagger:.07},.76);
    },root);
    return ()=>ctx.revert();
  },[]);
  return <section className="mj-opening" ref={root}>
    <div className="mj-dial">
      <div className="mj-ticks"/>
      <Emblem/>
    </div>
    <div className="mj-center">
      <div className="mj-opening-title">
        <p>متسابقان <i/> خمس فقرات</p>
        <h1>مَن يحسم <br/><strong>المواجهة؟</strong></h1>
      </div>
      <div className="mj-launch">
        {connected?<p>بانتظار بدء المواجهة من هاتف الحكم</p>:<>
          <button className="mj-start" onClick={setup}>مواجهة جديدة <ArrowLeft/></button>
          {saved&&<Resume saved={saved} resume={resume}/>}
        </>}
      </div>
    </div>
    <div className="mj-chapters" aria-label="معاينة فقرات المسابقة">
      {segments.map(([name,,count],i)=><button key={name} onClick={()=>preview(i)}>
        <small>٠{(i+1).toLocaleString('ar-EG')}</small>
        <span>{name}<em>{count}</em></span><Play size={13}/>
      </button>)}
    </div>
  </section>
}
