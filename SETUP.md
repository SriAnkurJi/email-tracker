# Email Tracker - Setup Guide

## Overview

Three components working together:
1. **Tracking Server** (Node.js on Render) - logs opens and clicks
2. **Dashboard** - live view of all tracked emails
3. **Chrome Extension** - injects tracking into Gmail compose

---

## Step 1 - Deploy the Server to Render

1. Create a free account at **render.com**
2. Create a new GitHub repo (or use an existing one) and push the `email-tracker/` folder to it
3. In Render: click **New > Blueprint** and connect your repo
4. Render will read `render.yaml` and deploy automatically
5. Once deployed, you get a URL like: `https://email-tracker-xxxx.onrender.com`
6. Test it by visiting: `https://your-url.onrender.com/health`
   - Should return: `{"ok":true}`

**Note:** Render free tier spins down after 15 minutes of inactivity (first request takes ~30s to wake up). For always-on tracking, upgrade to the $7/mo Starter plan or use Railway.app instead.

---

## Step 2 - Install the Chrome Extension

1. Open Chrome and go to: `chrome://extensions`
2. Turn on **Developer Mode** (toggle in top right)
3. Click **Load unpacked**
4. Select the `chrome-extension/` folder from this project
5. The extension icon should appear in your Chrome toolbar

---

## Step 3 - Configure the Extension

1. Click the extension icon in your toolbar
2. Paste your Render URL into the **Tracking Server URL** field
   - Example: `https://email-tracker-xxxx.onrender.com`
3. Click **Save Settings**
4. Click **Test Connection** - should say "Connected!"

---

## Step 4 - Send Your First Tracked Email

1. Go to **mail.google.com** and compose a new email
2. You should see a **"Track OFF"** button appear in the compose toolbar (near the Send button)
3. Click it to turn tracking **ON** (it turns green)
4. Fill in To, Subject, body as normal
5. Hit Send - the extension will register the email and inject the tracking pixel automatically

---

## Step 5 - View Your Dashboard

1. Click the extension icon and click **Open Dashboard**
2. Or visit: `https://your-url.onrender.com/dashboard.html`
3. The dashboard auto-refreshes every 30 seconds

---

## How Tracking Works

**Open tracking:** A 1x1 invisible pixel image is embedded at the bottom of your email. When Gmail loads it, the server logs an open event with the timestamp.

**Click tracking:** Any links you paste into the email body get wrapped in a redirect URL. When the recipient clicks, they go through your server (which logs the click) and then to the real destination. They never notice.

**Gmail's Image Proxy:** Gmail routes images through Google's servers, so:
- Opens ARE tracked correctly (Google fetches it when the email is opened)
- You won't see the recipient's real IP or location (you'll see Google's proxy IP)
- First load may trigger slightly before the person actually reads - subsequent opens are accurate

---

## Troubleshooting

**"Track OFF" button not appearing in Gmail:**
- Make sure the extension is loaded and enabled at `chrome://extensions`
- Refresh Gmail (full reload, not just navigating)
- Check browser console for errors (F12 > Console, filter by the extension)

**Tracking pixel not firing / opens not logging:**
- Check the Render dashboard to confirm your server is running
- Verify the server URL saved in the extension popup is correct (no trailing slash)
- Some email clients block images by default - nothing you can do about that

**Server taking too long to respond:**
- Render free tier sleeps after inactivity. First request of the day takes ~30s.
- Send a warmup request by visiting your `/health` URL before sending emails

---

## File Structure

```
email-tracker/
├── server/
│   ├── index.js          Express server + API routes
│   ├── database.js       SQLite helpers
│   ├── package.json
│   └── public/
│       └── dashboard.html  Live tracking dashboard
├── chrome-extension/
│   ├── manifest.json
│   ├── content.js        Gmail injection script
│   └── popup.html        Extension settings popup
└── render.yaml           Render deployment config
```
