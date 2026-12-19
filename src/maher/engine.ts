// Text: Tarteel ayah keys and Uthmani text. Page and chapter length: quran-meta/hafs 7.1.0.
import verses from './tarteel.json';
export type Verse=typeof verses[number];
export const bank=new Map(verses.map(q=>[key(q),q]));
export function key(q:Verse){return q.s+':'+q.v}
export const chapters=verses.filter(q=>q.v===1&&q.last<=37);
export const segments=[
  ['ماذا تعرف؟','تبادلا ذكر الآيات دون تكرار. عند الخطأ الثالث تذهب النقطة للمنافس.','سؤالان'],
  ['السرد','اقرأ مطلع الآية واذكر آخر كلمة فيها. للأسرع فرصة الإجابة ثم تنتقل لمنافسه إن أخطأ.','٤ أسئلة'],
  ['يمين يسار','حدّد جهة الصفحة في مصحف المدينة. لكل متسابق ست محاولات، وصاحب الإجابات الصحيحة الأكثر يكسب نقطة الجولة.','٣ جولات'],
  ['آية بآية','تبادلا تلاوة الآيات. أول خطأ يمنح المنافس نقطة. إذا أتممتما السورة فلكل منكما نقطة.','سورتان'],
  ['الجرس','اضغط الجرس أولًا للإجابة. إذا أخطأت تنتقل الفرصة للمنافس. عند التعادل نحتكم لسؤال فاصل.','٧ أسئلة'],
];
export const counts=[2,4,3,2,7];
export const normalize=(s:string)=>s.normalize('NFKD').replace(/[\p{M}\u0640\u06d6-\u06ed]/gu,'').replace(/ٱ/g,'ا').replace(/ى/g,'ي').trim().replace(/\s+/g,' ');
export const words=(q:Verse)=>q.aya.split(' ').filter(w=>normalize(w).length);
export const side=(q:Verse)=>q.page%2===0?'يمين':'يسار';
function shuffle<T>(items:T[]){
  const out=items.slice();
  for(let i=out.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[out[i],out[j]]=[out[j],out[i]]}
  return out;
}
const starters=['قل','قال','وإذ','يا أيها','إن الذين','ومن','ألم','ولقد','أفلا','وما','هو الذي','والذين','الذي','إن الله'];
const openings=verses.filter(q=>q.s<=100).map(q=>({q,text:normalize(q.aya)}));
const groups=new Map(starters.map(s=>[s,openings.filter(x=>x.text.startsWith(normalize(s)+' ')).map(x=>x.q)]));
export const examples=(phrase:string)=>groups.get(phrase)??[];
const themes=starters.filter(s=>examples(s).length>=6);
const long=verses.filter(q=>words(q).length>=7);
const uniqueStarts=new Map<string,number>();
const prefix=(q:Verse)=>normalize(words(q).slice(0,4).join(' '));
for(const v of verses)uniqueStarts.set(prefix(v),(uniqueStarts.get(prefix(v))||0)+1);
const eligible=long.filter(q=>uniqueStarts.get(prefix(q))===1);
export type Pair=[number,number];
export type Match={
  names:[string,string];scores:Pair;phase:'intro'|'play'|'result'|'final';stage:number;round:number;
  themes:string[];sard:string[];sides:string[];surahs:number[];bell:string[];turn:number;hits:Pair;
  index:number;feedback?:'صح'|'خطأ';revealed:boolean;locked:number|null;miss:number|null;log:string[];message:string;marked:string[];
}
export function create(names:Match['names'],previous?:Match):Match{
  const seen=new Set([...(previous?.sides??[]),...(previous?.sard??[]),...(previous?.bell??[])]);
  const pool=shuffle(eligible.filter(q=>!seen.has(key(q))));
  const surahs=shuffle(chapters.filter(q=>q.last>=10&&!previous?.surahs.includes(q.s))).slice(0,2).map(q=>q.s);
  const open=pool.filter(q=>!surahs.includes(q.s));
  const sides=Array.from({length:6},()=>shuffle(['يمين','يسار','يمين','يسار','يمين','يسار']).map(s=>{
    const i=open.findIndex(q=>side(q)===s);
    return key(open.splice(i,1)[0]);
  })).flat();
  return {names,scores:[0,0],phase:'intro',stage:0,round:0,turn:0,index:0,hits:[0,0],revealed:false,locked:null,miss:null,
    themes:shuffle(themes.filter(t=>!previous?.themes.includes(t))).slice(0,2),sard:open.splice(0,4).map(key),sides,surahs,
    bell:open.slice(0,40).map(key),log:[],message:'',marked:[]};
}
export function current(m:Match){
  const id=[null,m.sard[m.round],m.sides[m.round*12+m.index],m.surahs[m.round]+':'+(m.index+1),m.bell[m.round]][m.stage];
  return id?bank.get(id):undefined;
}
export function quiz(m:Match,q:Verse){
  const parts=words(q);
  if(m.stage===1)return {label:'اذكر آخر كلمة من الآية في سورة '+q.name,clue:parts.slice(0,4).join(' '),answer:parts.at(-1)!};
  if(m.stage===2)return {label:'في أيّ جهة تقع الآية؟',clue:parts.slice(0,5).join(' '),answer:side(q)+' · صفحة '+q.page};
  if(m.stage===3)return {label:'سورة '+q.name,clue:'الآية '+q.v+' من '+q.last,answer:q.aya};
  switch(m.round%7){
    case 1:return {label:'ما الكلمة التي تلي هذا المقطع في سورة '+q.name+'؟',clue:parts.slice(0,4).join(' '),answer:parts[4]};
    case 2:return {label:'ما رقم هذه الآية في سورة '+q.name+'؟',clue:q.aya,answer:String(q.v)};
    case 3:return {label:'بأيّ كلمة بدأت هذه الآية من سورة '+q.name+'؟',clue:parts.slice(1).join(' '),answer:parts[0]};
    case 4:return {label:'أكمل آخر كلمتين من الآية في سورة '+q.name,clue:parts.slice(0,-2).join(' '),answer:parts.slice(-2).join(' ')};
    case 5:return {label:'كم عدد آيات السورة التي يرد فيها هذا المقطع؟',clue:q.aya,answer:q.name+' · '+q.last+' آية'};
    default:return {label:'في أيّ سورة وردت هذه الآية؟',clue:q.aya,answer:q.name};
  }
}
export type Action='start'|'next'|'reveal'|'yes'|'no'|'pass'|'right'|'left'|0|1|{verse:string}|{player:0|1;delta:1|-1};
export function advance(m:Match,a:Action):Match{
  const n:Match={...m,hits:[...m.hits],scores:[...m.scores]};
  if(m.phase==='final')return m;
  if(m.phase==='intro')return a==='start'?{...n,phase:'play'}:m;
  if(typeof a==='object'&&'player' in a){
    if(n.scores[a.player]+a.delta<0)return m;
    n.scores[a.player]+=a.delta;
    n.log=[...m.log,'تصحيح الرصيد · '+m.names[a.player]+' '+(a.delta>0?'+١':'−١')];
    return n;
  }
  if(m.phase==='result'){
    if(a!=='next')return m;
    n.round++;
    n.index=0;n.feedback=undefined;n.hits=[0,0];n.marked=[];n.locked=null;n.miss=null;n.revealed=false;n.phase='play';
    if(n.round>=counts[n.stage]){
      if(n.stage===4){
        if(n.scores[0]!==n.scores[1]||n.round>=n.bell.length)return {...m,phase:'final'};
      }else{n.round=0;n.stage++;n.phase='intro'}
    }
    n.turn=n.stage===2?0:n.round%2;
    return n;
  }
  function finish(winner:number|null,both=false){
    if(winner!==null)n.scores[winner]++;
    if(both){n.scores[0]++;n.scores[1]++}
    n.message=both?'نقطة لكل متسابق':winner===null?'لا نقطة في هذه الجولة':'نقطة لـ'+m.names[winner];
    n.log=[...m.log,segments[m.stage][0]+' · '+(m.round+1)+' — '+n.message];
    n.phase='result';return n;
  }
  if(m.stage===0){
    n.feedback=a==='no'?'خطأ':'صح';
    if(a==='no'){
      n.hits[m.turn]++;
      if(n.hits[m.turn]===3)return finish(1-m.turn);
    }else if(a==='yes'){
      // A verbal ruling is not a verified verse identifier.
      n.marked=[...m.marked,'oral-'+m.marked.length];
    }else if(typeof a==='object'){
      if(m.marked.includes(a.verse)||!examples(m.themes[m.round]).some(q=>key(q)===a.verse))return m;
      n.marked=[...m.marked,a.verse];
      if(n.marked.filter(id=>id.includes(":")).length===examples(m.themes[m.round]).length)return finish(null,true);
    }else return m;
    n.turn=1-m.turn;return n;
  }
  if(m.stage===2){
    if(!m.revealed&&(a==='right'||a==='left')){
      const ok=side(current(m)!)===(a==='right'?'يمين':'يسار');
      if(ok)n.hits[m.turn]++;
      n.marked=[...m.marked,ok?'صح':'خطأ'];n.revealed=true;return n;
    }
    if(!m.revealed||a!=='next')return m;
    if(m.index===11)return finish(m.hits[0]===m.hits[1]?null:m.hits[0]>m.hits[1]?0:1);
    n.index++;n.turn=n.index<6?0:1;n.revealed=false;return n;
  }
  if(m.stage===3){
    if(a==='reveal')return {...n,revealed:true};
    if(a==='no'){n.revealed=true;return finish(1-m.turn)}
    if(a!=='yes')return m;
    if(m.index+1===current(m)!.last){n.revealed=true;return finish(null,true)}
    n.index++;n.turn=1-m.turn;n.revealed=false;return n;
  }
  if(typeof a==='number'&&m.locked===null&&!m.revealed)return {...n,locked:a};
  if(a==='pass'&&!m.revealed){n.revealed=true;return finish(null)}
  if(m.locked===null)return m;
  if(a==='no'&&!m.revealed&&m.miss===null)return {...n,miss:m.locked,locked:1-m.locked};
  if(a==='reveal')return {...n,revealed:true};
  if(a==='yes'||a==='no'){n.revealed=true;return finish(a==='yes'?m.locked:null)}
  return m;
}
