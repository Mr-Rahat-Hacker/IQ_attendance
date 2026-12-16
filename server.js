import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import QRCode from 'qrcode';
import * as XLSX from 'xlsx';
import PDFDocument from 'pdfkit';
import { DB_PATH, execute, initDatabase, queryAll, queryOne, transaction } from './db.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const JWT_SECRET = process.env.JWT_SECRET || crypto.randomBytes(32).toString('hex');
const JWT_EXPIRATION_MS = Number(process.env.JWT_EXPIRATION_MS) || 86400000;

const app = express();
app.use(express.json({ limit: '10mb' }));

// ── Date, Geo & Formatting Helpers ──
function toLocalDateStr(date) {
  const d = new Date(date);
  const pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function parseTimeOnDate(dateStr, hhmm) {
  const [h, m] = String(hhmm || '09:00').split(':').map(Number);
  const [y, mo, d] = dateStr.split('-').map(Number);
  return new Date(y, mo - 1, d, h || 0, m || 0, 0, 0);
}

function haversineMeters(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const toRad = x => (x * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

function generateEmployeeId(role) {
  const r = String(role || 'EMP').toUpperCase();
  const prefix = r.startsWith('STUDENT') ? 'STU' : r.startsWith('TEACHER') ? 'TCH' : 'EMP';
  return `${prefix}${Math.floor(1000 + Math.random() * 9000)}`;
}

function formatTimestamp(iso, includeSeconds = true) {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = n => String(n).padStart(2, '0');
  const base = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return includeSeconds ? `${base}:${pad(d.getSeconds())}` : base;
}

// ── SQLite Data Access & Hydration Helpers ──
function getAllShifts() {
  return queryAll('SELECT * FROM shifts ORDER BY id ASC');
}

function getShiftById(shiftId, cachedShifts = null) {
  const list = cachedShifts || getAllShifts();
  return list.find(s => s.id === Number(shiftId)) || list[0] || null;
}

function getPolicy() {
  const row = queryOne('SELECT * FROM policies WHERE id = 1');
  const holidays = queryAll('SELECT * FROM holidays ORDER BY date ASC, id ASC');
  if (!row) {
    return {
      companyName: 'AttendanceIQ Enterprise',
      geoFenceEnabled: true,
      officeLat: 28.6139,
      officeLng: 77.2090,
      geoFenceRadiusMeters: 500,
      allowWfhPunch: true,
      defaultGraceMinutes: 15,
      overtimeThresholdHours: 8,
      weeklyOffDays: [0],
      holidays
    };
  }
  let weeklyOffDays = [0];
  try {
    weeklyOffDays = JSON.parse(row.weeklyOffDaysJson || '[0]');
  } catch {
    weeklyOffDays = [0];
  }
  return {
    companyName: row.companyName,
    geoFenceEnabled: Boolean(row.geoFenceEnabled),
    officeLat: Number(row.officeLat),
    officeLng: Number(row.officeLng),
    geoFenceRadiusMeters: Number(row.geoFenceRadiusMeters),
    allowWfhPunch: Boolean(row.allowWfhPunch),
    defaultGraceMinutes: Number(row.defaultGraceMinutes),
    overtimeThresholdHours: Number(row.overtimeThresholdHours),
    weeklyOffDays,
    holidays
  };
}

function parseLeaveBalance(jsonStr) {
  try {
    return JSON.parse(jsonStr || '{"casual":8,"sick":6,"earned":12}');
  } catch {
    return { casual: 8, sick: 6, earned: 12 };
  }
}

function sanitizeUser(u, cachedShifts = null) {
  if (!u) return null;
  const shift = getShiftById(u.shiftId, cachedShifts);
  let leaveBalance = u.leaveBalance;
  if (!leaveBalance) {
    leaveBalance = parseLeaveBalance(u.leaveBalanceJson);
  }
  return {
    id: u.id,
    username: u.username,
    role: u.role,
    fullName: u.fullName,
    employeeId: u.employeeId,
    department: u.department,
    designation: u.designation,
    email: u.email,
    phone: u.phone,
    shiftId: u.shiftId,
    rfidUid: u.rfidUid,
    biometricId: u.biometricId,
    leaveBalance,
    faceDescriptor: u.faceDescriptor || null,
    createdAt: u.createdAt,
    shiftName: shift ? `${shift.name} (${shift.startTime}–${shift.endTime})` : 'General Shift'
  };
}

function getAllUsersRaw() {
  return queryAll('SELECT * FROM users ORDER BY id ASC');
}

function getUserRawById(id) {
  return queryOne('SELECT * FROM users WHERE id = ?', [Number(id)]);
}

function getUserMap(cachedShifts = null) {
  const raw = getAllUsersRaw();
  const map = new Map();
  for (const u of raw) {
    map.set(u.id, sanitizeUser(u, cachedShifts));
  }
  return map;
}

function createUserRecord(data, forceRole = null) {
  const username = String(data.username || '').trim();
  const password = String(data.password || '');
  if (!username || !password) {
    const err = new Error('Username and password are required');
    err.status = 400;
    throw err;
  }
  const existingByUsername = queryOne('SELECT id FROM users WHERE LOWER(username) = LOWER(?)', [username]);
  if (existingByUsername) {
    const err = new Error('Username already exists');
    err.status = 400;
    throw err;
  }

  const requestedRole = String(data.role || '').toUpperCase();
  const role = forceRole
    ? forceRole
    : (['ADMIN', 'TEACHER', 'STUDENT'].includes(requestedRole) ? requestedRole : 'STUDENT');

  const employeeId = data.employeeId && String(data.employeeId).trim()
    ? String(data.employeeId).trim()
    : generateEmployeeId(role);

  const existingByEmp = queryOne('SELECT id FROM users WHERE LOWER(employeeId) = LOWER(?)', [employeeId]);
  if (existingByEmp) {
    const err = new Error('Employee/Student ID already exists');
    err.status = 400;
    throw err;
  }

  const maxRow = queryOne('SELECT COALESCE(MAX(id), 0) AS maxId FROM users');
  const nextSeq = (maxRow?.maxId || 0) + 1;
  const rfidUid = data.rfidUid ? String(data.rfidUid).trim() : `RFID-${1000 + nextSeq}`;
  const biometricId = data.biometricId ? String(data.biometricId).trim() : `BIO-${100 + nextSeq}`;
  const firstShift = queryOne('SELECT id FROM shifts ORDER BY id ASC LIMIT 1');
  const shiftId = Number(data.shiftId) || (firstShift?.id || null);
  const leaveBalanceJson = JSON.stringify(data.leaveBalance || { casual: 8, sick: 6, earned: 12 });
  const hashed = bcrypt.hashSync(password, 10);
  const createdAt = new Date().toISOString();

  const res = execute(
    `INSERT INTO users (username, password, role, fullName, employeeId, department, designation, email, phone, shiftId, rfidUid, biometricId, leaveBalanceJson, faceDescriptor, createdAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      username,
      hashed,
      role,
      data.fullName || username,
      employeeId,
      data.department || '',
      data.designation || '',
      data.email || '',
      data.phone || '',
      shiftId,
      rfidUid,
      biometricId,
      leaveBalanceJson,
      data.faceDescriptor || null,
      createdAt
    ]
  );
  return getUserRawById(res.lastInsertRowid);
}

function hydrateAttendanceRow(a, userMap, cachedShifts = null) {
  const student = userMap.get(a.userId) || null;
  const scannedBy = a.scannedByUserId ? (userMap.get(a.scannedByUserId) || null) : null;
  return {
    id: a.id,
    student,
    scannedBy,
    subject: a.subject || '',
    scannedAt: a.scannedAt,
    punchType: a.punchType,
    method: a.method,
    workMode: a.workMode,
    status: a.status,
    lateMinutes: a.lateMinutes || 0,
    workedMinutes: a.workedMinutes || 0,
    overtimeMinutes: a.overtimeMinutes || 0,
    geoStatus: a.geoStatus || 'NO_GPS',
    distanceMeters: a.distanceMeters,
    coordinates: a.lat !== null && a.lng !== null ? { lat: Number(a.lat), lng: Number(a.lng) } : null,
    deviceId: a.deviceId,
    deviceName: a.deviceName,
    temperature: a.temperature,
    sessionCode: null,
    location: a.location || (a.deviceName || 'Main Campus')
  };
}

function getAllAttendancesHydrated() {
  const shifts = getAllShifts();
  const userMap = getUserMap(shifts);
  const rows = queryAll('SELECT * FROM attendances ORDER BY id ASC');
  return rows.map(r => hydrateAttendanceRow(r, userMap, shifts));
}

function recordPunch({
  user,
  scannedByUserId = null,
  subject = '',
  punchType = 'AUTO',
  method = 'QR Scan',
  workMode = 'OFFICE',
  lat = null,
  lng = null,
  deviceId = null,
  deviceName = null,
  temperature = null,
  timestamp = null
}) {
  const punchDate = timestamp ? new Date(timestamp) : new Date();
  const dateStr = toLocalDateStr(punchDate);
  const shifts = getAllShifts();
  const shift = getShiftById(user.shiftId, shifts);
  const policy = getPolicy();

  const userPunches = queryAll('SELECT * FROM attendances WHERE userId = ? ORDER BY scannedAt ASC', [user.id]);
  const todayUserPunches = userPunches.filter(a => toLocalDateStr(a.scannedAt) === dateStr);

  let resolvedType = String(punchType || 'AUTO').toUpperCase();
  if (resolvedType === 'AUTO') {
    const last = todayUserPunches[todayUserPunches.length - 1];
    resolvedType = last && last.punchType === 'IN' ? 'OUT' : 'IN';
  }

  let lateMinutes = 0;
  let status = 'ON_TIME';
  if (resolvedType === 'IN' && shift) {
    const shiftStart = parseTimeOnDate(dateStr, shift.startTime);
    const graceEnd = new Date(shiftStart.getTime() + (shift.graceMinutes || 0) * 60000);
    if (punchDate > graceEnd) {
      lateMinutes = Math.round((punchDate.getTime() - shiftStart.getTime()) / 60000);
      status = 'LATE';
    }
  }

  let workedMinutes = 0;
  let overtimeMinutes = 0;
  if (resolvedType === 'OUT') {
    const firstIn = todayUserPunches.find(p => p.punchType === 'IN') || todayUserPunches[0];
    if (firstIn) {
      workedMinutes = Math.max(0, Math.round((punchDate.getTime() - new Date(firstIn.scannedAt).getTime()) / 60000));
      const fullDayMins = (shift?.fullDayHours || policy.overtimeThresholdHours || 8) * 60;
      overtimeMinutes = Math.max(0, workedMinutes - fullDayMins);
      const halfDayMins = (shift?.halfDayHours || 4) * 60;
      status = workedMinutes < halfDayMins ? 'HALF_DAY' : 'COMPLETED';
    }
  }

  let geoStatus = workMode === 'WFH' ? 'WFH' : 'NO_GPS';
  let distanceMeters = null;
  if (workMode !== 'WFH' && lat !== null && lng !== null && !Number.isNaN(Number(lat)) && !Number.isNaN(Number(lng))) {
    distanceMeters = haversineMeters(Number(lat), Number(lng), policy.officeLat, policy.officeLng);
    geoStatus = !policy.geoFenceEnabled || distanceMeters <= policy.geoFenceRadiusMeters ? 'IN_FENCE' : 'OUT_OF_FENCE';
  }

  const resolvedLocation = deviceName || (workMode === 'WFH' ? 'Remote (WFH)' : 'Main Campus');
  const resolvedSubject = subject || (shift ? shift.name : '');
  const scannedAt = punchDate.toISOString();

  const res = execute(
    `INSERT INTO attendances (
      userId, scannedByUserId, subject, scannedAt, punchType, method, workMode,
      status, lateMinutes, workedMinutes, overtimeMinutes, geoStatus, distanceMeters,
      lat, lng, deviceId, deviceName, temperature, location
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      user.id,
      scannedByUserId,
      resolvedSubject,
      scannedAt,
      resolvedType,
      method,
      workMode,
      status,
      lateMinutes,
      workedMinutes,
      overtimeMinutes,
      geoStatus,
      distanceMeters,
      lat !== null ? Number(lat) : null,
      lng !== null ? Number(lng) : null,
      deviceId,
      deviceName,
      temperature,
      resolvedLocation
    ]
  );

  const inserted = queryOne('SELECT * FROM attendances WHERE id = ?', [res.lastInsertRowid]);
  const userMap = getUserMap(shifts);
  return hydrateAttendanceRow(inserted, userMap, shifts);
}

function hydrateLeaveRow(l, userMap) {
  return {
    id: l.id,
    user: userMap.get(l.userId) || null,
    leaveType: l.leaveType,
    fromDate: l.fromDate,
    toDate: l.toDate,
    days: l.days,
    reason: l.reason,
    status: l.status,
    appliedAt: l.appliedAt,
    reviewedBy: l.reviewedBy,
    reviewNote: l.reviewNote || ''
  };
}

function hydrateRegularizationRow(r, userMap) {
  return {
    id: r.id,
    user: userMap.get(r.userId) || null,
    date: r.date,
    requestedIn: r.requestedIn,
    requestedOut: r.requestedOut,
    category: r.category,
    reason: r.reason,
    status: r.status,
    appliedAt: r.appliedAt,
    reviewedBy: r.reviewedBy,
    reviewNote: r.reviewNote || ''
  };
}

function enrichDevice(d) {
  const onlineThresholdMs = 5 * 60 * 1000;
  const online = d.lastHeartbeat && (Date.now() - new Date(d.lastHeartbeat).getTime()) <= onlineThresholdMs;
  return { ...d, status: online ? 'ONLINE' : 'OFFLINE' };
}

// ── Initial Database Seeding (Runs only if DB is empty) ──
function seedDemoDataIfEmpty() {
  const existingPolicy = queryOne('SELECT id FROM policies WHERE id = 1');
  if (!existingPolicy) {
    execute(
      `INSERT INTO policies (id, companyName, geoFenceEnabled, officeLat, officeLng, geoFenceRadiusMeters, allowWfhPunch, defaultGraceMinutes, overtimeThresholdHours, weeklyOffDaysJson)
       VALUES (1, ?, 1, 28.6139, 77.2090, 500, 1, 15, 8, '[0]')`,
      ['AttendanceIQ Enterprise']
    );
  }

  const userCount = queryOne('SELECT COUNT(*) AS count FROM users');
  if (userCount && userCount.count > 0) {
    return;
  }

  transaction(() => {
    const s1 = execute(
      `INSERT INTO shifts (name, code, startTime, endTime, graceMinutes, halfDayHours, fullDayHours) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ['General Shift', 'GEN', '09:00', '18:00', 15, 4, 8]
    ).lastInsertRowid;
    const s2 = execute(
      `INSERT INTO shifts (name, code, startTime, endTime, graceMinutes, halfDayHours, fullDayHours) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ['Morning Shift', 'MRN', '07:00', '15:00', 15, 4, 8]
    ).lastInsertRowid;
    execute(
      `INSERT INTO shifts (name, code, startTime, endTime, graceMinutes, halfDayHours, fullDayHours) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ['Night Operations', 'NGT', '22:00', '06:00', 20, 4, 8]
    );

    const year = new Date().getFullYear();
    const holidays = [
      [`${year}-01-26`, 'Republic Day', 'National'],
      [`${year}-08-15`, 'Independence Day', 'National'],
      [`${year}-10-02`, 'Gandhi Jayanti', 'National'],
      [`${year}-12-25`, 'Christmas Day', 'Public']
    ];
    for (const [d, n, t] of holidays) {
      execute('INSERT INTO holidays (date, name, type) VALUES (?, ?, ?)', [d, n, t]);
    }

    const admin = createUserRecord({
      username: 'admin',
      password: 'pass123',
      fullName: 'System Administrator',
      role: 'ADMIN',
      employeeId: 'EMP1001',
      department: 'Administration',
      designation: 'HR & Operations Lead',
      email: 'admin@attendanceiq.edu',
      phone: '+91 98100-00100',
      shiftId: s1,
      rfidUid: 'RFID-9001',
      biometricId: 'BIO-101'
    });

    const teacher = createUserRecord({
      username: 'teacher1',
      password: 'pass123',
      fullName: 'Dr. Sarah Ahmed',
      role: 'TEACHER',
      employeeId: 'TCH1001',
      department: 'Computer Science',
      designation: 'Senior Lecturer',
      email: 'sarah.ahmed@attendanceiq.edu',
      phone: '+91 98100-00101',
      shiftId: s1,
      rfidUid: 'RFID-9002',
      biometricId: 'BIO-102'
    });

    const student1 = createUserRecord({
      username: 'student1',
      password: 'pass123',
      fullName: 'Ali Khan',
      role: 'STUDENT',
      employeeId: 'STU1001',
      department: 'Computer Science',
      designation: 'Software Intern',
      email: 'ali.khan@attendanceiq.edu',
      phone: '+91 98100-00102',
      shiftId: s1,
      rfidUid: 'RFID-9003',
      biometricId: 'BIO-103'
    });

    const student2 = createUserRecord({
      username: 'student2',
      password: 'pass123',
      fullName: 'Maya Patel',
      role: 'STUDENT',
      employeeId: 'STU1002',
      department: 'Electrical Engineering',
      designation: 'Lab Associate',
      email: 'maya.patel@attendanceiq.edu',
      phone: '+91 98100-00103',
      shiftId: s2,
      rfidUid: 'RFID-9004',
      biometricId: 'BIO-104'
    });

    const student3 = createUserRecord({
      username: 'student3',
      password: 'pass123',
      fullName: 'Liam Chen',
      role: 'STUDENT',
      employeeId: 'STU1003',
      department: 'Mathematics',
      designation: 'Research Fellow',
      email: 'liam.chen@attendanceiq.edu',
      phone: '+91 98100-00104',
      shiftId: s1,
      rfidUid: 'RFID-9005',
      biometricId: 'BIO-105'
    });

    const seededDevices = [
      {
        name: 'Main Gate ZKTeco ProFace',
        deviceCode: 'ZK-GATE-01',
        deviceType: 'BIOMETRIC_FACE',
        protocol: 'ZKTeco ADMS / HTTP Push',
        location: 'Headquarters Main Lobby',
        ipAddress: '192.168.1.45',
        apiKey: `dev_${crypto.randomBytes(12).toString('hex')}`,
        lastHeartbeat: new Date(Date.now() - 90 * 1000).toISOString(),
        totalPunches: 142
      },
      {
        name: 'CS Lab RFID Reader',
        deviceCode: 'RFID-CS-02',
        deviceType: 'RFID_READER',
        protocol: 'REST Webhook / Mifare 13.56MHz',
        location: 'Building B — Floor 2',
        ipAddress: '192.168.1.78',
        apiKey: `dev_${crypto.randomBytes(12).toString('hex')}`,
        lastHeartbeat: new Date(Date.now() - 45 * 1000).toISOString(),
        totalPunches: 89
      },
      {
        name: 'Cafeteria QR Kiosk Tablet',
        deviceCode: 'KIOSK-QR-03',
        deviceType: 'QR_KIOSK',
        protocol: 'HTTPS Webhook',
        location: 'South Wing Entrance',
        ipAddress: '192.168.1.112',
        apiKey: `dev_${crypto.randomBytes(12).toString('hex')}`,
        lastHeartbeat: new Date(Date.now() - 40 * 60 * 1000).toISOString(),
        totalPunches: 34
      }
    ];

    for (const dev of seededDevices) {
      execute(
        `INSERT INTO devices (name, deviceCode, deviceType, protocol, location, ipAddress, apiKey, lastHeartbeat, totalPunches)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [dev.name, dev.deviceCode, dev.deviceType, dev.protocol, dev.location, dev.ipAddress, dev.apiKey, dev.lastHeartbeat, dev.totalPunches]
      );
    }

    const today = new Date();
    const makeDateOffset = (daysAgo, hour, minute) => {
      const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - daysAgo, hour, minute, 0, 0);
      return d.toISOString();
    };

    const pairs = [
      { user: student1, daysAgo: 5, inH: 8, inM: 55, outH: 18, outM: 10, method: 'Biometric Hardware', dev: seededDevices[0] },
      { user: student2, daysAgo: 5, inH: 7, inM: 5, outH: 15, outM: 15, method: 'RFID Card', dev: seededDevices[1] },
      { user: student3, daysAgo: 4, inH: 9, inM: 28, outH: 18, outM: 5, method: 'QR Scan', dev: seededDevices[2] },
      { user: teacher, daysAgo: 4, inH: 8, inM: 50, outH: 17, outM: 45, method: 'Web Geo-Punch', dev: null },
      { user: student1, daysAgo: 3, inH: 9, inM: 4, outH: 18, outM: 35, method: 'Biometric Hardware', dev: seededDevices[0] },
      { user: student2, daysAgo: 2, inH: 7, inM: 25, outH: 15, outM: 10, method: 'RFID Card', dev: seededDevices[1] },
      { user: student1, daysAgo: 1, inH: 8, inM: 58, outH: 18, outM: 20, method: 'Face ID', dev: null },
      { user: student3, daysAgo: 1, inH: 9, inM: 10, outH: 13, outM: 0, method: 'QR Scan', dev: seededDevices[2] },
      { user: teacher, daysAgo: 0, inH: 8, inM: 52, outH: null, outM: null, method: 'Web Geo-Punch', dev: null },
      { user: student1, daysAgo: 0, inH: 9, inM: 24, outH: null, outM: null, method: 'Biometric Hardware', dev: seededDevices[0] },
      { user: student2, daysAgo: 0, inH: 6, inM: 55, outH: null, outM: null, method: 'RFID Card', dev: seededDevices[1] }
    ];

    for (const p of pairs) {
      recordPunch({
        user: p.user,
        punchType: 'IN',
        method: p.method,
        workMode: 'OFFICE',
        lat: 28.6139,
        lng: 77.2090,
        deviceId: p.dev?.deviceCode || null,
        deviceName: p.dev?.name || null,
        timestamp: makeDateOffset(p.daysAgo, p.inH, p.inM)
      });
      if (p.outH !== null) {
        recordPunch({
          user: p.user,
          punchType: 'OUT',
          method: p.method,
          workMode: 'OFFICE',
          lat: 28.6139,
          lng: 77.2090,
          deviceId: p.dev?.deviceCode || null,
          deviceName: p.dev?.name || null,
          timestamp: makeDateOffset(p.daysAgo, p.outH, p.outM)
        });
      }
    }

    const tomorrowStr = toLocalDateStr(new Date(today.getTime() + 86400000));
    const twoDaysAgoStr = toLocalDateStr(new Date(today.getTime() - 2 * 86400000));
    const threeDaysAgoStr = toLocalDateStr(new Date(today.getTime() - 3 * 86400000));

    execute(
      `INSERT INTO leaves (userId, leaveType, fromDate, toDate, days, reason, status, appliedAt, reviewedBy, reviewNote)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [student3.id, 'SICK', toLocalDateStr(today), toLocalDateStr(today), 1, 'Medical checkup and recovery', 'APPROVED', new Date(Date.now() - 86400000).toISOString(), admin.fullName, 'Approved — take rest']
    );
    execute(
      `INSERT INTO leaves (userId, leaveType, fromDate, toDate, days, reason, status, appliedAt, reviewedBy, reviewNote)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [student1.id, 'CASUAL', tomorrowStr, tomorrowStr, 1, 'Family travel commitment', 'PENDING', new Date(Date.now() - 7200000).toISOString(), null, '']
    );

    execute(
      `INSERT INTO regularizations (userId, date, requestedIn, requestedOut, category, reason, status, appliedAt, reviewedBy, reviewNote)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [student2.id, threeDaysAgoStr, '07:02', '15:10', 'BIOMETRIC_FAIL', 'Lab RFID reader was offline during morning shift arrival', 'PENDING', new Date(Date.now() - 3600000 * 5).toISOString(), null, '']
    );
    execute(
      `INSERT INTO regularizations (userId, date, requestedIn, requestedOut, category, reason, status, appliedAt, reviewedBy, reviewNote)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [student1.id, twoDaysAgoStr, '09:00', '18:15', 'CLIENT_VISIT', 'On-site client deployment demo at partner facility', 'APPROVED', new Date(Date.now() - 86400000).toISOString(), teacher.fullName, 'Verified client visit']
    );
  });
}

// ── RBAC Authentication & Authorization Middleware ──
function extractUserFromToken(req) {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  if (!token) return null;
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    return (
      queryOne('SELECT * FROM users WHERE id = ?', [Number(decoded.userId)]) ||
      queryOne('SELECT * FROM users WHERE username = ?', [String(decoded.sub || '')]) ||
      null
    );
  } catch {
    return null;
  }
}

