import { test } from 'node:test';
import assert from 'node:assert/strict';
import { closestTurn, wheelStep, wheelShot, mobileShot, swipeAxis, wheelRelease } from './wheelMotion';

test('picks the nearest duplicate across the seam in either direction', () => {
  assert.equal(closestTurn(6.9, 0, 7), 7);
  assert.equal(closestTurn(-.2, 6, 7), -1);
  assert.equal(closestTurn(-14.2, 12, 14), -16);
});

test('the same elapsed time gives the same pose after reversing', () => {
  const single = wheelStep(.7, 6, -1, .1);
  for (const hz of [30, 60, 120]) {
    let state = { position: .7, velocity: 6, done: false };
    for (let i = 0; i < hz / 10; i++) state = wheelStep(state.position, state.velocity, -1, 1/hz);
    assert.ok(Math.abs(state.position - single.position) < 1e-10);
    assert.ok(Math.abs(state.velocity - single.velocity) < 1e-10);
    assert.deepEqual(wheelStep(state.position, state.velocity, -1, 1), { position:-1, velocity:0, done:true });
  }
});

test('scroll separates the selected game, turns it over and returns the lineup', () => {
  assert.equal(wheelShot(0).controls, 1);
  assert.equal(wheelShot(.33).close, 1);
  assert.equal(wheelShot(.33).copy, 1);
  assert.ok(Math.abs(wheelShot(.53).spin-.5)<1e-9);
  assert.equal(wheelShot(.7).title, 1);
  assert.equal(wheelShot(1).solo, 0);
  assert.equal(wheelShot(1).lineup, 1);
  assert.equal(wheelShot(1).controls, 1);
});

test('vertical scroll wins over diagonal drift and an interrupted drag snaps back', () => {
  assert.equal(swipeAxis(4, 5), 'pending');
  assert.equal(swipeAxis(8, 14), 'vertical');
  assert.equal(swipeAxis(-9, 8), 'vertical');
  assert.equal(swipeAxis(-10, 2), 'horizontal');
  assert.equal(wheelRelease(7, 7.9, 9, true), 7);
});

test('a deliberate short swipe completes, and fast flicks do not overshoot a card', () => {
  assert.equal(wheelRelease(0, .29, 0, false), 1);
  assert.equal(wheelRelease(0, -.29, 0, false), -1);
  assert.equal(wheelRelease(7, 7.95, 9, false), 8);
  assert.equal(wheelRelease(2, 2.16, 0, false), 2);
});

test('mobile scroll isolates a card, holds the reverse and restores the deck', () => {
  assert.deepEqual(mobileShot(0), {solo: 0, spin: 0});
  assert.deepEqual(mobileShot(.43), {solo: 1, spin: .5});
  assert.deepEqual(mobileShot(.57), {solo: 1, spin: .5});
  assert.deepEqual(mobileShot(1), {solo: 0, spin: 1});
  for (let i = 0; i <= 100; i++) {
    assert.ok(Math.abs(mobileShot(i / 100).spin + mobileShot(1 - i / 100).spin - 1) < 1e-8);
  }
});
