/**
 * Circuit breaker state machine.
 *
 * The breaker is a pure state machine driven by explicit success/failure
 * reports.  It never inspects wall-clock time itself; callers pass a clock
 * function so tests can advance time deterministically.  This keeps the
 * breaker usable in environments where Date.now() is unavailable or where a
 * monotonic clock is preferred.
 *
 * States:
 *   closed     - calls are allowed; consecutive failures are counted.
 *   open       - calls are blocked until the cooldown expires.
 *   half-open  - a single probe call is allowed; its outcome decides the
 *                transition back to closed or open.
 *
 * The half-open state intentionally allows exactly one probe at a time.
 * Concurrent probes would defeat the purpose of the state, so `allow()`
 * returns false for every call after the first probe until the probe is
 * resolved via `success()` or `failure()`.
 */

export const State = Object.freeze({
  CLOSED: 'closed',
  OPEN: 'open',
  HALF_OPEN: 'half-open',
});

const DEFAULTS = Object.freeze({
  failureThreshold: 3,
  cooldownMs: 1000,
  // A clock returning milliseconds since an arbitrary epoch.  Date.now()
  // is the natural default, but tests inject a deterministic fake.
  now: () => Date.now(),
});

/**
 * @param {object} [options]
 * @param {number} [options.failureThreshold=3] Consecutive failures before opening.
 * @param {number} [options.cooldownMs=1000] Milliseconds to stay open before half-open.
 * @param {() => number} [options.now] Clock function returning milliseconds.
 */
export class CircuitBreaker {
  constructor(options = {}) {
    const { failureThreshold, cooldownMs, now } = { ...DEFAULTS, ...options };

    if (!Number.isInteger(failureThreshold) || failureThreshold < 1) {
      throw new RangeError('failureThreshold must be a positive integer');
    }
    if (!Number.isFinite(cooldownMs) || cooldownMs < 0) {
      throw new RangeError('cooldownMs must be a non-negative finite number');
    }
    if (typeof now !== 'function') {
      throw new TypeError('now must be a function returning a number');
    }

    this.failureThreshold = failureThreshold;
    this.cooldownMs = cooldownMs;
    this._now = now;

    this._state = State.CLOSED;
    this._consecutiveFailures = 0;
    this._openedAt = null;
  }

  get state() {
    return this._state;
  }

  get consecutiveFailures() {
    return this._consecutiveFailures;
  }

  /**
   * Returns true when a call is permitted right now.
   *
   * In the open state this has the side effect of transitioning to
   * half-open once the cooldown has elapsed, and of claiming the single
   * probe slot.  Calling it when no call is about to be made would consume
   * the probe, so callers should only call it immediately before the
   * guarded operation.
   */
  allow() {
    if (this._state === State.CLOSED) {
      return true;
    }

    if (this._state === State.HALF_OPEN) {
      // The probe is already in flight; block concurrent calls.
      return false;
    }

    // Open: check whether the cooldown has elapsed.
    const elapsed = this._now() - this._openedAt;
    if (elapsed >= this.cooldownMs) {
      this._state = State.HALF_OPEN;
      return true;
    }

    return false;
  }

  /**
   * Reports a successful call.
   *
   * A success in half-open closes the breaker and resets the failure
   * count.  A success in closed resets the failure count.  A success in
   * open is ignored because the breaker is still blocking calls.
   */
  success() {
    if (this._state === State.OPEN) {
      return;
    }

    this._consecutiveFailures = 0;
    this._state = State.CLOSED;
  }

  /**
   * Reports a failed call.
   *
   * A failure in half-open reopens the breaker immediately; the single
   * probe is considered representative.  A failure in closed increments
   * the consecutive-failure count and may open the breaker.  A failure in
   * open is ignored because the breaker is still blocking calls.
   */
  failure() {
    if (this._state === State.OPEN) {
      return;
    }

    this._consecutiveFailures += 1;

    if (this._state === State.HALF_OPEN) {
      this._open();
      return;
    }

    if (this._consecutiveFailures >= this.failureThreshold) {
      this._open();
    }
  }

  _open() {
    this._state = State.OPEN;
    this._openedAt = this._now();
  }
}
