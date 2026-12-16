import initSqlJs from 'sql.js';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const DB_PATH = process.env.DB_PATH
  ? path.resolve(process.env.DB_PATH)
  : path.join(__dirname, 'data', 'attendance.db');

let db = null;
let inTransaction = false;

function sanitizeParams(params = []) {
  return params.map(v => (v === undefined ? null : v));
}

export function saveDatabase() {
  if (!db) return;
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  const data = db.export();
  const tmpPath = `${DB_PATH}.tmp`;
  fs.writeFileSync(tmpPath, Buffer.from(data));
  fs.renameSync(tmpPath, DB_PATH);
}

export async function initDatabase() {
  if (db) return db;

  const SQL = await initSqlJs();
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

  if (fs.existsSync(DB_PATH)) {
    const fileBuffer = fs.readFileSync(DB_PATH);
    db = new SQL.Database(fileBuffer);
  } else {
    db = new SQL.Database();
  }

  db.run('PRAGMA foreign_keys = ON;');

  db.run(`
    CREATE TABLE IF NOT EXISTS shifts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      code TEXT NOT NULL,
      startTime TEXT NOT NULL,
      endTime TEXT NOT NULL,
      graceMinutes INTEGER NOT NULL DEFAULT 15,
      halfDayHours REAL NOT NULL DEFAULT 4,
      fullDayHours REAL NOT NULL DEFAULT 8
    );

    CREATE TABLE IF NOT EXISTS policies (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      companyName TEXT NOT NULL,
      geoFenceEnabled INTEGER NOT NULL DEFAULT 1,
      officeLat REAL NOT NULL DEFAULT 28.6139,
      officeLng REAL NOT NULL DEFAULT 77.2090,
      geoFenceRadiusMeters INTEGER NOT NULL DEFAULT 500,
      allowWfhPunch INTEGER NOT NULL DEFAULT 1,
      defaultGraceMinutes INTEGER NOT NULL DEFAULT 15,
      overtimeThresholdHours REAL NOT NULL DEFAULT 8,
      weeklyOffDaysJson TEXT NOT NULL DEFAULT '[0]'
    );

    CREATE TABLE IF NOT EXISTS holidays (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT NOT NULL,
      name TEXT NOT NULL,
      type TEXT NOT NULL DEFAULT 'Public'
    );

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      password TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'STUDENT',
      fullName TEXT NOT NULL,
      employeeId TEXT UNIQUE,
      department TEXT NOT NULL DEFAULT '',
      designation TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      shiftId INTEGER REFERENCES shifts(id) ON DELETE SET NULL,
      rfidUid TEXT,
      biometricId TEXT,
      leaveBalanceJson TEXT NOT NULL DEFAULT '{"casual":8,"sick":6,"earned":12}',
      faceDescriptor TEXT,
      createdAt TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS devices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      deviceCode TEXT NOT NULL UNIQUE,
      deviceType TEXT NOT NULL DEFAULT 'BIOMETRIC_FACE',
      protocol TEXT NOT NULL DEFAULT 'HTTP Push / Webhook',
      location TEXT NOT NULL,
      ipAddress TEXT NOT NULL DEFAULT '0.0.0.0',
      apiKey TEXT NOT NULL UNIQUE,
      lastHeartbeat TEXT,
      totalPunches INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS attendances (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      userId INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      scannedByUserId INTEGER REFERENCES users(id) ON DELETE SET NULL,
      subject TEXT NOT NULL DEFAULT '',
      scannedAt TEXT NOT NULL,
      punchType TEXT NOT NULL DEFAULT 'IN',
      method TEXT NOT NULL DEFAULT 'QR Scan',
      workMode TEXT NOT NULL DEFAULT 'OFFICE',
      status TEXT NOT NULL DEFAULT 'ON_TIME',
      lateMinutes INTEGER NOT NULL DEFAULT 0,
      workedMinutes INTEGER NOT NULL DEFAULT 0,
      overtimeMinutes INTEGER NOT NULL DEFAULT 0,
      geoStatus TEXT NOT NULL DEFAULT 'NO_GPS',
      distanceMeters INTEGER,
      lat REAL,
      lng REAL,
      deviceId TEXT,
      deviceName TEXT,
      temperature REAL,
      location TEXT NOT NULL DEFAULT 'Main Campus'
    );

    CREATE TABLE IF NOT EXISTS leaves (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      userId INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      leaveType TEXT NOT NULL DEFAULT 'CASUAL',
      fromDate TEXT NOT NULL,
      toDate TEXT NOT NULL,
      days INTEGER NOT NULL DEFAULT 1,
      reason TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'PENDING',
      appliedAt TEXT NOT NULL,
      reviewedBy TEXT,
      reviewNote TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS regularizations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      userId INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      date TEXT NOT NULL,
      requestedIn TEXT NOT NULL,
      requestedOut TEXT NOT NULL DEFAULT '18:00',
      category TEXT NOT NULL DEFAULT 'MISS_PUNCH',
      reason TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'PENDING',
      appliedAt TEXT NOT NULL,
      reviewedBy TEXT,
      reviewNote TEXT NOT NULL DEFAULT ''
    );

    CREATE INDEX IF NOT EXISTS idx_attendances_user_date ON attendances(userId, scannedAt);
    CREATE INDEX IF NOT EXISTS idx_leaves_user ON leaves(userId);
    CREATE INDEX IF NOT EXISTS idx_regularizations_user ON regularizations(userId);
  `);

  saveDatabase();
  return db;
}

export function queryAll(sql, params = []) {
  const stmt = db.prepare(sql);
  stmt.bind(sanitizeParams(params));
  const rows = [];
  while (stmt.step()) {
    rows.push(stmt.getAsObject());
  }
  stmt.free();
  return rows;
}

export function queryOne(sql, params = []) {
  const rows = queryAll(sql, params);
  return rows.length > 0 ? rows[0] : null;
}

export function execute(sql, params = []) {
  const stmt = db.prepare(sql);
  stmt.run(sanitizeParams(params));
  stmt.free();
  const changes = db.getRowsModified();
  const row = queryOne('SELECT last_insert_rowid() AS id');
  if (!inTransaction) {
    saveDatabase();
  }
  return { changes, lastInsertRowid: row ? Number(row.id) : 0 };
}

export function transaction(fn) {
  inTransaction = true;
  db.run('BEGIN TRANSACTION;');
  try {
    const result = fn();
    db.run('COMMIT;');
    inTransaction = false;
    saveDatabase();
    return result;
  } catch (err) {
    db.run('ROLLBACK;');
    inTransaction = false;
    throw err;
  }
}
