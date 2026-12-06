import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { hashPassword } from './auth.mjs';
import { DEFAULT_NOTES, DEFAULT_PROFILE, DEFAULT_PROJECTS, DEFAULT_TIMELINE } from './seed.mjs';

const INVITE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function nowIso() {
  return new Date().toISOString();
}

function randomInviteSegment(len = 4) {
  const bytes = crypto.randomBytes(len);
  let out = '';
  for (let i = 0; i < len; i++) {
    out += INVITE_ALPHABET[bytes[i] % INVITE_ALPHABET.length];
  }
  return out;
}

export function generateInviteCodeString() {
  return `SLAB-${randomInviteSegment(4)}-${randomInviteSegment(4)}`;
}

function toPublicUser(row) {
  if (!row) return null;
  return {
    id: Number(row.id),
    username: row.username,
    displayName: row.display_name || row.displayName || row.username,
    role: row.role === 'admin' ? 'admin' : 'member',
    status: row.status === 'disabled' ? 'disabled' : 'active',
    invitedBy: row.invited_by ?? row.invitedBy ?? null,
    inviteCodeUsed: row.invite_code_used ?? row.inviteCodeUsed ?? null,
    createdAt: row.created_at || row.createdAt || null,
    lastLoginAt: row.last_login_at || row.lastLoginAt || null,
  };
}

