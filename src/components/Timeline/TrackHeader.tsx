import {
  AudioLines,
  Eye,
  EyeOff,
  Film,
  Layers2,
  Lock,
  LockOpen,
  MoreVertical,
  Palette,
  Sparkles,
  Type,
  Volume2,
  VolumeX,
  type LucideIcon,
} from 'lucide-react';
import { DropdownMenu } from 'radix-ui';
import { useProjectStore } from '@/store/useProjectStore';
import type { Track, TrackType } from '@/types/editor';

const TYPE_ICONS: Record<TrackType, LucideIcon> = {
  video: Film,
  overlay: Layers2,
  audio: AudioLines,
  text: Type,
  effect: Sparkles,
  adjustment: Palette,
};

const small = 'icon-button !h-7 !w-7';

export function TrackHeader({ track, compact }: { track: Track; compact: boolean }) {
  const { updateTrack, removeTrack, moveTrack } = useProjectStore.getState();
  const isAudio = track.type === 'audio';
  const TypeIcon = TYPE_ICONS[track.type];
  const hasSound = isAudio || track.type === 'video' || track.type === 'overlay';

  const mute = hasSound && {
    label: track.muted ? 'Włącz dźwięk' : 'Wycisz',
    icon: track.muted ? <VolumeX className="h-4 w-4 text-playhead" /> : <Volume2 className="h-4 w-4" />,
    run: () => updateTrack(track.id, { muted: !track.muted }),
  };
  const visibility = !isAudio && {
    label: track.visible ? 'Ukryj' : 'Pokaż',
    icon: track.visible ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4 text-playhead" />,
    run: () => updateTrack(track.id, { visible: !track.visible }),
  };
  const lock = {
    label: track.locked ? 'Odblokuj' : 'Zablokuj',
    icon: track.locked ? <Lock className="h-4 w-4 text-accent" /> : <LockOpen className="h-4 w-4" />,
    run: () => updateTrack(track.id, { locked: !track.locked }),
  };
  const toggles = [mute, visibility, lock].filter((item) => item !== false);

  return (
    <div
      className={`flex items-center border-b border-line bg-panel ${compact ? 'justify-center' : 'pl-2'}`}
      style={{ height: track.height }}
      title={track.name}
    >
      {!compact && <span className="mr-auto truncate text-xs">{track.name}</span>}
      {!compact &&
        toggles.map((item) => (
          <button
            key={item.label}
            type="button"
            className={small}
            aria-label={`${item.label}: ${track.name}`}
            onClick={item.run}
          >
            {item.icon}
          </button>
        ))}
      <DropdownMenu.Root>
        <DropdownMenu.Trigger className={compact ? 'icon-button !w-8' : small} aria-label={`Ścieżka ${track.name}`}>
          {compact ? (
            track.locked ? (
              lock.icon
            ) : track.muted && mute ? (
              mute.icon
            ) : !track.visible && visibility ? (
              visibility.icon
            ) : (
              <TypeIcon className="h-[1.1rem] w-[1.1rem] text-zinc-400" />
            )
          ) : (
            <MoreVertical className="h-4 w-4" />
          )}
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content className="z-50 min-w-44 rounded-lg border border-line bg-panel p-1 shadow-xl">
            <DropdownMenu.Label className="px-2.5 py-1 text-xs text-zinc-500">{track.name}</DropdownMenu.Label>
            {compact &&
              toggles.map((item) => (
                <DropdownMenu.Item key={item.label} className="menu-item" onSelect={item.run}>
                  {item.label}
                </DropdownMenu.Item>
              ))}
            <DropdownMenu.Item className="menu-item" onSelect={() => moveTrack(track.id, track.order + 1)}>
              Przesuń wyżej
            </DropdownMenu.Item>
            <DropdownMenu.Item className="menu-item" onSelect={() => moveTrack(track.id, track.order - 1)}>
              Przesuń niżej
            </DropdownMenu.Item>
            <DropdownMenu.Item
              className="menu-item text-playhead"
              disabled={track.locked}
              onSelect={() => removeTrack(track.id)}
            >
              Usuń ścieżkę
            </DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
    </div>
  );
}
