import { expect, it, vi } from 'vitest';
import { store } from '../src/content/store';

it('combines view and geometry requests in one frame and skips stationary layout', () => {
  let frame!: () => void;
  const schedule = vi.fn((next: () => void) => { frame = next; });
  vi.stubGlobal('requestAnimationFrame', schedule);
  const measure = vi.fn();
  const render = vi.fn();
  const unsubscribe = store.subscribe(render);
  store.onBeforeRender(measure);
  try {
    store.update();
    store.updateView();
    frame();
    expect(schedule).toHaveBeenCalledTimes(1);
    expect(measure).not.toHaveBeenCalled();
    store.updateView();
    store.invalidateGeometry();
    store.invalidateGeometry();
    frame();
    expect(schedule).toHaveBeenCalledTimes(2);
    expect(render).toHaveBeenCalledTimes(2);
    expect(measure).toHaveBeenCalledTimes(1);
  } finally {
    unsubscribe();
    store.onBeforeRender(() => {});
    vi.unstubAllGlobals();
  }
});
