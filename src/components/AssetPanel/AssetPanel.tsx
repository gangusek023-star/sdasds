import {
  AudioLines,
  Blend,
  Captions,
  Film,
  Palette,
  Sparkles,
  Sticker,
  Type,
  type LucideIcon,
} from 'lucide-react';
import { useEditorUIStore, type AssetTab } from '@/store/useEditorUIStore';
import { AudioTab } from './AudioTab';
import { MediaTab } from './MediaTab';
import { EffectsTab, FiltersTab, StickersTab, TransitionsTab } from './PresetTabs';
import { CaptionsTab, TextTab } from './TextTabs';

export const ASSET_TABS: readonly { id: AssetTab; label: string; icon: LucideIcon }[] = [
  { id: 'media', label: 'Media', icon: Film },
  { id: 'audio', label: 'Audio', icon: AudioLines },
  { id: 'text', label: 'Tekst', icon: Type },
  { id: 'captions', label: 'Napisy', icon: Captions },
  { id: 'stickers', label: 'Naklejki', icon: Sticker },
  { id: 'effects', label: 'Efekty', icon: Sparkles },
  { id: 'transitions', label: 'Przejścia', icon: Blend },
  { id: 'filters', label: 'Filtry', icon: Palette },
];

const CONTENT: Record<AssetTab, () => React.ReactNode> = {
  media: MediaTab,
  audio: AudioTab,
  text: TextTab,
  captions: CaptionsTab,
  stickers: StickersTab,
  effects: EffectsTab,
  transitions: TransitionsTab,
  filters: FiltersTab,
};

export function AssetContent() {
  const tab = useEditorUIStore((state) => state.assetTab);
  const Content = CONTENT[tab];
  return (
    <div className="h-full overflow-y-auto overscroll-contain p-3" data-testid={`assets-${tab}`}>
      <Content />
    </div>
  );
}

/** Desktop layout: vertical tabs with a drawer beside them. */
export function AssetPanel() {
  const active = useEditorUIStore((state) => state.assetTab);
  const { setAssetTab } = useEditorUIStore.getState();
  return (
    <div className="flex h-full">
      <nav className="flex w-[4.75rem] shrink-0 flex-col overflow-y-auto border-r border-line py-1" aria-label="Zasoby">
        {ASSET_TABS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            aria-pressed={id === active}
            className={`flex flex-col items-center gap-1 py-2.5 text-xs outline-none focus-visible:bg-card ${
              id === active ? 'text-accent' : 'text-zinc-400 hover:text-white'
            }`}
            onClick={() => setAssetTab(id)}
          >
            <Icon className="h-5 w-5" />
            {label}
          </button>
        ))}
      </nav>
      <div className="min-w-0 flex-1">
        <AssetContent />
      </div>
    </div>
  );
}
