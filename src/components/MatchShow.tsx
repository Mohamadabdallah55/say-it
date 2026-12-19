import {useEffect,useRef,useState} from 'react';
import {motion,useReducedMotion} from 'motion/react';
import type {HostViewState,PublicProjectorState} from '../game/types';
import {ShareResult} from './NightCup';

type View=HostViewState|PublicProjectorState;
const labels={pit:'الحفرة',silence:'صمت',show_cards:'افرد أوراقك',double_points:'نقاط مضاعفة',hint:'ألو',swap_question:'تبديل السؤال',two_answers:'إجابتان',second_chance:'فرصة ثانية',buzzer_challenge:'تحدي الجرس'};

export function MatchShow({state,scoring}:{state:View;scoring:boolean}){
  const reduced=useReducedMotion()||state.settings.reducedMotion;
  const [cue,setCue]=useState<{id:string;title:string;kind:string}|null>(null);
  const round=state.activeRound;
  const best=Math.max(...state.teams.map(t=>t.score));
  const leaders=state.teams.filter(t=>t.score===best);
  const leader=leaders.length===1?leaders[0]:null;
  const previous=useRef(leader?.id);
  const pending=useRef('');
  const last=useRef('');
  const questionId=round&&('question' in round?round.question.id:round.questionId);
  const question=useRef({round:round?.roundId,id:questionId});
  const swapped=round&&question.current.round===round.roundId&&question.current.id!==questionId;
  const card=swapped?'swap_question':round?.callEndsAt?'hint':round?.activeLifeline;
  useEffect(()=>{
    if(question.current.round!==round?.roundId)question.current={round:round?.roundId,id:questionId};
    if(previous.current!==leader?.id){
      if(leader&&state.lastAward)pending.current=leader.name+' يتصدّر';
      else pending.current='';
      previous.current=leader?.id;
    }
    if(scoring||reduced||state.phase==='FINAL'){setCue(null);return}
    let kind='',title='',id='';
    if(state.phase==='BOARD'&&state.questionCounter===0){
      kind='teams';title='المواجهة';id='intro';
    }else if(state.phase==='BOARD'&&pending.current){
      kind='lead';title=pending.current;id='lead'+state.lastAward?.at;
    }else if(round&&['QUESTION_READY','PLAYING','LIFELINE_PICK'].includes(state.phase)){
      if(card){kind=card;title=labels[card];id=round.roundId+card}
      else if(state.decider?state.decider.step===2:state.boardTiles.filter(t=>!t.used).length===1){kind='last';title='السؤال الأخير';id=round.roundId+'last'}
    }
    if(state.phase!=='BOARD')pending.current='';
    if(!id){setCue(null);return}
    if(id===last.current)return;
    last.current=id;
    const key='yh-cue-'+state.roomCode+'-'+state.role;
    try{if(sessionStorage.getItem(key)===id)return;sessionStorage.setItem(key,id)}catch{}
    if(kind==='lead'){
      const timer=setTimeout(()=>{pending.current='';setCue({kind,title,id})},100);
      return ()=>{clearTimeout(timer);if(pending.current){last.current='';try{sessionStorage.removeItem(key)}catch{}}};
    }
    setCue({kind,title,id});
  },[leader?.id,leader?.name,scoring,reduced,state.phase,round?.roundId,card,state.lastAward?.at,state.roomCode,state.role,state.questionCounter]);
  useEffect(()=>{if(cue){const timer=setTimeout(()=>setCue(null),1550);return ()=>clearTimeout(timer)}},[cue]);
  if(!cue)return null;
  return <motion.div className="show-cue" role="status" key={cue.id} data-kind={cue.kind}
    initial={{opacity:0,y:-20,scale:.87}} animate={{opacity:[0,1,1,0],y:[-20,0,0,-12],scale:[.87,1,1,.98]}}
    transition={{times:[0,.16,.83,1],duration:1.5}}>
    {cue.kind==='teams'?state.teams.map((t,i)=><motion.b key={t.id} initial={{x:i%2?-25:25,opacity:0}} animate={{x:0,opacity:1}} transition={{delay:i*.09}} style={{color:t.color}}>{t.name}</motion.b>):cue.title}
    {cue.kind==='show_cards'&&<span><i>×</i><i>×</i><i>3</i></span>}
    {cue.kind==='double_points'&&<span>×2</span>}
  </motion.div>
}

