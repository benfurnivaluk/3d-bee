import { useCallback, useEffect, useState } from 'react';
import { type Experience, validateExperience } from '@promptxr/schema';
import { type Status, type Version, errorText, get, post } from './api.ts';
import { Assistant } from './Assistant.tsx';
import { BuildDialog } from './Build.tsx';
import { Inspector } from './Inspector.tsx';
import { LeftPanel, duplicateSelected, removeSelected } from './LeftPanel.tsx';
import { PreviewOverlay } from './Preview.tsx';
import { saveCopy, useEditor } from './store.ts';
import { storeThumbnail } from './thumbs.ts';
import { Alert, Button, Dialog, IconButton, Link, navigate, when } from './ui.tsx';
import { Viewport, focusSelection } from './Viewport.tsx';

const SAVE_TEXT = { saved: 'All changes saved', unsaved: 'Saving soon', saving: 'Saving', offline: 'Not saved. Trying again', conflict: 'Not saved' };
const KINDS: Record<string, string> = { created: 'Created', autosave: 'Autosave', save: 'Saved', ai: 'Assistant', build: 'Build', restore: 'Restored' };

function History({ onClose }: { onClose: () => void }) {
  const { id, replace, notify } = useEditor(), [list, setList] = useState<Version[] | null>(null), [error, setError] = useState(''), [busy, setBusy] = useState('');
  useEffect(() => { void useEditor.getState().save('autosave').then(() => get<Version[]>(`/projects/${id}/versions`)).then(setList, (e) => setError(errorText(e))); }, [id]);
  const restore = async (v: Version) => {
    setBusy(v.id);
    try { const r = await post<{ doc: Experience; revision: number }>(`/projects/${id}/versions/${v.id}/restore`); replace(r.doc, r.revision); notify('Restored. The version you had before is in the history too.', 'success'); onClose(); } catch (e) { setError(errorText(e)); setBusy(''); }
  };
  return (
    <Dialog title="Version history" onClose={onClose}>
      {error && <Alert>{error}</Alert>}
      {list ? <ul className="history">{list.map((v, i) => <li key={v.id}><div><b>{v.label}</b><small>{KINDS[v.kind] ?? v.kind}, {when(v.createdAt)}</small></div>{i > 0 && <Button busy={busy === v.id} onClick={() => void restore(v)}>Restore</Button>}</li>)}</ul> : !error && <p>Loading</p>}
    </Dialog>
  );
}

export function Editor({ id }: { id: string }) {
  const s = useEditor(), { doc, saveState, past, future, load, notices, dismiss, undo, redo, save, edit } = s;
  const [status, setStatus] = useState<Status | null>(null), [dialog, setDialog] = useState<'build' | 'history' | 'preview' | null>(null);
  const refreshStatus = useCallback(() => { get<Status>('/status').then(setStatus, () => {}); }, []);
  useEffect(() => { void load(id); refreshStatus(); }, [id, load, refreshStatus]);
  useEffect(() => { if (doc) document.title = `${doc.title} - PromptXR Studio`; }, [doc?.title]);
  useEffect(() => () => { const e = useEditor.getState(); if (e.doc && e.id === id) { void e.save('autosave'); if (e.saves || e.past.length) storeThumbnail(id, e.doc).catch(() => {}); } }, [id]);
  useEffect(() => { const warn = (e: BeforeUnloadEvent) => { if (useEditor.getState().saveState !== 'saved') e.preventDefault(); }; addEventListener('beforeunload', warn); return () => removeEventListener('beforeunload', warn); }, []);
  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey, typing = (e.target as HTMLElement).closest?.('input:not([type=checkbox]):not([type=range]):not([type=color]), textarea, select'), key = e.key.toLowerCase();
      if (dialog || document.querySelector('dialog[open]')) return;
      if (mod && key === 's') { e.preventDefault(); void save('save', 'Saved'); return; }
      if (typing) return;
      const run = mod && key === 'z' ? (e.shiftKey ? redo : undo) : mod && key === 'y' ? redo : mod && key === 'd' ? duplicateSelected : mod ? null
        : key === 'delete' || key === 'backspace' ? removeSelected : key === 'f' ? focusSelection : key === 'escape' ? () => useEditor.getState().select(null) : { 1: () => useEditor.setState({ tool: 'translate' }), 2: () => useEditor.setState({ tool: 'rotate' }), 3: () => useEditor.setState({ tool: 'scale' }) }[key as '1'];
      if (run) { e.preventDefault(); run(); }
    };
    addEventListener('keydown', keys);
    return () => removeEventListener('keydown', keys);
  }, [dialog, save, undo, redo]);

  if (s.loadError) return <main className="page"><Alert>{s.loadError}</Alert><Link to="/">Back to your projects</Link></main>;
  if (!doc || s.id !== id) return <main className="page"><p>Opening the project</p></main>;
  const errors = validateExperience(doc).filter((i) => i.severity === 'error').length;
  return (
    <div className="editor">
      <header className="topbar">
        <Link to="/" className="home">Projects</Link>
        <input className="title" aria-label="Project title" value={doc.title} maxLength={100} onChange={(e) => { if (e.target.value) edit('Rename the project', [{ op: 'set_info', title: e.target.value }], 'title'); }} />
        <span className={`savestate ${saveState}`} role="status">{SAVE_TEXT[saveState]}</span>
        <IconButton icon="undo" label={past.length ? `Undo: ${past.at(-1)!.label}` : 'Nothing to undo'} disabled={!past.length} onClick={undo} />
        <IconButton icon="redo" label={future.length ? `Redo: ${future[0].label}` : 'Nothing to redo'} disabled={!future.length} onClick={redo} />
        <Button onClick={() => void save('save', 'Saved').then((ok) => { if (ok) { s.notify('Saved.', 'success'); storeThumbnail(id, useEditor.getState().doc!).catch(() => {}); } })}>Save</Button>
        <Button onClick={() => setDialog('history')}>History</Button>
        <span className="grow" />
        <Button icon="play" onClick={() => setDialog('preview')}>Preview</Button>
        <Button kind="primary" onClick={() => setDialog('build')}>Build for Quest{errors > 0 && <em className="count">{errors}</em>}</Button>
      </header>
      {saveState === 'conflict' && <Alert tone="warning">This project was changed in another window, so your latest changes are not saved. <Button onClick={() => void saveCopy().then((copy) => { useEditor.setState({ saveState: 'saved' }); navigate(`/p/${copy}`); }, (e) => s.notify(errorText(e), 'error'))}>Keep mine as a copy</Button> <Button onClick={() => void load(id)}>Load the newer version</Button></Alert>}
      <LeftPanel limits={status?.uploadLimits ?? null} />
      <main className="centre"><Viewport /><Assistant status={status} /></main>
      <Inspector limits={status?.uploadLimits ?? null} />
      {dialog === 'build' && <BuildDialog status={status} refreshStatus={refreshStatus} onClose={() => setDialog(null)} />}
      {dialog === 'history' && <History onClose={() => setDialog(null)} />}
      {dialog === 'preview' && <PreviewOverlay status={status} onExit={() => setDialog(null)} />}
      <div className="notices">{notices.map((n) => <div key={n.id} className={`notice ${n.tone}`} role={n.tone === 'error' ? 'alert' : 'status'}>{n.text}{n.undo && <Button kind="quiet" onClick={() => { undo(); dismiss(n.id); }}>Undo</Button>}<IconButton icon="close" label="Dismiss" onClick={() => dismiss(n.id)} /></div>)}</div>
    </div>
  );
}
