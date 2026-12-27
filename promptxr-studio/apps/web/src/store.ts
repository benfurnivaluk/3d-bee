import { create } from 'zustand';
import { type Asset, type Experience, type OpInput, type Scene, type SceneObject, applyOps, experienceSchema, findObject } from '@promptxr/schema';
import { ApiError, type LibraryAsset, type Project, errorText, get, getLibrary, post, put } from './api.ts';

export type SaveState = 'saved' | 'unsaved' | 'saving' | 'offline' | 'conflict';
export type Tool = 'translate' | 'rotate' | 'scale';
interface Step { doc: Experience; label: string; key: string; at: number }
export interface Notice { id: number; text: string; tone: 'info' | 'error' | 'success'; undo?: boolean }

interface EditorState {
  id: string; appId: string; shareToken: string | null; doc: Experience | null; revision: number; saveState: SaveState; loadError: string;
  past: Step[]; future: Step[]; sceneId: string; selectedId: string | null; tool: Tool; snap: boolean; showHidden: boolean; showAreas: boolean;
  assets: LibraryAsset[]; uploads: Asset[]; notices: Notice[]; saves: number;
  load(id: string): Promise<void>;
  edit(label: string, ops: OpInput[], key?: string): boolean;
  mutate(label: string, change: (doc: Experience) => void, key?: string): boolean;
  replace(doc: Experience, revision: number): void;
  undo(): void; redo(): void;
  select(id: string | null): void; openScene(id: string): void;
  save(kind?: 'autosave' | 'save' | 'ai', label?: string): Promise<boolean>;
  notify(text: string, tone?: Notice['tone'], undo?: boolean): void; dismiss(id: number): void;
  refreshUploads(): Promise<void>;
}

let timer: ReturnType<typeof setTimeout> | undefined;
let saving: Promise<boolean> | null = null;
let nextNotice = 1;

