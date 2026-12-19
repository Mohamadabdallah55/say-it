import {Signal} from './Signal';
import { memo } from 'react';

// Deterministic scenery keeps the lights in place across lobby updates.
const buildings = Array.from({length: 38}, (_,i) => ({
  x:i*44-20, y:395 + Math.round(58*Math.sin(i*9.2)+40*Math.cos(i*2.2)), w:47+(i*17)%34,
}));

function NightCity(){
  return <svg className="party-city" viewBox="0 0 1600 740" preserveAspectRatio="xMidYMax slice">
    <defs>
      <linearGradient id="city-haze" x2="0" y2="1">
        <stop stopColor="#091520"/><stop offset=".52" stopColor="#365366"/>
        <stop offset=".75" stopColor="#ed9958"/><stop offset="1" stopColor="#150f26"/>
      </linearGradient>
      <pattern id="office-lights" width="25" height="36" patternUnits="userSpaceOnUse">
        <path fill="#ffb46a" d="M3 4h5v8H3zM14 21h5v8h-5z"/>
        <path fill="#ffcb89" d="M14 4h5v8h-5z" opacity=".36"/>
      </pattern>
    </defs>
    <rect width="1600" height="740" fill="url(#city-haze)"/>
    <circle cx="1160" cy="305" r="210" fill="#ffdf9e" opacity=".9"/>
    <g className="city-cloud" fill="#ffd9ae" opacity=".22">
      <path d="M690 205Q1040 196 1100 210T1450 205L1290 223H890Z"/>
      <path d="M1050 249Q1260 239 1370 248L1540 254H1190Z"/>
    </g>
    {buildings.map(({x,y,w},i)=><g key={i} transform={`translate(${x} ${y})`}>
      <path d={`M0 400V0H9V-12H${w-10}V0H${w}V400`} fill="#1c2c38"/>
      {i%3===0&&<path d="M21 -10V-60M18 -24H24" stroke="#1c2c38" strokeWidth="3"/>}
      <rect x="6" y="8" width={w-12} height="220" opacity=".3" fill="url(#office-lights)"/>
    </g>)}
    <path d="M0 400H140V535H271V493H350V545H645V428H760V512H910V560H1180V506H1370V435H1460V485H1600V740H0Z" fill="#101c27"/>
    <path d="M0 640L800 546L1600 630V740H0Z" fill="#100e1d"/>
    <g stroke="#0d1721" strokeWidth="4" fill="none">
      <path d="M0 158Q308 386 790 270T1600 174M0 142Q430 365 935 220T1600 137"/>
      <path d="M1448 515V140M1390 166H1500M1406 191H1490" strokeWidth="10"/>
    </g>
  </svg>;
}

export const PartyScene = memo(function PartyScene({drawing}:{drawing:boolean}) {
  return <div className="party-scene" aria-hidden="true">
    {drawing ? <NightCity/> : <div className="party-horizon"/>}
    <Signal tint={drawing ? "#a6b8ff" : "#ffd883"}/>
    {!drawing && <div className="letter-press">
      {Array.from('كلمات حروف سباق').map((letter,i)=><span key={i}>{letter}</span>)}
    </div>}
  </div>;
});