function requireAuth(req, res, next) {
  const user = extractUserFromToken(req);
  if (!user) {
    return res.status(401).json({ message: 'Authentication required. Please sign in.' });
  }
  req.user = user;
  next();
}

function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ message: 'Authentication required' });
    }
    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        message: `Access denied. Required role: ${allowedRoles.join(' or ')}`
      });
    }
    next();
  };
}

// ── Health Check (Public) ──
app.get('/api/health', (_req, res) => {
  const row = queryOne('SELECT COUNT(*) AS usersCount FROM users');
  res.json({
    status: 'ok',
    database: 'sqlite',
    usersCount: row ? row.usersCount : 0,
    timestamp: new Date().toISOString()
  });
});

// ── Auth Routes (Public) ──
app.post('/api/auth/register', (req, res) => {
  try {
    const user = createUserRecord(req.body || {}, 'STUDENT');
    res.json(sanitizeUser(user));
  } catch (err) {
    res.status(err.status || 400).json({ message: err.message });
  }
});

app.post('/api/auth/login', (req, res) => {
  const { username, password } = req.body || {};
  const cleanUsername = String(username || '').trim();
  const user = queryOne('SELECT * FROM users WHERE username = ?', [cleanUsername]);
  if (!user || !password || !bcrypt.compareSync(String(password), user.password)) {
    return res.status(401).json({ message: 'Invalid credentials' });
  }

  const token = jwt.sign(
    { sub: user.username, userId: user.id, role: user.role },
    JWT_SECRET,
    { expiresIn: Math.floor(JWT_EXPIRATION_MS / 1000) }
  );

  const safe = sanitizeUser(user);
  res.json({
    token,
    username: safe.username,
    role: safe.role,
    userId: safe.id,
    fullName: safe.fullName,
    employeeId: safe.employeeId,
    department: safe.department,
    shiftId: safe.shiftId,
    shiftName: safe.shiftName
  });
});