export const useEditor = create<EditorState>((set, getState) => {
  const commit = (label: string, next: Experience, key: string) => {
    const s = getState(), last = s.past.at(-1), now = Date.now();
    // Quick repeats of one change, such as dragging a slider, undo together.
    const merge = key && last?.key === key && now - last.at < 1500;
    const past = merge ? [...s.past.slice(0, -1), { ...last!, at: now }] : [...s.past.slice(-99), { doc: s.doc!, label, key, at: now }];
    show(next, past, []);
  };
  const show = (doc: Experience, past: Step[], future: Step[]) => {
    const s = getState(), sceneId = doc.scenes.some((x) => x.id === s.sceneId) ? s.sceneId : doc.startSceneId, scene = doc.scenes.find((x) => x.id === sceneId)!;
    const keep = s.selectedId && (scene.objects.some((o) => o.id === s.selectedId) || s.selectedId === 'player' || scene.walkAreas.some((a) => `area:${a.id}` === s.selectedId));
    set({ doc, past, future, sceneId, selectedId: keep ? s.selectedId : null, saveState: s.saveState === 'conflict' ? 'conflict' : 'unsaved' });
    schedule(1500);
  };
  const schedule = (ms: number) => { clearTimeout(timer); timer = setTimeout(() => { if (['unsaved', 'offline'].includes(getState().saveState)) void getState().save('autosave'); }, ms); };
  const attempt = (label: string, make: () => Experience, key = '') => {
    if (!getState().doc) return false;
    try { commit(label, make(), key); return true; } catch (e) { getState().notify(e instanceof Error && !('issues' in e) ? e.message : 'That value cannot be used here.', 'error'); return false; }
  };

  return {
    id: '', appId: '', shareToken: null, doc: null, revision: 0, saveState: 'saved', loadError: '', past: [], future: [], sceneId: '', selectedId: null, tool: 'translate', snap: true, showHidden: false, showAreas: false, assets: [], uploads: [], notices: [], saves: 0,
    async load(id) {
      clearTimeout(timer);
      set({ id, doc: null, loadError: '', past: [], future: [], selectedId: null, notices: [], saveState: 'saved' });
      try {
        const [p, assets, uploads] = await Promise.all([get<Project>(`/projects/${id}`), getLibrary(), get<Asset[]>('/uploads')]);
        if (getState().id === id) set({ doc: p.doc, revision: p.revision, appId: p.appId, shareToken: p.shareToken, sceneId: p.doc.startSceneId, assets, uploads });
      } catch (e) { set({ loadError: errorText(e) }); }
    },
    edit: (label, ops, key) => attempt(label, () => applyOps(getState().doc!, ops, [...getState().assets, ...getState().uploads]), key),
    mutate: (label, change, key) => attempt(label, () => { const d = structuredClone(getState().doc!); change(d); return experienceSchema.parse(d); }, key),
    replace(doc, revision) { set({ doc, revision, past: [], future: [], selectedId: null, sceneId: doc.scenes.some((s) => s.id === getState().sceneId) ? getState().sceneId : doc.startSceneId, saveState: 'saved' }); },
    undo() { const s = getState(), step = s.past.at(-1); if (step && s.doc) show(step.doc, s.past.slice(0, -1), [{ ...step, doc: s.doc }, ...s.future]); },
    redo() { const s = getState(), step = s.future[0]; if (step && s.doc) show(step.doc, [...s.past, { ...step, doc: s.doc, key: '' }], s.future.slice(1)); },
    select: (selectedId) => set({ selectedId }),
    openScene: (sceneId) => set({ sceneId, selectedId: null }),
    async save(kind = 'save', label = '') {
      clearTimeout(timer);
      while (saving) await saving;
      const s = getState();
      if (!s.doc) return false;
      if (s.saveState === 'conflict') return false;
      if (s.saveState === 'saved' && kind === 'autosave') return true;
      const sent = s.doc, id = s.id;
      set({ saveState: 'saving' });
      saving = put<{ revision: number }>(`/projects/${id}`, { doc: sent, baseRevision: s.revision, kind, label }).then((r) => {
        if (getState().id !== id) return true;
        const changed = getState().doc !== sent;
        set({ revision: r.revision, saveState: changed ? 'unsaved' : 'saved', saves: getState().saves + 1 });
        if (changed) schedule(1500);
        return true;
      }, (e) => {
        const conflict = e instanceof ApiError && e.status === 409;
        set({ saveState: conflict ? 'conflict' : 'offline' });
        if (!conflict) { if (kind !== 'autosave') getState().notify(errorText(e), 'error'); schedule(8000); }
        return false;
      }).finally(() => { saving = null; });
      return saving;
    },
    notify(text, tone = 'info', undo = false) {
      const id = nextNotice++;
      set({ notices: [...getState().notices.slice(-2), { id, text, tone, undo }] });
      if (tone !== 'error') setTimeout(() => getState().dismiss(id), 7000);
    },
    dismiss: (id) => set({ notices: getState().notices.filter((n) => n.id !== id) }),
    async refreshUploads() { set({ uploads: await get<Asset[]>('/uploads') }); },
  };
});

export const currentScene = (s: Pick<EditorState, 'doc' | 'sceneId'>): Scene | null => s.doc?.scenes.find((x) => x.id === s.sceneId) ?? null;
export const useScene = (): Scene => useEditor((s) => currentScene(s)!);
export const useSelected = (): SceneObject | null => useEditor((s) => (s.doc && s.selectedId ? findObject(s.doc, s.selectedId)?.object ?? null : null));
export const updateObject = (o: SceneObject, changes: Record<string, unknown>, label = `Change ${o.name}`): boolean => useEditor.getState().edit(label, [{ op: 'update_object', objectId: o.id, changes }], `${o.id}:${Object.keys(changes).join()}`);
export const saveCopy = async (): Promise<string> => (await post<{ id: string }>(`/projects/${useEditor.getState().id}/duplicate`, { doc: useEditor.getState().doc })).id;
