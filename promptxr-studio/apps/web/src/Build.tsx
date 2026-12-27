import { useCallback, useEffect, useRef, useState } from 'react';
import { DEVICE_PROFILES, validateExperience } from '@promptxr/schema';
import { type Build, type Status, errorText, get, post } from './api.ts';
import { IssueList } from './Inspector.tsx';
import { useEditor } from './store.ts';
import { Alert, Button, Dialog, Link, Progress, Select, bytes, when } from './ui.tsx';

const NAMES: Record<Build['status'], string> = { queued: 'Waiting in the queue', validating: 'Checking the project', building: 'Building the app', failed: 'Failed', completed: 'Ready to download', cancelled: 'Cancelled' };
const ORDER = ['queued', 'validating', 'building', 'completed'] as const;
export const running = (b: Build) => ['queued', 'validating', 'building'].includes(b.status);

function Details({ build }: { build: Build }) {
  const r = build.report, box = useRef<HTMLPreElement>(null);
  useEffect(() => { if (box.current && running(build)) box.current.scrollTop = box.current.scrollHeight; }, [build]);
  return (
    <details className="more"><summary>Technical details and build log</summary>
      <dl className="facts">
        <dt>App identifier</dt><dd>{build.appId}</dd><dt>Version</dt><dd>{build.versionName} (code {build.versionCode})</dd><dt>Built from</dt><dd>project revision {build.revision}</dd>
        {r && <><dt>Headsets listed in the app</dt><dd>{String(r.devices)}</dd><dt>Android</dt><dd>minimum {String(r.minSdk)}, target {String(r.targetSdk)}</dd><dt>Internet permission</dt><dd>{r.internetPermission ? 'yes' : 'no'}</dd><dt>Engine</dt><dd>Godot {String(r.godot)}, OpenXR vendors {String(r.vendorsPlugin)}</dd></>}
        {build.certificate && <><dt>Signed with (SHA-256)</dt><dd>{build.certificate}</dd></>}
        {build.sha256 && <><dt>File SHA-256</dt><dd>{build.sha256}</dd></>}
      </dl>
      <pre ref={box} tabIndex={0} aria-label="Build log">{build.log || 'The log is empty so far.'}</pre>
    </details>
  );
}

