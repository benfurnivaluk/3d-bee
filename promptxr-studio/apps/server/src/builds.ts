import { type Asset, type Experience, usedAssetIds, validateExperience } from '@promptxr/schema';
import type { Check } from '@promptxr/worker/toolchain';
import { type BuildRow, type ProjectRow, addVersion, db, uid } from './db.ts';
import { UserError } from './errors.ts';
import { store } from './store.ts';

export type Channel = 'development' | 'release';
const ACTIVE = "('queued', 'validating', 'building')";
const STALE_MS = 120_000;
const LOG_LIMIT = 2_000_000;

let worker: { id: string; seenAt: number; checks: Check[]; releaseSigning: boolean } | null = null;
export const seen = (id: string, checks?: Check[], releaseSigning?: boolean) => { worker = { id, seenAt: Date.now(), checks: checks ?? worker?.checks ?? [], releaseSigning: releaseSigning ?? worker?.releaseSigning ?? false }; };
export function workerStatus() {
  const connected = !!worker && Date.now() - worker.seenAt < 30_000;
  const missing = connected ? worker!.checks.filter((c) => !c.ok) : [];
  return { connected, ready: connected && !missing.length, missing, checks: connected ? worker!.checks : [], releaseSigning: connected && worker!.releaseSigning };
}

export const getBuild = (id: string) => db.prepare('SELECT * FROM builds WHERE id = ?').get(id) as BuildRow | undefined;
export const publicBuild = (b: BuildRow) => ({
  id: b.id, projectId: b.project_id, status: b.status, channel: b.channel, versionCode: b.version_code, versionName: b.version_name, appId: b.app_id, revision: b.revision,
  error: b.error, fix: b.fix, sizeBytes: b.size_bytes, sha256: b.sha256, certificate: b.certificate, report: b.report ? JSON.parse(b.report) : null,
  downloadUrl: b.status === 'completed' && b.artifact && store.has(b.artifact) ? `/api/builds/${b.id}/apk` : null,
  createdAt: b.created_at, startedAt: b.started_at, finishedAt: b.finished_at,
});
export const listBuilds = (projectId: string) => { failStale(); return (db.prepare('SELECT * FROM builds WHERE project_id = ? ORDER BY created_at DESC LIMIT 50').all(projectId) as BuildRow[]).map(publicBuild); };

export function failStale(): void {
  db.prepare("UPDATE builds SET status = 'failed', error = 'The build worker stopped before the build finished.', fix = 'Check that the worker is running, then build again.', finished_at = ? WHERE status IN ('validating', 'building') AND heartbeat_at < ?").run(Date.now(), Date.now() - STALE_MS);
}

export function queueBuild(project: ProjectRow, channel: Channel): BuildRow {
  failStale();
  const doc = JSON.parse(project.doc) as Experience;
  const errors = validateExperience(doc).filter((i) => i.severity === 'error');
  if (errors.length) throw new UserError(422, errors[0].message, errors[0].fix, { issues: errors });
  const status = workerStatus();
  if (channel === 'release' && status.connected && !status.releaseSigning) throw new UserError(409, 'No release signing key is set up on the build worker.', 'Make a development build, or ask your administrator to add a release key.');
  return db.transaction(() => {
    if (db.prepare(`SELECT 1 FROM builds WHERE project_id = ? AND status IN ${ACTIVE}`).get(project.id)) throw new UserError(409, 'A build of this project is already running.', 'Wait for it to finish, or cancel it.');
    const { n } = db.prepare('SELECT COALESCE(MAX(version_code), 0) + 1 AS n FROM builds WHERE project_id = ?').get(project.id) as { n: number };
    const id = uid('bld');
    // Development and release apps have different identifiers, so both can be installed.
    const appId = channel === 'development' ? `${project.app_id}.dev` : project.app_id;
    db.prepare("INSERT INTO builds (id, project_id, status, channel, version_code, version_name, app_id, revision, doc, created_at) VALUES (?, ?, 'queued', ?, ?, ?, ?, ?, ?, ?)").run(id, project.id, channel, n, `1.0.${n}`, appId, project.revision, project.doc, Date.now());
    addVersion(project.id, project.revision, 'build', `Built version 1.0.${n}`, project.doc);
    return getBuild(id)!;
  })();
}

export function cancelBuild(id: string): void {
  db.prepare(`UPDATE builds SET status = 'cancelled', finished_at = ? WHERE id = ? AND status IN ${ACTIVE}`).run(Date.now(), id);
}

/** Hand the oldest waiting build to a worker that has everything it needs. */
export function claim(workerId: string) {
  failStale();
  if (!workerStatus().ready) return null;
  const b = db.transaction(() => {
    const next = db.prepare("SELECT * FROM builds WHERE status = 'queued' ORDER BY created_at LIMIT 1").get() as BuildRow | undefined;
    if (next) db.prepare("UPDATE builds SET status = 'validating', worker_id = ?, heartbeat_at = ?, started_at = ? WHERE id = ?").run(workerId, Date.now(), Date.now(), next.id);
    return next;
  })();
  if (!b) return null;
  const experience = JSON.parse(b.doc) as Experience;
  const used = usedAssetIds(experience);
  const signed = db.prepare('SELECT certificate FROM signing WHERE project_id = ? AND channel = ?').get(b.project_id, b.channel) as { certificate: string } | undefined;
  return { id: b.id, experience, assetIds: experience.assets.filter((a: Asset) => used.has(a.id)).map((a) => a.id), app: { packageName: b.app_id, versionCode: b.version_code, versionName: b.version_name, channel: b.channel }, expectedCertificate: signed?.certificate ?? null };
}

export function ownedBuild(id: string, workerId: string): BuildRow {
  const b = getBuild(id);
  if (!b || b.worker_id !== workerId) throw new UserError(404, 'This worker does not hold that build.');
  return b;
}

/** Progress from the worker. The reply tells it whether to stop. */
export function progress(b: BuildRow, p: { status?: string; log?: string; error?: string; fix?: string }): { stop: boolean } {
  if (!['validating', 'building'].includes(b.status)) return { stop: true };
  const log = p.log && b.log.length < LOG_LIMIT ? b.log + p.log : b.log;
  if (p.status === 'failed') db.prepare("UPDATE builds SET status = 'failed', log = ?, error = ?, fix = ?, finished_at = ?, heartbeat_at = ? WHERE id = ?").run(log, p.error ?? 'The build failed.', p.fix ?? '', Date.now(), Date.now(), b.id);
  else db.prepare('UPDATE builds SET status = ?, log = ?, heartbeat_at = ? WHERE id = ?').run(p.status === 'building' ? 'building' : b.status, log, Date.now(), b.id);
  return { stop: false };
}

export function complete(b: BuildRow, artifact: string, meta: { sizeBytes: number; sha256: string; certificate: string; report: unknown }): void {
  db.transaction(() => {
    const now = getBuild(b.id)!;
    if (now.status !== 'building') throw new UserError(409, 'This build is no longer active.');
    db.prepare("UPDATE builds SET status = 'completed', artifact = ?, size_bytes = ?, sha256 = ?, certificate = ?, report = ?, finished_at = ? WHERE id = ?").run(artifact, meta.sizeBytes, meta.sha256, meta.certificate, JSON.stringify(meta.report), Date.now(), b.id);
    db.prepare('INSERT INTO signing (project_id, channel, certificate) VALUES (?, ?, ?) ON CONFLICT DO NOTHING').run(b.project_id, b.channel, meta.certificate);
  })();
}
