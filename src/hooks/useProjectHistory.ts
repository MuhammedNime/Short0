import { Dispatch, MutableRefObject, SetStateAction, useCallback, useEffect, useRef, useState } from 'react';
import { QuizProject } from '../types/quiz';
import { triggerHaptic } from '../utils/haptics';

export function useProjectHistory(
  projectRef: MutableRefObject<QuizProject>,
  setProject: Dispatch<SetStateAction<QuizProject>>,
  setActiveSlideIndex: Dispatch<SetStateAction<number>>,
  hasLocalMutationRef: MutableRefObject<boolean>
) {
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const pastRef = useRef<QuizProject[]>([]);
  const futureRef = useRef<QuizProject[]>([]);
  const lastHistoryPushTimeRef = useRef(0);

  const resetHistory = useCallback((markMutated = false) => {
    pastRef.current = [];
    futureRef.current = [];
    lastHistoryPushTimeRef.current = 0;
    setCanUndo(false);
    setCanRedo(false);
    hasLocalMutationRef.current = markMutated;
  }, [hasLocalMutationRef]);

  const updateProject = useCallback(
    (updater: (prev: QuizProject) => QuizProject, immediateHistory = false) => {
      hasLocalMutationRef.current = true;
      setProject((prev) => {
        const nextRaw = updater(prev);
        if (nextRaw === prev) return prev;
        const next: QuizProject = { ...nextRaw, updatedAt: Date.now() };
        const now = Date.now();
        if (
          immediateHistory ||
          now - lastHistoryPushTimeRef.current > 450 ||
          pastRef.current.length === 0
        ) {
          pastRef.current = [
            ...pastRef.current.filter((snap) => snap.id === prev.id).slice(-39),
            prev,
          ];
          lastHistoryPushTimeRef.current = now;
        }
        futureRef.current = [];
        setCanUndo(pastRef.current.length > 0);
        setCanRedo(false);
        return next;
      });
    },
    [hasLocalMutationRef, setProject]
  );

  const handleUndo = useCallback(() => {
    const activeId = projectRef.current.id;
    const validPast = pastRef.current.filter((snap) => snap.id === activeId);
    if (validPast.length === 0) {
      pastRef.current = [];
      setCanUndo(false);
      return;
    }
    triggerHaptic('light');
    const prevSnapshot = validPast[validPast.length - 1];
    pastRef.current = validPast.slice(0, -1);
    futureRef.current = [
      projectRef.current,
      ...futureRef.current.filter((snap) => snap.id === activeId),
    ].slice(0, 40);
    setProject(prevSnapshot);
    setActiveSlideIndex((idx) => Math.min(idx, Math.max(0, prevSnapshot.slides.length - 1)));
    setCanUndo(pastRef.current.length > 0);
    setCanRedo(futureRef.current.length > 0);
  }, [projectRef, setActiveSlideIndex, setProject]);

  const handleRedo = useCallback(() => {
    const activeId = projectRef.current.id;
    const validFuture = futureRef.current.filter((snap) => snap.id === activeId);
    if (validFuture.length === 0) {
      futureRef.current = [];
      setCanRedo(false);
      return;
    }
    triggerHaptic('light');
    const nextSnapshot = validFuture[0];
    futureRef.current = validFuture.slice(1);
    pastRef.current = [
      ...pastRef.current.filter((snap) => snap.id === activeId).slice(-39),
      projectRef.current,
    ];
    setProject(nextSnapshot);
    setActiveSlideIndex((idx) => Math.min(idx, Math.max(0, nextSnapshot.slides.length - 1)));
    setCanUndo(pastRef.current.length > 0);
    setCanRedo(futureRef.current.length > 0);
  }, [projectRef, setActiveSlideIndex, setProject]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTextInput =
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable) &&
        (target as HTMLInputElement).type !== 'range' &&
        (target as HTMLInputElement).type !== 'checkbox' &&
        (target as HTMLInputElement).type !== 'color';
      if (isTextInput) return;

      if ((e.ctrlKey || e.metaKey) && !e.altKey) {
        const key = e.key.toLowerCase();
        if (key === 'z' && !e.shiftKey) {
          e.preventDefault();
          handleUndo();
        } else if ((key === 'z' && e.shiftKey) || key === 'y') {
          e.preventDefault();
          handleRedo();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleUndo, handleRedo]);

  return {
    canUndo,
    canRedo,
    resetHistory,
    updateProject,
    handleUndo,
    handleRedo,
  };
}
