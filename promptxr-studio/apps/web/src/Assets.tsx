import { useMemo, useRef, useState } from 'react';
import type { Asset } from '@promptxr/schema';
import { type LibraryAsset, type Status, errorText, uploadAsset } from './api.ts';
import { loader } from './loader.ts';
import { useEditor } from './store.ts';
import { useAssetPicture } from './thumbs.ts';
import { Alert, Button, Dialog, Field, Progress, bytes } from './ui.tsx';

function Card({ asset, onPick }: { asset: LibraryAsset; onPick: () => void }) {
  const picture = useAssetPicture(asset), audio = useRef<HTMLAudioElement>(null);
  const facts = [asset.stats.triangles && `${asset.stats.triangles.toLocaleString()} triangles`, asset.stats.width && `${asset.stats.width} × ${asset.stats.height}`, asset.stats.durationSeconds && `${asset.stats.durationSeconds.toFixed(1)} s`, bytes(asset.sizeBytes)].filter(Boolean).join(', ');
  return (
    <li className="asset">
      {asset.kind === 'audio' ? <audio ref={audio} src={loader.url(asset)} controls preload="none" aria-label={`Listen to ${asset.name}`} /> : <img src={picture ?? undefined} alt="" />}
      <b>{asset.name}{asset.placeholder && <em className="tag">Placeholder</em>}</b>
      <small>{facts}</small>
      <small title={asset.licence.url}>{asset.licence.name}{asset.licence.author && `, ${asset.licence.author}`}</small>
      <Button onClick={onPick}>Use {asset.name}</Button>
    </li>
  );
}

export function AssetPicker({ kind, title, limits, category, onPick, onClose }: { kind: Asset['kind']; title: string; limits: Status['uploadLimits'] | null; category?: string; onPick: (a: Asset) => void; onClose: () => void }) {
  const { assets, uploads, refreshUploads } = useEditor();
  const [tab, setTab] = useState<'library' | 'uploads'>('library'), [query, setQuery] = useState(''), [licence, setLicence] = useState('');
  const [progress, setProgress] = useState<number | null | undefined>(undefined), [error, setError] = useState(''), [notes, setNotes] = useState<string[]>([]);
  const input = useRef<HTMLInputElement>(null);
  const list = useMemo(() => {
    const all: LibraryAsset[] = tab === 'library' ? assets : uploads;
    return all.filter((a) => a.kind === kind && a.name.toLowerCase().includes(query.toLowerCase())).sort((a, b) => Number(b.category === category) - Number(a.category === category));
  }, [tab, assets, uploads, kind, query, category]);
  const limit = limits?.[kind];
  const send = async (file: File | undefined) => {
    if (!file) return;
    setError(''); setNotes([]);
    if (limit && !limit.extensions.some((e) => file.name.toLowerCase().endsWith(e))) return setError(`"${file.name}" cannot be used here. Choose one of these: ${limit.label}.`);
    if (limit && file.size > limit.maxBytes) return setError(`"${file.name}" is ${bytes(file.size)}. The limit is ${bytes(limit.maxBytes)}. Make the file smaller and try again.`);
    setProgress(0);
    try {
      const r = await uploadAsset(file, licence, (f) => setProgress(f < 1 ? f : null));
      await refreshUploads();
      setNotes([`"${r.asset.name}" is ready to use.`, ...r.notes]);
      setTab('uploads');
    } catch (e) { setError(errorText(e)); } finally { setProgress(undefined); if (input.current) input.current.value = ''; }
  };
  return (
    <Dialog title={title} onClose={onClose} wide>
      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'library'} onClick={() => setTab('library')}>Library</button>
        <button role="tab" aria-selected={tab === 'uploads'} onClick={() => setTab('uploads')}>Your uploads</button>
        <input type="search" aria-label="Search" placeholder="Search" value={query} onChange={(e) => setQuery(e.target.value)} />
      </div>
      {tab === 'uploads' && (
        <section className="uploader">
          <Field label="Where is it from, and may you use it? (optional)" hint="This is kept with the file and listed in your exported project."><input type="text" value={licence} maxLength={200} onChange={(e) => setLicence(e.target.value)} placeholder="For example: made by me, or CC BY 4.0 by the author's name" /></Field>
          <input ref={input} type="file" hidden accept={limit?.extensions.join()} onChange={(e) => void send(e.target.files?.[0])} data-testid="upload" />
          <Button kind="primary" onClick={() => input.current?.click()} busy={progress !== undefined}>Upload a file</Button>
          <small>{limit?.label}</small>
          {progress !== undefined && <><Progress value={progress} label="Upload" /><small>{progress === null ? 'Checking and optimising the file' : `Uploading, ${Math.round(progress * 100)}%`}</small></>}
          {error && <Alert>{error}</Alert>}
          {notes.length > 0 && <Alert tone="success">{notes.join(' ')}</Alert>}
        </section>
      )}
      {list.length ? <ul className="assets">{list.map((a) => <Card key={a.id} asset={a} onPick={() => { onPick(a); onClose(); }} />)}</ul> : <p className="empty">{query ? 'Nothing matches your search.' : tab === 'uploads' ? 'You have not uploaded anything of this kind yet.' : 'The library has nothing of this kind.'}</p>}
      {kind === 'model' && <p className="note">Making new 3D models with AI is not part of this version. Prompts use the library, simple shapes and your uploads.</p>}
    </Dialog>
  );
}
