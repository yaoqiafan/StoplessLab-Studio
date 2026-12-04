import fs from 'node:fs';
import path from 'node:path';
import { hashPassword } from './auth.mjs';
import { DEFAULT_NOTES, DEFAULT_PROFILE, DEFAULT_PROJECTS, DEFAULT_TIMELINE } from './seed.mjs';

function nowIso() {
  return new Date().toISOString();
}

/**
 * 优先使用 Node.js 22.5+ 内置 node:sqlite（零外部编译依赖、单文件 WAL 模式）
 * 若旧版 Node 环境无 node:sqlite，自动平滑回退到原子写入 JSON 文件存储
 */
export async function createStorage(dataDir) {
  fs.mkdirSync(dataDir, { recursive: true });

  let DatabaseSync = null;
  try {
    const mod = await import('node:sqlite');
    DatabaseSync = mod.DatabaseSync;
  } catch {
    DatabaseSync = null;
  }

  if (DatabaseSync) {
    return createSqliteStorage(DatabaseSync, path.join(dataDir, 'stoplesslab.db'));
  }
  console.warn(
    '[StoplessCMS] Built-in node:sqlite unavailable (Node < 22.5). Falling back to atomic JSON storage.',
  );
  return createJsonFallbackStorage(path.join(dataDir, 'stoplesslab-fallback.json'));
}

function seedAdminFromEnv(store) {
  const envPass = process.env.ADMIN_PASSWORD?.trim();
  const envUser = (process.env.ADMIN_USERNAME || 'admin').trim();
  if (!store.hasAdmin() && envPass && envPass.length >= 6) {
    store.createAdmin(envUser, hashPassword(envPass));
    console.log(`[StoplessCMS] Initialized admin account "${envUser}" from environment.`);
  }
}

