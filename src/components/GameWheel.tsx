import {Signal} from './Signal';
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { soundFX } from '../utils/sound';
import { closestTurn, wheelStep, wheelShot, mobileShot, swipeAxis, wheelRelease } from './wheelMotion';

type WheelGame = { name: string; color: string; description: string; art: ReactNode; actions: ReactNode };

// Touch devices use a single deck and skip background WebGL.
const compactQuery = '(max-width: 959px), (pointer: coarse)';
const washes = ['#ffda49','#4e2891','#076354','#931638','#154c92','#852759','#293b94','#142e57'];
const highlights: Record<string, string> = {
  'يمكن هاي': 'كل فريق بيختار فئة وقيمة السؤال بدوره. الفريق اللي بيجمع نقاط أكثر بيفوز.',
  'تحدي 30 ثانية': 'معك نص دقيقة. كم سؤال بتجاوب صح قبل ما يخلص الوقت؟',
  'خلف خلاف': 'كل واحد بعرف الكلمة إلا لاعب واحد. اسألوا بعض واكشفوه قبل ما يحزرها.',
  'كود نيمز': 'القائد بيعطي تلميح واحد. على فريقه يلاقي الكلمات المرتبطة فيه ويتجنّب البطاقة السوداء.',
  'حروف النخبة': 'كل إجابة صح بتعطيكم حرف. أول فريق بوصل طرفَي اللوحة بيفوز.',
  'خط مشبوه': 'كل واحد بضيف خط للرسمة. مين فيكم برسم وهو مش عارف شو المطلوب؟',
  'الماهر': 'متسابقان وخمس فقرات في حفظ القرآن الكريم، من مطلع الآية حتى الجرس الأخير.',
  'هات كلمة': 'بيطلع حرف للكل. اكتبوا كلمة بكل خانة قبل ما يخلص الوقت.',
};

