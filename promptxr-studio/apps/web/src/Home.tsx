import { useCallback, useEffect, useState } from 'react';
import { type Experience, LANGUAGES } from '@promptxr/schema';
import { type Job, type Project, type ProjectSummary, type Status, del, errorText, get, post, waitForJob } from './api.ts';
import { storeThumbnail, useScenePicture } from './thumbs.ts';
import { Alert, Button, Check, Dialog, Field, Link, Progress, Select, navigate, when } from './ui.tsx';

const TYPES = { museum: 'Museum', education: 'Education', showroom: 'Showroom', nature: 'Nature', puzzle: 'Puzzle', other: 'Other' } as const;

export function Shell({ children }: { children: React.ReactNode }) {
  return <><header className="sitebar"><Link to="/" className="brand"><img src="/icon.svg" alt="" width="28" height="28" />PromptXR Studio</Link><nav><Link to="/">Projects</Link><Link to="/install">Install on Meta Quest</Link></nav><Button kind="primary" icon="plus" onClick={() => navigate('/new')}>Create experience</Button></header><main className="page">{children}</main></>;
}

interface Template { id: string; name: string; description: string; doc: Experience }
export function Templates() {
  const [list, setList] = useState<Template[]>([]), [busy, setBusy] = useState(''), [error, setError] = useState('');
  useEffect(() => { get<Template[]>('/templates').then(setList, (e) => setError(errorText(e))); }, []);
  const start = async (id: string) => { setBusy(id); try { navigate(`/p/${(await post<{ id: string }>('/projects', { templateId: id })).id}`); } catch (e) { setError(errorText(e)); setBusy(''); } };
  return <section><h2>Start from a template</h2>{error && <Alert>{error}</Alert>}<ul className="cards">{list.map((t) => <TemplateCard key={t.id} t={t} busy={busy === t.id} onStart={() => void start(t.id)} />)}</ul></section>;
}
function TemplateCard({ t, busy, onStart }: { t: Template; busy: boolean; onStart: () => void }) {
  const picture = useScenePicture(`template:${t.id}`, t.doc);
  return <li className="card"><div className="thumb">{picture && <img src={picture} alt="" />}</div><div className="cardbody"><h3>{t.name}</h3><p>{t.description}</p><Button busy={busy} onClick={onStart}>Use {t.name.toLowerCase()}</Button></div></li>;
}

function ProjectCard({ p, reload }: { p: ProjectSummary; reload: () => void }) {
  const [url, setUrl] = useState(p.thumbnailUrl), [removing, setRemoving] = useState(false), [error, setError] = useState('');
  useEffect(() => {
    setUrl(p.thumbnailUrl);
    if (p.thumbnailUrl) return;
    let live = true;
    get<Project>(`/projects/${p.id}`).then((full) => storeThumbnail(p.id, full.doc)).then(() => { if (live) setUrl(`/api/projects/${p.id}/thumbnail?v=${Date.now()}`); }, () => {});
    return () => { live = false; };
  }, [p.id, p.thumbnailUrl]);
  const act = (work: Promise<unknown>) => { work.then(reload, (e) => setError(errorText(e))); };
  return (
    <li className="card">
      <Link to={`/p/${p.id}`} className="thumb">{url && <img src={url} alt="" />}<span className="visuallyhidden">Open {p.title}</span></Link>
      <div className="cardbody">
        <h3><Link to={`/p/${p.id}`}>{p.title}</Link>{p.sample && <em className="tag">Sample</em>}</h3>
        <p>{TYPES[p.type as keyof typeof TYPES] ?? 'Other'}, {p.scenes} {p.scenes === 1 ? 'scene' : 'scenes'}. Changed {when(p.updatedAt)}.{p.lastBuild && ` Build ${p.lastBuild.versionName}: ${p.lastBuild.status}.`}</p>
        <div className="actions"><Button onClick={() => navigate(`/p/${p.id}`)}>Open</Button><Button kind="quiet" onClick={() => act(post(`/projects/${p.id}/duplicate`))}>Duplicate</Button><Button kind="quiet" onClick={() => setRemoving(true)}>Delete</Button></div>
        {error && <Alert>{error}</Alert>}
      </div>
      {removing && <Dialog title={`Delete “${p.title}”?`} onClose={() => setRemoving(false)}><p>This deletes the project, its version history and its builds. It cannot be undone.</p><div className="actions"><Button kind="danger" onClick={() => { setRemoving(false); act(del(`/projects/${p.id}`)); }}>Delete project</Button><Button onClick={() => setRemoving(false)}>Keep it</Button></div></Dialog>}
    </li>
  );
}

export function Dashboard() {
  const [list, setList] = useState<ProjectSummary[] | null>(null), [error, setError] = useState('');
  const load = useCallback(() => { get<ProjectSummary[]>('/projects').then((l) => { setList(l); setError(''); }, (e) => setError(errorText(e))); }, []);
  useEffect(() => { document.title = 'PromptXR Studio'; load(); }, [load]);
  return (
    <Shell>
      <section>
        <h1>Your projects</h1>
        {error && <Alert>{error} <Button onClick={load}>Try again</Button></Alert>}
        {list && (list.length ? <ul className="cards">{list.map((p) => <ProjectCard key={p.id} p={p} reload={load} />)}</ul> : <div className="empty big"><b>You have no projects yet</b><p>Describe the experience you have in mind, or start from a template below.</p><Button kind="primary" icon="plus" onClick={() => navigate('/new')}>Create experience</Button></div>)}
      </section>
      <Templates />
    </Shell>
  );
}

