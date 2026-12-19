import { useEffect } from 'react';
import { useEditorUIStore } from '@/store/useEditorUIStore';
import { useHistoryStore } from '@/store/useHistoryStore';
import { useProjectStore } from '@/store/useProjectStore';
import * as commands from '@/store/timelineCommands';

export const SHORTCUTS: readonly (readonly [keys: string, action: string])[] = [
  ['Spacja', 'Odtwórz / pauza'],
  ['S lub Ctrl+B', 'Podziel w miejscu znacznika'],
  ['Delete / Backspace', 'Usuń zaznaczone'],
  ['Shift+Delete', 'Usuń i dosuń kolejne klipy'],
  ['Ctrl+Z / Ctrl+Shift+Z', 'Cofnij / ponów'],
  ['Ctrl+C / Ctrl+V / Ctrl+D', 'Kopiuj / wklej / duplikuj'],
  ['Ctrl+A', 'Zaznacz wszystko'],
  ['← / →', 'Klatka wstecz / w przód (Shift: 10 klatek)'],
  ['Home / End', 'Początek / koniec'],
  ['J / K / L', 'Wstecz / pauza / w przód (ponownie: szybciej)'],
  ['M', 'Dodaj marker'],
  ['V / B', 'Zaznaczanie / żyletka'],
  ['+ / −', 'Powiększ / pomniejsz oś czasu'],
  ['Ctrl+kółko', 'Zoom osi czasu'],
  ['Escape', 'Odznacz / anuluj przeciąganie'],
];

const isTyping = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement &&
  (target.matches('textarea, select, [contenteditable]') ||
    (target instanceof HTMLInputElement && !['checkbox', 'range', 'color'].includes(target.type)));

function shuttle(direction: 1 | -1): void {
  const { isPlaying, playbackRate, play } = useEditorUIStore.getState();
  const sameWay = isPlaying && Math.sign(playbackRate) === direction;
  play(sameWay ? direction * Math.min(8, Math.abs(playbackRate) * 2) : direction);
}

function handleKey(event: KeyboardEvent): boolean {
  const ui = useEditorUIStore.getState();
  const store = useProjectStore.getState();
  const key = event.key.toLowerCase();

  if (event.ctrlKey || event.metaKey) {
    switch (key) {
      case 'z':
        if (event.shiftKey) store.redo();
        else store.undo();
        return true;
      case 'y':
        store.redo();
        return true;
      case 'b':
        commands.splitAtPlayhead();
        return true;
      case 'c':
        commands.copySelection();
        return true;
      case 'v':
        commands.pasteAtPlayhead();
        return true;
      case 'd':
        commands.duplicateSelection();
        return true;
      case 'a':
        ui.selectClips(store.project.tracks.flatMap((track) => track.clips.map((clip) => clip.id)));
        return true;
      default:
        return false;
    }
  }
  switch (key) {
    case ' ':
      if (ui.isPlaying) ui.pause();
      else ui.play();
      return true;
    case 's':
      commands.splitAtPlayhead();
      return true;
    case 'delete':
    case 'backspace':
      commands.deleteSelection(event.shiftKey);
      return true;
    case 'arrowleft':
      commands.stepFrames(event.shiftKey ? -10 : -1);
      return true;
    case 'arrowright':
      commands.stepFrames(event.shiftKey ? 10 : 1);
      return true;
    case 'home':
      ui.setPlayhead(0);
      return true;
    case 'end':
      ui.setPlayhead(store.project.duration);
      return true;
    case 'j':
      shuttle(-1);
      return true;
    case 'k':
      ui.pause();
      return true;
    case 'l':
      shuttle(1);
      return true;
    case 'm':
      store.addMarker(ui.playhead);
      return true;
    case 'v':
      ui.setTool('select');
      return true;
    case 'b':
      ui.setTool('blade');
      return true;
    case '+':
    case '=':
      ui.setTimelineScale(ui.timelineScale * 1.25);
      return true;
    case '-':
      ui.setTimelineScale(ui.timelineScale / 1.25);
      return true;
    case 'escape':
      if (useHistoryStore.getState().transaction) store.cancelTransaction();
      else if (ui.colorPickClipId) ui.setColorPickClip(null);
      else ui.clearSelection();
      return true;
    default:
      return false;
  }
}

export function useKeyboardShortcuts(): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      // Dialogs and menus handle their own keys.
      const inOverlay =
        event.target instanceof Element && event.target.closest('[role="dialog"], [role="menu"]');
      if (event.altKey || inOverlay || isTyping(event.target)) return;
      if (useEditorUIStore.getState().modal) return;
      if (handleKey(event)) {
        event.preventDefault();
        // Otherwise Space would also press the button that has focus.
        if (event.key === ' ' && document.activeElement instanceof HTMLButtonElement) {
          document.activeElement.blur();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}
