// sqlite setup, tables get created on first run if they are missing
const path = require('path');
const fs = require('fs');
const { DatabaseSync } = require('node:sqlite');

const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'data', 'splitbill.db');
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
const db = new DatabaseSync(DB_PATH);
db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    studentId TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    email TEXT UNIQUE NOT NULL,
    passwordHash TEXT NOT NULL,
    createdAt TEXT DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS groups (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    description TEXT DEFAULT '',
    type TEXT DEFAULT 'other',
    currency TEXT NOT NULL DEFAULT 'TWD',
    ownerId INTEGER NOT NULL REFERENCES users(id),
    createdAt TEXT DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS group_members (
    groupId INTEGER NOT NULL REFERENCES groups(id),
    userId INTEGER NOT NULL REFERENCES users(id),
    PRIMARY KEY (groupId, userId)
  );
  CREATE TABLE IF NOT EXISTS expenses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    groupId INTEGER NOT NULL REFERENCES groups(id),
    title TEXT NOT NULL,
    amount INTEGER NOT NULL,
    payerId INTEGER NOT NULL REFERENCES users(id),
    category TEXT DEFAULT 'other',
    date TEXT NOT NULL,
    splitType TEXT NOT NULL DEFAULT 'equal',
    note TEXT DEFAULT '',
    createdBy INTEGER NOT NULL REFERENCES users(id),
    createdAt TEXT DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS expense_splits (
    expenseId INTEGER NOT NULL REFERENCES expenses(id) ON DELETE CASCADE,
    userId INTEGER NOT NULL REFERENCES users(id),
    share INTEGER NOT NULL,
    PRIMARY KEY (expenseId, userId)
  );
  CREATE TABLE IF NOT EXISTS settlements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    groupId INTEGER NOT NULL REFERENCES groups(id),
    fromUserId INTEGER NOT NULL REFERENCES users(id),
    toUserId INTEGER NOT NULL REFERENCES users(id),
    amount INTEGER NOT NULL,
    method TEXT DEFAULT 'cash',
    date TEXT NOT NULL,
    note TEXT DEFAULT '',
    createdAt TEXT DEFAULT (datetime('now'))
  );
`);

module.exports = { db, DB_PATH };
