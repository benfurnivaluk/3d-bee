import { useEffect, useRef, useState } from 'react';
import type { Experience } from '@promptxr/schema';
import { AssetLoader, ExperiencePlayer } from '@promptxr/scene';
import { type Status, del, errorText, get, post } from './api.ts';
import { loader } from './loader.ts';
import { useEditor } from './store.ts';
import { Alert, Button, Dialog } from './ui.tsx';

type XR = 'checking' | 'ready' | 'none' | 'insecure';

export function Player({ doc, assets, sceneId, onExit, children }: { doc: Experience; assets: AssetLoader; sceneId?: string; onExit?: () => void; children?: React.ReactNode }) {
  const canvas = useRef<HTMLCanvasElement>(null), player = useRef<ExperiencePlayer | null>(null), exit = useRef(onExit);
  exit.current = onExit;
  const [xr, setXr] = useState<XR>('checking'), [message, setMessage] = useState(''), [error, setError] = useState(''), [done, setDone] = useState<string[]>([]);
  useEffect(() => {
    if (!isSecureContext) setXr('insecure');
    else if (!navigator.xr) setXr('none');
    else navigator.xr.isSessionSupported('immersive-vr').then((ok) => setXr(ok ? 'ready' : 'none'), () => setXr('none'));
    try {
      const p = new ExperiencePlayer(canvas.current!, doc, assets, { exit: () => exit.current?.(), message: setMessage, error: setError, objectives: setDone }, sceneId);
      player.current = p;
      (window as unknown as { __player?: ExperiencePlayer }).__player = p;
      return () => { p.dispose(); player.current = null; };
    } catch { setError('This browser cannot show 3D graphics. Turn on hardware acceleration, or use a current browser.'); }
  }, [doc, assets, sceneId]);
  const why = { checking: '', ready: '', none: 'No VR headset is available to this browser. To see it in VR, open the preview in the browser on your headset, or build the app.', insecure: 'Browsers only allow VR on a secure (https) address.' }[xr];
  return (
    <div className="player">
      <header>
        {onExit && <Button icon="back" onClick={onExit}>Back to editing</Button>}
        <b>{doc.title}</b>
        <span className="grow" />
        {children}
        <Button onClick={() => player.current?.restart()}>Restart</Button>
        <Button onClick={() => player.current?.toggleMenu()}>Menu</Button>
        <Button kind="primary" disabled={xr !== 'ready'} title={why} aria-describedby="xrwhy" onClick={() => { player.current?.enterXR().catch((e) => setError(`The headset could not start: ${(e as Error).message}`)); }}>Enter VR</Button>
      </header>
      <div className="stage"><canvas ref={canvas} tabIndex={0} aria-label="Preview of the experience" /></div>
      <footer>
        {doc.objectives.length > 0 && <ul className="goals" aria-label="Goals">{doc.objectives.map((o) => <li key={o.id} className={done.includes(o.id) ? 'done' : ''}>{done.includes(o.id) ? '✓ ' : ''}{o.title}</li>)}</ul>}
        <small id="xrwhy">{why || 'A browser preview. The installed headset app is a separate native build, so also check it on the headset.'}</small>
        {error && <Alert>{error}</Alert>}
        <p className="visuallyhidden" aria-live="polite">{message}</p>
      </footer>
    </div>
  );
}

function ShareDialog({ status, onClose }: { status: Status | null; onClose: () => void }) {
  const { id, shareToken } = useEditor(), [error, setError] = useState(''), [copied, setCopied] = useState(false);
  const base = status?.publicUrl ?? location.origin, url = shareToken ? `${base}/share/${shareToken}` : '', local = /^https?:\/\/(localhost|127\.|\[::1\])/.test(base), secure = base.startsWith('https:');
  const change = async (on: boolean) => {
    setError('');
    try { if (on) { await useEditor.getState().save('save', 'Shared a preview'); useEditor.setState({ shareToken: (await post<{ token: string }>(`/projects/${id}/share`)).token }); } else { await del(`/projects/${id}/share`); useEditor.setState({ shareToken: null }); } } catch (e) { setError(errorText(e)); }
  };
  return (
    <Dialog title="Share a browser preview" onClose={onClose}>
      <p>Anyone with the link can view the saved project in a browser. They cannot change it.</p>
      {shareToken ? <><div className="copyrow"><input readOnly aria-label="Preview link" value={url} onFocus={(e) => e.target.select()} /><Button onClick={() => { navigator.clipboard?.writeText(url).then(() => setCopied(true), () => setError('Copy the link by hand.')); }}>{copied ? 'Copied' : 'Copy'}</Button></div><Button onClick={() => void change(false)}>Stop sharing</Button></> : <Button kind="primary" onClick={() => void change(true)}>Create link</Button>}
      {local && <Alert tone="warning">This studio runs on your own computer, so the link only works here. To open it on a headset, an administrator must put the studio on an https address (see docs/DEPLOYMENT.md).</Alert>}
      {!local && !secure && <Alert tone="warning">The link works on a flat screen. VR needs an https address.</Alert>}
      {error && <Alert>{error}</Alert>}
    </Dialog>
  );
}

export function PreviewOverlay({ status, onExit }: { status: Status | null; onExit: () => void }) {
  const [doc] = useState(() => useEditor.getState().doc!), [sharing, setSharing] = useState(false);
  return <div className="overlay" role="dialog" aria-modal="true" aria-label="Preview"><Player doc={doc} assets={loader} onExit={onExit}><Button onClick={() => setSharing(true)}>Share</Button></Player>{sharing && <ShareDialog status={status} onClose={() => setSharing(false)} />}</div>;
}

export function SharePage({ token }: { token: string }) {
  const [doc, setDoc] = useState<Experience | null>(null), [error, setError] = useState(''), [assets] = useState(() => new AssetLoader(`/api/share/${token}/files`));
  useEffect(() => { get<{ doc: Experience }>(`/share/${token}`).then((r) => { setDoc(r.doc); document.title = r.doc.title; }, (e) => setError(errorText(e))); }, [token]);
  return error ? <main className="page"><Alert>{error}</Alert></main> : doc ? <div className="overlay"><Player doc={doc} assets={assets} /></div> : <main className="page"><p>Loading the preview</p></main>;
}
