import { useCallback, useRef, useState } from 'react';

export interface HistoryStackControls<T> {
  canUndo: boolean;
  canRedo: boolean;
  undoCount: number;
  redoCount: number;
  recordSnapshot: (prevSnapshot: T, groupKey?: string) => void;
  pushUndoOnly: (prevSnapshot: T) => void;
  stepUndo: (currentSnapshot: T, apply: (snapshot: T) => void) => void;
  stepRedo: (currentSnapshot: T, apply: (snapshot: T) => void) => void;
  resetHistory: () => void;
}

export class HistoryStackEngine<T> {
  private undoStack: T[] = [];
  private redoStack: T[] = [];
  private lastGroup: { key: string; ts: number } | null = null;

  constructor(
    private readonly maxSteps = 30,
    private readonly coalesceMs = 900
  ) {}

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  get undoCount(): number {
    return this.undoStack.length;
  }

  get redoCount(): number {
    return this.redoStack.length;
  }

  recordSnapshot(prevSnapshot: T, groupKey?: string, now = Date.now()): void {
    if (
      groupKey &&
      this.lastGroup &&
      this.lastGroup.key === groupKey &&
      now - this.lastGroup.ts < this.coalesceMs &&
      this.undoStack.length > 0
    ) {
      this.lastGroup.ts = now;
      this.redoStack = [];
      return;
    }

    this.undoStack.push(prevSnapshot);
    if (this.undoStack.length > this.maxSteps) {
      this.undoStack.shift();
    }
    this.redoStack = [];
    this.lastGroup = groupKey ? { key: groupKey, ts: now } : null;
  }

  stepUndo(currentSnapshot: T, apply: (snapshot: T) => void): void {
    const prev = this.undoStack.pop();
    if (prev === undefined) return;
    this.redoStack.push(currentSnapshot);
    if (this.redoStack.length > this.maxSteps) {
      this.redoStack.shift();
    }
    this.lastGroup = null;
    apply(prev);
  }

  stepRedo(currentSnapshot: T, apply: (snapshot: T) => void): void {
    const next = this.redoStack.pop();
    if (next === undefined) return;
    this.undoStack.push(currentSnapshot);
    if (this.undoStack.length > this.maxSteps) {
      this.undoStack.shift();
    }
    this.lastGroup = null;
    apply(next);
  }

  reset(): void {
    this.undoStack = [];
    this.redoStack = [];
    this.lastGroup = null;
  }
}

/**
 * Lightweight, zero-cost undo/redo stack for studio editors.
 */
export function useHistoryStack<T>(
  maxSteps = 30,
  coalesceMs = 900
): HistoryStackControls<T> {
  const engineRef = useRef<HistoryStackEngine<T> | null>(null);
  if (!engineRef.current) {
    engineRef.current = new HistoryStackEngine<T>(maxSteps, coalesceMs);
  }
  const [, setVersion] = useState(0);

  const bump = useCallback(() => {
    setVersion((v) => (v + 1) % 1000000);
  }, []);

  const recordSnapshot = useCallback(
    (prevSnapshot: T, groupKey?: string) => {
      engineRef.current?.recordSnapshot(prevSnapshot, groupKey);
      bump();
    },
    [bump]
  );

  const pushUndoOnly = useCallback(
    (prevSnapshot: T) => {
      recordSnapshot(prevSnapshot);
    },
    [recordSnapshot]
  );

  const stepUndo = useCallback(
    (currentSnapshot: T, apply: (snapshot: T) => void) => {
      engineRef.current?.stepUndo(currentSnapshot, apply);
      bump();
    },
    [bump]
  );

  const stepRedo = useCallback(
    (currentSnapshot: T, apply: (snapshot: T) => void) => {
      engineRef.current?.stepRedo(currentSnapshot, apply);
      bump();
    },
    [bump]
  );

  const resetHistory = useCallback(() => {
    engineRef.current?.reset();
    bump();
  }, [bump]);

  return {
    canUndo: engineRef.current.canUndo,
    canRedo: engineRef.current.canRedo,
    undoCount: engineRef.current.undoCount,
    redoCount: engineRef.current.redoCount,
    recordSnapshot,
    pushUndoOnly,
    stepUndo,
    stepRedo,
    resetHistory,
  };
}