function enrichInvite(row) {
  const revoked = Boolean(row.revoked);
  const usedCount = Number(row.used_count ?? row.usedCount ?? 0);
  const maxUses = Number(row.max_uses ?? row.maxUses ?? 1);
  const expiresAt = row.expires_at ?? row.expiresAt ?? null;
  const expired = Boolean(expiresAt && Date.parse(expiresAt) <= Date.now());
  const exhausted = usedCount >= maxUses;

  let effectiveStatus = 'active';
  if (revoked) effectiveStatus = 'revoked';
  else if (expired) effectiveStatus = 'expired';
  else if (exhausted) effectiveStatus = 'exhausted';

  return {
    id: Number(row.id),
    code: row.code,
    note: row.note || '',
    maxUses,
    usedCount,
    expiresAt,
    revoked,
    effectiveStatus,
    createdBy: Number(row.created_by ?? row.createdBy ?? 0),
    createdByUsername: row.created_by_username ?? row.createdByUsername ?? 'admin',
    createdAt: row.created_at || row.createdAt,
  };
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
    store.createUser({
      username: envUser,
      displayName: envUser,
      passwordHash: hashPassword(envPass),
      role: 'admin',
    });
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

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      display_name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'member',
      status TEXT NOT NULL DEFAULT 'active',
      invited_by INTEGER,
      invite_code_used TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      last_login_at TEXT
    );

    CREATE TABLE IF NOT EXISTS invite_codes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      note TEXT NOT NULL DEFAULT '',
      max_uses INTEGER NOT NULL DEFAULT 1,
      used_count INTEGER NOT NULL DEFAULT 0,
      expires_at TEXT,
      revoked INTEGER NOT NULL DEFAULT 0,
      created_by INTEGER NOT NULL,
      created_at TEXT NOT NULL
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

    CREATE TABLE IF NOT EXISTS reactions (
      target_key TEXT PRIMARY KEY,
      count INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS signals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nickname TEXT NOT NULL,
      city TEXT NOT NULL DEFAULT '',
      color TEXT NOT NULL DEFAULT '#38BDF8',
      message TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);

  // 平滑迁移旧版 admins 表到新版多角色 users 表（保持已有管理员登录零中断）
  const userCount = db.prepare('SELECT COUNT(*) AS cnt FROM users').get().cnt;
  if (userCount === 0) {
    const legacyAdmins = db
      .prepare('SELECT id, username, password_hash, created_at, updated_at FROM admins')
      .all();
    const migrateStmt = db.prepare(
      `INSERT INTO users (id, username, display_name, password_hash, role, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'admin', 'active', ?, ?)`,
    );
    for (const adm of legacyAdmins) {
      migrateStmt.run(
        adm.id,
        adm.username,
        adm.username,
        adm.password_hash,
        adm.created_at,
        adm.updated_at,
      );
    }
  }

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

  // 增量同步新增的内置开发帖子（仅对尚未播种过的新 ID 执行一次，尊重管理员后续编辑或删除）
  const seededRow = db.prepare('SELECT value_json FROM kv_store WHERE key = ?').get('seeded_note_ids');
  const existingIds = new Set(db.prepare('SELECT id FROM notes').all().map((r) => r.id));
  const seededIds = new Set(
    seededRow ? JSON.parse(seededRow.value_json) : Array.from(existingIds),
  );
  const insertNote = db.prepare(
    'INSERT OR IGNORE INTO notes (id, status, published_date, payload_json, updated_at) VALUES (?, ?, ?, ?, ?)',
  );
  let seededChanged = !seededRow;
  DEFAULT_NOTES.forEach((n) => {
    if (!seededIds.has(n.id)) {
      if (!existingIds.has(n.id)) {
        insertNote.run(n.id, n.status || 'published', n.date, JSON.stringify(n), nowIso());
      }
      seededIds.add(n.id);
      seededChanged = true;
    }
  });
  if (seededChanged) {
    db.prepare(
      'INSERT INTO kv_store (key, value_json, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at',
    ).run('seeded_note_ids', JSON.stringify(Array.from(seededIds)), nowIso());
  }

  const signalCount = db.prepare('SELECT COUNT(*) AS cnt FROM signals').get().cnt;
  if (signalCount === 0) {
    const insertSig = db.prepare(
      'INSERT INTO signals (nickname, city, color, message, created_at) VALUES (?, ?, ?, ?, ?)',
    );
    const ts = nowIso();
    insertSig.run(
      'Ethen.Ge',
      'SHANGHAI',
      '#38BDF8',
      '欢迎来到无限实验室深空电台，在这里留下一句给同行者的短信号。',
      ts,
    );
    insertSig.run(
      'Optical Core',
      'ORBIT-01',
      '#C084FC',
      '按反引号 ` 可呼出极客下拉终端，试试 neofetch 或 open sketch。',
      ts,
    );
  }

  const store = {
    engine: 'sqlite',
    dbPath,

    hasAdmin() {
      return (
        db.prepare("SELECT COUNT(*) AS cnt FROM users WHERE role = 'admin' AND status = 'active'").get()
          .cnt > 0
      );
    },

    getUserByUsername(username) {
      return (
        db
          .prepare('SELECT * FROM users WHERE LOWER(username) = LOWER(?)')
          .get(username) || null
      );
    },

    getUserById(id) {
      return db.prepare('SELECT * FROM users WHERE id = ?').get(id) || null;
    },

    createUser({
      username,
      displayName,
      passwordHash,
      role = 'member',
      invitedBy = null,
      inviteCodeUsed = null,
    }) {
      const ts = nowIso();
      const info = db
        .prepare(
          `INSERT INTO users (username, display_name, password_hash, role, status, invited_by, invite_code_used, created_at, updated_at, last_login_at)
           VALUES (?, ?, ?, ?, 'active', ?, ?, ?, ?, ?)`,
        )
        .run(
          username,
          displayName || username,
          passwordHash,
          role,
          invitedBy,
          inviteCodeUsed,
          ts,
          ts,
          ts,
        );
      return toPublicUser(this.getUserById(Number(info.lastInsertRowid)));
    },

    touchUserLogin(id) {
      db.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').run(nowIso(), id);
    },

    updateUserCredentials(id, { username, displayName, passwordHash }) {
      const existing = this.getUserById(id);
      if (!existing) return null;
      db.prepare(
        'UPDATE users SET username = ?, display_name = ?, password_hash = ?, updated_at = ? WHERE id = ?',
      ).run(
        username || existing.username,
        displayName || existing.display_name,
        passwordHash || existing.password_hash,
        nowIso(),
        id,
      );
      return toPublicUser(this.getUserById(id));
    },

    listUsers() {
      return db
        .prepare(
          "SELECT * FROM users ORDER BY CASE WHEN role = 'admin' THEN 0 ELSE 1 END, created_at DESC",
        )
        .all()
        .map(toPublicUser);
    },

    updateUserByAdmin(id, { status, displayName, passwordHash }) {
      const existing = this.getUserById(id);
      if (!existing) return null;
      db.prepare(
        'UPDATE users SET status = ?, display_name = ?, password_hash = ?, updated_at = ? WHERE id = ?',
      ).run(
        status === 'disabled' ? 'disabled' : status === 'active' ? 'active' : existing.status,
        displayName ? String(displayName).trim() : existing.display_name,
        passwordHash || existing.password_hash,
        nowIso(),
        id,
      );
      return toPublicUser(this.getUserById(id));
    },

    deleteUser(id) {
      const res = db.prepare('DELETE FROM users WHERE id = ?').run(id);
      return res.changes > 0;
    },

    createInviteCodes({ count = 1, note = '', maxUses = 1, expiresAt = null, createdBy }) {
      const ts = nowIso();
      const stmt = db.prepare(
        `INSERT INTO invite_codes (code, note, max_uses, used_count, expires_at, revoked, created_by, created_at)
         VALUES (?, ?, ?, 0, ?, 0, ?, ?)`,
      );
      const created = [];
      for (let i = 0; i < count; i++) {
        let code = generateInviteCodeString();
        while (db.prepare('SELECT id FROM invite_codes WHERE code = ?').get(code)) {
          code = generateInviteCodeString();
        }
        const info = stmt.run(code, note, maxUses, expiresAt, createdBy, ts);
        const row = db
          .prepare(
            `SELECT ic.*, u.username AS created_by_username
             FROM invite_codes ic LEFT JOIN users u ON ic.created_by = u.id
             WHERE ic.id = ?`,
          )
          .get(Number(info.lastInsertRowid));
        created.push(enrichInvite(row));
      }
      return created;
    },

    listInviteCodes() {
      return db
        .prepare(
          `SELECT ic.*, u.username AS created_by_username
           FROM invite_codes ic LEFT JOIN users u ON ic.created_by = u.id
           ORDER BY ic.created_at DESC, ic.id DESC`,
        )
        .all()
        .map(enrichInvite);
    },

    revokeInviteCode(id) {
      const res = db.prepare('UPDATE invite_codes SET revoked = 1 WHERE id = ?').run(id);
      return res.changes > 0;
    },

    deleteInviteCode(id) {
      const res = db.prepare('DELETE FROM invite_codes WHERE id = ?').run(id);
      return res.changes > 0;
    },

    registerWithInvite({ username, displayName, passwordHash, inviteCode }) {
      const normalizedCode = String(inviteCode || '').trim().toUpperCase();
      db.exec('BEGIN IMMEDIATE');
      try {
        const invite = db
          .prepare('SELECT * FROM invite_codes WHERE UPPER(code) = ?')
          .get(normalizedCode);
        if (!invite) {
          db.exec('ROLLBACK');
          return { ok: false, status: 400, error: '邀请码无效或不存在 / Invalid invite code' };
        }
        if (invite.revoked) {
          db.exec('ROLLBACK');
          return { ok: false, status: 400, error: '该邀请码已作废 / Invite code has been revoked' };
        }
        if (invite.expires_at && Date.parse(invite.expires_at) <= Date.now()) {
          db.exec('ROLLBACK');
          return { ok: false, status: 400, error: '该邀请码已过期 / Invite code has expired' };
        }
        if (Number(invite.used_count) >= Number(invite.max_uses)) {
          db.exec('ROLLBACK');
          return { ok: false, status: 400, error: '该邀请码已被使用完毕 / Invite code limit reached' };
        }

        const existing = db
          .prepare('SELECT id FROM users WHERE LOWER(username) = LOWER(?)')
          .get(username);
        if (existing) {
          db.exec('ROLLBACK');
          return { ok: false, status: 409, error: '用户名已被占用 / Username already taken' };
        }

        const ts = nowIso();
        db.prepare('UPDATE invite_codes SET used_count = used_count + 1 WHERE id = ?').run(invite.id);
        const info = db
          .prepare(
            `INSERT INTO users (username, display_name, password_hash, role, status, invited_by, invite_code_used, created_at, updated_at, last_login_at)
             VALUES (?, ?, ?, 'member', 'active', ?, ?, ?, ?, ?)`,
          )
          .run(
            username,
            displayName || username,
            passwordHash,
            invite.created_by,
            invite.code,
            ts,
            ts,
            ts,
          );
        db.exec('COMMIT');
        return { ok: true, user: toPublicUser(this.getUserById(Number(info.lastInsertRowid))) };
      } catch (err) {
        try {
          db.exec('ROLLBACK');
        } catch {
          // ignore
        }
        throw err;
      }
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

    getKv(key) {
      const row = db.prepare('SELECT value_json FROM kv_store WHERE key = ?').get(key);
      return row ? JSON.parse(row.value_json) : null;
    },

    setKv(key, val) {
      db.prepare(
        'INSERT INTO kv_store (key, value_json, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at',
      ).run(key, JSON.stringify(val), nowIso());
      return val;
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

    listReactions() {
      const rows = db.prepare('SELECT target_key, count FROM reactions').all();
      const map = {};
      for (const r of rows) {
        map[r.target_key] = Number(r.count || 0);
      }
      return map;
    },

    incrementReaction(targetKey, delta = 1) {
      const inc = Math.max(1, Math.min(5, Math.round(Number(delta) || 1)));
      const ts = nowIso();
      db.prepare(
        `INSERT INTO reactions (target_key, count, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(target_key) DO UPDATE SET count = count + excluded.count, updated_at = excluded.updated_at`,
      ).run(targetKey, inc, ts);
      const row = db.prepare('SELECT count FROM reactions WHERE target_key = ?').get(targetKey);
      return Number(row?.count || inc);
    },

    listSignals(limit = 24) {
      const cap = Math.max(1, Math.min(50, Math.round(Number(limit) || 24)));
      return db
        .prepare(
          'SELECT id, nickname, city, color, message, created_at AS createdAt FROM signals ORDER BY id DESC LIMIT ?',
        )
        .all(cap)
        .map((r) => ({ ...r, id: Number(r.id) }));
    },

    addSignal({ nickname, city, color, message }) {
      const ts = nowIso();
      const res = db
        .prepare(
          'INSERT INTO signals (nickname, city, color, message, created_at) VALUES (?, ?, ?, ?, ?)',
        )
        .run(nickname, city, color, message, ts);
      return {
        id: Number(res.lastInsertRowid),
        nickname,
        city,
        color,
        message,
        createdAt: ts,
      };
    },

    deleteSignal(id) {
      const res = db.prepare('DELETE FROM signals WHERE id = ?').run(Number(id));
      return res.changes > 0;
    },
  };

  seedAdminFromEnv(store);
  return store;
}

function createJsonFallbackStorage(filePath) {
  let state = {
    users: [],
    inviteCodes: [],
    profile: { ...DEFAULT_PROFILE },
    timeline: [...DEFAULT_TIMELINE],
    projects: [...DEFAULT_PROJECTS],
    notes: [...DEFAULT_NOTES],
    media: [],
    reactions: {},
    signals: [
      {
        id: 1,
        nickname: 'Ethen.Ge',
        city: 'SHANGHAI',
        color: '#38BDF8',
        message: '欢迎来到无限实验室深空电台，在这里留下一句给同行者的短信号。',
        createdAt: nowIso(),
      },
    ],
  };

  if (fs.existsSync(filePath)) {
    try {
      const loaded = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      state = { ...state, ...loaded };
      // 迁移旧版 admins 数组
      if (state.users.length === 0 && Array.isArray(loaded.admins) && loaded.admins.length > 0) {
        state.users = loaded.admins.map((a) => ({
          id: a.id,
          username: a.username,
          display_name: a.username,
          password_hash: a.password_hash,
          role: 'admin',
          status: 'active',
          invited_by: null,
          invite_code_used: null,
          created_at: a.created_at,
          updated_at: a.updated_at,
          last_login_at: a.updated_at,
        }));
      }
    } catch {
      // keep defaults if corrupted
    }
  }

  // 增量同步新增内置开发帖子
  const existingNoteIds = new Set((state.notes || []).map((n) => n.id));
  const seededNoteIds = new Set(
    Array.isArray(state.seededNoteIds) ? state.seededNoteIds : Array.from(existingNoteIds),
  );
  DEFAULT_NOTES.forEach((n) => {
    if (!seededNoteIds.has(n.id)) {
      if (!existingNoteIds.has(n.id)) {
        state.notes.push({ ...n, updatedAt: nowIso() });
      }
      seededNoteIds.add(n.id);
    }
  });
  state.seededNoteIds = Array.from(seededNoteIds);

  const persist = () => {
    const tmp = `${filePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2), 'utf8');
    fs.renameSync(tmp, filePath);
  };
  persist();

  const store = {
    engine: 'json-fallback',
    dbPath: filePath,
    hasAdmin: () => state.users.some((u) => u.role === 'admin' && u.status === 'active'),
    getUserByUsername: (u) =>
      state.users.find((x) => x.username.toLowerCase() === String(u).toLowerCase()) || null,
    getUserById: (id) => state.users.find((x) => x.id === Number(id)) || null,
    createUser({
      username,
      displayName,
      passwordHash,
      role = 'member',
      invitedBy = null,
      inviteCodeUsed = null,
    }) {
      const ts = nowIso();
      const id = state.users.reduce((m, u) => Math.max(m, u.id), 0) + 1;
      const rec = {
        id,
        username,
        display_name: displayName || username,
        password_hash: passwordHash,
        role,
        status: 'active',
        invited_by: invitedBy,
        invite_code_used: inviteCodeUsed,
        created_at: ts,
        updated_at: ts,
        last_login_at: ts,
      };
      state.users.push(rec);
      persist();
      return toPublicUser(rec);
    },
    touchUserLogin(id) {
      const rec = state.users.find((x) => x.id === Number(id));
      if (rec) {
        rec.last_login_at = nowIso();
        persist();
      }
    },
    updateUserCredentials(id, { username, displayName, passwordHash }) {
      const rec = state.users.find((x) => x.id === Number(id));
      if (!rec) return null;
      if (username) rec.username = username;
      if (displayName) rec.display_name = displayName;
      if (passwordHash) rec.password_hash = passwordHash;
      rec.updated_at = nowIso();
      persist();
      return toPublicUser(rec);
    },
    listUsers: () => [...state.users].map(toPublicUser),
    updateUserByAdmin(id, { status, displayName, passwordHash }) {
      const rec = state.users.find((x) => x.id === Number(id));
      if (!rec) return null;
      if (status === 'active' || status === 'disabled') rec.status = status;
      if (displayName) rec.display_name = String(displayName).trim();
      if (passwordHash) rec.password_hash = passwordHash;
      rec.updated_at = nowIso();
      persist();
      return toPublicUser(rec);
    },
    deleteUser(id) {
      const prev = state.users.length;
      state.users = state.users.filter((x) => x.id !== Number(id));
      persist();
      return state.users.length < prev;
    },
    createInviteCodes({ count = 1, note = '', maxUses = 1, expiresAt = null, createdBy }) {
      const ts = nowIso();
      const created = [];
      const creator = state.users.find((u) => u.id === Number(createdBy));
      for (let i = 0; i < count; i++) {
        let code = generateInviteCodeString();
        while (state.inviteCodes.some((c) => c.code === code)) {
          code = generateInviteCodeString();
        }
        const id = state.inviteCodes.reduce((m, c) => Math.max(m, c.id), 0) + 1;
        const rec = {
          id,
          code,
          note,
          max_uses: maxUses,
          used_count: 0,
          expires_at: expiresAt,
          revoked: 0,
          created_by: createdBy,
          created_by_username: creator?.username || 'admin',
          created_at: ts,
        };
        state.inviteCodes.unshift(rec);
        created.push(enrichInvite(rec));
      }
      persist();
      return created;
    },
    listInviteCodes: () => state.inviteCodes.map(enrichInvite),
    revokeInviteCode(id) {
      const rec = state.inviteCodes.find((c) => c.id === Number(id));
      if (!rec) return false;
      rec.revoked = 1;
      persist();
      return true;
    },
    deleteInviteCode(id) {
      const prev = state.inviteCodes.length;
      state.inviteCodes = state.inviteCodes.filter((c) => c.id !== Number(id));
      persist();
      return state.inviteCodes.length < prev;
    },
    registerWithInvite({ username, displayName, passwordHash, inviteCode }) {
      const normalized = String(inviteCode || '').trim().toUpperCase();
      const invite = state.inviteCodes.find((c) => c.code.toUpperCase() === normalized);
      if (!invite) return { ok: false, status: 400, error: '邀请码无效或不存在 / Invalid invite code' };
      if (invite.revoked) return { ok: false, status: 400, error: '该邀请码已作废 / Invite code revoked' };
      if (invite.expires_at && Date.parse(invite.expires_at) <= Date.now()) {
        return { ok: false, status: 400, error: '该邀请码已过期 / Invite code expired' };
      }
      if (invite.used_count >= invite.max_uses) {
        return { ok: false, status: 400, error: '该邀请码已被使用完毕 / Invite code limit reached' };
      }
      if (state.users.some((u) => u.username.toLowerCase() === username.toLowerCase())) {
        return { ok: false, status: 409, error: '用户名已被占用 / Username already taken' };
      }
      invite.used_count += 1;
      const user = this.createUser({
        username,
        displayName,
        passwordHash,
        role: 'member',
        invitedBy: invite.created_by,
        inviteCodeUsed: invite.code,
      });
      return { ok: true, user };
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
    getKv(key) {
      return state.kv?.[key] ?? null;
    },
    setKv(key, val) {
      if (!state.kv) state.kv = {};
      state.kv[key] = val;
      persist();
      return val;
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
    listReactions() {
      return { ...(state.reactions || {}) };
    },
    incrementReaction(targetKey, delta = 1) {
      const inc = Math.max(1, Math.min(5, Math.round(Number(delta) || 1)));
      if (!state.reactions) state.reactions = {};
      state.reactions[targetKey] = Number(state.reactions[targetKey] || 0) + inc;
      persist();
      return state.reactions[targetKey];
    },
    listSignals(limit = 24) {
      return [...(state.signals || [])].slice(0, Math.max(1, Math.min(50, limit)));
    },
    addSignal({ nickname, city, color, message }) {
      if (!Array.isArray(state.signals)) state.signals = [];
      const id = state.signals.reduce((m, s) => Math.max(m, Number(s.id) || 0), 0) + 1;
      const item = { id, nickname, city, color, message, createdAt: nowIso() };
      state.signals.unshift(item);
      state.signals = state.signals.slice(0, 80);
      persist();
      return item;
    },
    deleteSignal(id) {
      if (!Array.isArray(state.signals)) return false;
      const prev = state.signals.length;
      state.signals = state.signals.filter((s) => Number(s.id) !== Number(id));
      persist();
      return state.signals.length < prev;
    },
  };

  seedAdminFromEnv(store);
  return store;
}
