import test from 'node:test';
import assert from 'node:assert/strict';
import {advance,create,current,examples,key,side,bank,chapters,type Action} from './engine';

test('complete match, first buzzer, handoff, duplicate, page sides and replay',()=>{
 let m=create(['أ','ب']);
 const go=(a:Action)=>{m=advance(m,a)};
 for(const q of chapters)for(let i=1;i<=q.last;i++)assert.ok(bank.has(q.s+':'+i));
 assert.equal(new Set([...m.sard,...m.bell,...m.sides]).size,80);
 for(let r=0;r<2;r++){
   if(!r)go('start');
   const a={verse:key(examples(m.themes[r])[0])};
   go(a);assert.equal(advance(m,a),m);
   for(let i=0;i<5;i++)go('no');
   go('next');
 }
 assert.deepEqual(m.scores,[1,1]);
 go('start');
 for(let r=0;r<4;r++){
   go(0);go(1);assert.equal(m.locked,0);go('no');assert.equal(m.locked,1);go('yes');go('next');
 }
 go('start');
 for(let j=0;j<36;j++){
   const right=side(current(m)!)==='يمين';
   go(right===(m.turn===0)?'right':'left');go('next');
   if(j%12===11)go('next');
 }
 assert.deepEqual(m.scores,[4,5]);
 go('start');
 for(let j=0;j<2;j++){
   const count=current(m)!.last;
   for(let i=0;i<count;i++){go('reveal');go('yes')}
   go('next');
 }
 go('start');
 for(let j=0;j<7;j++){go(j%2?1:0);go('yes');go('next')}
 assert.equal(m.phase,'play');assert.equal(m.round,7);
 go(1);go('yes');go('next');assert.equal(m.phase,'final');
 const replay=create(m.names,m);
 assert.ok(![...replay.sard,...replay.bell,...replay.sides].some(id=>[...m.sard,...m.bell,...m.sides].includes(id)));
});

test('one-tap referee decisions, score corrections and recitation progress',()=>{
 const start=advance(create(['أ','ب']),'start');
 const ok=advance(start,'yes');
 assert.equal(ok.turn,1);
 assert.equal(ok.feedback,'صح');
 const wrong=advance(ok,'no');
 assert.deepEqual(wrong.hits,[0,1]);
 assert.equal(wrong.feedback,'خطأ');
 const adjusted=advance(wrong,{player:0,delta:1});
 assert.deepEqual(adjusted.scores,[1,0]);
 assert.deepEqual(wrong.scores,[0,0]);
 assert.equal(advance(wrong,{player:0,delta:-1}),wrong);
 const page={...start,stage:3};
 const read=advance(page,'yes');
 assert.equal(read.index,1);
 assert.equal(read.turn,1);
 assert.equal(read.revealed,false);
 const missed=advance(read,'no');
 assert.deepEqual(missed.scores,[1,0]);
 assert.equal(missed.revealed,true);
 assert.equal(missed.phase,'result');
});
