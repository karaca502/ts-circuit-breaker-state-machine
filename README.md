# ts-circuit-breaker-state-machine

A dependency-free circuit breaker that tracks consecutive failures and gates calls through closed, open, and half-open states.

```js
import { CircuitBreaker, State } from './src/index.js';

const breaker = new CircuitBreaker({
  failureThreshold: 3, // consecutive failures before opening
  cooldownMs: 1000,    // time to stay open before probing
});

if (breaker.allow()) {
  try {
    await doSomethingRisky();
    breaker.success();
  } catch (err) {
    breaker.failure();
  }
}

console.log(breaker.state); // 'closed' | 'open' | 'half-open'
```

## Why this exists

Most circuit breaker libraries reach for timers or wall-clock checks internally, which makes them hard to test and awkward to embed in runtimes with virtual clocks. This one is a pure state machine: it never reads the clock itself, it only calls a `now` function you provide. The trade-off is that you must pass a clock, but the payoff is that every transition is deterministic and testable without sleeping.

## The awkward edge

`allow()` has a side effect in the open state: once the cooldown has elapsed, it transitions to half-open and claims the single probe slot. If you call `allow()` speculatively and then do not make the call, the probe is consumed and the next legitimate caller is blocked. Call `allow()` immediately before the guarded operation, and always report the outcome with `success()` or `failure()`.

## API

### `new CircuitBreaker(options?)`

- `options.failureThreshold` (number, default `3`) — consecutive failures before opening. Must be a positive integer.
- `options.cooldownMs` (number, default `1000`) — milliseconds to remain open before allowing a probe. Must be a non-negative finite number.
- `options.now` (function, default `Date.now`) — returns the current time in milliseconds. Inject a fake for deterministic tests.

### `breaker.allow()`

Returns `true` if a call is permitted. In the open state, transitions to half-open once the cooldown has elapsed and returns `true` for exactly one probe. Returns `false` otherwise.

### `breaker.success()`

Reports a successful call. In half-open, closes the breaker and resets the failure count. In closed, resets the failure count. Ignored while open.

### `breaker.failure()`

Reports a failed call. In half-open, reopens the breaker. In closed, increments the failure count and opens the breaker when the threshold is reached. Ignored while open.

### `breaker.state`

One of `State.CLOSED` (`'closed'`), `State.OPEN` (`'open'`), or `State.HALF_OPEN` (`'half-open'`).

### `breaker.consecutiveFailures`

The current count of consecutive failures.
