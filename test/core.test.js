import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CircuitBreaker, State } from '../src/index.js';

/**
 * A controllable clock.  The breaker only ever reads it, so tests can
 * advance time by mutating `current`.
 */
function fakeClock(start = 0) {
  let current = start;
  const now = () => current;
  now.advance = (ms) => {
    current += ms;
  };
  return now;
}

test('starts closed and allows calls', () => {
  const cb = new CircuitBreaker({ now: fakeClock() });
  assert.equal(cb.state, State.CLOSED);
  assert.equal(cb.consecutiveFailures, 0);
  assert.equal(cb.allow(), true);
});

test('opens after the configured number of consecutive failures', () => {
  const cb = new CircuitBreaker({ failureThreshold: 2, now: fakeClock() });
  cb.failure();
  assert.equal(cb.state, State.CLOSED);
  assert.equal(cb.consecutiveFailures, 1);
  cb.failure();
  assert.equal(cb.state, State.OPEN);
  assert.equal(cb.consecutiveFailures, 2);
  assert.equal(cb.allow(), false);
});

test('a success resets the consecutive failure count', () => {
  const cb = new CircuitBreaker({ failureThreshold: 2, now: fakeClock() });
  cb.failure();
  cb.success();
  assert.equal(cb.consecutiveFailures, 0);
  cb.failure();
  assert.equal(cb.state, State.CLOSED);
});

test('stays open until the cooldown elapses', () => {
  const clock = fakeClock(1000);
  const cb = new CircuitBreaker({ failureThreshold: 1, cooldownMs: 500, now: clock });
  cb.failure();
  assert.equal(cb.state, State.OPEN);

  clock.advance(499);
  assert.equal(cb.allow(), false);
  assert.equal(cb.state, State.OPEN);

  clock.advance(1);
  assert.equal(cb.allow(), true);
  assert.equal(cb.state, State.HALF_OPEN);
});

test('half-open allows exactly one probe', () => {
  const clock = fakeClock();
  const cb = new CircuitBreaker({ failureThreshold: 1, cooldownMs: 0, now: clock });
  cb.failure();
  assert.equal(cb.allow(), true); // transitions to half-open and claims probe
  assert.equal(cb.state, State.HALF_OPEN);
  assert.equal(cb.allow(), false); // probe already in flight
});

test('a successful probe closes the breaker', () => {
  const clock = fakeClock();
  const cb = new CircuitBreaker({ failureThreshold: 1, cooldownMs: 0, now: clock });
  cb.failure();
  cb.allow(); // half-open
  cb.success();
  assert.equal(cb.state, State.CLOSED);
  assert.equal(cb.consecutiveFailures, 0);
  assert.equal(cb.allow(), true);
});

test('a failed probe reopens the breaker', () => {
  const clock = fakeClock();
  const cb = new CircuitBreaker({ failureThreshold: 5, cooldownMs: 100, now: clock });
  cb.failure();
  cb.failure();
  cb.failure();
  cb.failure();
  cb.failure(); // opens
  clock.advance(100);
  cb.allow(); // half-open
  cb.failure();
  assert.equal(cb.state, State.OPEN);
  assert.equal(cb.consecutiveFailures, 6);
  assert.equal(cb.allow(), false);
});

test('failure and success are ignored while open', () => {
  const clock = fakeClock();
  const cb = new CircuitBreaker({ failureThreshold: 1, cooldownMs: 100, now: clock });
  cb.failure();
  assert.equal(cb.state, State.OPEN);

  cb.failure();
  assert.equal(cb.consecutiveFailures, 1);
  cb.success();
  assert.equal(cb.state, State.OPEN);
  assert.equal(cb.consecutiveFailures, 1);
});

test('constructor rejects invalid options', () => {
  const clock = fakeClock();
  assert.throws(() => new CircuitBreaker({ failureThreshold: 0, now: clock }), RangeError);
  assert.throws(() => new CircuitBreaker({ failureThreshold: 1.5, now: clock }), RangeError);
  assert.throws(() => new CircuitBreaker({ cooldownMs: -1, now: clock }), RangeError);
  assert.throws(() => new CircuitBreaker({ cooldownMs: Infinity, now: clock }), RangeError);
  assert.throws(() => new CircuitBreaker({ now: 'not a function' }), TypeError);
});

test('zero cooldown transitions immediately on the next allow', () => {
  const clock = fakeClock();
  const cb = new CircuitBreaker({ failureThreshold: 1, cooldownMs: 0, now: clock });
  cb.failure();
  assert.equal(cb.state, State.OPEN);
  assert.equal(cb.allow(), true);
  assert.equal(cb.state, State.HALF_OPEN);
});
