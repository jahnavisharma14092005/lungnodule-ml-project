import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DB_SERVER = process.env.DB_SERVER;
const DB_DATABASE = process.env.DB_DATABASE || 'lung_nodule';
const MASTER_CONNECTION_STRING = process.env.MASTER_CONNECTION_STRING;
const APP_CONNECTION_STRING = process.env.APP_CONNECTION_STRING;

// Persistent directory configuration (supports Railway Volume via RAILWAY_VOLUME_MOUNT_PATH or DATA_DIR)
const volumeMount = process.env.RAILWAY_VOLUME_MOUNT_PATH;
const DATA_DIR = process.env.DATA_DIR || (volumeMount ? path.join(volumeMount, 'data') : path.join(__dirname, 'data'));
const SQLITE_FILE = process.env.DB_PATH || path.join(DATA_DIR, 'lung_nodule.db');

const useMssql = Boolean(DB_SERVER || MASTER_CONNECTION_STRING || (APP_CONNECTION_STRING && !APP_CONNECTION_STRING.includes('.db')));

let pool = null;
let sqliteDb = null;
let isSqlite = false;

// Secure default credentials (never use simple insecure defaults on public deploys)
const DEFAULT_ADMIN_USER = process.env.ADMIN_USERNAME || 'admin';
const DEFAULT_ADMIN_PASS = process.env.ADMIN_PASSWORD || 'LungAdmin2026!Secure';
const DEFAULT_DOCTOR_USER = process.env.DOCTOR_USERNAME || 'doctor';
const DEFAULT_DOCTOR_PASS = process.env.DOCTOR_PASSWORD || 'PulmoDoc2026!Secure';

