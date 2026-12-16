import { describe, expect, it } from 'vitest';
import { HistoryStackEngine } from '../utils/useHistoryState';

describe('HistoryStackEngine', () => {
  it('records snapshots, steps undo/redo accurately, and clears redo on new edit', () => {
    const engine = new HistoryStackEngine<string>(10, 0);
    let current = 'v0';

    expect(engine.canUndo).toBe(false);
    expect(engine.canRedo).toBe(false);

    engine.recordSnapshot(current);
    current = 'v1';
    engine.recordSnapshot(current);
    current = 'v2';

    expect(engine.canUndo).toBe(true);
    expect(engine.undoCount).toBe(2);

    engine.stepUndo(current, (prev) => {
      current = prev;
    });
    expect(current).toBe('v1');
    expect(engine.canRedo).toBe(true);

    engine.stepRedo(current, (next) => {
      current = next;
    });
    expect(current).toBe('v2');
    expect(engine.canRedo).toBe(false);

    engine.stepUndo(current, (prev) => {
      current = prev;
    });
    engine.recordSnapshot(current);
    current = 'v3';
    expect(engine.canRedo).toBe(false);
  });

  it('coalesces rapid edits sharing the same groupKey within coalesceMs', () => {
    const engine = new HistoryStackEngine<string>(10, 1000);
    let current = 'a';

    engine.recordSnapshot('a', 'typing', 100);
    current = 'ab';
    engine.recordSnapshot('ab', 'typing', 300);
    current = 'abc';

    expect(engine.undoCount).toBe(1);
    engine.stepUndo(current, (prev) => {
      current = prev;
    });
    expect(current).toBe('a');
  });
});
