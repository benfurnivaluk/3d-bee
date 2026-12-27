import type { Asset, Experience, Issue, OpInput } from '@promptxr/schema';

export interface Check { name: string; ok: boolean; detail: string; fix?: string }
export interface Status {
  schemaVersion: string; ai: { configured: boolean; model: string | null }; publicUrl: string | null;
  worker: { connected: boolean; ready: boolean; missing: Check[]; checks: Check[]; releaseSigning: boolean };
  uploadLimits: Record<'model' | 'image' | 'audio', { extensions: string[]; maxBytes: number; label: string }>;
}
export interface ProjectSummary { id: string; title: string; description: string; type: string; sample: boolean; scenes: number; revision: number; updatedAt: number; createdAt: number; thumbnailUrl: string | null; lastBuild: { status: string; versionName: string } | null }
export interface Project extends ProjectSummary { appId: string; shareToken: string | null; doc: Experience }
export interface Job { id: string; status: 'running' | 'completed' | 'failed'; engine: 'ai' | 'basic'; stages: string[]; stage: number; progress: number; result?: any; error?: string; fix?: string }
export interface Version { id: string; revision: number; kind: string; label: string; createdAt: number }
export interface Build {
  id: string; status: 'queued' | 'validating' | 'building' | 'failed' | 'completed' | 'cancelled'; channel: 'development' | 'release'; versionCode: number; versionName: string; appId: string; revision: number;
  error: string | null; fix: string | null; sizeBytes: number | null; sha256: string | null; certificate: string | null; report: Record<string, string | number | boolean> | null; downloadUrl: string | null; createdAt: number; startedAt: number | null; finishedAt: number | null; log?: string;
}
export type LibraryAsset = Asset & { category?: string };

export class ApiError extends Error {
  readonly status: number; readonly fix: string; readonly issues?: Issue[];
  constructor(status: number, message: string, fix = '', issues?: Issue[]) { super(message); this.status = status; this.fix = fix; this.issues = issues; }
}
export const errorText = (e: unknown): string => (e instanceof ApiError ? [e.message, e.fix].filter(Boolean).join(' ') : (e as Error).message);

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  let r: Response;
  const raw = body instanceof Blob;
  try {
    r = await fetch(`/api${path}`, { method, headers: body === undefined ? {} : { 'content-type': raw ? body.type : 'application/json' }, body: body === undefined ? undefined : raw ? body : JSON.stringify(body) });
  } catch { throw new ApiError(0, 'The studio server cannot be reached.', 'Check your connection. Your changes stay in this window.'); }
  const json = await r.json().catch(() => null);
  if (!r.ok) throw new ApiError(r.status, json?.error ?? 'The server could not answer.', json?.fix, json?.issues);
  return json as T;
}
export const get = <T>(path: string) => call<T>('GET', path);
export const post = <T>(path: string, body: unknown = {}) => call<T>('POST', path, body);
export const put = <T>(path: string, body: unknown) => call<T>('PUT', path, body);
export const del = <T>(path: string) => call<T>('DELETE', path);

export async function waitForJob(job: Job, onChange: (j: Job) => void, signal?: AbortSignal): Promise<Job> {
  let misses = 0;
  while (job.status === 'running') {
    await new Promise((r) => setTimeout(r, 400));
    if (signal?.aborted) return job;
    try { job = await get<Job>(`/jobs/${job.id}`); misses = 0; } catch (e) { if (!(e instanceof ApiError) || e.status || ++misses > 10) throw e; }
    onChange(job);
  }
  if (job.status === 'failed') throw new ApiError(500, job.error ?? 'That did not work.', job.fix);
  return job;
}
export type RefineResult = { ops: OpInput[]; summary: string };

/** Uploads use XMLHttpRequest because fetch cannot report progress. */
export function uploadAsset(file: File, licence: string, onProgress: (fraction: number) => void): Promise<{ asset: Asset; notes: string[] }> {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest(), form = new FormData();
    form.append('licence', licence);
    form.append('file', file);
    x.open('POST', '/api/uploads');
    x.responseType = 'json';
    x.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(e.loaded / e.total); };
    x.onload = () => (x.status === 201 ? resolve(x.response) : reject(new ApiError(x.status, x.response?.error ?? 'The upload failed.', x.response?.fix)));
    x.onerror = () => reject(new ApiError(0, 'The upload was interrupted.', 'Check your connection and try again.'));
    x.send(form);
  });
}

let library: Promise<LibraryAsset[]> | null = null;
export const getLibrary = () => (library ??= get<LibraryAsset[]>('/library').catch((e) => { library = null; throw e; }));
