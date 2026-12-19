import test from 'node:test';
import assert from 'node:assert/strict';
import {standings} from './night';
test('night standings preserve original team indexes across wins, draws and undo',()=>{
  const teams=['أ','ب','ج','د'];
  assert.deepEqual(standings(teams,[3,-1,1,3]).map(t=>[t.index,t.score]),[[3,7],[1,4],[0,1],[2,1]]);
  assert.deepEqual(standings(teams,[3,-1,1]).map(t=>t.score),[4,4,1,1]);
});
