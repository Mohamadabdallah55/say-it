import {Signal} from '../components/Signal';
import {useLayoutEffect,useRef,type ReactNode} from 'react';
import gsap from 'gsap';
import {Emblem} from './Emblem';
import type {Match} from './engine';

// Two independent lanes follow the contestants from the opening to the final.
export function Theater({match}:{match:Match|null}){
  const scene=match?.phase??'opening';
  const root=useRef<HTMLDivElement>(null);
  const side=match&&(match.stage===1||match.stage===4?match.locked:match.turn);
  const [a,b]=match?.scores??[0,0];
  const scores=useRef([a,b]);
  const active=scene==='final'?(a===b?null:a>b?0:1):scene==='play'?side:null;
  useLayoutEffect(()=>{
    if(matchMedia('(prefers-reduced-motion: reduce)').matches)return;
    const ctx=gsap.context(()=>{
      if(scene==='opening'||scene==='final'){
        gsap.from('.mj-lane',{xPercent:(i:number)=>i===0?36:-36,opacity:0,duration:1.1,ease:'power3.out'});
        gsap.to('.mj-wave',{yPercent:-4,rotation:3,transformOrigin:'center',duration:6,repeat:-1,yoyo:true,ease:'sine.inOut'});
      }
    },root);
    return ()=>ctx.revert();
  },[scene]);
  useLayoutEffect(()=>{
    const previous=scores.current;
    scores.current=[a,b];
    if(matchMedia('(prefers-reduced-motion: reduce)').matches)return;
    const ctx=gsap.context(()=>{
      [a,b].forEach((value,i)=>{
        if(previous[i]!==value||active===i){
          gsap.fromTo('.mj-lane-'+i+' .mj-pulse',{strokeDashoffset:1.28},
            {strokeDashoffset:-.28,duration:.95,ease:'power2.out'});
        }
      });
    },root);
    return ()=>ctx.revert();
  },[active,a,b]);
  return <div className="mj-theater" data-scene={scene} ref={root} aria-hidden="true">
    {scene==="opening" && <Signal tint="#86baff"/>}
    {[0,1].map(i=><div key={i} className={'mj-lane mj-lane-'+i} data-lit={active===i}>
      <svg viewBox="0 0 920 820" preserveAspectRatio="none" className="mj-wave">
        <defs>
          <linearGradient id={'lane'+i}>
            <stop stopColor="currentColor" stopOpacity="0"/>
            <stop stopColor="currentColor" offset=".42"/>
            <stop stopColor="#fff" offset=".69"/>
            <stop stopColor="currentColor" offset=".85"/>
          </linearGradient>
        </defs>
        {Array.from({length:34},(_,j)=><path key={j}
          d={`M -5 ${635-j*3} C 410 ${704-j*9} 580 ${125+j*18} 950 ${65+j*5}`}
          fill="none" stroke={'url(#lane'+i+')'} strokeWidth={j===0?3:1} opacity={j===0 ? .9 : .46-j*.011}/>)}
        <path className="mj-pulse" d="M-5 635 C410 704 580 125 950 65" pathLength="1" fill="none" stroke="#fff" strokeWidth="4" strokeDasharray=".18 1.1" strokeDashoffset="-.28"/>
      </svg>
    </div>)}
  </div>
}

export function Finale({match,children}:{match:Match;children:ReactNode}){
  const ref=useRef<HTMLElement>(null);
  const [a,b]=match.scores;
  const winner=a===b?null:a>b?0:1;
  useLayoutEffect(()=>{
    if(matchMedia('(prefers-reduced-motion: reduce)').matches)return;
    const ctx=gsap.context(()=>{
      gsap.timeline({defaults:{ease:'power3.out'}})
        .from('.maher-emblem',{y:-18,opacity:0,duration:.6})
        .from('.mh-cap',{opacity:0,duration:.4},'-.25')
        .from('h1',{scale:.84,y:16,opacity:0,duration:.84},'-.17')
        .from('.mj-standing,.mh-actions',{y:15,opacity:0,stagger:.12,duration:.48},'-.48');
    },ref);
    return ()=>ctx.revert();
  },[]);
  return <section className="mh-finale" ref={ref}>
    <Emblem/>
    <div className="mh-cap">{winner===null?'ختام المواجهة':'الفائز بالمواجهة'}</div>
    <h1>{winner===null?'تعادل':match.names[winner]}</h1>
    <div className="mj-standings">
      {match.names.map((name,i)=><div key={i} className="mj-standing" data-winner={winner===i}>
        <span>{name}</span><b>{match.scores[i].toLocaleString('ar-EG')}</b>
      </div>)}
    </div>
    {children}
  </section>
}
