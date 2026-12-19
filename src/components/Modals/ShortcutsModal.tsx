import { SHORTCUTS } from '@/hooks/useKeyboardShortcuts';
import { Modal } from '../ui/Modal';

export function ShortcutsModal({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="Skróty klawiszowe" onClose={onClose}>
      <dl className="grid grid-cols-[auto_1fr] gap-x-5 gap-y-2">
        {SHORTCUTS.map(([keys, action]) => (
          <div key={keys} className="contents">
            <dt className="whitespace-nowrap font-medium text-accent">{keys}</dt>
            <dd className="text-zinc-300">{action}</dd>
          </div>
        ))}
      </dl>
    </Modal>
  );
}