export function GameWheel({ games,extra }: { extra?:ReactNode; games: WheelGame[] }) {
  const [compact, setCompact] = useState(() => matchMedia(compactQuery).matches);
  useEffect(() => {
    const media = matchMedia(compactQuery);
    const update = () => setCompact(media.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  const [turn, setTurn] = useState(0);
  const [opening, setOpening] = useState(true);
  const [moving, setMoving] = useState(false);
  const stage = useRef<HTMLElement>(null);
  const camera = useRef({progress:0, width:0, height:0, shot:wheelShot(0)});
  const hub = useRef<HTMLDivElement>(null);
  const motion = useRef({displayed:0, position:0, target:0, velocity:0, frame:0, time:0});
  const gesture = useRef<{x:number; y:number; origin:number; width:number; time:number; lastX:number} | null>(null);
  const moved = useRef(false);
  const scroll = useRef({time:-Infinity, distance:0, lastStep:-Infinity});
  const play = useRef<HTMLDivElement>(null);
  const count = compact ? games.length : games.length * 2;

  const active = ((turn % count) + count) % count;
  const selected = active % games.length;
  const current = games[selected];
  const [firstWord, ...rest] = current.name.split(' ');
  useEffect(()=>{
    const root=stage.current;
    if(compact||!root||matchMedia('(prefers-reduced-motion: reduce)').matches)return;
    let disposed=false,stop:undefined|(()=>void),clear:undefined|(()=>void);
    import('./cinema').then(({cinema})=>{if(!disposed)stop=cinema(root)}).catch(()=>{});
    const timer=setTimeout(()=>{
      if(innerWidth<760||navigator.hardwareConcurrency<5)return;
      import('./ambient').then(({ambient})=>{if(!disposed)clear=ambient(root,root.querySelector<HTMLCanvasElement>('.wheel-depth')!)}).catch(()=>{});
    },1300);
    return ()=>{disposed=true;clearTimeout(timer);stop?.();clear?.()};
  },[compact]);

  // The track wraps outside the viewport. Project the same orbit on initial
  // render and during dragging, without re-rendering the game artwork.
  function pose(index: number, position: number): CSSProperties {
    const d = closestTurn(position, index, count) - position;
    const focus = Math.exp(-3*d*d);
    if (compact) {
      const distance = Math.abs(d);
      const {solo, spin} = camera.current.shot;
      const x = (-d * 86 - Math.tanh(d * 2) * 10) * (1 + solo * .86);
      const angle = -12 * Math.tanh(d * 1.5) - 3 * focus + 3 * solo;
      return {
        transform: `translate3d(${x}%,${12-14*focus}%,0) rotate(${angle}deg) scale(${.81+focus*(.24+.075*solo)}) perspective(1050px) rotateY(${spin * 360}deg)`,
        zIndex: 100 - Math.round(distance*12),
        visibility: distance > 2.5 ? 'hidden' : 'visible',
      };
    }
    const {width,height,shot} = camera.current;
    const {solo, close, spin, lineup} = shot;
    const phone = width < 760;
    const x = (-d * 91 - Math.tanh(d * 2) * 20) * (1 + solo*2 - lineup*.22);
    const y = (Math.sin(d * 1.38) * 14 - focus * 4)*(1-lineup) + d*lineup*9;
    const pan = phone ? 0 : -width*.205*close;
    const lift = phone ? -height*.062*close : height*.075*solo;
    const angle = (13*Math.sin(d*1.28)-5*focus)*(1-lineup)+close*21-lineup*9;
    const zoom = (.83+focus*.23)*(1+close*(phone ? .17 : .86)+.1*solo-.24*lineup);
    const yaw = -19*Math.sin(d) + 360*spin;
    return {
      transform: `translate3d(calc(${x}% + ${pan}px),calc(${y}% + ${lift}px),0) rotateZ(${angle}deg) scale(${zoom}) perspective(1050px) rotateY(${yaw}deg)`,
      opacity: Math.abs(d)<.5 ? 1 : Math.max(0,1-solo*1.35),
      zIndex: 100 - Math.round(Math.abs(d)*12),
      visibility: Math.abs(d)>5 ? 'hidden' : 'visible'
    };
  }

  useEffect(() => {
    // Avoid competing with the opening deal or a gesture already in progress.
    let idle: number | undefined;
    let timer: number;
    let lastInput = performance.now();
    const recordInput = () => { lastInput = performance.now(); };
    const removeListeners = () => {
      window.removeEventListener('scroll', recordInput);
      window.removeEventListener('pointerdown', recordInput);
    };
    function prepare() {
      if (motion.current.frame || gesture.current || document.hidden || performance.now() - lastInput < 750) {
        timer = window.setTimeout(queueAudio, 800);
        return;
      }
      removeListeners();
      soundFX.prepareWheel();
    }
    function queueAudio() {
      if (window.requestIdleCallback) idle = window.requestIdleCallback(prepare);
      else prepare();
    }
    window.addEventListener('scroll', recordInput, {passive:true});
    window.addEventListener('pointerdown', recordInput, {passive:true});
    timer = window.setTimeout(queueAudio, 1100);
    return () => {
      removeListeners();
      window.clearTimeout(timer);
      if (idle !== undefined) window.cancelIdleCallback(idle);
    };
  }, []);

  useEffect(() => {
    const state = motion.current;
    function resetMotion() {
      cancelAnimationFrame(state.frame);
      gesture.current = null;
      state.frame = state.velocity = 0;
      state.position = state.target = state.displayed;
    }
    setMoving(false);
    camera.current.shot = wheelShot(0);
    const wheel = stage.current;
    const nav = wheel?.closest('.platform-home')?.querySelector('.game-top-nav');
    if (!wheel || !nav || !wheel.parentElement) return;
    const strip = wheel.parentElement;
    const footer = wheel.querySelector<HTMLElement>('.wheel-footer')!;
    const copy = wheel.querySelector<HTMLElement>('.wheel-feature')!;
    const title = wheel.querySelector<HTMLElement>('.wheel-type')!;
    const rays = wheel.querySelector<HTMLElement>('.wheel-rays')!;
    let frame = 0;
    let distance = 0;
    let offset = 0;
    function renderScroll() {
      frame = 0;
      const progress = distance > 0 ? Math.min(1,Math.max(0,(offset-strip.getBoundingClientRect().top)/distance)) : 0;
      const cam = camera.current;
      if (progress === cam.progress) return;
      cam.progress = progress;
      if (compact) {
        // Only the visible card transforms change. No screen-sized canvas or React scroll state.
        const {solo, spin} = mobileShot(progress);
        if (progress > 0 && wheel?.dataset.opening === 'true') setOpening(false);
        if (cam.shot.solo === solo && cam.shot.spin === spin && progress !== 0) return;
        cam.shot.solo = solo;
        cam.shot.spin = spin;
        paint();
        return;
      }
      cam.shot = wheelShot(progress);
      const shot = cam.shot;
      if (progress > 0 && wheel?.dataset.opening === "true") setOpening(false);
      footer.style.opacity = String(shot.controls);
      footer.style.transform = `translateY(${(shot.controls-1)*75}px)`;
      footer.inert = shot.controls < .45;
      copy.style.opacity = String(shot.copy);
      copy.style.transform = `translateY(${(1-shot.copy)*38}px)`;
      copy.inert = shot.copy < .5;
      title.style.opacity = String(shot.title*.4);
      title.style.transform = `scale(${.76+shot.title*.24})`;
      rays.style.transform = `translateX(${cam.width<760?0:-cam.width*.2*shot.close}px) scale(${1+shot.close*.7}) rotate(${progress*40}deg)`;
      paint();
    }
    function schedule() {
      if (!frame) frame = requestAnimationFrame(renderScroll);
    }
    const observer = new ResizeObserver(() => {
      const navHeight = nav.getBoundingClientRect().height;
      offset = getComputedStyle(nav).position==='sticky' ? navHeight : 0;
      wheel.style.setProperty('--nav-height', navHeight+'px');
      wheel.style.setProperty('--pin', offset+'px');
      distance = strip.offsetHeight-wheel.offsetHeight;
      camera.current.width = wheel.clientWidth;
      camera.current.height = wheel.clientHeight;
      camera.current.progress = -1;
      schedule();
    });
    [nav,strip,wheel].forEach(el=>observer.observe(el));
    window.addEventListener('scroll',schedule,{passive:true});
    return () => {
      window.removeEventListener('scroll',schedule);
      cancelAnimationFrame(frame);
      observer.disconnect();
      resetMotion();
    };
  }, [compact]);

  // Keep the live position out of React. A new target retains the current momentum.
  function paint() {
    const track = hub.current;
    if (!track) return;
    const position = motion.current.position;
    for (let i=0; i<track.children.length; i++) {
      const style = (track.children[i] as HTMLElement).style;
      const distance = Math.abs(closestTurn(position, i, count) - position);
      if (distance > (compact ? 2.5 : 5) || (!compact && distance >= .5 && camera.current.shot.solo >= .75)) {
        if (style.visibility !== 'hidden') style.visibility = 'hidden';
        continue;
      }
      Object.assign(style, pose(i,position));
    }
    const nearest = Math.round(motion.current.position);
    if (nearest !== motion.current.displayed) {
      motion.current.displayed = nearest;
      setTurn(nearest);
    }
  }

  function settle() {
    const m = motion.current;
    m.position = m.target;
    m.velocity = m.frame = 0;
    paint();
    setTurn(m.target);
    setMoving(false);
    soundFX.playWheelStop();
  }

  function tick(now: number) {
    const m = motion.current;
    m.frame = 0;
    if (gesture.current && moved.current) {
      paint();
      return;
    }
    // Exact damped spring step, in cards per second, independent of refresh rate.
    const dt = Math.max(0, (now - m.time) / 1000);
    m.time = now;
    const next = wheelStep(m.position, m.velocity, m.target, dt);
    m.position = next.position;
    m.velocity = next.velocity;
    if (next.done) return settle();
    paint();
    m.frame = requestAnimationFrame(tick);
  }

  function glide(target: number) {
    const m = motion.current;
    setOpening(false);
    m.target = target;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      cancelAnimationFrame(m.frame);
      return settle();
    }
    setMoving(true);
    if (!m.frame) {
      m.time = performance.now();
      m.frame = requestAnimationFrame(tick);
    }
  }

  function move(by: number) {
    if (camera.current.shot.controls < .45 || !by || gesture.current) return;
    soundFX.playWheelTurn();
    const m = motion.current;
    const pending = m.target - m.position;
    // A reversal responds immediately, even after several fast presses.
    glide(pending * by < -.5 ? Math.round(m.position) + by : m.target + by);
  }

  function select(index: number, size: number) {
    const m = motion.current;
    const next = closestTurn(m.position, index, size);
    if (next === m.target && !moving) return;
    soundFX.playWheelTurn();
    glide(next);
  }

  function release(time: number, cancelled = false) {
    const start = gesture.current;
    gesture.current = null;
    if (!start || !moved.current) return;
    const m = motion.current;
    if (cancelled || time - start.time > 80) m.velocity = 0;
    m.time = performance.now();
    glide(wheelRelease(start.origin, m.position, m.velocity, cancelled));
  }
  return (
    <div className="wheel-story" key={compact ? "touch" : "wide"} data-compact={compact}>
    <section ref={stage} data-scene={selected} data-tint={current.color} className="game-wheel" data-opening={opening} data-moving={moving} aria-label="الألعاب المتاحة" aria-roledescription="قائمة دوّارة"
      style={{ '--accent': current.color } as CSSProperties}
      onWheel={e => {
        if (Math.abs(e.deltaX) <= Math.abs(e.deltaY) || e.ctrlKey) return;
        const s = scroll.current;
        const dx = e.deltaMode === 0 ? e.deltaX : e.deltaX * 24;
        if (e.timeStamp-s.time > 120 || s.distance*dx < 0) s.distance = 0;
        s.time = e.timeStamp;
        s.distance += dx;
        if (Math.abs(s.distance) >= 48 && s.time-s.lastStep >= 200) {
          move(Math.sign(s.distance));
          s.distance = 0;
          s.lastStep = s.time;
        }
      }}
      tabIndex={0} onKeyDown={e => {
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          e.preventDefault();
          if (e.repeat && Math.abs(motion.current.target-motion.current.position)>1.6) return;
          move(e.key === 'ArrowLeft' ? 1 : -1);
        }
      }}>
      <div className="wheel-atmosphere" aria-hidden="true">
        {games.map((game,i) => <div key={game.name} className="wheel-wash" data-scene={i}
          style={{'--wash': washes[i], opacity: selected===i ? 1 : 0} as CSSProperties}/>)}
        {!compact && <>
        <canvas className="wheel-depth"/>
        <Signal tint={selected===0 ? '#8331ac' : current.color} scene={selected}/>
        </>}
        <div className="wheel-rays">
          {!compact && Array.from({length:54},(_,i)=><i key={i} style={{transform:`rotate(${i*360/54}deg) translateY(${18+i%6}vmin)`,height:(3+(i*13)%19)+'vmin'}}/>)}
        </div>
        <div className="wheel-type">{current.name}</div>
        <div className="wheel-grain"/>
      </div>
      <div className="wheel-marquee">
        <h1>اختار لعبتك</h1>{extra}
        <a href="#challenge-arena" onClick={()=>soundFX.playNavigate()}>ساحة التحدي</a>
      </div>
      <div className="wheel-stage"
        onPointerDown={e => {
          if (camera.current.shot.controls < .45 || !e.isPrimary || e.button !== 0) return;
          moved.current = false;
          gesture.current = {x:e.clientX, y:e.clientY, lastX:e.clientX, origin:motion.current.position,
            time:e.timeStamp, width:hub.current!.clientWidth * 1.2};
        }}
        onPointerMove={e => {
          const start = gesture.current;
          if (!start || !e.isPrimary) return;
          const dx = e.clientX - start.x;
          if (!moved.current) {
            const axis = swipeAxis(dx, e.clientY - start.y);
            if (axis === 'pending') return;
            if (axis === 'vertical') {
              gesture.current = null;
              moved.current = true;
              return;
            }
            start.origin = motion.current.position;
            e.currentTarget.setPointerCapture(e.pointerId);
            moved.current = true;
            setOpening(false);
            setMoving(true);
            soundFX.playWheelTurn();
          }
          const m = motion.current;
          const speed = (e.clientX - start.lastX)*1000 / (start.width * Math.max(8,e.timeStamp-start.time));
          m.velocity = Math.max(-9, Math.min(9, m.velocity * .35 + speed * .65));
          start.lastX = e.clientX;
          start.time = e.timeStamp;
          m.position = start.origin + dx/start.width;
          if (!m.frame) m.frame = requestAnimationFrame(tick);
        }}
        onPointerUp={e => { if (e.isPrimary) release(e.timeStamp); }}
        onPointerCancel={e => {if(e.isPrimary) release(e.timeStamp,true);}}
        onLostPointerCapture={e => {
          // The card's implicit touch capture ends when the stage takes over.
          if (e.isPrimary && e.target === e.currentTarget) release(e.timeStamp,true);
        }}
        onPointerLeave={()=>{ if(!moved.current) gesture.current=null; }}>
        <div className="wheel-arrival">
          <div ref={hub} className="wheel-hub">
            {(compact ? games : [...games,...games]).map((game,i) => {
              return <div key={i} className="wheel-slot" data-current={active===i}
                style={{'--card':game.color,...pose(i, motion.current.position)} as CSSProperties}
                onClick={()=>{
                  if (moved.current || camera.current.shot.controls < .45) return;
                  if (active === i && !moving) play.current?.querySelector<HTMLElement>('.platform-btn')?.click();
                  else select(i, count);
                }}>
                <div aria-hidden="true" className="wheel-face">
                  <div className="wheel-label">
                    <div className="wheel-art">{game.art}</div>

                  </div>

                </div>
                {(compact || active===i) && <><i className="wheel-edge" aria-hidden="true"/><i className="wheel-edge wheel-edge-end" aria-hidden="true"/><div className="wheel-reverse" aria-hidden="true">
                  {compact ? <div className="wheel-tip">
                    <strong>{game.name}</strong>
                    <span>{highlights[game.name]}</span>
                  </div> : <svg viewBox="0 0 200 260" fill="none" stroke="currentColor">
                    {[0,180].map(angle=><g key={angle} transform={`rotate(${angle} 100 130)`}>
                      {Array.from({length:9},(_,k)=><path key={k} strokeWidth=".7"
                        d={`M14 ${25+k*10} Q100 ${118-k*13} 186 ${25+k*10}`}/>)}
                    </g>)}
                    <circle cx="100" cy="130" r="46" fill="#181629"/>
                    <circle cx="100" cy="130" r="41" strokeDasharray="1 3"/>
                    <path strokeWidth="8" strokeLinecap="round" d="M117 119C117 98 82 98 82 119C82 132 100 130 100 140M100 153v1"/>
                  </svg>}
                </div></>}
              </div>;
            })}
          </div>
        </div>
      </div>
      {!compact && <aside className="wheel-feature" data-game={current.name} inert>
        <h2 aria-label={current.name}>
          {current.name === 'تحدي 30 ثانية' ? (
            <>
              <span className="wheel-challenge">تحدّي الـ</span>
              <span className="wheel-seconds"><b dir="ltr">30</b> ثانية</span>
            </>
          ) : (
            <>{firstWord} <em>{rest.join(' ')}</em></>
          )}
        </h2>
        <p>{highlights[current.name]}</p>
        <div className="platform-actions">{current.actions}</div>
      </aside>}
      <div className="wheel-footer">
        <div className="wheel-index" aria-hidden="true" dir="ltr">
          <b>{String(selected+1).padStart(2,'0')}</b>
          <span><i style={{transform:'scaleX('+((selected+1)/games.length)+')'}}/></span>
          {String(games.length).padStart(2,'0')}
        </div>
        <div className="wheel-scroll" aria-hidden="true">مرّر لاستكشاف اللعبة</div>
        <button className="wheel-prev" type="button" aria-label="اللعبة السابقة" onClick={()=>move(-1)}><ChevronRight/></button>
        <div className="wheel-details" ref={play}>
          <div className="wheel-dots">
            {games.map((game,i)=><button type="button" key={game.name} aria-label={game.name}
              style={{'--dot':game.color} as CSSProperties} aria-current={selected===i} onClick={()=>select(i,games.length)}/>)}
          </div>
          <div className="wheel-copy" inert={moving} aria-live="polite">
          <div key={active} className="wheel-caption"><h2>{firstWord} <em>{rest.join(" ")}</em></h2><p>{current.description}</p></div>
          <div className="platform-actions">{current.actions}</div>
          </div>
        </div>
        <button className="wheel-next" type="button" aria-label="اللعبة التالية" onClick={()=>move(1)}><ChevronLeft/></button>
      </div>
    </section>
    </div>
  );
}
