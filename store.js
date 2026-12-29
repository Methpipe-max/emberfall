// Data layer: Postgres when DATABASE_URL is set (production on Render),
// otherwise a local SQLite file (zero setup for running on your own machine).
// Same async interface either way.
'use strict';

const usePg = !!process.env.DATABASE_URL;
let pgPool = null;
let sqlite = null;

async function init() {
  if (usePg) {
    const { Pool } = require('pg');
    pgPool = new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: process.env.DATABASE_URL.includes('localhost') ? false : { rejectUnauthorized: false },
    });
    await pgPool.query(`
      CREATE TABLE IF NOT EXISTS users (
        id SERIAL PRIMARY KEY, email TEXT UNIQUE NOT NULL, pass_hash TEXT NOT NULL,
        salt TEXT NOT NULL, char_name TEXT UNIQUE NOT NULL, is_owner INT NOT NULL DEFAULT 0,
        created_at BIGINT NOT NULL);
      CREATE TABLE IF NOT EXISTS players (user_id INT PRIMARY KEY, state TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, user_id INT NOT NULL, expires BIGINT NOT NULL);
      CREATE TABLE IF NOT EXISTS chat (id SERIAL PRIMARY KEY, channel TEXT NOT NULL, name TEXT NOT NULL, text TEXT NOT NULL, ts BIGINT NOT NULL);
      CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS listings (
        id SERIAL PRIMARY KEY, seller_id INT NOT NULL, seller_name TEXT NOT NULL,
        item TEXT NOT NULL, qty INT NOT NULL, price INT NOT NULL, ts BIGINT NOT NULL);
    `);
  } else {
    const { DatabaseSync } = require('node:sqlite');
    const path = process.env.SQLITE_PATH || require('path').join(__dirname, 'emberfall.db');
    sqlite = new DatabaseSync(path);
    sqlite.exec(`
      CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT UNIQUE NOT NULL, pass_hash TEXT NOT NULL,
        salt TEXT NOT NULL, char_name TEXT UNIQUE NOT NULL, is_owner INT NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS players (user_id INTEGER PRIMARY KEY, state TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, user_id INTEGER NOT NULL, expires INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS chat (id INTEGER PRIMARY KEY AUTOINCREMENT, channel TEXT NOT NULL, name TEXT NOT NULL, text TEXT NOT NULL, ts INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS listings (
        id INTEGER PRIMARY KEY AUTOINCREMENT, seller_id INTEGER NOT NULL, seller_name TEXT NOT NULL,
        item TEXT NOT NULL, qty INTEGER NOT NULL, price INTEGER NOT NULL, ts INTEGER NOT NULL);
    `);
  }
}

// Run a query with ? placeholders; returns array of row objects.
async function q(sql, params = []) {
  if (usePg) {
    let i = 0;
    const pgSql = sql.replace(/\?/g, () => '$' + (++i));
    const res = await pgPool.query(pgSql, params);
    return res.rows;
  }
  const stmt = sqlite.prepare(sql);
  if (/^\s*(select|pragma)/i.test(sql)) return stmt.all(...params);
  const info = stmt.run(...params);
  return [{ id: Number(info.lastInsertRowid), changes: Number(info.changes) }];
}

async function insertReturningId(sql, params) {
  if (usePg) {
    const rows = await q(sql + ' RETURNING id', params);
    return rows[0].id;
  }
  const rows = await q(sql, params);
  return rows[0].id;
}

module.exports = { init, q, insertReturningId, usePg };
