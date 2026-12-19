import { Film, Plus, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { deleteProject, listProjects, type ProjectSummary } from '@/db/database';
import type { Id } from '@/types/editor';
import { formatDuration } from '@/utils/time';
import { ASPECT_RATIOS } from '../Inspector/ProjectSettings';
import { Modal } from '../ui/Modal';

function Cover({ blob }: { blob: Blob | null }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!blob) return;
    const next = URL.createObjectURL(blob);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [blob]);
  return url ? (
    <img src={url} alt="" className="h-full w-full object-contain" />
  ) : (
    <Film className="h-8 w-8 text-zinc-600" />
  );
}

interface HomeProps {
  onOpen: (id: Id) => void;
  onCreate: (size: { width: number; height: number }) => void;
}

export function Home({ onOpen, onCreate }: HomeProps) {
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null);
  const [error, setError] = useState(false);
  const [deleting, setDeleting] = useState<ProjectSummary | null>(null);

  const refresh = useCallback(() => {
    listProjects().then(setProjects, () => {
      setProjects([]);
      setError(true);
    });
  }, []);
  useEffect(refresh, [refresh]);

  return (
    <main className="h-full overflow-y-auto">
      <div className="mx-auto flex max-w-5xl flex-col gap-8 p-5 sm:p-8">
        <h1 className="text-2xl font-semibold text-white">Edytor wideo</h1>
        {error && (
          <p role="alert" className="rounded-md border border-playhead/50 bg-playhead/10 p-3">
            Ta przeglądarka blokuje zapis danych, więc projekty znikną po zamknięciu karty.
          </p>
        )}
        <section>
          <h2 className="mb-3 font-medium">Nowy projekt</h2>
          <div className="flex flex-wrap gap-2">
            {ASPECT_RATIOS.map((ratio) => (
              <button key={ratio.label} type="button" className="tile h-24 w-[4.6rem]" onClick={() => onCreate(ratio)}>
                <span className="flex h-11 items-center">
                  <span
                    className="flex items-center justify-center rounded border-2 border-accent"
                    style={{ aspectRatio: `${ratio.width} / ${ratio.height}`, ...(ratio.width >= ratio.height ? { width: 42 } : { height: 42 }) }}
                  >
                    <Plus className="h-3.5 w-3.5 text-accent" />
                  </span>
                </span>
                {ratio.label}
              </button>
            ))}
          </div>
        </section>
        <section>
          <h2 className="mb-3 font-medium">Twoje projekty</h2>
          {projects?.length === 0 && <p className="text-zinc-500">Nie masz jeszcze projektów. Wybierz format powyżej.</p>}
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {projects?.map((project) => (
              <li key={project.id} className="overflow-hidden rounded-lg border border-line bg-panel">
                <button
                  type="button"
                  className="flex aspect-video w-full items-center justify-center bg-black outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
                  aria-label={`Otwórz: ${project.name}`}
                  onClick={() => onOpen(project.id)}
                >
                  <Cover blob={project.cover} />
                </button>
                <div className="flex items-center pl-3">
                  <div className="min-w-0 flex-1 py-2">
                    <p className="truncate font-medium">{project.name}</p>
                    <p className="text-xs text-zinc-500">
                      {formatDuration(project.duration)} · {new Date(project.updatedAt).toLocaleDateString('pl-PL')}
                    </p>
                  </div>
                  <button type="button" className="icon-button" aria-label={`Usuń projekt: ${project.name}`} onClick={() => setDeleting(project)}>
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      </div>
      {deleting && (
        <Modal title="Usunąć projekt?" onClose={() => setDeleting(null)}>
          <p>
            Projekt „{deleting.name}” i kopie jego plików znikną z aplikacji. Oryginalne pliki na urządzeniu zostaną.
          </p>
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" className="button" onClick={() => setDeleting(null)}>
              Anuluj
            </button>
            <button
              type="button"
              className="button-primary !bg-playhead !text-white"
              onClick={() => {
                void deleteProject(deleting.id).then(refresh);
                setDeleting(null);
              }}
            >
              Usuń projekt
            </button>
          </div>
        </Modal>
      )}
    </main>
  );
}
