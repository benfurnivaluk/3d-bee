import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { type Asset, type Experience, TEMPLATES } from '@promptxr/schema';
import { config, libraryAssets } from './config.ts';

export const db = new Database(join(config.data, 'studio.sqlite'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

/** Append only. Each entry runs once, in order. */
const MIGRATIONS = [`
CREATE TABLE projects (
  id TEXT PRIMARY KEY, title TEXT NOT NULL, doc TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 1,
  app_id TEXT NOT NULL UNIQUE, sample INTEGER NOT NULL DEFAULT 0, thumbnail TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
CREATE TABLE versions (
  id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL, kind TEXT NOT NULL, label TEXT NOT NULL, doc TEXT NOT NULL, created_at INTEGER NOT NULL
);
CREATE INDEX versions_project ON versions(project_id, created_at);
CREATE TABLE uploads (id TEXT PRIMARY KEY, asset TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE builds (
  id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  status TEXT NOT NULL, channel TEXT NOT NULL, version_code INTEGER NOT NULL, version_name TEXT NOT NULL, app_id TEXT NOT NULL,
  revision INTEGER NOT NULL, doc TEXT NOT NULL, log TEXT NOT NULL DEFAULT '', error TEXT, fix TEXT,
  artifact TEXT, size_bytes INTEGER, sha256 TEXT, certificate TEXT, report TEXT,
  worker_id TEXT, heartbeat_at INTEGER, created_at INTEGER NOT NULL, started_at INTEGER, finished_at INTEGER,
  UNIQUE(project_id, version_code)
);
CREATE INDEX builds_status ON builds(status, created_at);
CREATE TABLE signing (project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE, channel TEXT NOT NULL, certificate TEXT NOT NULL, PRIMARY KEY(project_id, channel));
CREATE TABLE shares (token TEXT PRIMARY KEY, project_id TEXT NOT NULL UNIQUE REFERENCES projects(id) ON DELETE CASCADE, created_at INTEGER NOT NULL);
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`];
const version = db.pragma('user_version', { simple: true }) as number;
for (let i = version; i < MIGRATIONS.length; i++) db.transaction(() => { db.exec(MIGRATIONS[i]); db.pragma(`user_version = ${i + 1}`); })();

export const uid = (prefix: string) => `${prefix}_${randomBytes(9).toString('base64url').replace(/[-_]/g, 'x')}`;

export interface ProjectRow { id: string; title: string; doc: string; revision: number; app_id: string; sample: number; thumbnail: string | null; created_at: number; updated_at: number }
export interface BuildRow {
  id: string; project_id: string; status: 'queued' | 'validating' | 'building' | 'failed' | 'completed' | 'cancelled'; channel: 'development' | 'release'; version_code: number; version_name: string; app_id: string;
  revision: number; doc: string; log: string; error: string | null; fix: string | null; artifact: string | null; size_bytes: number | null; sha256: string | null; certificate: string | null; report: string | null;
  worker_id: string | null; heartbeat_at: number | null; created_at: number; started_at: number | null; finished_at: number | null;
}

export const getProject = (id: string) => db.prepare('SELECT * FROM projects WHERE id = ?').get(id) as ProjectRow | undefined;

function newAppId(title: string): string {
  const slug = title.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '').replace(/^\d+/, '').slice(0, 24) || 'experience';
  return `${config.appIdPrefix}.${slug}_${randomBytes(3).toString('hex')}`;
}

export function createProject(doc: Experience, label: string, sample = false): string {
  const id = uid('prj'), now = Date.now();
  const stored = JSON.stringify({ ...doc, id });
  db.transaction(() => {
    db.prepare('INSERT INTO projects (id, title, doc, app_id, sample, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(id, doc.title, stored, newAppId(doc.title), sample ? 1 : 0, now, now);
    addVersion(id, 1, 'created', label, stored);
  })();
  return id;
}

export function addVersion(projectId: string, revision: number, kind: string, label: string, doc: string): void {
  db.prepare('INSERT INTO versions (id, project_id, revision, kind, label, doc, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(uid('ver'), projectId, revision, kind, label, doc, Date.now());
  // Keep the newest 40 autosaves. Named saves, builds and AI edits are never pruned.
  db.prepare(`DELETE FROM versions WHERE project_id = ? AND kind = 'autosave' AND id NOT IN (SELECT id FROM versions WHERE project_id = ? AND kind = 'autosave' ORDER BY created_at DESC LIMIT 40)`).run(projectId, projectId);
}

export type SaveResult = { ok: true; revision: number } | { ok: false; revision: number };
export function saveProject(id: string, doc: Experience, baseRevision: number, kind: 'autosave' | 'save' | 'restore' | 'ai', label: string): SaveResult | null {
  return db.transaction((): SaveResult | null => {
    const row = getProject(id);
    if (!row) return null;
    if (row.revision !== baseRevision) return { ok: false, revision: row.revision };
    const stored = JSON.stringify({ ...doc, id });
    const revision = stored === row.doc ? row.revision : row.revision + 1;
    if (stored !== row.doc) db.prepare('UPDATE projects SET doc = ?, title = ?, revision = ?, updated_at = ? WHERE id = ?').run(stored, doc.title, revision, Date.now(), id);
    const last = db.prepare('SELECT created_at, revision FROM versions WHERE project_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1').get(id) as { created_at: number; revision: number } | undefined;
    if (kind !== 'autosave' ? last?.revision !== revision || kind !== 'save' : !last || Date.now() - last.created_at > 5 * 60_000) addVersion(id, revision, kind, label, stored);
    return { ok: true, revision };
  })();
}

export const getUpload = (id: string): Asset | null => {
  const row = db.prepare('SELECT asset FROM uploads WHERE id = ?').get(id) as { asset: string } | undefined;
  return row ? JSON.parse(row.asset) : null;
};

/** First run only: a labelled sample, so the editor can be tried straight away. */
export function seedSample(): void {
  if (db.prepare("SELECT 1 FROM meta WHERE key = 'seeded'").get()) return;
  const doc = TEMPLATES[0].build(libraryAssets);
  doc.title = 'Sample: Museum of Small Wonders';
  doc.description = 'A sample museum with three exhibits. Change anything you like, or duplicate it first.';
  createProject(doc, 'Sample project', true);
  db.prepare("INSERT INTO meta (key, value) VALUES ('seeded', '1')").run();
}