async function replay(state:HostViewState){
  const setup=JSON.parse(sessionStorage.getItem('yh-replay-'+state.roomCode)||'null')??{
    deckId:state.deckId.startsWith("deck_curated_")?"curated_custom":state.deckId,selectedCategoryIds:state.categories.map(c=>c.id),
    teams:state.teams.map(({name,color,participantsCount})=>({name,color,participantsCount})),
    settings:state.settings,playedQuestionIdsByCategory:{}
  };

  const map=setup.playedQuestionIdsByCategory??={};
  for(const [categoryId,ids] of Object.entries(state.playedRotatingQuestionIds??{})){
    map[categoryId]=[...new Set([...(map[categoryId]||[]),...ids])];
  }
  for(const tile of state.boardTiles){
    if(!tile.used)continue;
    map[tile.categoryId]=[...new Set([...(map[tile.categoryId]||[]),tile.questionId])];
  }
  const res=await fetch('/api/rooms',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(setup)});
  const data=await res.json();
  if(!res.ok)throw new Error(data.error||'تعذّر بدء المباراة');
  for(const id of data.resetCategoryIds||[])delete map[id];
  try{
    sessionStorage.setItem('yh-replay-'+data.roomCode,JSON.stringify(setup));
    localStorage.setItem('yh-host-'+data.roomCode,data.hostToken);
  }catch{}
  location.assign('/?'+new URLSearchParams({room:data.roomCode,role:'host',token:data.hostToken}));
}

export function MatchReport({state}:{state:View}){
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const teams=[...state.teams].sort((a,b)=>b.score-a.score);
  const tied=teams.filter(t=>t.score===teams[0].score);
  const rows=state.categories.map(c=>{
    const tiles=state.boardTiles.filter(t=>t.categoryId===c.id&&t.used&&!t.skipped);
    const hits=tiles.filter(t=>t.wonByTeamId||t.wonByTeamIds?.length).length;
    return {...c,hits,miss:tiles.length-hits};
  });
  const top=rows.sort((a,b)=>b.hits-a.hits)[0];
  const hard=rows.sort((a,b)=>b.miss-a.miss)[0];
  const scores=teams.map(t=>t.score);
  let deficit=0;
  if(state.role==='host')for(const entry of state.scoreHistory){
    if(entry.undone)continue;
    teams.forEach((t,i)=>scores[i]-=entry.scoreChanges?.[t.id]??(entry.teamId===t.id?entry.delta:0));
    deficit=Math.max(deficit,Math.max(...scores)-scores[0]);
  }
  return <div className="night-report">
    {!!top?.hits&&<p>الأكثر إجابات صحيحة · {top.name} ({top.hits})</p>}
    {!!hard?.miss&&<p>الأكثر تفويتًا · {hard.name} ({hard.miss})</p>}
    {deficit>0&&tied.length===1&&<p>قلب النتيجة · {teams[0].name} عوّض تأخر {deficit} نقطة</p>}
    {state.decider?.unavailable&&<p>ما توفّرت أسئلة جديدة لكل مستويات الحسم في الفئات المختارة.</p>}
    {state.decider?.step===3&&<p>{tied.length>1?'تعادل بعد أسئلة الحسم الثلاثة':'حُسمت المباراة بعد ثلاثة أسئلة إضافية'}</p>}
    {state.role==='host'&&<>
      <ShareResult teams={teams} title="نتيجة المباراة"/>
      <button disabled={busy} onClick={async()=>{setBusy(true);try{await replay(state)}catch(e){setError((e as Error).message);setBusy(false)}}}>إعادة بنفس الإعدادات</button>
      {error&&<p role="alert">{error}</p>}
    </>}
  </div>
}
