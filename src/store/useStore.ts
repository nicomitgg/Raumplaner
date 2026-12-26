import { current, isDraft, produce } from 'immer';
import { create } from 'zustand';
import { fitOpenings } from '../model/geometry';
import type { FurnitureItem, Placed, Project, Room } from '../model/types';
import { saveProject } from './db';

export type Selection = { kind: 'placed' | 'wall' | 'opening'; id: string } | null;
export type Tool = 'select' | 'calibrate' | 'draw';
export type Tab = 'plan' | 'furniture' | 'colors' | 'ideas';

interface State {
  project: Project | null;
  roomId: string;
  selection: Selection;
  view: '2d' | '3d';
  tool: Tool;
  tab: Tab;
  past: Project[];
  future: Project[];
  dragging: boolean;
  preview: Placed[] | null;
  toast: { text: string; error: boolean; n: number } | null;
  open(p: Project): void;
  close(): Promise<void>;
  set(p: Partial<Pick<State, 'roomId' | 'selection' | 'view' | 'tool' | 'tab' | 'preview'>>): void;
  /** Ändert den aktuellen Raum. Während eines Ziehvorgangs entsteht nur ein Schritt im Verlauf. */
  editRoom(fn: (r: Room, p: Project) => void, drag?: boolean): void;
  editProject(fn: (p: Project) => void, drag?: boolean): void;
  endDrag(): void;
  undo(): void;
  redo(): void;
  say(text: string, error?: boolean): void;
}

const LIMIT = 100;
const calm = { selection: null, preview: null, dragging: false, tool: 'select' as Tool };

export const useStore = create<State>()((set, get) => ({
  project: null, roomId: '', view: '3d', tab: 'plan', past: [], future: [], toast: null, ...calm,

  open: (project) => set({ project, roomId: project.rooms[0].id, past: [], future: [], view: '3d', tab: 'plan', ...calm }),
  close: async () => {
    await flush();
    set({ project: null, past: [], future: [], ...calm });
  },
  set: (p) => set(p.roomId ? { ...calm, ...p } : p),

  editProject: (fn, drag = false) => {
    const { project, dragging, past } = get();
    if (!project) return;
    const next = produce(project, (d) => { fn(d); d.updatedAt = Date.now(); });
    set({
      project: next, dragging: drag, future: [], preview: null,
      past: drag && dragging ? past : [...past.slice(-LIMIT + 1), project],
    });
  },
  editRoom: (fn, drag) => get().editProject((p) => {
    const r = p.rooms.find((x) => x.id === get().roomId);
    if (!r) return;
    fn(r, p);
    r.openings = fitOpenings(isDraft(r) ? current(r) : r);
  }, drag),
  endDrag: () => { if (get().dragging) set({ dragging: false }); },

  undo: () => {
    const { past, future, project, roomId } = get();
    const prev = past[past.length - 1];
    if (!prev || !project) return;
    set({ project: prev, past: past.slice(0, -1), future: [project, ...future], roomId: keep(prev, roomId), ...calm });
  },
  redo: () => {
    const { past, future, project, roomId } = get();
    if (!future[0] || !project) return;
    set({ project: future[0], past: [...past, project], future: future.slice(1), roomId: keep(future[0], roomId), ...calm });
  },
  say: (text, error = false) => set({ toast: { text, error, n: Date.now() } }),
}));

const keep = (p: Project, id: string) => (p.rooms.some((r) => r.id === id) ? id : p.rooms[0].id);

export const useRoom = (): Room => useStore((s) => s.project!.rooms.find((r) => r.id === s.roomId) ?? s.project!.rooms[0]);
export const itemMap = (p: Project) => new Map<string, FurnitureItem>(p.furniture.map((f) => [f.id, f]));

// Automatisches Speichern mit kurzer Verzögerung.
let pending: Project | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
export async function flush() {
  clearTimeout(timer);
  const p = pending;
  pending = null;
  if (!p) return;
  try { await saveProject(p); } catch (e) {
    console.error(e);
    useStore.getState().say('Speichern fehlgeschlagen. Ist der Gerätespeicher voll?', true);
  }
}
useStore.subscribe((s, prev) => {
  if (!s.project || s.project === prev.project || s.project.id !== prev.project?.id) return;
  pending = s.project;
  clearTimeout(timer);
  timer = setTimeout(flush, 400);
});
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => { if (document.hidden) void flush(); });
  window.addEventListener('pagehide', () => void flush());
}
