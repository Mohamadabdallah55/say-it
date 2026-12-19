import type {RoomState} from './types';

export const stakes=[200,400,600] as const;
export type Decider={
  teamIds:string[];
  step:number;
  choices:string[];
  picks:string[];
  unavailable?:boolean;
};

function candidates(state:RoomState,points:number){
  const seen=new Set([...state.boardTiles.map(t=>t.questionId),...(state.playedCuratedQuestionIds??[]),
    ...(state.playedProphetQuestionIds??[]),...Object.values(state.playedRotatingQuestionIds??{}).flat()]);
  const categories=new Set(state.categories.map(c=>c.id));
  const scenes=new Set(state.questionPool.filter(q=>seen.has(q.id)&&q.memorySceneId).map(q=>q.memorySceneId));
  return state.questionPool.filter(q=>q.status==='approved'&&q.points===points&&categories.has(q.categoryId)&&
    !seen.has(q.id)&&(!q.memorySceneId||!scenes.has(q.memorySceneId)));
}

// Only completed boards enter the playoff. Ending a game manually still exits it.
export function afterBoard(state:RoomState):RoomState{
  if(state.phase!=='FINAL'||state.boardTiles.some(t=>!t.used))return state;
  const high=Math.max(...state.teams.map(t=>t.score));
  const prior=state.decider;
  const teamIds=prior?.teamIds??state.teams.filter(t=>t.score===high).map(t=>t.id);
  if(teamIds.length<2)return state;
  const step=prior?prior.step+1:0;
  const decider:Decider={step,teamIds,picks:prior?.picks??[],choices:[]};
  if(step>=stakes.length)return {...state,decider};
  const options=candidates(state,stakes[step]);
  decider.choices=[...new Set(options.map(q=>q.categoryId))];
  if(!options.length||(!prior&&stakes.slice(1).some(points=>!candidates(state,points).length))){
    return {...state,decider:{...decider,unavailable:true}};
  }
  return {...state,decider,phase:'BOARD',matchEndsAt:undefined,commentary:null,
    totalQuestions:prior?state.totalQuestions:state.totalQuestions+stakes.length,
    currentTurnTeamIndex:state.teams.findIndex(t=>t.id===teamIds[step%teamIds.length])};
}

export function deciderTile(state:RoomState,categoryId:string,step:number){
  const d=state.decider;
  if(!d||state.phase!=='BOARD'||d.step!==step||!d.choices.includes(categoryId))return null;
  const points=stakes[step];
  const pool=candidates(state,points).filter(q=>q.categoryId===categoryId);
  const q=pool[Math.floor(Math.random()*pool.length)];
  if(!q)return null;
  return {questionId:q.id,categoryId,points,difficulty:q.difficulty,used:false,wonByTeamId:null};
}
