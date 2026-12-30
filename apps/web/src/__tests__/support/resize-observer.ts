/**
 * A `ResizeObserver` for jsdom, which has none. Nothing is laid out there, so
 * it never reports by itself; `resize` reports one for a spec whose subject
 * reacts to it. Install it with `vi.stubGlobal('ResizeObserver', …)`.
 */
export class ResizeObserverStub implements ResizeObserver {
  constructor(private readonly callback: ResizeObserverCallback) {}

  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}

  resize(): void {
    this.callback([], this);
  }
}
