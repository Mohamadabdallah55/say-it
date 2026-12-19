import test from 'node:test';
import assert from 'node:assert/strict';
import {afterBoard,stakes} from './decider';
import {createRoomState,pickDecider,awardRoundAndReturnToBoard,revealAnswer,sanitizeStateForRole} from './engine';
import {STARTER_DEMO_DECK} from './starterDecks';

function tied(){
  const room=createRoomState({roomCode:'TIE01',deck:STARTER_DEMO_DECK,hostToken:'host',buzzerToken:'buzz',
    teams:['A','B','C','D'].map(name=>({name,color:'#189abc'}))});
  room.teams[0].score=room.teams[2].score=400;
  room.boardTiles.forEach(tile=>tile.used=true);
  room.phase='FINAL';
  room.questionCounter=room.totalQuestions;
  room.questionPool.push(...room.categories.slice(0,2).flatMap(c=>stakes.map(points=>({
    ...room.questionPool[0],id:c.id+points,categoryId:c.id,points,isBackup:true,
  }))));
  return room;
}
test('three fixed playoff stakes, free category choice, server-side eligibility and reload',()=>{
  const room=tied();
  let state=afterBoard(room);
  assert.deepEqual(state.decider?.teamIds,['team_1','team_3']);
  for(const [step,points] of stakes.entries()){
    assert.equal(state.phase,'BOARD');
    const category=state.categories[step%2].id;
    assert.equal(pickDecider(state,category,step+1,'wrong').ok,false);
    assert.equal(pickDecider(state,'unselected',step,'unknown').ok,false);
    const opened=pickDecider(state,category,step,'pick'+step);
    assert.ok(opened.ok);
    const restored=JSON.parse(JSON.stringify(opened.state));
    const screen=sanitizeStateForRole(restored,'projector');
    assert.equal(screen.decider?.step,step);
    assert.equal(screen.activeRound?.answer,undefined);
    assert.equal(screen.activeRound?.basePoints,points);
    assert.equal(restored.activeRound.question.categoryId,category);
    assert.equal(new Set(restored.boardTiles.map((t:{questionId:string})=>t.questionId)).size,restored.boardTiles.length);
    const revealed=revealAnswer(restored,'show'+step).state;
    assert.equal(awardRoundAndReturnToBoard(revealed,'team_2','wrong').ok,false);
    const result=awardRoundAndReturnToBoard(revealed,step===1?'team_3':'team_1','score'+step);
    assert.ok(result.ok);
    state=afterBoard(result.state);
  }
  assert.equal(state.phase,'FINAL');
  assert.deepEqual(state.teams.map(t=>t.score),[1200,0,800,0]);
  assert.equal(state.questionCounter,state.totalQuestions);
});
test('no playoff for sole leader, or unrelated or exhausted questions',()=>{
  const room=tied();
  room.teams[0].score++;
  assert.equal(afterBoard(room).decider,undefined);
  room.teams[0].score--;
  room.questionPool=room.questionPool.filter(q=>q.points!==600);
  assert.equal(afterBoard(room).decider?.unavailable,true);
});
