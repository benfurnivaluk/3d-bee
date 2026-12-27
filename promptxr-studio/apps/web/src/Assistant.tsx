import { useEffect, useRef, useState } from 'react';
import { type Job, type RefineResult, type Status, errorText, post, waitForJob } from './api.ts';
import { useEditor, useSelected } from './store.ts';
import { Button, Progress } from './ui.tsx';

interface Message { from: 'you' | 'studio'; text: string; error?: boolean; retry?: string }

export function Assistant({ status }: { status: Status | null }) {
  const { id } = useEditor(), selected = useSelected();
  const [text, setText] = useState(''), [log, setLog] = useState<Message[]>([]), [job, setJob] = useState<Job | null>(null);
  const end = useRef<HTMLDivElement>(null), abort = useRef<AbortController | null>(null);
  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }); }, [log, job]);
  useEffect(() => () => abort.current?.abort(), []);
  const say = (m: Message) => setLog((l) => [...l.slice(-29), m]);
  const suggestions = selected ? ['Add an information panel to this object.', 'Make this larger.', 'Move this beside the entrance.'] : ['Make the room larger.', 'Change the lighting to sunset.', 'Make this experience suitable for seated use.'];

  const send = async (prompt: string, engine?: 'basic') => {
    if (!prompt.trim() || job) return;
    const s = useEditor.getState();
    abort.current = new AbortController();
    setText('');
    say({ from: 'you', text: prompt });
    try {
      const chosen = s.selectedId && s.doc!.scenes.some((x) => x.objects.some((o) => o.id === s.selectedId)) ? s.selectedId : null;
      let j = await post<Job>(`/projects/${id}/refine`, { prompt, doc: s.doc, sceneId: s.sceneId, selectedId: chosen, engine });
      setJob(j);
      j = await waitForJob(j, setJob, abort.current.signal);
      if (abort.current.signal.aborted) return;
      const { ops, summary } = j.result as RefineResult;
      // The changes go onto the project as it is now, so edits made meanwhile stay.
      if (!ops.length) say({ from: 'studio', text: summary });
      else if (useEditor.getState().edit(`Assistant: ${prompt.slice(0, 80)}`, ops)) { say({ from: 'studio', text: summary }); void useEditor.getState().save('ai', prompt.slice(0, 180)); }
      else say({ from: 'studio', text: 'The project changed in the meantime, so this could not be applied. Ask again.', error: true });
    } catch (e) { say({ from: 'studio', text: errorText(e), error: true, retry: status?.ai.configured && !engine ? prompt : undefined }); } finally { setJob(null); }
  };

  return (
    <section className="assistant" aria-label="Prompt assistant">
      {(log.length > 0 || job) && (
        <div className="chat" role="log">
          {log.map((m, i) => <p key={i} className={`${m.from}${m.error ? ' error' : ''}`}>{m.text}{m.retry && <Button kind="quiet" onClick={() => void send(m.retry!, 'basic')}>Try the built-in assistant</Button>}</p>)}
          {job && <div className="working"><Progress label="Assistant" value={null} /><small>{job.stages[job.stage]}</small></div>}
          <div ref={end} />
        </div>
      )}
      <form onSubmit={(e) => { e.preventDefault(); void send(text); }}>
        <input type="text" aria-label="Ask for a change" placeholder={selected ? `Ask for a change to “${selected.name}” or the scene` : 'Ask for a change'} value={text} maxLength={6000} onChange={(e) => setText(e.target.value)} disabled={!!job} />
        <Button type="submit" kind="primary" busy={!!job} disabled={!text.trim()}>Apply</Button>
      </form>
      <div className="suggestions">
        {!job && suggestions.map((s) => <button key={s} onClick={() => void send(s)}>{s}</button>)}
        <small>{status?.ai.configured ? 'Uses AI. Your project text is sent to the AI provider.' : 'Built-in assistant: understands common requests. Connect an AI provider for free-form ones.'}</small>
      </div>
    </section>
  );
}