app.get('/api/auth/me', requireAuth, (req, res) => {
  res.json(sanitizeUser(req.user));
});

// ── User / Employee Routes (RBAC Scoped) ──
app.get('/api/users', requireAuth, requireRole('ADMIN', 'TEACHER'), (req, res) => {
  const shifts = getAllShifts();
  const raw = req.user.role === 'ADMIN'
    ? getAllUsersRaw()
    : queryAll("SELECT * FROM users WHERE role = 'STUDENT' OR id = ? ORDER BY id ASC", [req.user.id]);
  res.json(raw.map(u => sanitizeUser(u, shifts)));
});

app.get('/api/users/face-descriptors', requireAuth, requireRole('ADMIN', 'TEACHER'), (_req, res) => {
  const rows = queryAll("SELECT id, username, fullName, employeeId, department, faceDescriptor FROM users WHERE faceDescriptor IS NOT NULL AND faceDescriptor != ''");
  res.json(rows.map(u => ({
    id: u.id,
    username: u.username,
    fullName: u.fullName,
    employeeId: u.employeeId,
    department: u.department,
    descriptor: u.faceDescriptor
  })));
});

app.get('/api/users/:id', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  if (req.user.role === 'STUDENT' && req.user.id !== id) {
    return res.status(403).json({ message: 'Access denied' });
  }
  const user = getUserRawById(id);
  if (!user) return res.status(404).json({ message: 'User not found' });
  if (req.user.role === 'TEACHER' && user.role === 'ADMIN') {
    return res.status(403).json({ message: 'Access denied' });
  }
  res.json(sanitizeUser(user));
});

