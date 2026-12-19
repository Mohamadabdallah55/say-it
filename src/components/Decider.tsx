import {stakes} from '../game/decider';
import type {HostViewState,PublicProjectorState} from '../game/types';
import {CategoryArtwork} from './CategoryArtwork';

export function Decider({state,pick}:{state:HostViewState|PublicProjectorState;pick:(categoryId:string,step:number)=>void}){
  const d=state.decider!;
  const host=state.role==='host';
  const team=state.teams[state.currentTurnTeamIndex];
  const categories=state.categories.filter(c=>d.choices.includes(c.id));
  return <section className="decider" aria-labelledby="decider-title">
    <div className="decider-teams">{state.teams.filter(t=>d.teamIds.includes(t.id)).map(t=>
      <b key={t.id} style={{borderColor:t.color}}>{t.name} <strong>{t.score}</strong></b>)}</div>
    <h1 id="decider-title">{['جولة الحسم','المواجهة الثانية','الضربة الأخيرة'][d.step]}</h1>
    <ol aria-label="مستويات الحسم">{stakes.map((n,i)=><li key={n} aria-current={i===d.step?'step':undefined} data-past={i<d.step}>
      <strong>{n}</strong><span>{state.categories.find(c=>c.id===d.picks[i])?.name??(i===d.step?'الآن':'لاحقًا')}</span>
    </li>)}</ol>
    <p><b style={{color:team.color}}>{team.name}</b> · {host?'اختار فئة السؤال':'بانتظار اختيار الفئة'}</p>
    <div className="decider-choices">{categories.map(c=>
      <button key={c.id} disabled={!host} onClick={()=>pick(c.id,d.step)}>
        <CategoryArtwork categoryId={c.id} coverImageUrl={c.coverImageUrl} iconKey={c.iconKey} accentColor={c.accentColor} topic={c.name} coverage={c.topicCoverage}/>
        <span>{c.name}</span>
      </button>)}</div>
    <small>كل سؤال إله اختيار مستقل. بتقدر ترجع لنفس الفئة إذا فيها سؤال جديد.</small>
  </section>
}
