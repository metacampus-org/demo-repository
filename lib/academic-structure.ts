import type Database from 'better-sqlite3'

/**
 * Campuses → departments → courses for the University Admin area.
 *
 * Schema version is tracked with SQLite's PRAGMA user_version:
 *   0 = original schema (transcripts, university_signups only)
 *   1 = adds campuses, departments, courses
 * Every statement is CREATE ... IF NOT EXISTS, so running this on any database
 * (new, old or already migrated) is safe and never touches existing rows.
 *
 * No delete for now: the app offers list, add and edit only (DELETE → 405).
 * The foreign keys still use ON DELETE RESTRICT, with PRAGMA foreign_keys = ON,
 * so a later delete feature can't orphan rows by accident.
 */

export const ACADEMIC_SCHEMA_VERSION = 1

const ACADEMIC_SCHEMA_SQL = `
  CREATE TABLE IF NOT EXISTS campuses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    code TEXT NOT NULL,
    location TEXT,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL
  );
  CREATE UNIQUE INDEX IF NOT EXISTS ux_campuses_code ON campuses(code COLLATE NOCASE);
  CREATE UNIQUE INDEX IF NOT EXISTS ux_campuses_name ON campuses(name COLLATE NOCASE);

  CREATE TABLE IF NOT EXISTS departments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    campusId INTEGER NOT NULL REFERENCES campuses(id) ON DELETE RESTRICT,
    name TEXT NOT NULL,
    code TEXT NOT NULL,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_departments_campus ON departments(campusId);
  CREATE UNIQUE INDEX IF NOT EXISTS ux_departments_campus_code ON departments(campusId, code COLLATE NOCASE);
  CREATE UNIQUE INDEX IF NOT EXISTS ux_departments_campus_name ON departments(campusId, name COLLATE NOCASE);

  CREATE TABLE IF NOT EXISTS courses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    departmentId INTEGER NOT NULL REFERENCES departments(id) ON DELETE RESTRICT,
    name TEXT NOT NULL,
    code TEXT NOT NULL,
    credits INTEGER,
    description TEXT,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_courses_department ON courses(departmentId);
  CREATE UNIQUE INDEX IF NOT EXISTS ux_courses_department_code ON courses(departmentId, code COLLATE NOCASE);
`

/** Idempotent migration: creates the academic tables and bumps user_version to 1. */
export function ensureAcademicSchema(db: Database.Database): void {
  db.pragma('foreign_keys = ON')
  const current = Number(db.pragma('user_version', { simple: true }) || 0)
  const migrate = db.transaction(() => {
    db.exec(ACADEMIC_SCHEMA_SQL)
    if (current < ACADEMIC_SCHEMA_VERSION) {
      db.pragma(`user_version = ${ACADEMIC_SCHEMA_VERSION}`)
    }
  })
  migrate()
}

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface Campus {
  id: number
  name: string
  code: string
  location: string | null
  createdAt: string
  updatedAt: string
  departmentCount?: number
}

export interface Department {
  id: number
  campusId: number
  campusName?: string
  name: string
  code: string
  createdAt: string
  updatedAt: string
  courseCount?: number
}

export interface AcademicCourse {
  id: number
  departmentId: number
  departmentName?: string
  campusId?: number
  name: string
  code: string
  credits: number | null
  description: string | null
  createdAt: string
  updatedAt: string
}

/** Error carrying the HTTP status the API should return. */
export class AcademicError extends Error {
  constructor(public status: number, message: string, public details?: Record<string, unknown>) {
    super(message)
    this.name = 'AcademicError'
  }
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

type Body = Record<string, unknown>

function asObject(body: unknown): Body {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new AcademicError(400, 'Request body must be a JSON object')
  }
  return body as Body
}

function reqString(body: Body, field: string, max: number, partial: boolean): string | undefined {
  const raw = body[field]
  if (raw === undefined) {
    if (partial) return undefined
    throw new AcademicError(400, `${field} is required`)
  }
  if (typeof raw !== 'string') throw new AcademicError(400, `${field} must be a string`)
  const v = raw.trim()
  if (!v) throw new AcademicError(400, `${field} is required`)
  if (v.length > max) throw new AcademicError(400, `${field} must be at most ${max} characters`)
  return v
}

const CODE_RE = /^[A-Za-z0-9][A-Za-z0-9 ._-]*$/

function reqCode(body: Body, partial: boolean): string | undefined {
  const v = reqString(body, 'code', 20, partial)
  if (v !== undefined && !CODE_RE.test(v)) {
    throw new AcademicError(400, 'code may only contain letters, numbers, spaces, dots, dashes and underscores')
  }
  return v
}

