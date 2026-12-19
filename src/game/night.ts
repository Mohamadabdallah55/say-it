export type Standing = {name:string; score:number; color:string};
export const palette = ['#f05b63','#279ed6','#24b384','#eba623'];
export function standings(names:string[], results:number[]) {
  return names.map((name,index)=>({name,index,color:palette[index],
    score:results.reduce((sum,winner)=>sum+(winner===index?3:winner===-1?1:0),0)
  })).sort((a,b)=>b.score-a.score);
}
export const cupKey='yh-night-v1';
export type Cup = {names:string[]; games:string[]; results:number[]};
export function readCup():Cup|null {
  try {
    const c=JSON.parse(localStorage.getItem(cupKey)||'null');
    if(c && Array.isArray(c.names)&&c.names.length>=2&&c.names.length<=4&&c.names.every((s:unknown)=>typeof s==='string'&&s.trim())&&
      Array.isArray(c.games)&&c.games.length&&c.games.every((s:unknown)=>typeof s==='string')&&
      Array.isArray(c.results)&&c.results.length<=c.games.length&&c.results.every((i:number)=>Number.isInteger(i)&&i>=-1&&i<c.names.length))return c;
  } catch {}
  return null;
}
