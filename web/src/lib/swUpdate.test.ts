import { describe, expect, it, vi } from 'vitest';
import { reloadOnControllerChange } from './swUpdate';

function fakeContainer(controller: unknown) {
  const listeners: Record<string, Array<() => void>> = {};
  return {
    controller,
    listeners,
    addEventListener(type: string, cb: () => void) {
      (listeners[type] ??= []).push(cb);
    },
    fire(type: string) {
      for (const cb of listeners[type] ?? []) cb();
    },
  };
}

describe('reloadOnControllerChange', () => {
  it('reloads once when a new service worker takes control', () => {
    const container = fakeContainer({ scriptURL: 'old/sw.js' });
    const reload = vi.fn();

    reloadOnControllerChange(container, reload);
    container.fire('controllerchange');
    container.fire('controllerchange');

    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('does nothing on a first uncontrolled load', () => {
    const container = fakeContainer(null);
    const reload = vi.fn();

    reloadOnControllerChange(container, reload);
    container.fire('controllerchange');

    expect(reload).not.toHaveBeenCalled();
  });

  it('does nothing without a service worker container', () => {
    const reload = vi.fn();
    expect(() => reloadOnControllerChange(undefined, reload)).not.toThrow();
    expect(reload).not.toHaveBeenCalled();
  });
});