function optString(body: Body, field: string, max: number): string | null | undefined {
  const raw = body[field]
  if (raw === undefined) return undefined
  if (raw === null) return null
  if (typeof raw !== 'string') throw new AcademicError(400, `${field} must be a string`)
  const v = raw.trim()
  if (v.length > max) throw new AcademicError(400, `${field} must be at most ${max} characters`)
  return v || null
}

function optCredits(body: Body): number | null | undefined {
  const raw = body.credits
  if (raw === undefined) return undefined
  if (raw === null || raw === '') return null
  const n = typeof raw === 'string' ? Number(raw) : raw
  if (typeof n !== 'number' || !Number.isInteger(n) || n < 0 || n > 60) {
    throw new AcademicError(400, 'credits must be a whole number between 0 and 60')
  }
  return n
}

/** Parse a positive integer id (route param, query string or body field). */
export function parseId(raw: unknown, field = 'id'): number {
  const n = typeof raw === 'string' && /^\d+$/.test(raw.trim()) ? Number(raw) : raw
  if (typeof n !== 'number' || !Number.isSafeInteger(n) || n <= 0) {
    throw new AcademicError(400, `${field} must be a positive integer`)
  }
  return n
}

function rejectUnknown(body: Body, allowed: string[]): void {
  const extra = Object.keys(body).filter((k) => !allowed.includes(k))
  if (extra.length) throw new AcademicError(400, `Unknown field(s): ${extra.join(', ')}`)
}

function now(): string {
  return new Date().toISOString()
}

function translateConstraint(err: unknown, what: string): never {
  const code = (err as { code?: string })?.code || ''
  if (code === 'SQLITE_CONSTRAINT_UNIQUE') {
    throw new AcademicError(409, `${what} with that name or code already exists`)
  }
  if (code === 'SQLITE_CONSTRAINT_FOREIGNKEY') {
    throw new AcademicError(409, `${what} is still referenced by other records`)
  }
  throw err
}

// ---------------------------------------------------------------------------
// Repository
// ---------------------------------------------------------------------------

export class AcademicStructureRepo {
  constructor(private db: Database.Database) {}

  // Campuses ---------------------------------------------------------------

  listCampuses(): Campus[] {
    return this.db
      .prepare(
        `SELECT c.*, (SELECT COUNT(*) FROM departments d WHERE d.campusId = c.id) AS departmentCount
         FROM campuses c ORDER BY c.name COLLATE NOCASE`
      )
      .all() as Campus[]
  }

  getCampus(id: number): Campus {
    const row = this.db
      .prepare(
        `SELECT c.*, (SELECT COUNT(*) FROM departments d WHERE d.campusId = c.id) AS departmentCount
         FROM campuses c WHERE c.id = ?`
      )
      .get(id) as Campus | undefined
    if (!row) throw new AcademicError(404, `Campus ${id} not found`)
    return row
  }

  createCampus(input: unknown): Campus {
    const body = asObject(input)
    rejectUnknown(body, ['name', 'code', 'location'])
    const name = reqString(body, 'name', 120, false)!
    const code = reqCode(body, false)!
    const location = optString(body, 'location', 120) ?? null
    const ts = now()
    try {
      const r = this.db
        .prepare('INSERT INTO campuses (name, code, location, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?)')
        .run(name, code, location, ts, ts)
      return this.getCampus(Number(r.lastInsertRowid))
    } catch (e) {
      translateConstraint(e, 'A campus')
    }
  }

  updateCampus(id: number, input: unknown): Campus {
    const body = asObject(input)
    rejectUnknown(body, ['name', 'code', 'location'])
    const existing = this.getCampus(id)
    const name = reqString(body, 'name', 120, true) ?? existing.name
    const code = reqCode(body, true) ?? existing.code
    const loc = optString(body, 'location', 120)
    const location = loc === undefined ? existing.location : loc
    try {
      this.db
        .prepare('UPDATE campuses SET name = ?, code = ?, location = ?, updatedAt = ? WHERE id = ?')
        .run(name, code, location, now(), id)
    } catch (e) {
      translateConstraint(e, 'A campus')
    }
    return this.getCampus(id)
  }

  // Departments ------------------------------------------------------------

  private deptSelect = `SELECT d.*, c.name AS campusName,
      (SELECT COUNT(*) FROM courses k WHERE k.departmentId = d.id) AS courseCount
    FROM departments d JOIN campuses c ON c.id = d.campusId`

  listDepartments(campusId?: number): Department[] {
    if (campusId !== undefined) {
      this.getCampus(campusId)
      return this.db
        .prepare(`${this.deptSelect} WHERE d.campusId = ? ORDER BY d.name COLLATE NOCASE`)
        .all(campusId) as Department[]
    }
    return this.db
      .prepare(`${this.deptSelect} ORDER BY c.name COLLATE NOCASE, d.name COLLATE NOCASE`)
      .all() as Department[]
  }

