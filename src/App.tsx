import { Loader2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Editor } from '@/components/Editor';
import { Home } from '@/components/Home/Home';
import { loadProject, saveProject } from '@/db/database';
import { clearAudioCache } from '@/engine/AudioEngine';
import { clearMedia, setMediaBlob } from '@/engine/mediaFiles';
import { playbackEngine } from '@/engine/PlaybackEngine';
import { useProjectStore } from '@/store/useProjectStore';
import type { Id } from '@/types/editor';
import { loadFonts } from '@/utils/fonts';

type Screen = 'home' | 'loading' | 'editor';

function releaseProject(): void {
  playbackEngine.reset();
  for (const asset of useProjectStore.getState().project.mediaAssets) {
    if (asset.objectUrl) URL.revokeObjectURL(asset.objectUrl);
    for (const thumbnail of asset.thumbnails) URL.revokeObjectURL(thumbnail.objectUrl);
  }
  clearMedia();
  clearAudioCache();
}

export function App() {
  const [screen, setScreen] = useState<Screen>('home');

  useEffect(() => {
    void loadFonts();
    // Asks the browser not to evict projects when the device runs low on space.
    void navigator.storage?.persist?.();
  }, []);

  const open = async (id: Id) => {
    setScreen('loading');
    const loaded = await loadProject(id).catch(() => null);
    if (!loaded) {
      setScreen('home');
      return;
    }
    releaseProject();
    for (const [assetId, blob] of loaded.blobs) setMediaBlob(assetId, blob);
    useProjectStore.getState().loadProject(loaded.project);
    setScreen('editor');
  };

  const create = (size: { width: number; height: number }) => {
    releaseProject();
    useProjectStore.getState().newProject({
      width: size.width,
      height: size.height,
      name: `Projekt ${new Date().toLocaleDateString('pl-PL')}`,
    });
    void saveProject(useProjectStore.getState().project, null).catch(() => undefined);
    setScreen('editor');
  };

  if (screen === 'editor') {
    return (
      <Editor
        onClose={() => {
          playbackEngine.reset();
          setScreen('home');
        }}
      />
    );
  }
  if (screen === 'loading') {
    return (
      <div className="flex h-full items-center justify-center gap-3" role="status">
        <Loader2 className="h-5 w-5 animate-spin text-accent" /> Otwieram projekt…
      </div>
    );
  }
  return <Home onOpen={(id) => void open(id)} onCreate={create} />;
}