function createSqliteStorage(DatabaseSync, dbPath) {
  const db = new DatabaseSync(dbPath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS admins (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS kv_store (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY,
      sort_order INTEGER NOT NULL DEFAULT 0,
      payload_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS notes (
      id TEXT PRIMARY KEY,
      status TEXT NOT NULL DEFAULT 'published',
      published_date TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS media (
      id TEXT PRIMARY KEY,
      filename TEXT NOT NULL UNIQUE,
      original_name TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      width INTEGER,
      height INTEGER,
      created_at TEXT NOT NULL
    );
  `);

  // 首次启动自动导入站点默认内容（避免空页面）
  const kvCheck = db.prepare('SELECT key FROM kv_store WHERE key = ?');
  if (!kvCheck.get('profile')) {
    db.prepare('INSERT INTO kv_store (key, value_json, updated_at) VALUES (?, ?, ?)').run(
      'profile',
      JSON.stringify(DEFAULT_PROFILE),
      nowIso(),
    );
  }
  if (!kvCheck.get('timeline')) {
    db.prepare('INSERT INTO kv_store (key, value_json, updated_at) VALUES (?, ?, ?)').run(
      'timeline',
      JSON.stringify(DEFAULT_TIMELINE),
      nowIso(),
    );
  }

  const projectCount = db.prepare('SELECT COUNT(*) AS cnt FROM projects').get().cnt;
  if (projectCount === 0) {
    const insertProj = db.prepare(
      'INSERT INTO projects (id, sort_order, payload_json, updated_at) VALUES (?, ?, ?, ?)',
    );
    DEFAULT_PROJECTS.forEach((p, idx) => {
      insertProj.run(p.id, idx, JSON.stringify(p), nowIso());
    });
  }

  const noteCount = db.prepare('SELECT COUNT(*) AS cnt FROM notes').get().cnt;
  if (noteCount === 0) {
    const insertNote = db.prepare(
      'INSERT INTO notes (id, status, published_date, payload_json, updated_at) VALUES (?, ?, ?, ?, ?)',
    );
    DEFAULT_NOTES.forEach((n) => {
      insertNote.run(n.id, n.status || 'published', n.date, JSON.stringify(n), nowIso());
    });
  }

  const store = {
    engine: 'sqlite',
    dbPath,

    hasAdmin() {
      return db.prepare('SELECT COUNT(*) AS cnt FROM admins').get().cnt > 0;
    },

    getAdminByUsername(username) {
      return (
        db
          .prepare('SELECT id, username, password_hash, created_at, updated_at FROM admins WHERE username = ?')
          .get(username) || null
      );
    },

    getAdminById(id) {
      return (
        db
          .prepare('SELECT id, username, password_hash, created_at, updated_at FROM admins WHERE id = ?')
          .get(id) || null
      );
    },

    createAdmin(username, passwordHash) {
      const ts = nowIso();
      const info = db
        .prepare(
          'INSERT INTO admins (username, password_hash, created_at, updated_at) VALUES (?, ?, ?, ?)',
        )
        .run(username, passwordHash, ts, ts);
      return { id: Number(info.lastInsertRowid), username };
    },

    updateAdminCredentials(id, username, passwordHash) {
      db.prepare('UPDATE admins SET username = ?, password_hash = ?, updated_at = ? WHERE id = ?').run(
        username,
        passwordHash,
        nowIso(),
        id,
      );
    },

    getProfile() {
      const row = db.prepare('SELECT value_json FROM kv_store WHERE key = ?').get('profile');
      return row ? { ...DEFAULT_PROFILE, ...JSON.parse(row.value_json) } : { ...DEFAULT_PROFILE };
    },

    saveProfile(profile) {
      const merged = { ...DEFAULT_PROFILE, ...profile };
      db.prepare(
        'INSERT INTO kv_store (key, value_json, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at',
      ).run('profile', JSON.stringify(merged), nowIso());
      return merged;
    },

    getTimeline() {
      const row = db.prepare('SELECT value_json FROM kv_store WHERE key = ?').get('timeline');
      return row ? JSON.parse(row.value_json) : [...DEFAULT_TIMELINE];
    },

    saveTimeline(items) {
      db.prepare(
        'INSERT INTO kv_store (key, value_json, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at',
      ).run('timeline', JSON.stringify(items), nowIso());
      return items;
    },

    listProjects() {
      const rows = db
        .prepare('SELECT payload_json FROM projects ORDER BY sort_order ASC, updated_at DESC')
        .all();
      return rows.map((r) => JSON.parse(r.payload_json));
    },

    upsertProject(project) {
      const existing = db
        .prepare('SELECT sort_order FROM projects WHERE id = ?')
        .get(project.id);
      let sortOrder = existing ? existing.sort_order : -1;
      if (sortOrder < 0) {
        const minRow = db.prepare('SELECT MIN(sort_order) AS min_order FROM projects').get();
        sortOrder = typeof minRow?.min_order === 'number' ? minRow.min_order - 1 : 0;
      }
      db.prepare(
        'INSERT INTO projects (id, sort_order, payload_json, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET payload_json = excluded.payload_json, updated_at = excluded.updated_at',
      ).run(project.id, sortOrder, JSON.stringify(project), nowIso());
      return project;
    },

    deleteProject(id) {
      const res = db.prepare('DELETE FROM projects WHERE id = ?').run(id);
      return res.changes > 0;
    },

    reorderProjects(orderedIds) {
      const stmt = db.prepare('UPDATE projects SET sort_order = ?, updated_at = ? WHERE id = ?');
      const ts = nowIso();
      orderedIds.forEach((id, idx) => {
        stmt.run(idx, ts, id);
      });
      return this.listProjects();
    },

    listNotes(includeDrafts = false) {
      const rows = includeDrafts
        ? db
            .prepare(
              'SELECT payload_json, status FROM notes ORDER BY published_date DESC, updated_at DESC',
            )
            .all()
        : db
            .prepare(
              "SELECT payload_json, status FROM notes WHERE status = 'published' ORDER BY published_date DESC, updated_at DESC",
            )
            .all();
      return rows.map((r) => ({ ...JSON.parse(r.payload_json), status: r.status }));
    },

    upsertNote(note) {
      const status = note.status === 'draft' ? 'draft' : 'published';
      const ts = nowIso();
      const payload = { ...note, status, updatedAt: ts };
      db.prepare(
        'INSERT INTO notes (id, status, published_date, payload_json, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET status = excluded.status, published_date = excluded.published_date, payload_json = excluded.payload_json, updated_at = excluded.updated_at',
      ).run(payload.id, status, payload.date || ts.slice(0, 10), JSON.stringify(payload), ts);
      return payload;
    },

    deleteNote(id) {
      const res = db.prepare('DELETE FROM notes WHERE id = ?').run(id);
      return res.changes > 0;
    },

    listMedia() {
      return db
        .prepare(
          'SELECT id, filename, original_name AS originalName, mime_type AS mimeType, size_bytes AS sizeBytes, width, height, created_at AS createdAt FROM media ORDER BY created_at DESC',
        )
        .all()
        .map((row) => ({ ...row, url: `/uploads/${row.filename}` }));
    },

    addMedia(item) {
      const ts = nowIso();
      db.prepare(
        'INSERT INTO media (id, filename, original_name, mime_type, size_bytes, width, height, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      ).run(
        item.id,
        item.filename,
        item.originalName,
        item.mimeType,
        item.sizeBytes,
        item.width ?? null,
        item.height ?? null,
        ts,
      );
      return { ...item, url: `/uploads/${item.filename}`, createdAt: ts };
    },

    deleteMedia(id) {
      const row = db.prepare('SELECT filename FROM media WHERE id = ?').get(id);
      if (!row) return null;
      db.prepare('DELETE FROM media WHERE id = ?').run(id);
      return row.filename;
    },
  };

  seedAdminFromEnv(store);
  return store;
}

function createJsonFallbackStorage(filePath) {
  let state = {
    admins: [],
    profile: { ...DEFAULT_PROFILE },
    timeline: [...DEFAULT_TIMELINE],
    projects: [...DEFAULT_PROJECTS],
    notes: [...DEFAULT_NOTES],
    media: [],
  };

  if (fs.existsSync(filePath)) {
    try {
      state = { ...state, ...JSON.parse(fs.readFileSync(filePath, 'utf8')) };
    } catch {
      // keep defaults if corrupted
    }
  }

  const persist = () => {
    const tmp = `${filePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2), 'utf8');
    fs.renameSync(tmp, filePath);
  };
  persist();

  const store = {
    engine: 'json-fallback',
    dbPath: filePath,
    hasAdmin: () => state.admins.length > 0,
    getAdminByUsername: (u) => state.admins.find((a) => a.username === u) || null,
    getAdminById: (id) => state.admins.find((a) => a.id === id) || null,
    createAdmin(username, passwordHash) {
      const rec = {
        id: state.admins.length + 1,
        username,
        password_hash: passwordHash,
        created_at: nowIso(),
        updated_at: nowIso(),
      };
      state.admins.push(rec);
      persist();
      return { id: rec.id, username };
    },
    updateAdminCredentials(id, username, passwordHash) {
      const rec = state.admins.find((a) => a.id === id);
      if (rec) {
        rec.username = username;
        rec.password_hash = passwordHash;
        rec.updated_at = nowIso();
        persist();
      }
    },
    getProfile: () => ({ ...DEFAULT_PROFILE, ...state.profile }),
    saveProfile(profile) {
      state.profile = { ...DEFAULT_PROFILE, ...profile };
      persist();
      return state.profile;
    },
    getTimeline: () => [...state.timeline],
    saveTimeline(items) {
      state.timeline = items;
      persist();
      return items;
    },
    listProjects: () => [...state.projects],
    upsertProject(project) {
      const idx = state.projects.findIndex((p) => p.id === project.id);
      if (idx >= 0) state.projects[idx] = project;
      else state.projects.unshift(project);
      persist();
      return project;
    },
    deleteProject(id) {
      const prev = state.projects.length;
      state.projects = state.projects.filter((p) => p.id !== id);
      persist();
      return state.projects.length < prev;
    },
    reorderProjects(orderedIds) {
      const map = new Map(state.projects.map((p) => [p.id, p]));
      const next = [];
      for (const id of orderedIds) {
        const item = map.get(id);
        if (item) {
          next.push(item);
          map.delete(id);
        }
      }
      for (const rest of map.values()) next.push(rest);
      state.projects = next;
      persist();
      return next;
    },
    listNotes(includeDrafts = false) {
      const list = includeDrafts
        ? state.notes
        : state.notes.filter((n) => (n.status || 'published') === 'published');
      return [...list].sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    },
    upsertNote(note) {
      const payload = {
        ...note,
        status: note.status === 'draft' ? 'draft' : 'published',
        updatedAt: nowIso(),
      };
      const idx = state.notes.findIndex((n) => n.id === payload.id);
      if (idx >= 0) state.notes[idx] = payload;
      else state.notes.unshift(payload);
      persist();
      return payload;
    },
    deleteNote(id) {
      const prev = state.notes.length;
      state.notes = state.notes.filter((n) => n.id !== id);
      persist();
      return state.notes.length < prev;
    },
    listMedia: () => state.media.map((m) => ({ ...m, url: `/uploads/${m.filename}` })),
    addMedia(item) {
      const rec = { ...item, createdAt: nowIso() };
      state.media.unshift(rec);
      persist();
      return { ...rec, url: `/uploads/${rec.filename}` };
    },
    deleteMedia(id) {
      const item = state.media.find((m) => m.id === id);
      if (!item) return null;
      state.media = state.media.filter((m) => m.id !== id);
      persist();
      return item.filename;
    },
  };

  seedAdminFromEnv(store);
  return store;
}
