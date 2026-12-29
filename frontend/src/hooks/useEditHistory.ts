import { useCallback, useEffect, useState } from 'react'

export type EditHistoryState<T> = {
  past: T[]
  present: T
  future: T[]
}

export type EditHistory<T> = {
  present: T
  canUndo: boolean
  canRedo: boolean
  push: (next: T) => void
  undo: () => void
  redo: () => void
  reset: (value: T) => void
}

const HISTORY_LIMIT = 100

export function createHistory<T>(present: T): EditHistoryState<T> {
  return { past: [], present, future: [] }
}

export function pushHistory<T>(state: EditHistoryState<T>, next: T): EditHistoryState<T> {
  if (Object.is(next, state.present)) return state
  return {
    past: [...state.past, state.present].slice(-HISTORY_LIMIT),
    present: next,
    future: [],
  }
}

export function undoHistory<T>(state: EditHistoryState<T>): EditHistoryState<T> {
  if (state.past.length === 0) return state
  return {
    past: state.past.slice(0, -1),
    present: state.past[state.past.length - 1],
    future: [state.present, ...state.future],
  }
}

export function redoHistory<T>(state: EditHistoryState<T>): EditHistoryState<T> {
  if (state.future.length === 0) return state
  return {
    past: [...state.past, state.present],
    present: state.future[0],
    future: state.future.slice(1),
  }
}

function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)
}

/** Pila de deshacer y rehacer. Atajos: Ctrl/⌘+Z y Ctrl/⌘+Shift+Z o Ctrl+Y. */
export function useEditHistory<T>(initial: T, shortcuts = true): EditHistory<T> {
  const [state, setState] = useState(() => createHistory(initial))
  const canUndo = state.past.length > 0
  const canRedo = state.future.length > 0

  const push = useCallback((next: T) => setState((current) => pushHistory(current, next)), [])
  const undo = useCallback(() => setState(undoHistory), [])
  const redo = useCallback(() => setState(redoHistory), [])
  const reset = useCallback((value: T) => setState(createHistory(value)), [])

  useEffect(() => {
    if (!shortcuts) return
    function onKey(event: KeyboardEvent) {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || isTyping(event.target)) return
      const key = event.key.toLowerCase()
      if (key === 'z' && !event.shiftKey && canUndo) {
        event.preventDefault()
        undo()
      } else if (((key === 'z' && event.shiftKey) || (key === 'y' && !event.shiftKey)) && canRedo) {
        event.preventDefault()
        redo()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [shortcuts, canUndo, canRedo, undo, redo])

  return { present: state.present, canUndo, canRedo, push, undo, redo, reset }
}
