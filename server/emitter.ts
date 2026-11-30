type Listener = (...args: any[]) => void

/**
 * A tiny event emitter, like Node's EventEmitter but with no Node import, so the chat code
 * also runs in the browser (the demo on GitHub Pages).
 */
export class Emitter {
  private listeners = new Map<string, Set<Listener>>()

  on(event: string, listener: Listener) {
    let set = this.listeners.get(event)
    if (!set) this.listeners.set(event, (set = new Set()))
    set.add(listener)
    return this
  }

  off(event: string, listener: Listener) {
    this.listeners.get(event)?.delete(listener)
    return this
  }

  /** Calls every listener of `event`; returns false when nobody listens. */
  emit(event: string, ...args: unknown[]) {
    const set = this.listeners.get(event)
    if (!set?.size) return false
    // A copy, so a listener that removes itself doesn't skip the next one.
    for (const listener of [...set]) listener(...args)
    return true
  }
}
