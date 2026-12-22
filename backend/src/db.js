import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { priorityToName } from './validation.js';

function mapRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    title: row.title,
    notes: row.notes,
    completed: row.completed === 1,
    priority: priorityToName(row.priority),
    dueDate: row.due_date,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function escapeLike(value) {
  return value.replaceAll('\\', '\\\\').replaceAll('%', '\\%').replaceAll('_', '\\_');
}

const ORDER_BY = Object.freeze({
  created: 'created_at DESC, id DESC',
  priority: 'priority ASC, CASE WHEN due_date IS NULL THEN 1 ELSE 0 END, due_date ASC, created_at DESC',
  due: 'CASE WHEN due_date IS NULL THEN 1 ELSE 0 END, due_date ASC, priority ASC, created_at DESC',
});

export function openTodoStore({ dbPath, schemaPath }) {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA synchronous = NORMAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');

  const schemaSql = fs.readFileSync(schemaPath, 'utf8');
  db.exec(schemaSql);

  const stmts = {
    ping: db.prepare('SELECT 1 AS ok'),
    counts: db.prepare(`
      SELECT
        COUNT(*) AS total,
        COALESCE(SUM(CASE WHEN completed = 0 THEN 1 ELSE 0 END), 0) AS active,
        COALESCE(SUM(CASE WHEN completed = 1 THEN 1 ELSE 0 END), 0) AS completed
      FROM todos
    `),
    getById: db.prepare(`
      SELECT id, title, notes, completed, priority, due_date, created_at, updated_at
      FROM todos
      WHERE id = ?
    `),
    insert: db.prepare(`
      INSERT INTO todos (title, notes, priority, due_date)
      VALUES (?, ?, ?, ?)
    `),
    deleteById: db.prepare('DELETE FROM todos WHERE id = ?'),
    deleteCompleted: db.prepare('DELETE FROM todos WHERE completed = 1'),
  };

  function getCounts() {
    const row = stmts.counts.get();
    return {
      total: Number(row.total),
      active: Number(row.active),
      completed: Number(row.completed),
    };
  }

  return {
    ping() {
      const row = stmts.ping.get();
      return row?.ok === 1;
    },

    getCounts,

    list({ status = 'all', priority = null, sort = 'created', q = '' } = {}) {
      const where = [];
      const params = [];

      if (status === 'active') {
        where.push('completed = 0');
      } else if (status === 'completed') {
        where.push('completed = 1');
      }

      if (priority !== null) {
        where.push('priority = ?');
        params.push(priority);
      }

      if (q) {
        const pattern = `%${escapeLike(q)}%`;
        where.push("(title LIKE ? ESCAPE '\\' OR notes LIKE ? ESCAPE '\\')");
        params.push(pattern, pattern);
      }

      const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
      const orderSql = ORDER_BY[sort] ?? ORDER_BY.created;
      const sql = `
        SELECT id, title, notes, completed, priority, due_date, created_at, updated_at
        FROM todos
        ${whereSql}
        ORDER BY ${orderSql}
      `;

      const rows = db.prepare(sql).all(...params);
      return {
        items: rows.map(mapRow),
        counts: getCounts(),
      };
    },

    getById(id) {
      return mapRow(stmts.getById.get(id));
    },

    create({ title, notes = '', priority = 2, dueDate = null }) {
      const result = stmts.insert.run(title, notes, priority, dueDate);
      return mapRow(stmts.getById.get(Number(result.lastInsertRowid)));
    },

    update(id, fields) {
      const existing = stmts.getById.get(id);
      if (!existing) return null;

      const sets = [];
      const params = [];

      if (fields.title !== undefined) {
        sets.push('title = ?');
        params.push(fields.title);
      }
      if (fields.notes !== undefined) {
        sets.push('notes = ?');
        params.push(fields.notes);
      }
      if (fields.completed !== undefined) {
        sets.push('completed = ?');
        params.push(fields.completed);
      }
      if (fields.priority !== undefined) {
        sets.push('priority = ?');
        params.push(fields.priority);
      }
      if (fields.dueDate !== undefined) {
        sets.push('due_date = ?');
        params.push(fields.dueDate);
      }

      sets.push("updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')");
      params.push(id);

      db.prepare(`UPDATE todos SET ${sets.join(', ')} WHERE id = ?`).run(...params);
      return mapRow(stmts.getById.get(id));
    },

    remove(id) {
      const result = stmts.deleteById.run(id);
      return result.changes > 0;
    },

    clearCompleted() {
      const result = stmts.deleteCompleted.run();
      return {
        deleted: Number(result.changes),
        counts: getCounts(),
      };
    },

    close() {
      db.close();
    },
  };
}