// ==========================================
// SQLite Implementation (Native node:sqlite)
// ==========================================
async function initSqlite() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }

  const { DatabaseSync } = await import('node:sqlite');
  sqliteDb = new DatabaseSync(SQLITE_FILE);
  sqliteDb.exec('PRAGMA foreign_keys = ON;');
  sqliteDb.exec('PRAGMA journal_mode = WAL;');

  // Create tables if not exist
  sqliteDb.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      password TEXT NOT NULL,
      first_name TEXT NOT NULL,
      last_name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      role TEXT NOT NULL DEFAULT 'Doctor',
      status TEXT NOT NULL DEFAULT 'Active',
      specialization TEXT,
      department TEXT,
      hospital TEXT,
      license_number TEXT,
      last_login TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS patients (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      patient_id TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      age INTEGER,
      gender TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS studies (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      study_id TEXT UNIQUE NOT NULL,
      patient_id TEXT NOT NULL,
      study_date TEXT,
      description TEXT,
      clinical_note TEXT,
      nodule_count INTEGER DEFAULT 0,
      status TEXT DEFAULT 'pending',
      reviewed INTEGER DEFAULT 0,
      reviewed_at TEXT,
      reviewed_by INTEGER,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (patient_id) REFERENCES patients(patient_id) ON DELETE CASCADE,
      FOREIGN KEY (reviewed_by) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS dicom_files (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      study_id TEXT NOT NULL,
      file_path TEXT NOT NULL,
      file_name TEXT NOT NULL,
      instance_number INTEGER,
      uploaded_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (study_id) REFERENCES studies(study_id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS nodules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      study_id TEXT NOT NULL,
      nodule_number INTEGER,
      location TEXT,
      size_mm REAL,
      risk_level TEXT,
      coordinates TEXT,
      slice_index INTEGER,
      probability REAL,
      doctor_assessment TEXT,
      notes TEXT,
      include_in_report INTEGER DEFAULT 1,
      reviewed INTEGER DEFAULT 0,
      all_slice_indices TEXT,
      concept_scores TEXT,
      center_voxel TEXT,
      mask_paths TEXT,
      detection_prob REAL,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (study_id) REFERENCES studies(study_id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      report_id TEXT UNIQUE NOT NULL,
      study_id TEXT NOT NULL,
      patient_id TEXT NOT NULL,
      patient_name TEXT,
      study_date TEXT,
      nodule_count INTEGER DEFAULT 0,
      included_nodule_count INTEGER DEFAULT 0,
      report_data TEXT,
      generated_by TEXT,
      generated_by_id INTEGER,
      status TEXT DEFAULT 'completed',
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (study_id) REFERENCES studies(study_id) ON DELETE CASCADE,
      FOREIGN KEY (patient_id) REFERENCES patients(patient_id),
      FOREIGN KEY (generated_by_id) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS activity_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER,
      username TEXT,
      action TEXT,
      action_type TEXT,
      details TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE INDEX IF NOT EXISTS IX_studies_patient_id ON studies(patient_id);
    CREATE INDEX IF NOT EXISTS IX_studies_status ON studies(status);
    CREATE INDEX IF NOT EXISTS IX_dicom_files_study_id ON dicom_files(study_id);
    CREATE INDEX IF NOT EXISTS IX_nodules_study_id ON nodules(study_id);
    CREATE INDEX IF NOT EXISTS IX_reports_study_id ON reports(study_id);
    CREATE INDEX IF NOT EXISTS IX_activity_logs_user_id ON activity_logs(user_id);
  `);

  // Seed default admin and doctor if not existing
  const checkAdmin = sqliteDb.prepare('SELECT id FROM users WHERE username = ?').get(DEFAULT_ADMIN_USER);
  if (!checkAdmin) {
    sqliteDb.prepare(`
      INSERT INTO users (username, password, first_name, last_name, email, role, status, department)
      VALUES (?, ?, 'System', 'Admin', 'admin@hospital.com', 'Admin', 'Active', 'IT Department')
    `).run(DEFAULT_ADMIN_USER, DEFAULT_ADMIN_PASS);
  }

  const checkDoc = sqliteDb.prepare('SELECT id FROM users WHERE username = ?').get(DEFAULT_DOCTOR_USER);
  if (!checkDoc) {
    sqliteDb.prepare(`
      INSERT INTO users (username, password, first_name, last_name, email, role, status, specialization, department, hospital, license_number)
      VALUES (?, ?, 'Demo', 'Doctor', 'doctor@hospital.com', 'Doctor', 'Active', 'Radiology', 'Radiology Department', 'Medical Center Hospital', 'MD-123456')
    `).run(DEFAULT_DOCTOR_USER, DEFAULT_DOCTOR_PASS);
  }

  isSqlite = true;
  console.log(`[DATABASE] SQLite initialized successfully at: ${SQLITE_FILE}`);
  console.log(`[DATABASE] Default accounts ready: '${DEFAULT_ADMIN_USER}' (Admin), '${DEFAULT_DOCTOR_USER}' (Doctor)`);
}

// ==========================================
// MSSQL Implementation
// ==========================================
let mssqlModule = null;

async function initMssql() {
  mssqlModule = await import('mssql/msnodesqlv8.js');
  const sql = mssqlModule.default;

  const masterConfig = {
    connectionString: MASTER_CONNECTION_STRING || `Driver={ODBC Driver 17 for SQL Server};Server=${DB_SERVER};Database=master;Trusted_Connection=yes;Encrypt=no;TrustServerCertificate=yes;`,
    pool: { max: 10, min: 0, idleTimeoutMillis: 30000 }
  };

  const config = {
    connectionString: APP_CONNECTION_STRING || `Driver={ODBC Driver 17 for SQL Server};Server=${DB_SERVER};Database=${DB_DATABASE};Trusted_Connection=yes;Encrypt=no;TrustServerCertificate=yes;`,
    pool: { max: 10, min: 0, idleTimeoutMillis: 30000 }
  };

  let masterPool = null;
  try {
    masterPool = await sql.connect(masterConfig);
    const result = await masterPool.request()
      .input('dbName', sql.NVarChar, DB_DATABASE)
      .query(`SELECT database_id FROM sys.databases WHERE name = @dbName`);
    if (result.recordset.length === 0) {
      await masterPool.request().query(`CREATE DATABASE [${DB_DATABASE}]`);
    }
    await masterPool.close();
  } catch (err) {
    if (masterPool) await masterPool.close();
    console.warn('[DATABASE] Master database check warning:', err.message);
  }

  pool = await sql.connect(config);
  isSqlite = false;
  console.log(`[DATABASE] SQL Server connected: ${DB_SERVER} / ${DB_DATABASE}`);
}

export async function initDatabase() {
  if (useMssql) {
    try {
      await initMssql();
      return pool;
    } catch (error) {
      console.warn(`[DATABASE] MSSQL connection failed: ${error.message}. Falling back to SQLite...`);
      await initSqlite();
      return sqliteDb;
    }
  } else {
    await initSqlite();
    return sqliteDb;
  }
}

export function getPool() {
  return pool;
}

export async function closeDatabase() {
  if (sqliteDb) {
    sqliteDb.close();
    sqliteDb = null;
  }
  if (pool) {
    await pool.close();
    pool = null;
  }
}

// ==========================================
// Patient Operations
// ==========================================
export async function createPatient(patientData) {
  const { patient_id, name, age, gender } = patientData;
  if (isSqlite) {
    const stmt = sqliteDb.prepare(`
      INSERT INTO patients (patient_id, name, age, gender)
      VALUES (?, ?, ?, ?)
    `);
    const res = stmt.run(patient_id, name, age ?? null, gender ?? null);
    return Number(res.lastInsertRowid);
  } else {
    const sql = mssqlModule.default;
    const result = await pool.request()
      .input('patient_id', sql.NVarChar, patient_id)
      .input('name', sql.NVarChar, name)
      .input('age', sql.Int, age)
      .input('gender', sql.NVarChar, gender)
      .query(`
        INSERT INTO patients (patient_id, name, age, gender)
        OUTPUT INSERTED.id
        VALUES (@patient_id, @name, @age, @gender)
      `);
    return result.recordset[0].id;
  }
}

export async function getPatient(patientId) {
  if (isSqlite) {
    return sqliteDb.prepare('SELECT * FROM patients WHERE patient_id = ?').get(patientId);
  } else {
    const sql = mssqlModule.default;
    const result = await pool.request()
      .input('patient_id', sql.NVarChar, patientId)
      .query('SELECT * FROM patients WHERE patient_id = @patient_id');
    return result.recordset[0];
  }
}

export async function getAllPatients() {
  if (isSqlite) {
    return sqliteDb.prepare('SELECT * FROM patients ORDER BY created_at DESC').all();
  } else {
    const result = await pool.request()
      .query('SELECT * FROM patients ORDER BY created_at DESC');
    return result.recordset;
  }
}

export async function deletePatient(patientId) {
  if (isSqlite) {
    sqliteDb.prepare(`DELETE FROM nodules WHERE study_id IN (SELECT study_id FROM studies WHERE patient_id = ?)`).run(patientId);
    sqliteDb.prepare(`DELETE FROM dicom_files WHERE study_id IN (SELECT study_id FROM studies WHERE patient_id = ?)`).run(patientId);
    sqliteDb.prepare(`DELETE FROM reports WHERE patient_id = ?`).run(patientId);
    sqliteDb.prepare(`DELETE FROM studies WHERE patient_id = ?`).run(patientId);
    const res = sqliteDb.prepare(`DELETE FROM patients WHERE patient_id = ?`).run(patientId);
    return res.changes;
  } else {
    const sql = mssqlModule.default;
    await pool.request().input('patient_id', sql.NVarChar, patientId).query(`DELETE FROM nodules WHERE study_id IN (SELECT study_id FROM studies WHERE patient_id = @patient_id)`);
    await pool.request().input('patient_id', sql.NVarChar, patientId).query(`DELETE FROM dicom_files WHERE study_id IN (SELECT study_id FROM studies WHERE patient_id = @patient_id)`);
    await pool.request().input('patient_id', sql.NVarChar, patientId).query(`DELETE FROM reports WHERE patient_id = @patient_id`);
    await pool.request().input('patient_id', sql.NVarChar, patientId).query(`DELETE FROM studies WHERE patient_id = @patient_id`);
    const result = await pool.request().input('patient_id', sql.NVarChar, patientId).query(`DELETE FROM patients WHERE patient_id = @patient_id`);
    return result.rowsAffected[0];
  }
}

// ==========================================
// Study Operations
// ==========================================
export async function createStudy(studyData) {
  const { study_id, patient_id, study_date, description, clinical_note } = studyData;
  if (isSqlite) {
    const stmt = sqliteDb.prepare(`
      INSERT INTO studies (study_id, patient_id, study_date, description, clinical_note)
      VALUES (?, ?, ?, ?, ?)
    `);
    const res = stmt.run(study_id, patient_id, study_date ?? null, description ?? null, clinical_note ?? null);
    return Number(res.lastInsertRowid);
  } else {
    const sql = mssqlModule.default;
    const result = await pool.request()
      .input('study_id', sql.NVarChar, study_id)
      .input('patient_id', sql.NVarChar, patient_id)
      .input('study_date', sql.NVarChar, study_date)
      .input('description', sql.NVarChar, description)
      .input('clinical_note', sql.NVarChar, clinical_note || null)
      .query(`
        INSERT INTO studies (study_id, patient_id, study_date, description, clinical_note)
        OUTPUT INSERTED.id
        VALUES (@study_id, @patient_id, @study_date, @description, @clinical_note)
      `);
    return result.recordset[0].id;
  }
}

export async function getStudy(studyId) {
  if (isSqlite) {
    return sqliteDb.prepare(`
      SELECT s.*, p.name as patient_name, p.age as patient_age, p.gender as patient_gender 
      FROM studies s 
      LEFT JOIN patients p ON s.patient_id = p.patient_id 
      WHERE s.study_id = ?
    `).get(studyId);
  } else {
    const sql = mssqlModule.default;
    const result = await pool.request()
      .input('study_id', sql.NVarChar, studyId)
      .query(`
        SELECT s.*, p.name as patient_name, p.age as patient_age, p.gender as patient_gender 
        FROM studies s 
        LEFT JOIN patients p ON s.patient_id = p.patient_id 
        WHERE s.study_id = @study_id
      `);
    return result.recordset[0];
  }
}

export async function getAllStudies() {
  if (isSqlite) {
    return sqliteDb.prepare(`
      SELECT s.*, p.name as patient_name 
      FROM studies s 
      LEFT JOIN patients p ON s.patient_id = p.patient_id 
      ORDER BY s.created_at DESC
    `).all();
  } else {
    const result = await pool.request().query(`
      SELECT s.*, p.name as patient_name 
      FROM studies s 
      LEFT JOIN patients p ON s.patient_id = p.patient_id 
      ORDER BY s.created_at DESC
    `);
    return result.recordset;
  }
}

export async function updateStudyStatus(studyId, status, noduleCount) {
  if (isSqlite) {
    sqliteDb.prepare(`
      UPDATE studies 
      SET status = ?, nodule_count = ? 
      WHERE study_id = ?
    `).run(status, noduleCount ?? 0, studyId);
  } else {
    const sql = mssqlModule.default;
    await pool.request()
      .input('study_id', sql.NVarChar, studyId)
      .input('status', sql.NVarChar, status)
      .input('nodule_count', sql.Int, noduleCount)
      .query(`
        UPDATE studies 
        SET status = @status, nodule_count = @nodule_count 
        WHERE study_id = @study_id
      `);
  }
}

export async function markStudyAsReviewed(studyId, userId) {
  if (isSqlite) {
    sqliteDb.prepare(`
      UPDATE studies 
      SET reviewed = 1, reviewed_at = datetime('now'), reviewed_by = ? 
      WHERE study_id = ?
    `).run(userId ?? null, studyId);
  } else {
    const sql = mssqlModule.default;
    await pool.request()
      .input('study_id', sql.NVarChar, studyId)
      .input('reviewed_by', sql.Int, userId || null)
      .query(`
        UPDATE studies 
        SET reviewed = 1, reviewed_at = GETDATE(), reviewed_by = @reviewed_by 
        WHERE study_id = @study_id
      `);
  }
}

export async function deleteStudy(studyId) {
  if (isSqlite) {
    sqliteDb.prepare(`DELETE FROM nodules WHERE study_id = ?`).run(studyId);
    sqliteDb.prepare(`DELETE FROM dicom_files WHERE study_id = ?`).run(studyId);
    sqliteDb.prepare(`DELETE FROM reports WHERE study_id = ?`).run(studyId);
    const res = sqliteDb.prepare(`DELETE FROM studies WHERE study_id = ?`).run(studyId);
    return res.changes;
  } else {
    const sql = mssqlModule.default;
    await pool.request().input('study_id', sql.NVarChar, studyId).query(`DELETE FROM nodules WHERE study_id = @study_id`);
    await pool.request().input('study_id', sql.NVarChar, studyId).query(`DELETE FROM dicom_files WHERE study_id = @study_id`);
    await pool.request().input('study_id', sql.NVarChar, studyId).query(`DELETE FROM reports WHERE study_id = @study_id`);
    const result = await pool.request().input('study_id', sql.NVarChar, studyId).query(`DELETE FROM studies WHERE study_id = @study_id`);
    return result.rowsAffected[0];
  }
}

// ==========================================
// DICOM File Operations
// ==========================================
export async function saveDicomFile(fileData) {
  const { study_id, file_path, file_name, instance_number } = fileData;
  if (isSqlite) {
    const stmt = sqliteDb.prepare(`
      INSERT INTO dicom_files (study_id, file_path, file_name, instance_number)
      VALUES (?, ?, ?, ?)
    `);
    const res = stmt.run(study_id, file_path, file_name, instance_number ?? null);
    return Number(res.lastInsertRowid);
  } else {
    const sql = mssqlModule.default;
    const result = await pool.request()
      .input('study_id', sql.NVarChar, study_id)
      .input('file_path', sql.NVarChar, file_path)
      .input('file_name', sql.NVarChar, file_name)
      .input('instance_number', sql.Int, instance_number)
      .query(`
        INSERT INTO dicom_files (study_id, file_path, file_name, instance_number)
        OUTPUT INSERTED.id
        VALUES (@study_id, @file_path, @file_name, @instance_number)
      `);
    return result.recordset[0].id;
  }
}

export async function getDicomFilesByStudy(studyId) {
  if (isSqlite) {
    return sqliteDb.prepare('SELECT * FROM dicom_files WHERE study_id = ? ORDER BY instance_number').all(studyId);
  } else {
    const sql = mssqlModule.default;
    const result = await pool.request()
      .input('study_id', sql.NVarChar, studyId)
      .query('SELECT * FROM dicom_files WHERE study_id = @study_id ORDER BY instance_number');
    return result.recordset;
  }
}

// ==========================================
// Nodule Operations
// ==========================================
export async function saveNodule(noduleData) {
  const {
    study_id, nodule_number, location, size_mm, risk_level, coordinates,
    slice_index, probability, doctor_assessment, notes, include_in_report, reviewed,
    all_slice_indices, concept_scores, center_voxel, mask_paths, detection_prob
  } = noduleData;

  const coordStr = typeof coordinates === 'string' ? coordinates : JSON.stringify(coordinates || null);
  const incRep = include_in_report !== false ? 1 : 0;
  const rev = reviewed ? 1 : 0;

  if (isSqlite) {
    const stmt = sqliteDb.prepare(`
      INSERT INTO nodules (
        study_id, nodule_number, location, size_mm, risk_level, coordinates,
        slice_index, probability, doctor_assessment, notes, include_in_report,
        reviewed, all_slice_indices, concept_scores, center_voxel, mask_paths, detection_prob
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const res = stmt.run(
      study_id, nodule_number, location, size_mm, risk_level, coordStr,
      slice_index ?? null, probability ?? null, doctor_assessment ?? null,
      notes ?? null, incRep, rev, all_slice_indices ?? null,
      concept_scores ?? null, center_voxel ?? null, mask_paths ?? null, detection_prob ?? null
    );
    return Number(res.lastInsertRowid);
  } else {
    const sql = mssqlModule.default;
    const result = await pool.request()
      .input('study_id', sql.NVarChar, study_id)
      .input('nodule_number', sql.Int, nodule_number)
      .input('location', sql.NVarChar, location)
      .input('size_mm', sql.Float, size_mm)
      .input('risk_level', sql.NVarChar, risk_level)
      .input('coordinates', sql.NVarChar, coordStr)
      .input('slice_index', sql.Int, slice_index || null)
      .input('probability', sql.Float, probability || null)
      .input('doctor_assessment', sql.NVarChar, doctor_assessment || null)
      .input('notes', sql.NVarChar, notes || null)
      .input('include_in_report', sql.Bit, incRep)
      .input('reviewed', sql.Bit, rev)
      .input('all_slice_indices', sql.NVarChar, all_slice_indices || null)
      .input('concept_scores', sql.NVarChar, concept_scores || null)
      .input('center_voxel', sql.NVarChar, center_voxel || null)
      .input('mask_paths', sql.NVarChar, mask_paths || null)
      .input('detection_prob', sql.Float, detection_prob || null)
      .query(`
        INSERT INTO nodules (study_id, nodule_number, location, size_mm, risk_level, coordinates, slice_index, probability, doctor_assessment, notes, include_in_report, reviewed, all_slice_indices, concept_scores, center_voxel, mask_paths, detection_prob)
        OUTPUT INSERTED.id
        VALUES (@study_id, @nodule_number, @location, @size_mm, @risk_level, @coordinates, @slice_index, @probability, @doctor_assessment, @notes, @include_in_report, @reviewed, @all_slice_indices, @concept_scores, @center_voxel, @mask_paths, @detection_prob)
      `);
    return result.recordset[0].id;
  }
}

export async function getNodulesByStudy(studyId) {
  if (isSqlite) {
    return sqliteDb.prepare('SELECT * FROM nodules WHERE study_id = ? ORDER BY nodule_number').all(studyId);
  } else {
    const sql = mssqlModule.default;
    const result = await pool.request()
      .input('study_id', sql.NVarChar, studyId)
      .query('SELECT * FROM nodules WHERE study_id = @study_id ORDER BY nodule_number');
    return result.recordset;
  }
}

export async function updateNodule(noduleId, updateData) {
  const { location, size_mm, risk_level, slice_index, probability, doctor_assessment, notes, include_in_report, reviewed } = updateData;

  if (isSqlite) {
    const fields = [];
    const vals = [];
    if (location !== undefined) { fields.push('location = ?'); vals.push(location); }
    if (size_mm !== undefined) { fields.push('size_mm = ?'); vals.push(size_mm); }
    if (risk_level !== undefined) { fields.push('risk_level = ?'); vals.push(risk_level); }
    if (slice_index !== undefined) { fields.push('slice_index = ?'); vals.push(slice_index); }
    if (probability !== undefined) { fields.push('probability = ?'); vals.push(probability); }
    if (doctor_assessment !== undefined) { fields.push('doctor_assessment = ?'); vals.push(doctor_assessment); }
    if (notes !== undefined) { fields.push('notes = ?'); vals.push(notes); }
    if (include_in_report !== undefined) { fields.push('include_in_report = ?'); vals.push(include_in_report ? 1 : 0); }
    if (reviewed !== undefined) { fields.push('reviewed = ?'); vals.push(reviewed ? 1 : 0); }

    if (fields.length > 0) {
      vals.push(noduleId);
      sqliteDb.prepare(`UPDATE nodules SET ${fields.join(', ')} WHERE id = ?`).run(...vals);
    }
  } else {
    const sql = mssqlModule.default;
    const updates = [];
    const request = pool.request().input('id', sql.Int, noduleId);

    if (location !== undefined) { updates.push('location = @location'); request.input('location', sql.NVarChar, location); }
    if (size_mm !== undefined) { updates.push('size_mm = @size_mm'); request.input('size_mm', sql.Float, size_mm); }
    if (risk_level !== undefined) { updates.push('risk_level = @risk_level'); request.input('risk_level', sql.NVarChar, risk_level); }
    if (slice_index !== undefined) { updates.push('slice_index = @slice_index'); request.input('slice_index', sql.Int, slice_index); }
    if (probability !== undefined) { updates.push('probability = @probability'); request.input('probability', sql.Float, probability); }
    if (doctor_assessment !== undefined) { updates.push('doctor_assessment = @doctor_assessment'); request.input('doctor_assessment', sql.NVarChar, doctor_assessment); }
    if (notes !== undefined) { updates.push('notes = @notes'); request.input('notes', sql.NVarChar, notes); }
    if (include_in_report !== undefined) { updates.push('include_in_report = @include_in_report'); request.input('include_in_report', sql.Bit, include_in_report ? 1 : 0); }
    if (reviewed !== undefined) { updates.push('reviewed = @reviewed'); request.input('reviewed', sql.Bit, reviewed ? 1 : 0); }

    if (updates.length > 0) {
      await request.query(`UPDATE nodules SET ${updates.join(', ')} WHERE id = @id`);
    }
  }
}

export async function getNodule(noduleId) {
  if (isSqlite) {
    return sqliteDb.prepare('SELECT * FROM nodules WHERE id = ?').get(noduleId);
  } else {
    const sql = mssqlModule.default;
    const result = await pool.request()
      .input('id', sql.Int, noduleId)
      .query('SELECT * FROM nodules WHERE id = @id');
    return result.recordset[0];
  }
}

export async function deleteNodule(noduleId) {
  if (isSqlite) {
    const res = sqliteDb.prepare('DELETE FROM nodules WHERE id = ?').run(noduleId);
    return res.changes;
  } else {
    const sql = mssqlModule.default;
    const result = await pool.request()
      .input('id', sql.Int, noduleId)
      .query('DELETE FROM nodules WHERE id = @id');
    return result.rowsAffected[0];
  }
}

export async function deleteNodulesByStudy(studyId) {
  if (isSqlite) {
    const res = sqliteDb.prepare('DELETE FROM nodules WHERE study_id = ?').run(studyId);
    return res.changes;
  } else {
    const sql = mssqlModule.default;
    const result = await pool.request()
      .input('study_id', sql.NVarChar, studyId)
      .query('DELETE FROM nodules WHERE study_id = @study_id');
    return result.rowsAffected[0];
  }
}

// ==========================================
// User Operations
// ==========================================
export async function createUser(userData) {
  const { username, password, first_name, last_name, email, role } = userData;
  if (isSqlite) {
    const stmt = sqliteDb.prepare(`
      INSERT INTO users (username, password, first_name, last_name, email, role, status)
      VALUES (?, ?, ?, ?, ?, ?, 'Active')
    `);
    const res = stmt.run(username, password, first_name, last_name, email, role || 'Doctor');
    return Number(res.lastInsertRowid);
  } else {
    const sql = mssqlModule.default;
    const result = await pool.request()
      .input('username', sql.NVarChar, username)
      .input('password', sql.NVarChar, password)
      .input('first_name', sql.NVarChar, first_name)
      .input('last_name', sql.NVarChar, last_name)
      .input('email', sql.NVarChar, email)
      .input('role', sql.NVarChar, role || 'Doctor')
      .query(`
        INSERT INTO users (username, password, first_name, last_name, email, role, status)
        OUTPUT INSERTED.id
        VALUES (@username, @password, @first_name, @last_name, @email, @role, 'Active')
      `);
    return result.recordset[0].id;
  }
}

export async function getUser(userId) {
  if (isSqlite) {
    return sqliteDb.prepare('SELECT id, username, first_name, last_name, email, role, status, last_login, created_at FROM users WHERE id = ?').get(userId);
  } else {
    const sql = mssqlModule.default;
    const result = await pool.request()
      .input('id', sql.Int, userId)
      .query('SELECT id, username, first_name, last_name, email, role, status, last_login, created_at FROM users WHERE id = @id');
    return result.recordset[0];
  }
}

export async function getUserByUsername(username) {
  if (isSqlite) {
    return sqliteDb.prepare('SELECT * FROM users WHERE username = ?').get(username);
  } else {
    const sql = mssqlModule.default;
    const result = await pool.request()
      .input('username', sql.NVarChar, username)
      .query('SELECT * FROM users WHERE username = @username');
    return result.recordset[0];
  }
}

export async function getAllUsers() {
  if (isSqlite) {
    return sqliteDb.prepare('SELECT id, username, first_name, last_name, email, role, status, last_login, created_at FROM users ORDER BY created_at DESC').all();
  } else {
    const result = await pool.request()
      .query('SELECT id, username, first_name, last_name, email, role, status, last_login, created_at FROM users ORDER BY created_at DESC');
    return result.recordset;
  }
}

export async function updateUserStatus(userId, status) {
  if (isSqlite) {
    sqliteDb.prepare('UPDATE users SET status = ? WHERE id = ?').run(status, userId);
  } else {
    const sql = mssqlModule.default;
    await pool.request()
      .input('id', sql.Int, userId)
      .input('status', sql.NVarChar, status)
      .query('UPDATE users SET status = @status WHERE id = @id');
  }
}

export async function updateUserLastLogin(userId) {
  if (isSqlite) {
    sqliteDb.prepare("UPDATE users SET last_login = datetime('now') WHERE id = ?").run(userId);
  } else {
    const sql = mssqlModule.default;
    await pool.request()
      .input('id', sql.Int, userId)
      .query('UPDATE users SET last_login = GETDATE() WHERE id = @id');
  }
}

export async function deleteUser(userId) {
  if (isSqlite) {
    sqliteDb.prepare('DELETE FROM activity_logs WHERE user_id = ?').run(userId);
    sqliteDb.prepare('DELETE FROM users WHERE id = ?').run(userId);
  } else {
    const sql = mssqlModule.default;
    await pool.request().input('id', sql.Int, userId).query('DELETE FROM activity_logs WHERE user_id = @id');
    await pool.request().input('id', sql.Int, userId).query('DELETE FROM users WHERE id = @id');
  }
}

export async function updateUserProfile(userId, profileData) {
  const { first_name, last_name, email, specialization, department, hospital, license_number } = profileData;
  if (isSqlite) {
    sqliteDb.prepare(`
      UPDATE users SET 
        first_name = ?, last_name = ?, email = ?,
        specialization = ?, department = ?, hospital = ?, license_number = ?
      WHERE id = ?
    `).run(first_name, last_name, email, specialization || null, department || null, hospital || null, license_number || null, userId);

    return sqliteDb.prepare('SELECT id, username, first_name, last_name, email, role, specialization, department, hospital, license_number FROM users WHERE id = ?').get(userId);
  } else {
    const sql = mssqlModule.default;
    await pool.request()
      .input('id', sql.Int, userId)
      .input('first_name', sql.NVarChar, first_name)
      .input('last_name', sql.NVarChar, last_name)
      .input('email', sql.NVarChar, email)
      .input('specialization', sql.NVarChar, specialization || null)
      .input('department', sql.NVarChar, department || null)
      .input('hospital', sql.NVarChar, hospital || null)
      .input('license_number', sql.NVarChar, license_number || null)
      .query(`UPDATE users SET 
        first_name = @first_name, 
        last_name = @last_name, 
        email = @email,
        specialization = @specialization,
        department = @department,
        hospital = @hospital,
        license_number = @license_number
      WHERE id = @id`);

    const result = await pool.request()
      .input('id', sql.Int, userId)
      .query('SELECT id, username, first_name, last_name, email, role, specialization, department, hospital, license_number FROM users WHERE id = @id');
    return result.recordset[0];
  }
}

// ==========================================
// Dashboard & Stats
// ==========================================
export async function getDashboardStats() {
  if (isSqlite) {
    const row = sqliteDb.prepare(`
      SELECT 
        (SELECT COUNT(*) FROM users) as totalUsers,
        (SELECT COUNT(*) FROM users WHERE role = 'Doctor') as doctorCount,
        (SELECT COUNT(*) FROM users WHERE role = 'Admin') as adminCount,
        (SELECT COUNT(*) FROM patients) as totalPatients,
        (SELECT COUNT(*) FROM studies) as totalStudies,
        (SELECT COUNT(*) FROM studies WHERE status = 'completed') as completedStudies,
        (SELECT COUNT(*) FROM studies WHERE status = 'pending') as pendingStudies,
        (SELECT COUNT(*) FROM users WHERE last_login >= datetime('now', '-24 hours')) as last24hLogins
    `).get();
    return row;
  } else {
    const result = await pool.request().query(`
      SELECT 
        (SELECT COUNT(*) FROM users) as totalUsers,
        (SELECT COUNT(*) FROM users WHERE role = 'Doctor') as doctorCount,
        (SELECT COUNT(*) FROM users WHERE role = 'Admin') as adminCount,
        (SELECT COUNT(*) FROM patients) as totalPatients,
        (SELECT COUNT(*) FROM studies) as totalStudies,
        (SELECT COUNT(*) FROM studies WHERE status = 'completed') as completedStudies,
        (SELECT COUNT(*) FROM studies WHERE status = 'pending') as pendingStudies,
        (SELECT COUNT(*) FROM users WHERE last_login >= DATEADD(hour, -24, GETDATE())) as last24hLogins
    `);
    return result.recordset[0];
  }
}

export async function getUserStats() {
  if (isSqlite) {
    const row = sqliteDb.prepare(`
      SELECT 
        COUNT(*) as total,
        SUM(CASE WHEN role = 'Doctor' THEN 1 ELSE 0 END) as doctors,
        SUM(CASE WHEN role = 'Admin' THEN 1 ELSE 0 END) as admins,
        SUM(CASE WHEN status IN ('Active', 'Aktif') THEN 1 ELSE 0 END) as active,
        SUM(CASE WHEN status IN ('Inactive', 'Pasif') THEN 1 ELSE 0 END) as inactive
      FROM users
    `).get();
    return row;
  } else {
    const result = await pool.request().query(`
      SELECT 
        COUNT(*) as total,
        SUM(CASE WHEN role = 'Doctor' THEN 1 ELSE 0 END) as doctors,
        SUM(CASE WHEN role = 'Admin' THEN 1 ELSE 0 END) as admins,
        SUM(CASE WHEN status IN ('Active', 'Aktif') THEN 1 ELSE 0 END) as active,
        SUM(CASE WHEN status IN ('Inactive', 'Pasif') THEN 1 ELSE 0 END) as inactive
      FROM users
    `);
    return result.recordset[0];
  }
}

// ==========================================
// Activity Logs
// ==========================================
export async function createActivityLog(logData) {
  const { user_id, username, action, action_type, details } = logData;
  if (isSqlite) {
    const stmt = sqliteDb.prepare(`
      INSERT INTO activity_logs (user_id, username, action, action_type, details)
      VALUES (?, ?, ?, ?, ?)
    `);
    const res = stmt.run(user_id ?? null, username ?? null, action, action_type, details || '');
    return Number(res.lastInsertRowid);
  } else {
    const sql = mssqlModule.default;
    const result = await pool.request()
      .input('user_id', sql.Int, user_id)
      .input('username', sql.NVarChar, username)
      .input('action', sql.NVarChar, action)
      .input('action_type', sql.NVarChar, action_type)
      .input('details', sql.NVarChar, details || '')
      .query(`
        INSERT INTO activity_logs (user_id, username, action, action_type, details)
        OUTPUT INSERTED.id
        VALUES (@user_id, @username, @action, @action_type, @details)
      `);
    return result.recordset[0].id;
  }
}

export async function getActivityLogs(limit = 50) {
  if (isSqlite) {
    return sqliteDb.prepare('SELECT * FROM activity_logs ORDER BY created_at DESC LIMIT ?').all(limit);
  } else {
    const sql = mssqlModule.default;
    const result = await pool.request()
      .input('limit', sql.Int, limit)
      .query('SELECT TOP (@limit) * FROM activity_logs ORDER BY created_at DESC');
    return result.recordset;
  }
}

export async function getRecentActivityLogs(hours = 24) {
  if (isSqlite) {
    return sqliteDb.prepare(`
      SELECT * FROM activity_logs 
      WHERE created_at >= datetime('now', '-' || ? || ' hours')
      ORDER BY created_at DESC
    `).all(hours);
  } else {
    const sql = mssqlModule.default;
    const result = await pool.request()
      .input('hours', sql.Int, hours)
      .query(`
        SELECT * FROM activity_logs 
        WHERE created_at >= DATEADD(hour, -@hours, GETDATE())
        ORDER BY created_at DESC
      `);
    return result.recordset;
  }
}

// ==========================================
// Reports
// ==========================================
export async function createReport(reportData) {
  const { report_id, study_id, patient_id, patient_name, study_date, nodule_count, included_nodule_count, report_data, generated_by, generated_by_id } = reportData;
  if (isSqlite) {
    sqliteDb.prepare(`
      INSERT INTO reports (report_id, study_id, patient_id, patient_name, study_date, nodule_count, included_nodule_count, report_data, generated_by, generated_by_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(report_id, study_id, patient_id, patient_name ?? null, study_date ?? null, nodule_count ?? 0, included_nodule_count ?? 0, report_data ?? null, generated_by ?? null, generated_by_id ?? null);

    return sqliteDb.prepare('SELECT * FROM reports WHERE report_id = ?').get(report_id);
  } else {
    const sql = mssqlModule.default;
    const result = await pool.request()
      .input('report_id', sql.NVarChar, report_id)
      .input('study_id', sql.NVarChar, study_id)
      .input('patient_id', sql.NVarChar, patient_id)
      .input('patient_name', sql.NVarChar, patient_name)
      .input('study_date', sql.NVarChar, study_date)
      .input('nodule_count', sql.Int, nodule_count)
      .input('included_nodule_count', sql.Int, included_nodule_count)
      .input('report_data', sql.NVarChar, report_data)
      .input('generated_by', sql.NVarChar, generated_by)
      .input('generated_by_id', sql.Int, generated_by_id)
      .query(`
        INSERT INTO reports (report_id, study_id, patient_id, patient_name, study_date, nodule_count, included_nodule_count, report_data, generated_by, generated_by_id)
        OUTPUT INSERTED.*
        VALUES (@report_id, @study_id, @patient_id, @patient_name, @study_date, @nodule_count, @included_nodule_count, @report_data, @generated_by, @generated_by_id)
      `);
    return result.recordset[0];
  }
}

export async function getReport(report_id) {
  if (isSqlite) {
    return sqliteDb.prepare('SELECT * FROM reports WHERE report_id = ?').get(report_id);
  } else {
    const sql = mssqlModule.default;
    const result = await pool.request()
      .input('report_id', sql.NVarChar, report_id)
      .query('SELECT * FROM reports WHERE report_id = @report_id');
    return result.recordset[0];
  }
}

export async function getAllReports() {
  if (isSqlite) {
    return sqliteDb.prepare('SELECT * FROM reports ORDER BY created_at DESC').all();
  } else {
    const result = await pool.request().query('SELECT * FROM reports ORDER BY created_at DESC');
    return result.recordset;
  }
}

export async function getReportsByUser(generated_by_id) {
  if (isSqlite) {
    return sqliteDb.prepare('SELECT * FROM reports WHERE generated_by_id = ? ORDER BY created_at DESC').all(generated_by_id);
  } else {
    const sql = mssqlModule.default;
    const result = await pool.request()
      .input('generated_by_id', sql.Int, generated_by_id)
      .query('SELECT * FROM reports WHERE generated_by_id = @generated_by_id ORDER BY created_at DESC');
    return result.recordset;
  }
}

export async function deleteReport(report_id) {
  if (isSqlite) {
    const res = sqliteDb.prepare('DELETE FROM reports WHERE report_id = ?').run(report_id);
    return res.changes;
  } else {
    const sql = mssqlModule.default;
    const result = await pool.request()
      .input('report_id', sql.NVarChar, report_id)
      .query('DELETE FROM reports WHERE report_id = @report_id');
    return result.rowsAffected[0];
  }
}

export default {
  initDatabase,
  closeDatabase,
  getPool,
  createPatient,
  getPatient,
  getAllPatients,
  deletePatient,
  createStudy,
  getStudy,
  getAllStudies,
  updateStudyStatus,
  markStudyAsReviewed,
  deleteStudy,
  saveDicomFile,
  getDicomFilesByStudy,
  saveNodule,
  getNodulesByStudy,
  updateNodule,
  getNodule,
  deleteNodule,
  deleteNodulesByStudy,
  createUser,
  getUser,
  getUserByUsername,
  getAllUsers,
  updateUserStatus,
  updateUserLastLogin,
  updateUserProfile,
  deleteUser,
  getDashboardStats,
  getUserStats,
  createActivityLog,
  getActivityLogs,
  getRecentActivityLogs,
  createReport,
  getReport,
  getAllReports,
  getReportsByUser,
  deleteReport
};
