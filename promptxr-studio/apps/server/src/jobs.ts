import { randomBytes } from 'node:crypto';
import { type Experience, type GenerateOptions, OpError, applyOps, generateBasic, refineBasic, validateExperience } from '@promptxr/schema';
import { AiError, generateWithAi, refineWithAi } from './ai.ts';
import { config, libraryAssets } from './config.ts';
import { createProject, db } from './db.ts';
import { UserError } from './errors.ts';

export type Engine = 'ai' | 'basic';
export interface Job {
  id: string; kind: 'generate' | 'refine'; engine: Engine; status: 'running' | 'completed' | 'failed';
  stages: string[]; stage: number; progress: number; result?: unknown; error?: string; fix?: string; createdAt: number;
}

const jobs = new Map<string, Job>();
const MAX_RUNNING = 4;
const STAGES = { generate: ['Reading your description', 'Designing the scene', 'Checking the experience', 'Saving your project'], refine: ['Reading your request', 'Planning the changes', 'Checking the result'] };

export const getJob = (id: string) => jobs.get(id);
export const pickEngine = (wanted: unknown): Engine => {
  if (wanted === 'basic') return 'basic';
  if (wanted === 'ai' && !config.aiConfigured) throw new UserError(409, 'No AI provider is connected.', 'Use the built-in generator, or ask your administrator to add an API key on the server.');
  return config.aiConfigured ? 'ai' : 'basic';
};

function begin(kind: Job['kind'], engine: Engine, work: (job: Job, at: (stage: number, progress?: number) => void) => Promise<unknown>): Job {
  for (const [id, j] of jobs) if (j.status !== 'running' && Date.now() - j.createdAt > 3_600_000) jobs.delete(id);
  if ([...jobs.values()].filter((j) => j.status === 'running').length >= MAX_RUNNING) throw new UserError(429, 'The studio is working on several requests already.', 'Wait a moment and try again.');
  const job: Job = { id: randomBytes(12).toString('hex'), kind, engine, status: 'running', stages: STAGES[kind], stage: 0, progress: 0, createdAt: Date.now() };
  jobs.set(job.id, job);
  const at = (stage: number, progress = 0) => { job.stage = stage; job.progress = progress; };
  void (async () => {
    try {
      job.result = await work(job, at);
      job.status = 'completed';
      job.progress = 1;
    } catch (e) {
      job.status = 'failed';
      if (e instanceof AiError || e instanceof OpError || e instanceof UserError) job.error = e.message;
      else { console.error(e); job.error = 'Something went wrong on the server.'; }
      job.fix = e instanceof UserError ? e.fix : engine === 'ai' ? 'You can also try again with the built-in generator.' : 'Try different wording.';
    }
  })();
  return job;
}

export function startGenerate(prompt: string, options: GenerateOptions, engine: Engine): Job {
  return begin('generate', engine, async (_job, at) => {
    at(1);
    const doc = engine === 'ai' ? await generateWithAi(prompt, { ...options }, (p) => at(1, p)) : generateBasic(prompt, libraryAssets, options);
    at(2);
    const errors = validateExperience(doc).filter((i) => i.severity === 'error');
    if (errors.length) throw new UserError(500, errors[0].message, errors[0].fix);
    at(3);
    return { projectId: createProject(doc, `Created from: ${prompt.slice(0, 120)}`) };
  });
}

export function startRefine(prompt: string, doc: Experience, sceneId: string, selectedId: string | null, engine: Engine): Job {
  return begin('refine', engine, async (_job, at) => {
    at(1);
    const uploads = (db.prepare('SELECT asset FROM uploads ORDER BY created_at DESC LIMIT 40').all() as { asset: string }[]).map((r) => JSON.parse(r.asset));
    const result = engine === 'ai' ? await refineWithAi(prompt, doc, sceneId, selectedId, uploads, (p) => at(1, p)) : refineBasic(prompt, doc, sceneId, selectedId);
    at(2);
    applyOps(doc, result.ops, [...libraryAssets, ...uploads]);
    return result;
  });
}
