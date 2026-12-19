import {useId} from 'react';

// Key out the dark studio behind the original title from the supplied opening.
export function Emblem(){
  const id='title'+useId().replace(/[^a-z0-9]/gi,'');
  return <svg className="maher-emblem" viewBox="0 0 400 400" role="img" aria-label="الماهر في القرآن">
    <defs><filter id={id} colorInterpolationFilters="sRGB">
      <feColorMatrix values="1.24 0 0 0 0  0 1.23 0 0 0  0 0 1.25 0 0  2.4 1.4 0 0 -1.03"/>
    </filter></defs>
    <image href="/maher/emblem.png" width="400" height="400" filter={'url(#'+id+')'}/>
  </svg>
}
