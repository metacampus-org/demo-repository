-- Schema-only fixture of the SQLite database as created at commit eaad502a
-- (before the campuses/departments/courses migration), plus two FAKE rows.
-- Used by CI and local runs to rebuild an "old" database from scratch:
--   node scripts/fixtures/build-old-db.mjs /tmp/old.db
-- Never commit a real .db file; *.db stays gitignored.
-- All values below are fake test data. No real people, wallets or emails.

PRAGMA user_version = 0;

CREATE TABLE transcripts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  studentAddress TEXT UNIQUE NOT NULL,
  universityAddress TEXT NOT NULL,
  courses TEXT NOT NULL,
  hash TEXT NOT NULL,
  ipfs_cid TEXT,
  createdAt TEXT NOT NULL,
  updatedAt TEXT NOT NULL
);

CREATE TABLE university_signups (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  walletAddress TEXT,
  institutionName TEXT NOT NULL,
  contactName TEXT,
  contactTitle TEXT,
  contactEmail TEXT NOT NULL,
  contactPhone TEXT,
  institutionWebsite TEXT NOT NULL,
  verificationDocuments TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  submittedAt TEXT NOT NULL,
  reviewedAt TEXT,
  reviewedBy TEXT,
  rejectionReason TEXT
);

CREATE INDEX idx_transcripts_student ON transcripts(studentAddress);
CREATE INDEX idx_signups_wallet ON university_signups(walletAddress);
CREATE INDEX idx_signups_email ON university_signups(contactEmail);
CREATE INDEX idx_signups_status ON university_signups(status);

INSERT INTO transcripts (studentAddress, universityAddress, courses, hash, ipfs_cid, createdAt, updatedAt)
VALUES (
  'FAKESTUDENTADDRESSFORTESTSONLY0000000000000000000000000000',
  'FAKEUNIVERSITYADDRESSFORTESTSONLY000000000000000000000000',
  '[{"code":"TEST101","name":"Fixture Course","grade":"A","credits":3}]',
  'fixture-hash-0000000000000000000000000000000000000000000000000000',
  NULL,
  '2025-01-01T00:00:00.000Z',
  '2025-01-01T00:00:00.000Z'
);

INSERT INTO university_signups (walletAddress, institutionName, contactName, contactTitle, contactEmail, contactPhone, institutionWebsite, verificationDocuments, status, submittedAt)
VALUES (
  NULL,
  'Fixture University',
  'Test Registrar',
  'Registrar',
  'registrar@example.test',
  NULL,
  'https://example.test',
  NULL,
  'pending',
  '2025-01-01T00:00:00.000Z'
);
