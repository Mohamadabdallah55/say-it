import { useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { soundFX } from '../utils/sound';
import { GameLogo } from './GameLogo';

type WheelGame = { name: string; color: string; description: string; art: ReactNode; actions: ReactNode };

export function GameWheel({ games }: { games: WheelGame[] }) {
  const [turn, setTurn] = useState(0);
  const [drag, setDrag] = useState(0);
  const gesture = useRef<{ x: number; time: number; width: number } | null>(null);
  const [opening, setOpening] = useState(true);
  const lastScroll = useRef(-Infinity);
  const moved = useRef(false);
  // The back half of the ring shows the backs of the same seven games.
  const count = games.length * 2;
  const step = 360 / count;
  const active = ((turn % count) + count) % count;
  const current = games[active % games.length];
  function move(by: number) {
    if (!by) return;
    setOpening(false);
    setTurn(value => value + by);
    if (!drag) soundFX.playWheelTurn();
  }
  return (
    <section className="game-wheel" aria-label="الألعاب المتاحة" aria-roledescription="قائمة دوّارة"
      style={{ '--accent': current.color } as CSSProperties}
      onWheel={e => {
        if (Math.abs(e.deltaX) <= Math.max(5, Math.abs(e.deltaY))) return;
        if (e.timeStamp - lastScroll.current > 180) move(Math.sign(e.deltaX));
        lastScroll.current = e.timeStamp;
      }}
      tabIndex={0} onKeyDown={e => {
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          e.preventDefault();
          move(e.key === 'ArrowLeft' ? 1 : -1);
        }
      }}>
      <div className="wheel-stage"
        onPointerDown={e => {
          if (!e.isPrimary || e.button !== 0) return;
          moved.current = false;
          gesture.current = {x:e.clientX,time:e.timeStamp,width:e.currentTarget.querySelector('.wheel-hub')!.clientWidth};
        }}
        onPointerMove={e => {
          if (!gesture.current || !e.isPrimary) return;
          const dx = e.clientX - gesture.current.x;
          if (Math.abs(dx) < 6 && !moved.current) return;
          if (!moved.current) soundFX.playWheelTurn();
          moved.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          setDrag(dx / gesture.current.width);
        }}
        onPointerUp={e => {
          const start = gesture.current;
          if (!start || !e.isPrimary) return;
          gesture.current = null;
          setDrag(0);
          const distance = (e.clientX-start.x)/start.width;
          const inertia = Math.min(.65,110/Math.max(1,e.timeStamp-start.time));
          if (moved.current) move(Math.round(distance*(1+inertia)));
        }}
        onPointerCancel={()=>{ gesture.current=null; setDrag(0); }}
        onPointerLeave={()=>{ if(!moved.current) gesture.current=null; }}>
        <div className="wheel-arrival">
          <div className="wheel-hub" data-opening={opening} data-dragging={drag!==0}
            onTransitionEnd={e => {
              if (e.target === e.currentTarget && e.propertyName === 'transform') soundFX.playWheelStop();
            }}
            style={{transform:'rotateY('+(turn+drag)*step+'deg)'}}>
            {[...games,...games].map((game,i) => {
              const offset = (i-active+count)%count;
              const by = offset>count/2 ? offset-count : offset;
              return <div key={i} className="wheel-slot" data-current={active===i}
                style={{'--card':game.color,transform:'rotateY('+(-i*step)+'deg) translateZ(var(--radius))'} as CSSProperties}>
                <button type="button" tabIndex={-1} aria-hidden="true" className="wheel-face"
                  onClick={()=>{ if (!moved.current) move(by); }}>
                  <span className="wheel-art">{game.art}</span>
                  <strong>{game.name}</strong>
                </button>
                <div className="wheel-back" aria-hidden="true"><strong>{i%games.length===0 ? <GameLogo variant="badge"/> : game.name}</strong></div>
                {active===i && <div className="wheel-logo" aria-hidden="true">
                  {i%games.length===0 ? <GameLogo variant="badge"/> : game.name}
                </div>}
              </div>;
            })}
          </div>
        </div>
      </div>
      <div className="wheel-footer">
        <button className="wheel-prev" type="button" aria-label="اللعبة السابقة" onClick={()=>move(-1)}><ChevronRight/></button>
        <div className="wheel-details" aria-live="polite">
          <p key={active}><span className="sr-only">{current.name}، </span>{current.description}</p>
          <div className="platform-actions">{current.actions}</div>
        </div>
        <button className="wheel-next" type="button" aria-label="اللعبة التالية" onClick={()=>move(1)}><ChevronLeft/></button>
      </div>
    </section>
  );
}