app.post('/api/users', requireAuth, requireRole('ADMIN'), (req, res) => {
  try {
    const user = createUserRecord(req.body || {});
    res.json(sanitizeUser(user));
  } catch (err) {
    res.status(err.status || 400).json({ message: err.message });
  }
});

app.put('/api/users/:id', requireAuth, requireRole('ADMIN'), (req, res) => {
  const id = Number(req.params.id);
  const user = getUserRawById(id);
  if (!user) return res.status(404).json({ message: 'User not found' });

  const b = req.body || {};
  const role = b.role !== undefined && ['ADMIN', 'TEACHER', 'STUDENT'].includes(String(b.role).toUpperCase())
    ? String(b.role).toUpperCase()
    : user.role;

  execute(
    `UPDATE users SET fullName = ?, role = ?, department = ?, designation = ?, email = ?, phone = ?, shiftId = ?, rfidUid = ?, biometricId = ? WHERE id = ?`,
    [
      b.fullName !== undefined ? b.fullName : user.fullName,
      role,
      b.department !== undefined ? b.department : user.department,
      b.designation !== undefined ? b.designation : user.designation,
      b.email !== undefined ? b.email : user.email,
      b.phone !== undefined ? b.phone : user.phone,
      b.shiftId !== undefined ? Number(b.shiftId) : user.shiftId,
      b.rfidUid !== undefined ? String(b.rfidUid).trim() : user.rfidUid,
      b.biometricId !== undefined ? String(b.biometricId).trim() : user.biometricId,
      id
    ]
  );

  res.json(sanitizeUser(getUserRawById(id)));
});

app.delete('/api/users/:id', requireAuth, requireRole('ADMIN'), (req, res) => {
  const id = Number(req.params.id);
  if (id === req.user.id) {
    return res.status(400).json({ message: 'Cannot delete your own active admin account' });
  }
  execute('DELETE FROM users WHERE id = ?', [id]);
  res.status(204).end();
});

app.post('/api/users/:id/face-descriptor', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  if (req.user.role === 'STUDENT' && req.user.id !== id) {
    return res.status(403).json({ message: 'Access denied' });
  }
  const user = getUserRawById(id);
  if (!user) return res.status(404).json({ message: 'User not found' });
  execute('UPDATE users SET faceDescriptor = ? WHERE id = ?', [req.body?.descriptor || '', id]);
  res.json({ success: true, message: 'Face registered successfully' });
});

// ── Shifts & Policy Routes ──
app.get('/api/shifts', requireAuth, (_req, res) => {
  res.json(getAllShifts());
});