  getDepartment(id: number): Department {
    const row = this.db.prepare(`${this.deptSelect} WHERE d.id = ?`).get(id) as Department | undefined
    if (!row) throw new AcademicError(404, `Department ${id} not found`)
    return row
  }

  createDepartment(input: unknown): Department {
    const body = asObject(input)
    rejectUnknown(body, ['campusId', 'name', 'code'])
    const campusId = parseId(body.campusId, 'campusId')
    const name = reqString(body, 'name', 120, false)!
    const code = reqCode(body, false)!
    this.getCampus(campusId)
    const ts = now()
    try {
      const r = this.db
        .prepare('INSERT INTO departments (campusId, name, code, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?)')
        .run(campusId, name, code, ts, ts)
      return this.getDepartment(Number(r.lastInsertRowid))
    } catch (e) {
      translateConstraint(e, 'A department on this campus')
    }
  }

  updateDepartment(id: number, input: unknown): Department {
    const body = asObject(input)
    rejectUnknown(body, ['campusId', 'name', 'code'])
    const existing = this.getDepartment(id)
    const campusId = body.campusId === undefined ? existing.campusId : parseId(body.campusId, 'campusId')
    if (campusId !== existing.campusId) this.getCampus(campusId)
    const name = reqString(body, 'name', 120, true) ?? existing.name
    const code = reqCode(body, true) ?? existing.code
    try {
      this.db
        .prepare('UPDATE departments SET campusId = ?, name = ?, code = ?, updatedAt = ? WHERE id = ?')
        .run(campusId, name, code, now(), id)
    } catch (e) {
      translateConstraint(e, 'A department on this campus')
    }
    return this.getDepartment(id)
  }

  // Courses ------------------------------------------------------------------

  private courseSelect = `SELECT k.*, d.name AS departmentName, d.campusId AS campusId
    FROM courses k JOIN departments d ON d.id = k.departmentId`

  listCourses(departmentId?: number): AcademicCourse[] {
    if (departmentId !== undefined) {
      this.getDepartment(departmentId)
      return this.db
        .prepare(`${this.courseSelect} WHERE k.departmentId = ? ORDER BY k.code COLLATE NOCASE`)
        .all(departmentId) as AcademicCourse[]
    }
    return this.db
      .prepare(`${this.courseSelect} ORDER BY d.name COLLATE NOCASE, k.code COLLATE NOCASE`)
      .all() as AcademicCourse[]
  }

  getCourse(id: number): AcademicCourse {
    const row = this.db.prepare(`${this.courseSelect} WHERE k.id = ?`).get(id) as AcademicCourse | undefined
    if (!row) throw new AcademicError(404, `Course ${id} not found`)
    return row
  }

  createCourse(input: unknown): AcademicCourse {
    const body = asObject(input)
    rejectUnknown(body, ['departmentId', 'name', 'code', 'credits', 'description'])
    const departmentId = parseId(body.departmentId, 'departmentId')
    const name = reqString(body, 'name', 160, false)!
    const code = reqCode(body, false)!
    const credits = optCredits(body) ?? null
    const description = optString(body, 'description', 1000) ?? null
    this.getDepartment(departmentId)
    const ts = now()
    try {
      const r = this.db
        .prepare(
          `INSERT INTO courses (departmentId, name, code, credits, description, createdAt, updatedAt)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        )
        .run(departmentId, name, code, credits, description, ts, ts)
      return this.getCourse(Number(r.lastInsertRowid))
    } catch (e) {
      translateConstraint(e, 'A course in this department')
    }
  }

  updateCourse(id: number, input: unknown): AcademicCourse {
    const body = asObject(input)
    rejectUnknown(body, ['departmentId', 'name', 'code', 'credits', 'description'])
    const existing = this.getCourse(id)
    const departmentId =
      body.departmentId === undefined ? existing.departmentId : parseId(body.departmentId, 'departmentId')
    if (departmentId !== existing.departmentId) this.getDepartment(departmentId)
    const name = reqString(body, 'name', 160, true) ?? existing.name
    const code = reqCode(body, true) ?? existing.code
    const cr = optCredits(body)
    const credits = cr === undefined ? existing.credits : cr
    const ds = optString(body, 'description', 1000)
    const description = ds === undefined ? existing.description : ds
    try {
      this.db
        .prepare(
          `UPDATE courses SET departmentId = ?, name = ?, code = ?, credits = ?, description = ?, updatedAt = ?
           WHERE id = ?`
        )
        .run(departmentId, name, code, credits, description, now(), id)
    } catch (e) {
      translateConstraint(e, 'A course in this department')
    }
    return this.getCourse(id)
  }

}