function Current({ build, status, onCancel }: { build: Build; status: Status | null; onCancel: () => void }) {
  const step = ORDER.indexOf(build.status as (typeof ORDER)[number]), [now, setNow] = useState(Date.now());
  useEffect(() => { if (!running(build)) return; const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, [build]);
  return (
    <section className="build" aria-live="polite">
      <header><h3>Version {build.versionName}{build.channel === 'development' ? ', development' : ', release'}</h3><span className={`pill ${build.status}`}>{NAMES[build.status]}</span></header>
      {running(build) && <><ol className="steps">{ORDER.map((s, i) => <li key={s} className={i < step ? 'done' : i === step ? 'now' : ''}>{NAMES[s]}</li>)}</ol><Progress label="Build" value={null} /><div className="actions"><small>{Math.max(0, Math.round((now - (build.startedAt ?? build.createdAt)) / 1000))} seconds. The first build on a new worker takes several minutes. You can close this window.</small><Button onClick={onCancel}>Cancel build</Button></div></>}
      {build.status === 'queued' && status && !status.worker.ready && <WorkerProblem status={status} />}
      {build.status === 'failed' && <Alert><b>{build.error}</b> {build.fix}</Alert>}
      {build.status === 'completed' && (build.downloadUrl
        ? <><a className="button primary big" href={build.downloadUrl} download data-testid="download-apk">Download Meta Quest app ({bytes(build.sizeBytes!)})</a><p className="note">The finished file was inspected: signature, app identifier, headset settings and bundled content. It has not been run on a headset. <Link to="/install">How to install it</Link></p></>
        : <Alert tone="warning">The file of this build is no longer stored. Build again to get a new one.</Alert>)}
      <Details build={build} />
    </section>
  );
}

function WorkerProblem({ status }: { status: Status }) {
  return status.worker.connected
    ? <Alert tone="warning"><b>The build worker is missing something.</b><ul>{status.worker.missing.map((m) => <li key={m.name}>{m.name}: {m.detail}. {m.fix}</li>)}</ul></Alert>
    : <Alert tone="warning"><b>No build worker is connected.</b> Builds wait until one starts. An administrator can start it with <code>npm run worker</code> or Docker (see docs/SETUP.md). You can still download the source project.</Alert>;
}

export function BuildDialog({ status, refreshStatus, onClose }: { status: Status | null; refreshStatus: () => void; onClose: () => void }) {
  const { id, doc, appId } = useEditor(), [builds, setBuilds] = useState<Build[] | null>(null), [open, setOpen] = useState<string | null>(null), [detail, setDetail] = useState<Build | null>(null);
  const [channel, setChannel] = useState<'development' | 'release'>('development'), [error, setError] = useState(''), [busy, setBusy] = useState(false), [zipping, setZipping] = useState(false);
  const issues = validateExperience(doc!), errors = issues.filter((i) => i.severity === 'error'), warnings = issues.filter((i) => i.severity === 'warning');
  const placeholders = doc!.assets.filter((a) => a.placeholder && doc!.scenes.some((s) => s.objects.some((o) => 'assetId' in o && o.assetId === a.id)));
  const load = useCallback(async () => {
    try { const list = await get<Build[]>(`/projects/${id}/builds`); setBuilds(list); const wanted = open ?? list[0]?.id; if (wanted) setDetail(await get<Build>(`/builds/${wanted}`)); } catch (e) { setError(errorText(e)); }
  }, [id, open]);
  useEffect(() => { void load(); refreshStatus(); }, [load, refreshStatus]);
  const active = builds?.some(running) ?? false;
  useEffect(() => { if (!active) return; const t = setInterval(() => { void load(); refreshStatus(); }, 1200); return () => clearInterval(t); }, [active, load, refreshStatus]);

  const start = async () => {
    setBusy(true); setError('');
    try { if (!(await useEditor.getState().save('save', 'Saved for a build'))) throw new Error('Your changes could not be saved, so the build was not started.'); const b = await post<Build>(`/projects/${id}/builds`, { channel }); setOpen(b.id); await load(); } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  };
  const source = async () => {
    setZipping(true); setError('');
    try {
      await useEditor.getState().save('save', 'Saved for download');
      const r = await fetch(`/api/projects/${id}/source`);
      if (!r.ok) { const j = await r.json(); throw new Error(`${j.error} ${j.fix}`); }
      const a = document.createElement('a'), url = URL.createObjectURL(await r.blob());
      a.href = url; a.download = r.headers.get('content-disposition')?.match(/filename="?([^";]+)/)?.[1] ?? 'source.zip'; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (e) { setError(errorText(e)); } finally { setZipping(false); }
  };
  return (
    <Dialog title="Build for Quest" onClose={onClose} wide>
      <div className="buildgrid">
        <div>
          {errors.length > 0 && <><Alert><b>Fix {errors.length === 1 ? 'this' : `these ${errors.length} problems`} before you build.</b></Alert><IssueList issues={errors} onOpen={onClose} /></>}
          {errors.length === 0 && <p>This makes an app for {DEVICE_PROFILES.quest3.name} and 3S. Everything it needs is inside, so it works without the internet.</p>}
          {warnings.length > 0 && <details className="more"><summary>{warnings.length} {warnings.length === 1 ? 'thing' : 'things'} to check first</summary><IssueList issues={warnings} onOpen={onClose} /></details>}
          {placeholders.length > 0 && <Alert tone="warning">This project still contains placeholders. Select them and choose “Replace” before you share the app.</Alert>}
          <details className="more"><summary>Advanced</summary>
            <Select label="Kind of build" value={channel} onChange={setChannel} options={[['development', 'Development: install it yourself for testing'], ['release', 'Release: signed with your own key']]} hint={status?.worker.releaseSigning ? 'Release and development apps can be installed side by side.' : 'Release builds need a signing key on the build worker, and none is set up. See docs/SETUP.md.'} />
            <p className="note">App identifier: <code>{appId}{channel === 'development' ? '.dev' : ''}</code>. It never changes, so new versions update the installed app.</p>
          </details>
          {status && !status.worker.ready && !active && <WorkerProblem status={status} />}
          {error && <Alert>{error}</Alert>}
          <div className="actions"><Button kind="primary" className="big" busy={busy} disabled={errors.length > 0 || active || (channel === 'release' && !status?.worker.releaseSigning)} onClick={() => void start()} data-testid="start-build">{active ? 'A build is running' : 'Build Meta Quest app'}</Button></div>
          <hr />
          <h3>Source project</h3>
          <p className="note">A Godot project with your scenes, files, licences and build scripts. Developers can edit it. It is not an app you can install.</p>
          <Button icon="download" busy={zipping} disabled={errors.length > 0} onClick={() => void source()}>{zipping ? 'Preparing' : 'Download source project (ZIP)'}</Button>
        </div>
        <div>
          {detail && <Current build={detail} status={status} onCancel={() => { void post(`/builds/${detail.id}/cancel`).then(load); }} />}
          <h3>Build history</h3>
          {builds?.length ? <ul className="history">{builds.map((b) => <li key={b.id} className={b.id === detail?.id ? 'selected' : ''}><button onClick={() => setOpen(b.id)}><b>{b.versionName}</b> {b.channel === 'release' ? 'Release' : 'Development'}<small>{NAMES[b.status]}, {when(b.createdAt)}</small></button>{b.downloadUrl && <a className="button quiet" href={b.downloadUrl} download>Download</a>}</li>)}</ul> : <p className="empty">{builds ? 'No builds yet. Your first one will appear here.' : 'Loading'}</p>}
        </div>
      </div>
    </Dialog>
  );
}