app.post('/api/shifts', requireAuth, requireRole('ADMIN'), (req, res) => {
  const b = req.body || {};
  if (!b.name || !b.startTime || !b.endTime) {
    return res.status(400).json({ message: 'Shift name, start time, and end time are required' });
  }
  const name = String(b.name).trim();
  const code = String(b.code || name.slice(0, 3)).toUpperCase();
  const resInsert = execute(
    `INSERT INTO shifts (name, code, startTime, endTime, graceMinutes, halfDayHours, fullDayHours) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      name,
      code,
      b.startTime,
      b.endTime,
      Number(b.graceMinutes ?? 15),
      Number(b.halfDayHours ?? 4),
      Number(b.fullDayHours ?? 8)
    ]
  );
  res.json(queryOne('SELECT * FROM shifts WHERE id = ?', [resInsert.lastInsertRowid]));
});

app.delete('/api/shifts/:id', requireAuth, requireRole('ADMIN'), (req, res) => {
  const id = Number(req.params.id);
  const countRow = queryOne('SELECT COUNT(*) AS cnt FROM shifts');
  if (!countRow || countRow.cnt <= 1) {
    return res.status(400).json({ message: 'At least one shift must remain active' });
  }
  execute('DELETE FROM shifts WHERE id = ?', [id]);
  res.status(204).end();
});

app.get('/api/policies', requireAuth, (_req, res) => {
  res.json(getPolicy());
});

app.put('/api/policies', requireAuth, requireRole('ADMIN'), (req, res) => {
  const current = getPolicy();
  const b = req.body || {};
  execute(
    `UPDATE policies SET companyName = ?, geoFenceEnabled = ?, officeLat = ?, officeLng = ?, geoFenceRadiusMeters = ?, allowWfhPunch = ?, defaultGraceMinutes = ?, overtimeThresholdHours = ? WHERE id = 1`,
    [
      b.companyName !== undefined ? String(b.companyName) : current.companyName,
      b.geoFenceEnabled !== undefined ? (b.geoFenceEnabled ? 1 : 0) : (current.geoFenceEnabled ? 1 : 0),
      b.officeLat !== undefined ? Number(b.officeLat) : current.officeLat,
      b.officeLng !== undefined ? Number(b.officeLng) : current.officeLng,
      b.geoFenceRadiusMeters !== undefined ? Number(b.geoFenceRadiusMeters) : current.geoFenceRadiusMeters,
      b.allowWfhPunch !== undefined ? (b.allowWfhPunch ? 1 : 0) : (current.allowWfhPunch ? 1 : 0),
      b.defaultGraceMinutes !== undefined ? Number(b.defaultGraceMinutes) : current.defaultGraceMinutes,
      b.overtimeThresholdHours !== undefined ? Number(b.overtimeThresholdHours) : current.overtimeThresholdHours
    ]
  );
  res.json(getPolicy());
});

app.post('/api/policies/holidays', requireAuth, requireRole('ADMIN'), (req, res) => {
  const b = req.body || {};
  if (!b.date || !b.name) {
    return res.status(400).json({ message: 'Holiday date and name are required' });
  }
  const ins = execute(
    'INSERT INTO holidays (date, name, type) VALUES (?, ?, ?)',
    [String(b.date), String(b.name).trim(), String(b.type || 'Public')]
  );
  res.json(queryOne('SELECT * FROM holidays WHERE id = ?', [ins.lastInsertRowid]));
});

app.delete('/api/policies/holidays/:id', requireAuth, requireRole('ADMIN'), (req, res) => {
  execute('DELETE FROM holidays WHERE id = ?', [Number(req.params.id)]);
  res.status(204).end();
});

// ── QR Routes ──
async function generateQrBase64(payload) {
  const dataUrl = await QRCode.toDataURL(String(payload || ''), {
    width: 250,
    margin: 1
  });
  return dataUrl.replace(/^data:image\/png;base64,/, '');
}

app.post('/api/qr/generate', requireAuth, requireRole('ADMIN', 'TEACHER'), async (req, res) => {
  try {
    const imageBase64 = await generateQrBase64(req.body?.value || '');
    res.json({ imageBase64 });
  } catch {
    res.status(500).json({ message: 'Failed to generate QR code' });
  }
});

app.get('/api/qr/user/:id', requireAuth, async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (req.user.role === 'STUDENT' && req.user.id !== id) {
      return res.status(403).json({ message: 'Access denied' });
    }
    const user = getUserRawById(id);
    if (!user) return res.status(404).json({ message: 'User not found' });
    const payload = `${user.username}|${user.employeeId || ''}`;
    const imageBase64 = await generateQrBase64(payload);
    res.json({ imageBase64 });
  } catch {
    res.status(500).json({ message: 'Failed to generate user QR code' });
  }
});

// ── Attendance Punch / Scan / Daily Summary / Muster Roll ──
function findUserByCredential(tokenPart) {
  const clean = String(tokenPart || '').trim();
  if (!clean) return null;
  return queryOne(
    `SELECT * FROM users WHERE LOWER(username) = LOWER(?) OR LOWER(employeeId) = LOWER(?) OR LOWER(rfidUid) = LOWER(?) OR LOWER(biometricId) = LOWER(?) LIMIT 1`,
    [clean, clean, clean, clean]
  );
}

app.post('/api/attendance/scan', requireAuth, requireRole('ADMIN', 'TEACHER'), (req, res) => {
  const rawQr = String(req.body?.qrValue || '').trim();
  const subject = req.body?.subject ? String(req.body.subject).trim() : '';
  const punchType = req.body?.punchType || 'AUTO';
  const method = req.body?.method || 'QR Scan';
  const tokenPart = rawQr.includes('|') ? rawQr.split('|')[0].trim() : rawQr;

  const student = findUserByCredential(tokenPart);
  if (!student) {
    return res.status(404).json({ message: `User not found: ${tokenPart || rawQr}` });
  }

  const record = recordPunch({
    user: student,
    scannedByUserId: req.user.id,
    subject,
    punchType,
    method,
    workMode: req.body?.workMode || 'OFFICE',
    lat: req.body?.lat ?? null,
    lng: req.body?.lng ?? null
  });
  res.json(record);
});

app.post('/api/attendance/punch', requireAuth, (req, res) => {
  const user = req.user;
  const policy = getPolicy();
  const workMode = String(req.body?.workMode || 'OFFICE').toUpperCase();
  if (workMode === 'WFH' && !policy.allowWfhPunch) {
    return res.status(403).json({ message: 'Work From Home punch is disabled by company policy' });
  }

  const lat = req.body?.lat ?? null;
  const lng = req.body?.lng ?? null;

  if (workMode === 'OFFICE' && policy.geoFenceEnabled && lat !== null && lng !== null) {
    const dist = haversineMeters(Number(lat), Number(lng), policy.officeLat, policy.officeLng);
    if (dist > policy.geoFenceRadiusMeters) {
      return res.status(403).json({
        message: `Outside office geo-fence (${dist}m away, limit ${policy.geoFenceRadiusMeters}m). Switch to WFH or submit a regularization request.`
      });
    }
  }

  const record = recordPunch({
    user,
    subject: req.body?.subject || 'Web Portal Punch',
    punchType: req.body?.punchType || 'AUTO',
    method: workMode === 'WFH' ? 'Web WFH Punch' : 'Web Geo-Punch',
    workMode,
    lat,
    lng
  });
  res.json(record);
});

app.get('/api/attendance/my-status', requireAuth, (req, res) => {
  const targetId = req.user.role === 'ADMIN' && req.query.userId ? Number(req.query.userId) : req.user.id;
  const user = getUserRawById(targetId);
  if (!user) return res.status(404).json({ message: 'User not found' });

  const shifts = getAllShifts();
  const userMap = getUserMap(shifts);
  const todayStr = toLocalDateStr(new Date());
  const rows = queryAll('SELECT * FROM attendances WHERE userId = ? ORDER BY scannedAt ASC', [user.id]);
  const todayPunches = rows
    .filter(a => toLocalDateStr(a.scannedAt) === todayStr)
    .map(r => hydrateAttendanceRow(r, userMap, shifts));

  const firstIn = todayPunches.find(p => p.punchType === 'IN') || null;
  const lastOut = [...todayPunches].reverse().find(p => p.punchType === 'OUT') || null;
  const lastPunch = todayPunches[todayPunches.length - 1] || null;
  const isClockedIn = Boolean(lastPunch && lastPunch.punchType === 'IN');

  let workedMinutes = 0;
  if (firstIn) {
    const endTime = isClockedIn ? Date.now() : (lastOut ? new Date(lastOut.scannedAt).getTime() : Date.now());
    workedMinutes = Math.max(0, Math.round((endTime - new Date(firstIn.scannedAt).getTime()) / 60000));
  }

  res.json({
    date: todayStr,
    isClockedIn,
    firstIn: firstIn?.scannedAt || null,
    lastOut: lastOut?.scannedAt || null,
    workedMinutes,
    shift: getShiftById(user.shiftId, shifts),
    leaveBalance: parseLeaveBalance(user.leaveBalanceJson),
    todayPunches
  });
});

function getScopedAttendances(req) {
  let list = getAllAttendancesHydrated();
  if (req.user.role === 'STUDENT') {
    list = list.filter(a => a.student?.id === req.user.id);
  }
  if (req.query.date) {
    list = list.filter(a => toLocalDateStr(a.scannedAt) === String(req.query.date));
  }
  if (req.query.userId && req.user.role !== 'STUDENT') {
    list = list.filter(a => a.student?.id === Number(req.query.userId));
  }
  return list.sort((a, b) => new Date(b.scannedAt).getTime() - new Date(a.scannedAt).getTime());
}

app.get('/api/attendance', requireAuth, (req, res) => {
  res.json(getScopedAttendances(req));
});

function buildDailySummaries(targetDateStr = null, onlyUserId = null) {
  const attendances = getAllAttendancesHydrated();
  const shifts = getAllShifts();
  const map = new Map();
  for (const a of attendances) {
    if (onlyUserId !== null && a.student?.id !== onlyUserId) continue;
    const dStr = toLocalDateStr(a.scannedAt);
    if (targetDateStr && dStr !== targetDateStr) continue;
    const key = `${a.student?.id}__${dStr}`;
    if (!map.has(key)) {
      map.set(key, {
        date: dStr,
        student: a.student,
        punches: []
      });
    }
    map.get(key).punches.push(a);
  }

  const summaries = [];
  for (const entry of map.values()) {
    const sorted = [...entry.punches].sort((a, b) => new Date(a.scannedAt).getTime() - new Date(b.scannedAt).getTime());
    const firstIn = sorted.find(p => p.punchType === 'IN') || sorted[0];
    const lastOut = [...sorted].reverse().find(p => p.punchType === 'OUT') || null;
    const shift = getShiftById(entry.student?.shiftId, shifts);

    let workedMinutes = 0;
    if (firstIn && lastOut) {
      workedMinutes = Math.max(0, Math.round((new Date(lastOut.scannedAt).getTime() - new Date(firstIn.scannedAt).getTime()) / 60000));
    }
    const fullDayMins = (shift?.fullDayHours || 8) * 60;
    const halfDayMins = (shift?.halfDayHours || 4) * 60;
    const overtimeMinutes = Math.max(0, workedMinutes - fullDayMins);

    let dayStatus = 'PRESENT';
    if (firstIn?.status === 'LATE') dayStatus = 'LATE';
    if (lastOut && workedMinutes < halfDayMins) dayStatus = 'HALF_DAY';

    summaries.push({
      date: entry.date,
      student: entry.student,
      shiftName: shift?.name || 'General Shift',
      firstIn: firstIn?.scannedAt || null,
      lastOut: lastOut?.scannedAt || null,
      workedMinutes,
      overtimeMinutes,
      lateMinutes: firstIn?.lateMinutes || 0,
      status: dayStatus,
      source: firstIn?.method || 'QR Scan',
      punchesCount: sorted.length
    });
  }

  return summaries.sort((a, b) => b.date.localeCompare(a.date));
}

app.get('/api/attendance/daily-summary', requireAuth, (req, res) => {
  const dateFilter = req.query.date ? String(req.query.date) : null;
  const onlyUserId = req.user.role === 'STUDENT' ? req.user.id : null;
  res.json(buildDailySummaries(dateFilter, onlyUserId));
});

function buildMusterRoll(monthStr, onlyUserId = null) {
  const now = new Date();
  const targetMonth = monthStr || `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const [y, m] = targetMonth.split('-').map(Number);
  const daysInMonth = new Date(y, m, 0).getDate();
  const todayStr = toLocalDateStr(now);

  const dailySummaries = buildDailySummaries(null, onlyUserId);
  const summaryLookup = new Map();
  for (const s of dailySummaries) {
    summaryLookup.set(`${s.student?.id}__${s.date}`, s);
  }

  const policy = getPolicy();
  const holidaySet = new Map(policy.holidays.map(h => [h.date, h.name]));
  const shifts = getAllShifts();
  const allUsersRaw = onlyUserId !== null
    ? queryAll('SELECT * FROM users WHERE id = ?', [onlyUserId])
    : getAllUsersRaw();
  const approvedLeaves = queryAll("SELECT * FROM leaves WHERE status = 'APPROVED'");

  const rows = allUsersRaw.map(u => {
    const safe = sanitizeUser(u, shifts);
    const days = [];
    let presentDays = 0;
    let lateDays = 0;
    let halfDays = 0;
    let leaveDays = 0;
    let absentDays = 0;
    let totalMinutes = 0;

    for (let d = 1; d <= daysInMonth; d++) {
      const dateStr = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const dow = new Date(y, m - 1, d).getDay();
      const summary = summaryLookup.get(`${u.id}__${dateStr}`);
      const approvedLeave = approvedLeaves.find(
        l => l.userId === u.id && dateStr >= l.fromDate && dateStr <= l.toDate
      );

      let code = '-';
      if (summary) {
        totalMinutes += summary.workedMinutes || 0;
        if (summary.status === 'HALF_DAY') {
          code = 'HD';
          halfDays++;
        } else if (summary.status === 'LATE') {
          code = 'L';
          lateDays++;
          presentDays++;
        } else {
          code = 'P';
          presentDays++;
        }
      } else if (approvedLeave) {
        code = 'LV';
        leaveDays++;
      } else if (holidaySet.has(dateStr)) {
        code = 'H';
      } else if (policy.weeklyOffDays.includes(dow)) {
        code = 'WO';
      } else if (dateStr <= todayStr) {
        code = 'A';
        absentDays++;
      }

      days.push({ day: d, date: dateStr, code });
    }

    const payableDays = presentDays + halfDays * 0.5 + leaveDays;
    return {
      user: safe,
      days,
      presentDays,
      lateDays,
      halfDays,
      leaveDays,
      absentDays,
      totalHours: Number((totalMinutes / 60).toFixed(1)),
      payableDays
    };
  });

  return { month: targetMonth, daysInMonth, rows };
}

app.get('/api/attendance/muster', requireAuth, (req, res) => {
  const onlyUserId = req.user.role === 'STUDENT' ? req.user.id : null;
  res.json(buildMusterRoll(req.query.month ? String(req.query.month) : null, onlyUserId));
});

app.get('/api/attendance/export/excel', requireAuth, (req, res) => {
  const onlyUserId = req.user.role === 'STUDENT' ? req.user.id : null;
  const wb = XLSX.utils.book_new();
  if (req.query.type === 'muster') {
    const muster = buildMusterRoll(req.query.month ? String(req.query.month) : null, onlyUserId);
    const dayHeaders = Array.from({ length: muster.daysInMonth }, (_, i) => String(i + 1));
    const rows = [
      ['Employee ID', 'Name', 'Department', 'Present', 'Late', 'Half Day', 'Leave', 'Absent', 'Hours', 'Payable Days', ...dayHeaders],
      ...muster.rows.map(r => [
        r.user.employeeId,
        r.user.fullName,
        r.user.department,
        r.presentDays,
        r.lateDays,
        r.halfDays,
        r.leaveDays,
        r.absentDays,
        r.totalHours,
        r.payableDays,
        ...r.days.map(d => d.code)
      ])
    ];
    const sheet = XLSX.utils.aoa_to_sheet(rows);
    XLSX.utils.book_append_sheet(wb, sheet, `Muster-${muster.month}`);
  } else {
    const scoped = getScopedAttendances(req);
    const rows = [
      ['Name', 'Employee/Student ID', 'Department', 'Role', 'Punch', 'Status', 'Source', 'Subject', 'Date & Time'],
      ...scoped.map(a => [
        a.student?.fullName || '',
        a.student?.employeeId || '',
        a.student?.department || '',
        a.student?.role || '',
        a.punchType || 'IN',
        a.status || 'ON_TIME',
        a.method || 'QR Scan',
        a.subject || '',
        formatTimestamp(a.scannedAt, true)
      ])
    ];
    const sheet = XLSX.utils.aoa_to_sheet(rows);
    sheet['!cols'] = [{ wch: 22 }, { wch: 18 }, { wch: 20 }, { wch: 12 }, { wch: 10 }, { wch: 14 }, { wch: 18 }, { wch: 18 }, { wch: 20 }];
    XLSX.utils.book_append_sheet(wb, sheet, 'Attendance');
  }

  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
  res.setHeader('Content-Disposition', 'attachment; filename=attendance.xlsx');
  res.setHeader('Content-Type', 'application/octet-stream');
  res.send(buf);
});

app.get('/api/attendance/export/pdf', requireAuth, (req, res) => {
  const scoped = getScopedAttendances(req);
  const doc = new PDFDocument({ layout: 'landscape', margin: 36, size: 'A4' });
  const chunks = [];
  doc.on('data', chunk => chunks.push(chunk));
  doc.on('end', () => {
    const pdfBuffer = Buffer.concat(chunks);
    res.setHeader('Content-Disposition', 'attachment; filename=attendance.pdf');
    res.setHeader('Content-Type', 'application/pdf');
    res.send(pdfBuffer);
  });

  doc.fontSize(18).font('Helvetica-Bold').text('AttendanceIQ — Attendance Report', { align: 'center' });
  doc.moveDown(1);

  const colWidths = [140, 85, 115, 65, 65, 115, 165];
  const headers = ['Name', 'ID', 'Department', 'Punch', 'Status', 'Source', 'Date & Time'];
  let y = doc.y;
  const startX = 36;

  const drawRow = (cols, isHeader, isAlt) => {
    const rowHeight = 24;
    if (y + rowHeight > doc.page.height - 40) {
      doc.addPage({ layout: 'landscape', margin: 36, size: 'A4' });
      y = 36;
    }
    let x = startX;
    for (let i = 0; i < cols.length; i++) {
      const w = colWidths[i];
      if (isHeader) {
        doc.rect(x, y, w, rowHeight).fill('#1e293b');
        doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(9);
      } else {
        doc.rect(x, y, w, rowHeight).fill(isAlt ? '#f8fafc' : '#ffffff');
        doc.rect(x, y, w, rowHeight).strokeColor('#e2e8f0').stroke();
        doc.fillColor('#0f172a').font('Helvetica').fontSize(8.5);
      }
      doc.text(String(cols[i] || '-'), x + 6, y + 7, { width: w - 12, ellipsis: true, lineBreak: false });
      x += w;
    }
    y += rowHeight;
  };

  drawRow(headers, true, false);
  scoped.forEach((a, idx) => {
    drawRow(
      [
        a.student?.fullName || '-',
        a.student?.employeeId || '-',
        a.student?.department || '-',
        a.punchType || 'IN',
        a.status || 'ON_TIME',
        a.method || 'QR Scan',
        formatTimestamp(a.scannedAt, false) || '-'
      ],
      false,
      idx % 2 === 1
    );
  });

  doc.end();
});

// ── Leaves & Attendance Regularization Routes (RBAC Scoped) ──
app.get('/api/leaves', requireAuth, (req, res) => {
  const userMap = getUserMap();
  let rows = queryAll('SELECT * FROM leaves ORDER BY appliedAt DESC');
  if (req.user.role === 'STUDENT') {
    rows = rows.filter(l => l.userId === req.user.id);
  } else if (req.query.userId) {
    rows = rows.filter(l => l.userId === Number(req.query.userId));
  }
  res.json(rows.map(r => hydrateLeaveRow(r, userMap)));
});

app.post('/api/leaves', requireAuth, (req, res) => {
  const b = req.body || {};
  const user = req.user;
  if (!b.fromDate || !b.toDate || !b.reason) {
    return res.status(400).json({ message: 'From date, to date, and reason are required' });
  }

  const from = new Date(b.fromDate);
  const to = new Date(b.toDate);
  const days = Math.max(1, Math.round((to.getTime() - from.getTime()) / 86400000) + 1);
  const appliedAt = new Date().toISOString();

  const ins = execute(
    `INSERT INTO leaves (userId, leaveType, fromDate, toDate, days, reason, status, appliedAt, reviewedBy, reviewNote)
     VALUES (?, ?, ?, ?, ?, ?, 'PENDING', ?, NULL, '')`,
    [user.id, String(b.leaveType || 'CASUAL').toUpperCase(), b.fromDate, b.toDate, days, String(b.reason).trim(), appliedAt]
  );

  const row = queryOne('SELECT * FROM leaves WHERE id = ?', [ins.lastInsertRowid]);
  res.json(hydrateLeaveRow(row, getUserMap()));
});

app.patch('/api/leaves/:id/status', requireAuth, requireRole('ADMIN', 'TEACHER'), (req, res) => {
  const id = Number(req.params.id);
  const leave = queryOne('SELECT * FROM leaves WHERE id = ?', [id]);
  if (!leave) return res.status(404).json({ message: 'Leave request not found' });

  if (req.user.role === 'TEACHER' && leave.userId === req.user.id) {
    return res.status(403).json({ message: 'Managers cannot approve their own leave requests' });
  }

  const newStatus = String(req.body?.status || '').toUpperCase();
  if (!['APPROVED', 'REJECTED'].includes(newStatus)) {
    return res.status(400).json({ message: 'Status must be APPROVED or REJECTED' });
  }

  if (leave.status === 'PENDING' && newStatus === 'APPROVED') {
    const user = getUserRawById(leave.userId);
    if (user) {
      const bal = parseLeaveBalance(user.leaveBalanceJson);
      const key = leave.leaveType === 'SICK' ? 'sick' : leave.leaveType === 'EARNED' ? 'earned' : 'casual';
      bal[key] = Math.max(0, (bal[key] || 0) - leave.days);
      execute('UPDATE users SET leaveBalanceJson = ? WHERE id = ?', [JSON.stringify(bal), user.id]);
    }
  }

  const reviewer = req.user.fullName || req.user.username;
  const note = req.body?.reviewNote || '';
  execute('UPDATE leaves SET status = ?, reviewedBy = ?, reviewNote = ? WHERE id = ?', [newStatus, reviewer, note, id]);

  const updated = queryOne('SELECT * FROM leaves WHERE id = ?', [id]);
  res.json(hydrateLeaveRow(updated, getUserMap()));
});

app.get('/api/regularizations', requireAuth, (req, res) => {
  const userMap = getUserMap();
  let rows = queryAll('SELECT * FROM regularizations ORDER BY appliedAt DESC');
  if (req.user.role === 'STUDENT') {
    rows = rows.filter(r => r.userId === req.user.id);
  } else if (req.query.userId) {
    rows = rows.filter(r => r.userId === Number(req.query.userId));
  }
  res.json(rows.map(r => hydrateRegularizationRow(r, userMap)));
});

app.post('/api/regularizations', requireAuth, (req, res) => {
  const b = req.body || {};
  const user = req.user;
  if (!b.date || !b.requestedIn || !b.reason) {
    return res.status(400).json({ message: 'Date, requested check-in time, and reason are required' });
  }

  const appliedAt = new Date().toISOString();
  const ins = execute(
    `INSERT INTO regularizations (userId, date, requestedIn, requestedOut, category, reason, status, appliedAt, reviewedBy, reviewNote)
     VALUES (?, ?, ?, ?, ?, ?, 'PENDING', ?, NULL, '')`,
    [
      user.id,
      b.date,
      b.requestedIn,
      b.requestedOut || '18:00',
      String(b.category || 'MISS_PUNCH').toUpperCase(),
      String(b.reason).trim(),
      appliedAt
    ]
  );

  const row = queryOne('SELECT * FROM regularizations WHERE id = ?', [ins.lastInsertRowid]);
  res.json(hydrateRegularizationRow(row, getUserMap()));
});

app.patch('/api/regularizations/:id/status', requireAuth, requireRole('ADMIN', 'TEACHER'), (req, res) => {
  const id = Number(req.params.id);
  const reg = queryOne('SELECT * FROM regularizations WHERE id = ?', [id]);
  if (!reg) return res.status(404).json({ message: 'Regularization request not found' });

  if (req.user.role === 'TEACHER' && reg.userId === req.user.id) {
    return res.status(403).json({ message: 'Managers cannot approve their own regularization requests' });
  }

  const newStatus = String(req.body?.status || '').toUpperCase();
  if (!['APPROVED', 'REJECTED'].includes(newStatus)) {
    return res.status(400).json({ message: 'Status must be APPROVED or REJECTED' });
  }

  if (reg.status === 'PENDING' && newStatus === 'APPROVED') {
    const user = getUserRawById(reg.userId);
    if (user) {
      const inDt = parseTimeOnDate(reg.date, reg.requestedIn);
      const outDt = parseTimeOnDate(reg.date, reg.requestedOut || '18:00');
      recordPunch({
        user,
        punchType: 'IN',
        method: 'Regularized',
        workMode: reg.category === 'CLIENT_VISIT' ? 'ON_DUTY' : 'OFFICE',
        timestamp: inDt.toISOString()
      });
      recordPunch({
        user,
        punchType: 'OUT',
        method: 'Regularized',
        workMode: reg.category === 'CLIENT_VISIT' ? 'ON_DUTY' : 'OFFICE',
        timestamp: outDt.toISOString()
      });
    }
  }

  const reviewer = req.user.fullName || req.user.username;
  const note = req.body?.reviewNote || '';
  execute('UPDATE regularizations SET status = ?, reviewedBy = ?, reviewNote = ? WHERE id = ?', [newStatus, reviewer, note, id]);

  const updated = queryOne('SELECT * FROM regularizations WHERE id = ?', [id]);
  res.json(hydrateRegularizationRow(updated, getUserMap()));
});

// ── Hardware Biometric / RFID / Kiosk Device Routes ──
app.get('/api/devices', requireAuth, requireRole('ADMIN'), (_req, res) => {
  res.json(queryAll('SELECT * FROM devices ORDER BY id ASC').map(enrichDevice));
});

app.post('/api/devices', requireAuth, requireRole('ADMIN'), (req, res) => {
  const b = req.body || {};
  if (!b.name || !b.location) {
    return res.status(400).json({ message: 'Device name and location are required' });
  }
  const maxRow = queryOne('SELECT COALESCE(MAX(id), 0) AS maxId FROM devices');
  const nextSeq = (maxRow?.maxId || 0) + 1;
  const code = b.deviceCode ? String(b.deviceCode).trim().toUpperCase() : `DEV-${100 + nextSeq}`;
  const apiKey = `dev_${crypto.randomBytes(12).toString('hex')}`;
  const nowIso = new Date().toISOString();

  try {
    const ins = execute(
      `INSERT INTO devices (name, deviceCode, deviceType, protocol, location, ipAddress, apiKey, lastHeartbeat, totalPunches)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)`,
      [
        String(b.name).trim(),
        code,
        String(b.deviceType || 'BIOMETRIC_FACE').toUpperCase(),
        String(b.protocol || 'HTTP Push / Webhook'),
        String(b.location).trim(),
        String(b.ipAddress || '0.0.0.0'),
        apiKey,
        nowIso
      ]
    );
    const dev = queryOne('SELECT * FROM devices WHERE id = ?', [ins.lastInsertRowid]);
    res.json(enrichDevice(dev));
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

app.delete('/api/devices/:id', requireAuth, requireRole('ADMIN'), (req, res) => {
  execute('DELETE FROM devices WHERE id = ?', [Number(req.params.id)]);
  res.status(204).end();
});

app.post('/api/devices/:id/heartbeat', (req, res) => {
  const id = Number(req.params.id);
  const dev = queryOne('SELECT * FROM devices WHERE id = ?', [id]);
  if (!dev) return res.status(404).json({ message: 'Device not found' });

  const apiKey = req.headers['x-device-key'] || req.body?.deviceKey;
  const authUser = extractUserFromToken(req);
  const isAdmin = authUser?.role === 'ADMIN';
  const isMatchingDevice = Boolean(apiKey && dev.apiKey === apiKey);

  if (!isAdmin && !isMatchingDevice) {
    return res.status(401).json({ message: 'Valid Admin JWT or matching x-device-key required' });
  }

  const nowIso = new Date().toISOString();
  const ip = req.body?.ipAddress ? String(req.body.ipAddress) : dev.ipAddress;
  execute('UPDATE devices SET lastHeartbeat = ?, ipAddress = ? WHERE id = ?', [nowIso, ip, id]);
  res.json(enrichDevice(queryOne('SELECT * FROM devices WHERE id = ?', [id])));
});

app.post('/api/devices/punch', (req, res) => {
  const apiKey = req.headers['x-device-key'] || req.body?.deviceKey;
  const dev = apiKey ? queryOne('SELECT * FROM devices WHERE apiKey = ?', [String(apiKey)]) : null;
  if (!dev) {
    return res.status(401).json({ message: 'Invalid or missing device API key (x-device-key)' });
  }

  const nowIso = new Date().toISOString();
  const b = req.body || {};
  const lookupVal = String(b.rfidUid || b.biometricId || b.employeeId || b.username || b.qrValue || '').trim();
  const tokenPart = lookupVal.includes('|') ? lookupVal.split('|')[0].trim() : lookupVal;

  const user =
    (b.rfidUid && queryOne('SELECT * FROM users WHERE LOWER(rfidUid) = LOWER(?)', [String(b.rfidUid)])) ||
    (b.biometricId && queryOne('SELECT * FROM users WHERE LOWER(biometricId) = LOWER(?)', [String(b.biometricId)])) ||
    (b.employeeId && queryOne('SELECT * FROM users WHERE LOWER(employeeId) = LOWER(?)', [String(b.employeeId)])) ||
    findUserByCredential(tokenPart);

  if (!user) {
    execute('UPDATE devices SET lastHeartbeat = ? WHERE id = ?', [nowIso, dev.id]);
    return res.status(404).json({ message: `No employee matched credential: ${lookupVal || 'empty'}` });
  }

  execute('UPDATE devices SET lastHeartbeat = ?, totalPunches = totalPunches + 1 WHERE id = ?', [nowIso, dev.id]);

  const methodMap = {
    BIOMETRIC_FACE: 'Biometric Hardware',
    ZKTECO_ADMS: 'ZKTeco Biometric',
    RFID_READER: 'RFID Card',
    QR_KIOSK: 'QR Kiosk'
  };

  const policy = getPolicy();
  const record = recordPunch({
    user,
    subject: b.subject || dev.location,
    punchType: b.punchType || 'AUTO',
    method: methodMap[dev.deviceType] || 'Hardware Terminal',
    workMode: 'OFFICE',
    lat: policy.officeLat,
    lng: policy.officeLng,
    deviceId: dev.deviceCode,
    deviceName: dev.name,
    temperature: b.temperature ?? null,
    timestamp: b.timestamp || null
  });

  res.json({
    accepted: true,
    device: dev.deviceCode,
    punch: record
  });
});

app.get('/api/devices/sync-users', (req, res) => {
  const apiKey = req.headers['x-device-key'];
  const authUser = extractUserFromToken(req);
  const validDevice = Boolean(apiKey && queryOne('SELECT id FROM devices WHERE apiKey = ?', [String(apiKey)]));
  const isAdmin = authUser?.role === 'ADMIN';

  if (!isAdmin && !validDevice) {
    return res.status(401).json({ message: 'Valid Admin JWT or x-device-key required' });
  }

  const users = getAllUsersRaw();
  res.json(
    users.map(u => ({
      id: u.id,
      employeeId: u.employeeId,
      username: u.username,
      fullName: u.fullName,
      department: u.department,
      rfidUid: u.rfidUid,
      biometricId: u.biometricId,
      shiftId: u.shiftId,
      hasFaceTemplate: Boolean(u.faceDescriptor)
    }))
  );
});

// ── Dashboard Routes (RBAC Scoped) ──
app.get('/api/dashboard/summary', requireAuth, (req, res) => {
  const now = new Date();
  const todayStr = toLocalDateStr(now);
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const weekStart = todayStart - 7 * 24 * 60 * 60 * 1000;

  const attendances = getAllAttendancesHydrated();
  const leaves = queryAll('SELECT * FROM leaves');
  const regularizations = queryAll('SELECT * FROM regularizations');

  if (req.user.role === 'STUDENT') {
    const myList = attendances.filter(a => a.student?.id === req.user.id);
    const mySummaries = buildDailySummaries(null, req.user.id);
    const myPending =
      leaves.filter(l => l.userId === req.user.id && l.status === 'PENDING').length +
      regularizations.filter(r => r.userId === req.user.id && r.status === 'PENDING').length;
    return res.json({
      totalAttendance: myList.length,
      todayAttendance: myList.filter(a => new Date(a.scannedAt).getTime() >= todayStart).length,
      weekAttendance: myList.filter(a => new Date(a.scannedAt).getTime() >= weekStart).length,
      totalUsers: 1,
      presentToday: mySummaries.filter(s => s.date === todayStr).length,
      lateToday: mySummaries.filter(s => s.date === todayStr && s.status === 'LATE').length,
      onLeaveToday: leaves.filter(l => l.userId === req.user.id && l.status === 'APPROVED' && todayStr >= l.fromDate && todayStr <= l.toDate).length,
      pendingApprovals: myPending,
      activeDevices: 0,
      totalDevices: 0
    });
  }

  const todayAttendance = attendances.filter(a => new Date(a.scannedAt).getTime() >= todayStart).length;
  const weekAttendance = attendances.filter(a => new Date(a.scannedAt).getTime() >= weekStart).length;

  const todaySummaries = buildDailySummaries(todayStr);
  const presentToday = todaySummaries.length;
  const lateToday = todaySummaries.filter(s => s.status === 'LATE').length;
  const onLeaveToday = leaves.filter(l => l.status === 'APPROVED' && todayStr >= l.fromDate && todayStr <= l.toDate).length;
  const pendingApprovals =
    leaves.filter(l => l.status === 'PENDING').length +
    regularizations.filter(r => r.status === 'PENDING').length;

  const totalUsersRow = queryOne('SELECT COUNT(*) AS cnt FROM users');
  const enrichedDevices = queryAll('SELECT * FROM devices').map(enrichDevice);
  const activeDevices = enrichedDevices.filter(d => d.status === 'ONLINE').length;

  res.json({
    totalAttendance: attendances.length,
    todayAttendance,
    weekAttendance,
    totalUsers: totalUsersRow ? totalUsersRow.cnt : 0,
    presentToday,
    lateToday,
    onLeaveToday,
    pendingApprovals,
    activeDevices,
    totalDevices: enrichedDevices.length
  });
});

app.get('/api/dashboard/daily', requireAuth, (req, res) => {
  const attendances = getAllAttendancesHydrated();
  const sourceList = req.user.role === 'STUDENT'
    ? attendances.filter(a => a.student?.id === req.user.id)
    : attendances;

  const counts = new Map();
  for (const a of sourceList) {
    const key = toLocalDateStr(a.scannedAt);
    counts.set(key, (counts.get(key) || 0) + 1);
  }

  const result = [];
  const today = new Date();
  for (let i = 6; i >= 0; i--) {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i);
    const key = toLocalDateStr(d);
    result.push({ date: key, count: counts.get(key) || 0 });
  }
  res.json(result);
});

app.get('/api/dashboard/by-department', requireAuth, (req, res) => {
  const attendances = getAllAttendancesHydrated();
  const sourceList = req.user.role === 'STUDENT'
    ? attendances.filter(a => a.student?.id === req.user.id)
    : attendances;

  const grouped = new Map();
  for (const a of sourceList) {
    const dept = a.student?.department;
    if (dept) {
      grouped.set(dept, (grouped.get(dept) || 0) + 1);
    }
  }
  const result = Array.from(grouped.entries()).map(([department, count]) => ({ department, count }));
  res.json(result);
});

app.get('/api/dashboard/recent', requireAuth, (req, res) => {
  const attendances = getAllAttendancesHydrated();
  const sourceList = req.user.role === 'STUDENT'
    ? attendances.filter(a => a.student?.id === req.user.id)
    : attendances;

  const sorted = [...sourceList].sort(
    (a, b) => new Date(b.scannedAt).getTime() - new Date(a.scannedAt).getTime()
  );
  res.json(sorted.slice(0, 12));
});

// ── Serve Angular Frontend + SPA Fallback ──
const distDir = path.join(__dirname, 'frontend', 'dist', 'qr-attendance-frontend');
app.use(express.static(distDir));

app.get('*', (req, res) => {
  if (req.path.startsWith('/api')) {
    return res.status(404).json({ message: 'API route not found' });
  }
  const indexFile = path.join(distDir, 'index.html');
  if (!fs.existsSync(indexFile)) {
    return res.status(503).send(
      '<h2>Frontend bundle not built yet</h2><p>Run <code>npm run setup</code> or <code>npm run build:frontend</code> in the terminal, then refresh.</p>'
    );
  }
  res.sendFile(indexFile);
});

// ── Boot SQLite & Start Server ──
await initDatabase();
seedDemoDataIfEmpty();

app.listen(PORT, '0.0.0.0', () => {
  console.log(`AttendanceIQ HRMS server listening on http://0.0.0.0:${PORT}`);
  console.log(`SQLite database ready at ${DB_PATH}`);
});
