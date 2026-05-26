const Database = require('better-sqlite3');
const path = require('path');

const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'tracker.db');

let db;

function getDb() {
  if (!db) {
    db = new Database(DB_PATH);
    db.pragma('journal_mode = WAL');
    initSchema();
  }
  return db;
}

function initSchema() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS emails (
      id          TEXT PRIMARY KEY,
      to_email    TEXT NOT NULL,
      to_name     TEXT DEFAULT '',
      subject     TEXT DEFAULT '',
      sent_at     INTEGER NOT NULL,
      open_count  INTEGER DEFAULT 0,
      click_count INTEGER DEFAULT 0,
      last_opened INTEGER,
      last_clicked INTEGER
    );

    CREATE TABLE IF NOT EXISTS events (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      email_id   TEXT NOT NULL,
      type       TEXT NOT NULL,
      timestamp  INTEGER NOT NULL,
      metadata   TEXT DEFAULT '{}',
      FOREIGN KEY (email_id) REFERENCES emails(id)
    );
  `);
}

// Create a new tracked email record
function createEmail({ id, to_email, to_name, subject }) {
  const db = getDb();
  const stmt = db.prepare(`
    INSERT INTO emails (id, to_email, to_name, subject, sent_at)
    VALUES (?, ?, ?, ?, ?)
  `);
  stmt.run(id, to_email, to_name || '', subject || '', Date.now());
  return id;
}

// Log an open event
function logOpen(emailId, metadata = {}) {
  const db = getDb();
  const now = Date.now();
  db.prepare(`
    INSERT INTO events (email_id, type, timestamp, metadata)
    VALUES (?, 'open', ?, ?)
  `).run(emailId, now, JSON.stringify(metadata));

  db.prepare(`
    UPDATE emails
    SET open_count = open_count + 1, last_opened = ?
    WHERE id = ?
  `).run(now, emailId);
}

// Log a click event
function logClick(emailId, linkId, metadata = {}) {
  const db = getDb();
  const now = Date.now();
  db.prepare(`
    INSERT INTO events (email_id, type, timestamp, metadata)
    VALUES (?, 'click', ?, ?)
  `).run(emailId, now, JSON.stringify({ linkId, ...metadata }));

  db.prepare(`
    UPDATE emails
    SET click_count = click_count + 1, last_clicked = ?
    WHERE id = ?
  `).run(now, emailId);
}

// Get all emails for dashboard (newest first)
function getAllEmails() {
  const db = getDb();
  return db.prepare(`
    SELECT * FROM emails ORDER BY sent_at DESC
  `).all();
}

// Get single email with its events
function getEmailWithEvents(emailId) {
  const db = getDb();
  const email = db.prepare('SELECT * FROM emails WHERE id = ?').get(emailId);
  if (!email) return null;
  const events = db.prepare(`
    SELECT * FROM events WHERE email_id = ? ORDER BY timestamp DESC
  `).all(emailId);
  return { ...email, events };
}

// Get link destination for click redirect
function getLinkDestination(emailId, linkId) {
  const db = getDb();
  const row = db.prepare(`
    SELECT metadata FROM events
    WHERE email_id = ? AND type = 'link_registered' AND json_extract(metadata, '$.linkId') = ?
    LIMIT 1
  `).get(emailId, linkId);
  if (!row) return null;
  try {
    return JSON.parse(row.metadata).url;
  } catch {
    return null;
  }
}

// Register a link (called when extension registers tracked links)
function registerLink(emailId, linkId, url) {
  const db = getDb();
  db.prepare(`
    INSERT INTO events (email_id, type, timestamp, metadata)
    VALUES (?, 'link_registered', ?, ?)
  `).run(emailId, Date.now(), JSON.stringify({ linkId, url }));
}

// Dashboard stats summary
function getStats() {
  const db = getDb();
  const total = db.prepare('SELECT COUNT(*) as count FROM emails').get().count;
  const opened = db.prepare('SELECT COUNT(*) as count FROM emails WHERE open_count > 0').get().count;
  const clicked = db.prepare('SELECT COUNT(*) as count FROM emails WHERE click_count > 0').get().count;
  const total_opens = db.prepare('SELECT COALESCE(SUM(open_count), 0) as s FROM emails').get().s;
  return { total, opened, clicked, total_opens };
}

module.exports = {
  createEmail,
  logOpen,
  logClick,
  getAllEmails,
  getEmailWithEvents,
  getLinkDestination,
  registerLink,
  getStats,
};
