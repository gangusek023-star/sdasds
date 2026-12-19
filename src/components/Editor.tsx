import { useEffect, useState } from 'react';
import { useAutosave } from '@/hooks/useAutosave';
import { useKeyboardShortcuts } from '@/hooks/useKeyboardShortcuts';
import { useIsDesktop } from '@/hooks/useMediaQuery';
import { useSelectedClip } from '@/hooks/useSelection';
import { useEditorUIStore } from '@/store/useEditorUIStore';
import { ASSET_TABS, AssetContent, AssetPanel } from './AssetPanel/AssetPanel';
import { importAndPlace } from './AssetPanel/MediaTab';
import { Inspector } from './Inspector/Inspector';
import { BottomBar } from './Mobile/BottomBar';
import { BottomSheet } from './Mobile/BottomSheet';
import { ExportModal } from './Modals/ExportModal';
import { MontageModal } from './Modals/MontageModal';
import { ShortcutsModal } from './Modals/ShortcutsModal';
import { Player } from './Player/Player';
import { Timeline } from './Timeline/Timeline';
import { TopBar } from './TopBar/TopBar';
import { Splitter } from './ui/Splitter';

function DesktopLayout() {
  const [assets, setAssets] = useState(340);
  const [inspector, setInspector] = useState(330);
  const [timeline, setTimeline] = useState(() => Math.round(window.innerHeight * 0.36));
  return (
    <>
      <div className="flex min-h-0 flex-1">
        <aside className="shrink-0 bg-panel" style={{ width: assets }} aria-label="Zasoby">
          <AssetPanel />
        </aside>
        <Splitter label="Szerokość zasobów" axis="x" direction={1} value={assets} min={260} max={560} onChange={setAssets} />
        <Player />
        <Splitter label="Szerokość właściwości" axis="x" direction={-1} value={inspector} min={280} max={520} onChange={setInspector} />
        <aside className="shrink-0 bg-panel" style={{ width: inspector }} aria-label="Właściwości">
          <Inspector />
        </aside>
      </div>
      <Splitter label="Wysokość osi czasu" axis="y" direction={-1} value={timeline} min={150} max={Math.max(200, window.innerHeight - 320)} onChange={setTimeline} />
      <div className="shrink-0" style={{ height: timeline }}>
        <Timeline />
      </div>
    </>
  );
}

function MobileLayout() {
  const sheet = useEditorUIStore((state) => state.sheet);
  const tab = useEditorUIStore((state) => state.assetTab);
  const clip = useSelectedClip();
  const { setSheet } = useEditorUIStore.getState();
  const title =
    sheet === 'assets' ? ASSET_TABS.find(({ id }) => id === tab)?.label : clip ? 'Edycja klipu' : 'Format projektu';
  return (
    <div className="relative flex min-h-0 flex-1 flex-col landscape:flex-row">
      {/* The player shrinks with an open sheet, so the picture always stays in view. */}
      <div
        className={`flex min-h-0 min-w-0 flex-col landscape:!h-auto landscape:flex-1 ${sheet ? 'h-[calc(50dvh-3rem)] shrink-0' : 'flex-1'}`}
      >
        <Player />
      </div>
      <div
        className="flex h-[44%] min-w-0 shrink-0 flex-col landscape:h-auto landscape:w-1/2"
        // Covered by the sheet, so it must not take focus. React 18 has no typing for `inert`.
        {...(sheet ? { inert: '' } : {})}
      >
        <div className="min-h-0 flex-1">
          <Timeline />
        </div>
        <BottomBar />
      </div>
      {sheet && (
        <BottomSheet title={title ?? ''} onClose={() => setSheet(null)}>
          {sheet === 'assets' ? <AssetContent /> : <Inspector />}
        </BottomSheet>
      )}
    </div>
  );
}

function Notice() {
  const notice = useEditorUIStore((state) => state.notice);
  const { dismissNotice } = useEditorUIStore.getState();
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(dismissNotice, 6000);
    return () => clearTimeout(timer);
  }, [notice, dismissNotice]);
  if (!notice) return null;
  return (
    <button
      type="button"
      role="status"
      className="fixed inset-x-4 top-14 z-[60] mx-auto lg:bottom-20 lg:top-auto w-fit max-w-md whitespace-pre-line rounded-lg border border-line bg-card px-4 py-3 text-left shadow-2xl"
      onClick={dismissNotice}
    >
      {notice.text}
    </button>
  );
}

export function Editor({ onClose }: { onClose: () => void }) {
  const isDesktop = useIsDesktop();
  const modal = useEditorUIStore((state) => state.modal);
  const { closeModal } = useEditorUIStore.getState();
  const { status, saveNow } = useAutosave();
  const [dropping, setDropping] = useState(false);
  useKeyboardShortcuts();

  const close = () => void saveNow().then(onClose);

  useEffect(() => {
    window.handleAndroidBack = () => {
      const { modal: open, sheet, setSheet, selectedClipIds, clearSelection } = useEditorUIStore.getState();
      // A running export keeps its dialog; it can only be cancelled with the button.
      if (open) {
        if (!document.querySelector('[role="progressbar"]')) closeModal();
      } else if (!isDesktop && sheet) setSheet(null);
      else if (selectedClipIds.length > 0) clearSelection();
      else close();
      return true;
    };
    return () => {
      delete window.handleAndroidBack;
    };
  });

  const hasFiles = (event: React.DragEvent) => event.dataTransfer.types.includes('Files');

  return (
    <div
      className="flex h-full flex-col"
      onDragOver={(event) => {
        if (!hasFiles(event)) return;
        event.preventDefault();
        setDropping(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropping(false);
      }}
      onDrop={(event) => {
        if (!hasFiles(event)) return;
        event.preventDefault();
        setDropping(false);
        void importAndPlace([...event.dataTransfer.files]);
      }}
    >
      <TopBar saveStatus={status} onClose={close} />
      {isDesktop ? <DesktopLayout /> : <MobileLayout />}
      {dropping && (
        <div className="pointer-events-none fixed inset-3 z-50 flex items-center justify-center rounded-xl border-2 border-dashed border-accent bg-app/80 text-lg text-white">
          Upuść pliki, aby je zaimportować
        </div>
      )}
      {modal === 'export' && <ExportModal onClose={closeModal} />}
      {modal === 'montage' && <MontageModal onClose={closeModal} />}
      {modal === 'shortcuts' && <ShortcutsModal onClose={closeModal} />}
      <Notice />
    </div>
  );
}
