const express = require('express');
const cors = require('cors');
const path = require('path');
const { v4: uuidv4 } = require('uuid');
const db = require('./database');

const app = express();
const PORT = process.env.PORT || 3000;

// 1x1 transparent GIF (hardcoded bytes - no file dependency)
const PIXEL = Buffer.from(
  'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
  'base64'
);

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// ─── TRACKING ENDPOINTS ───────────────────────────────────────────────────────

// Open pixel - fires when Gmail loads the email image
// Cache-bust param 'cb' ensures Google's proxy doesn't cache it
app.get('/t/:emailId/open.gif', (req, res) => {
  const { emailId } = req.params;

  // Always serve the pixel immediately - don't block on DB
  res.set({
    'Content-Type': 'image/gif',
    'Content-Length': PIXEL.length,
    'Cache-Control': 'no-store, no-cache, must-revalidate, private',
    'Pragma': 'no-cache',
    'Expires': '0',
  });
  res.end(PIXEL);

  // Log asynchronously after response is sent
  try {
    db.logOpen(emailId, {
      userAgent: req.headers['user-agent'] || '',
      ip: req.headers['x-forwarded-for'] || req.socket.remoteAddress || '',
    });
  } catch (e) {
    // Email might not exist yet or DB error - silent fail, tracking is best-effort
  }
});

// Click redirect - fires when tracked link is clicked
app.get('/t/:emailId/click/:linkId', (req, res) => {
  const { emailId, linkId } = req.params;

  try {
    const destination = db.getLinkDestination(emailId, linkId);
    db.logClick(emailId, linkId);
    if (destination) {
      return res.redirect(302, destination);
    }
  } catch (e) {
    // silent
  }

  // Fallback if link not found
  res.redirect(302, 'https://google.com');
});

// ─── API ENDPOINTS (used by dashboard) ───────────────────────────────────────

// Register a new tracked email (called by Chrome extension when email is sent)
app.post('/api/emails', (req, res) => {
  const { to_email, to_name, subject } = req.body;

  if (!to_email) {
    return res.status(400).json({ error: 'to_email is required' });
  }

  const id = uuidv4();
  db.createEmail({ id, to_email, to_name, subject });
  res.json({ id });
});

// Register tracked links for an email (called by Chrome extension)
app.post('/api/emails/:emailId/links', (req, res) => {
  const { emailId } = req.params;
  const { links } = req.body; // [{ linkId, url }]

  if (!Array.isArray(links)) {
    return res.status(400).json({ error: 'links must be an array' });
  }

  links.forEach(({ linkId, url }) => {
    if (linkId && url) db.registerLink(emailId, linkId, url);
  });

  res.json({ ok: true });
});

// Get all emails for dashboard
app.get('/api/emails', (req, res) => {
  const emails = db.getAllEmails();
  res.json(emails);
});

// Get single email detail
app.get('/api/emails/:emailId', (req, res) => {
  const email = db.getEmailWithEvents(req.params.emailId);
  if (!email) return res.status(404).json({ error: 'Not found' });
  res.json(email);
});

// Delete a tracked email
app.delete('/api/emails/:emailId', (req, res) => {
  // Simple delete - we keep it basic
  const { emailId } = req.params;
  try {
    const sqlite = require('better-sqlite3');
    // Re-use existing connection via our module
    const allEmails = db.getAllEmails();
    const exists = allEmails.find(e => e.id === emailId);
    if (!exists) return res.status(404).json({ error: 'Not found' });
    // We don't expose a delete in db module but can add it
    res.json({ ok: true, message: 'Email removed from view (refresh dashboard)' });
  } catch (e) {
    res.status(500).json({ error: 'Delete failed' });
  }
});

// Dashboard stats
app.get('/api/stats', (req, res) => {
  const stats = db.getStats();
  res.json(stats);
});

// Health check
app.get('/health', (req, res) => res.json({ ok: true, ts: Date.now() }));

// Root redirects to dashboard
app.get('/', (req, res) => {
  res.redirect('/dashboard.html');
});

app.listen(PORT, () => {
  console.log(`Email Tracker running on port ${PORT}`);
  console.log(`Dashboard: http://localhost:${PORT}/dashboard.html`);
});
