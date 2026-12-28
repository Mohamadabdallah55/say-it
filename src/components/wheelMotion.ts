// Positions are measured in card intervals; angles are only needed when painting.
export function wheelStep(position: number, velocity: number, target: number, dt: number) {
  const x = position - target;
  const a = (velocity + 14*x) / 9;
  const decay = Math.exp(-14*dt);
  const sin = Math.sin(9*dt), cos = Math.cos(9*dt);
  const delta = decay * (x*cos + a*sin);
  const speed = 9*decay*(a*cos - x*sin) - 14*delta;
  const done = Math.abs(delta) < .003 && Math.abs(speed) < .12;
  return {position: done ? target : target + delta, velocity: done ? 0 : speed, done};
}

// Select the closest physical copy, including when the user interrupts a spin.
export function closestTurn(position: number, index: number, count: number) {
  return index + count * Math.round((position-index)/count);
}

// Normalized scroll position drives the shot in both directions, without timers.
export function wheelShot(progress: number) {
  const ease = (from: number, to: number) => {
    const t = Math.max(0, Math.min(1, (progress-from)/(to-from)));
    return t*t*(3-2*t);
  };
  return {
    solo: ease(0,.19) - ease(.76,.97),
    close: ease(.1,.32) - ease(.45,.67),
    spin: ease(.38,.68),
    copy: ease(.14,.27) - ease(.4,.53),
    title: ease(.5,.68) - ease(.78,.97),
    lineup: ease(.75,1),
    controls: 1 - ease(.01,.14) + ease(.88,1),
  };
}

// Pause on the reverse long enough to read it. A single scroll returns to the deck.
export function mobileShot(progress: number) {
  const ease = (start: number, end: number) => {
    const t = Math.max(0, Math.min(1, (progress - start) / (end - start)));
    return t * t * (3 - 2 * t);
  };
  return {
    solo: ease(0, .25) - ease(.75, 1),
    spin: .5 * (ease(.12, .41) + ease(.59, .88)),
  };
}

// Resolve the gesture once. Small diagonal drift must not rotate a card on page scroll.
export function swipeAxis(dx: number, dy: number) {
  if (Math.max(Math.abs(dx), Math.abs(dy)) < 7) return 'pending';
  return Math.abs(dx) > Math.abs(dy) * 1.2 ? 'horizontal' : 'vertical';
}

export function wheelRelease(origin: number, position: number, velocity: number, cancelled: boolean) {
  if (cancelled) return Math.round(origin);
  // A flick can finish a card, but must not skip past the next one at high refresh rates.
  const travel = position - origin;
  const momentum = Math.max(-.45, Math.min(.45, velocity * .1));
  const projected = Math.round(position + momentum);
  if (Math.abs(travel) >= .28 && projected === Math.round(origin) && travel * velocity >= 0) {
    return Math.round(origin) + Math.sign(travel);
  }
  return projected;
}
