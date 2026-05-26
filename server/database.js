/**
 * Pure JSON file storage - no native dependencies, works on all platforms.
 * Data is stored in tracker-data.json in the same directory.
 */

const fs = require('fs');
const path = require('path');

const DATA_PATH = process.env.DB_PATH || path.join(__dirname, 'tracker-data.json');

// In-memory store (loaded from file on startup)
let store = { emails: {}, events: [] };

function loadStore() {
  try {
    if (fs.existsSync(DATA_PATH)) {
      const raw = fs.readFileSync(DATA_PATH, 'utf8');
      store = JSON.parse(raw);
      if (!store.emails) store.emails = {};
      if (!store.events) store.events = [];
    }
  } catch (e) {
    console.warn('[DB] Could not load store, starting fresh:', e.message);
    store = { emails: {}, events: [] };
  }
}

function saveStore() {
  try {
    fs.writeFileSync(DATA_PATH, JSON.stringify(store, null, 2), 'utf8');
  } catch (e) {
    console.error('[DB] Could not save store:', e.message);
  }
}

// Load on module init
loadStore();

// ── PUBLIC API ────────────────────────────────────────────────────────────────

function createEmail({ id, to_email, to_name, subject }) {
  store.emails[id] = {
    id,
    to_email,
    to_name: to_name || '',
    subject: subject || '',
    sent_at: Date.now(),
    open_count: 0,
    click_count: 0,
    last_opened: null,
    last_clicked: null,
  };
  saveStore();
  return id;
}

function logOpen(emailId, metadata = {}) {
  const now = Date.now();
  store.events.push({ email_id: emailId, type: 'open', timestamp: now, metadata });
  if (store.emails[emailId]) {
    store.emails[emailId].open_count += 1;
    store.emails[emailId].last_opened = now;
  }
  saveStore();
}

function logClick(emailId, linkId, metadata = {}) {
  const now = Date.now();
  store.events.push({ email_id: emailId, type: 'click', timestamp: now, metadata: { linkId, ...metadata } });
  if (store.emails[emailId]) {
    store.emails[emailId].click_count += 1;
    store.emails[emailId].last_clicked = now;
  }
  saveStore();
}

function getAllEmails() {
  return Object.values(store.emails).sort((a, b) => b.sent_at - a.sent_at);
}

function getEmailWithEvents(emailId) {
  const email = store.emails[emailId];
  if (!email) return null;
  const events = store.events
    .filter(e => e.email_id === emailId)
    .sort((a, b) => b.timestamp - a.timestamp);
  return { ...email, events };
}

function getLinkDestination(emailId, linkId) {
  const reg = store.events.find(
    e => e.email_id === emailId && e.type === 'link_registered' &&
    e.metadata && e.metadata.linkId === linkId
  );
  return reg ? reg.metadata.url : null;
}

function registerLink(emailId, linkId, url) {
  store.events.push({
    email_id: emailId,
    type: 'link_registered',
    timestamp: Date.now(),
    metadata: { linkId, url },
  });
  saveStore();
}

function getStats() {
  const emails = Object.values(store.emails);
  return {
    total: emails.length,
    opened: emails.filter(e => e.open_count > 0).length,
    clicked: emails.filter(e => e.click_count > 0).length,
    total_opens: emails.reduce((sum, e) => sum + e.open_count, 0),
  };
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