const EXAMPLES = ['A calm museum with three exhibits: a globe, a painted vase and an ammonite fossil. Visitors select each one to read about it.', 'A bright showroom for headphones, a speaker and a lamp.', 'A forest clearing at sunset with three things to discover.'];
export function CreatePage() {
  const [status, setStatus] = useState<Status | null>(null), [prompt, setPrompt] = useState(''), [job, setJob] = useState<Job | null>(null), [error, setError] = useState('');
  const [o, setO] = useState({ experienceType: '', style: '', size: '', audience: '', durationMinutes: '', interactions: '', posture: 'standing', smoothMovement: false, targetDevice: 'quest3', language: 'en', quality: 'balanced' });
  useEffect(() => { document.title = 'Create an experience - PromptXR Studio'; get<Status>('/status').then(setStatus, (e) => setError(errorText(e))); }, []);
  const set = (c: Partial<typeof o>) => setO({ ...o, ...c });
  const go = async (engine?: 'basic') => {
    setError('');
    try {
      const options = Object.fromEntries(Object.entries({ ...o, durationMinutes: Number(o.durationMinutes) || undefined }).filter(([, v]) => v !== '' && v !== undefined));
      let j = await post<Job>('/generate', { prompt, options, engine });
      setJob(j);
      j = await waitForJob(j, setJob);
      navigate(`/p/${j.result.projectId}`);
    } catch (e) { setError(errorText(e)); setJob(null); }
  };
  return (
    <Shell>
      <form className="create" onSubmit={(e) => { e.preventDefault(); void go(); }}>
        <h1><label htmlFor="prompt">Describe the VR experience you want to create.</label></h1>
        <textarea id="prompt" rows={5} maxLength={6000} required value={prompt} disabled={!!job} onChange={(e) => setPrompt(e.target.value)} placeholder="What is the place? What can visitors see and do there?" />
        {!prompt && <div className="examples"><span>Examples</span>{EXAMPLES.map((x) => <button type="button" key={x} onClick={() => setPrompt(x)}>{x}</button>)}</div>}
        <details className="more"><summary>More options</summary>
          <div className="optiongrid">
            <Select label="Purpose" value={o.experienceType} options={[['', 'Decide from my description'], ...Object.entries(TYPES)]} onChange={(experienceType) => set({ experienceType })} />
            <Field label="Visual style"><input type="text" maxLength={200} value={o.style} placeholder="For example: warm and minimal" onChange={(e) => set({ style: e.target.value })} /></Field>
            <Select label="Size of the place" value={o.size} options={[['', 'Decide for me'], ['small', 'Small'], ['medium', 'Medium'], ['large', 'Large']]} onChange={(size) => set({ size })} />
            <Field label="Audience"><input type="text" maxLength={120} value={o.audience} placeholder="For example: children from 8 to 12" onChange={(e) => set({ audience: e.target.value })} /></Field>
            <Field label="Length in minutes"><input type="number" min={1} max={120} value={o.durationMinutes} placeholder="5" onChange={(e) => set({ durationMinutes: e.target.value })} /></Field>
            <Field label="What visitors should be able to do"><input type="text" maxLength={500} value={o.interactions} placeholder="For example: pick things up, read, listen" onChange={(e) => set({ interactions: e.target.value })} /></Field>
            <Select label="Visitors are" value={o.posture} options={[['standing', 'Standing'], ['seated', 'Seated']]} onChange={(posture) => set({ posture })} />
            <Select label="Headset" value={o.targetDevice} options={[['quest3', 'Meta Quest 3'], ['quest3s', 'Meta Quest 3S']]} onChange={(targetDevice) => set({ targetDevice })} />
            <Select label="Language" value={o.language} options={Object.entries(LANGUAGES)} onChange={(language) => set({ language })} hint={status && !status.ai.configured ? 'The built-in generator writes English text. The headset menus use this language.' : undefined} />
            <Select label="Quality" value={o.quality} options={[['performance', 'Performance'], ['balanced', 'Balanced'], ['quality', 'Quality']]} onChange={(quality) => set({ quality })} />
          </div>
          <Check label="Also allow smooth walking" hint="Teleporting always works and is more comfortable." checked={o.smoothMovement} onChange={(smoothMovement) => set({ smoothMovement })} />
        </details>
        {error && <Alert>{error}{status?.ai.configured && prompt.length > 2 && <> <Button onClick={() => void go('basic')}>Use the built-in generator</Button></>}</Alert>}
        {job ? <div className="generating" aria-live="polite"><ol className="steps">{job.stages.map((s, i) => <li key={s} className={i < job.stage ? 'done' : i === job.stage ? 'now' : ''}>{s}</li>)}</ol><Progress label="Generation" value={job.progress > 0 ? job.progress : null} />{job.engine === 'ai' && <small>This can take a minute or two.</small>}</div>
          : <div className="actions"><Button type="submit" kind="primary" className="big" disabled={prompt.trim().length < 3}>Generate</Button><small>{status?.ai.configured ? 'Uses AI. Your description is sent to the AI provider.' : 'No AI provider is connected, so the built-in generator picks a matching template, exhibits, lighting and size from your words.'}</small></div>}
      </form>
      <Templates />
    </Shell>
  );
}
