/**
 * Email Tracker - Gmail Content Script
 *
 * What this does:
 * 1. Watches for Gmail compose windows to open
 * 2. Injects a "Track" toggle button into the compose toolbar
 * 3. When the user clicks Send with tracking ON:
 *    - Registers the email with the tracking server (gets a unique ID)
 *    - Injects a 1x1 pixel into the email body
 *    - Optionally wraps links for click tracking
 */

(function () {
  'use strict';

  const STORAGE_KEY = 'emailtracker_server_url';
  const DEFAULT_SERVER = 'https://your-app.onrender.com'; // replaced in popup settings

  let serverUrl = DEFAULT_SERVER;

  // Load saved server URL
  chrome.storage.sync.get([STORAGE_KEY], (result) => {
    if (result[STORAGE_KEY]) serverUrl = result[STORAGE_KEY];
  });

  // Listen for storage changes (user updates URL in popup)
  chrome.storage.onChanged.addListener((changes) => {
    if (changes[STORAGE_KEY]) {
      serverUrl = changes[STORAGE_KEY].newValue;
    }
  });

  // ── COMPOSE WATCHER ──────────────────────────────────────────────────────────
  // Gmail is a SPA - composes appear/disappear dynamically so we use MutationObserver

  const composeObserver = new MutationObserver(() => {
    const composeWindows = document.querySelectorAll('[role="dialog"]');
    composeWindows.forEach(injectTrackButton);
  });

  composeObserver.observe(document.body, { childList: true, subtree: true });

  // Also check for existing compose windows on load
  document.querySelectorAll('[role="dialog"]').forEach(injectTrackButton);

  // Track which dialogs have already been injected to avoid duplicates
  const injectedDialogs = new WeakSet();

  function injectTrackButton(dialog) {
    if (injectedDialogs.has(dialog)) return;

    // Find the bottom toolbar where Send button is
    const toolbar = dialog.querySelector('[data-tooltip="More options"]')?.closest('tr, [role="toolbar"]')
      || dialog.querySelector('.btC')  // Gmail's send area class
      || dialog.querySelector('[gh="cm"]'); // another Gmail marker

    // Fallback: look for the send button itself
    const sendBtn = dialog.querySelector('[data-tooltip="Send"]')
      || dialog.querySelector('[aria-label="Send"]')
      || [...dialog.querySelectorAll('[role="button"]')]
          .find(el => el.getAttribute('data-tooltip') === 'Send' || el.innerText.trim() === 'Send');

    if (!sendBtn) return; // not a compose window or send btn not rendered yet

    injectedDialogs.add(dialog);

    // Create tracking toggle
    const trackBtn = document.createElement('div');
    trackBtn.id = 'et-track-btn-' + Date.now();
    trackBtn.setAttribute('data-tracking', 'false');
    trackBtn.style.cssText = `
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 6px 12px;
      margin-left: 8px;
      border-radius: 16px;
      cursor: pointer;
      font-size: 12px;
      font-weight: 500;
      font-family: 'Google Sans', Roboto, sans-serif;
      background: #f1f3f4;
      color: #5f6368;
      border: 1px solid #dadce0;
      transition: all 0.15s;
      user-select: none;
      vertical-align: middle;
    `;
    trackBtn.innerHTML = `<span style="font-size:14px">👁️</span> <span class="et-label">Track OFF</span>`;
    trackBtn.title = 'Click to enable open/click tracking for this email';

    trackBtn.addEventListener('click', () => {
      const isTracking = trackBtn.getAttribute('data-tracking') === 'true';
      trackBtn.setAttribute('data-tracking', isTracking ? 'false' : 'true');
      if (!isTracking) {
        // Turning ON
        trackBtn.style.background = '#e6f4ea';
        trackBtn.style.color = '#137333';
        trackBtn.style.borderColor = '#34a853';
        trackBtn.querySelector('.et-label').textContent = 'Track ON';
        trackBtn.title = 'Tracking enabled. Opens and clicks will be logged.';
      } else {
        // Turning OFF
        trackBtn.style.background = '#f1f3f4';
        trackBtn.style.color = '#5f6368';
        trackBtn.style.borderColor = '#dadce0';
        trackBtn.querySelector('.et-label').textContent = 'Track OFF';
        trackBtn.title = 'Click to enable tracking';
      }
    });

    // Insert next to send button
    const sendBtnParent = sendBtn.parentElement;
    if (sendBtnParent) {
      sendBtnParent.style.display = 'flex';
      sendBtnParent.style.alignItems = 'center';
      sendBtnParent.insertBefore(trackBtn, sendBtn.nextSibling);
    }

    // Intercept send - wait for the actual send click
    interceptSend(dialog, sendBtn, trackBtn);
  }

  // ── INTERCEPT SEND ───────────────────────────────────────────────────────────

  function interceptSend(dialog, sendBtn, trackBtn) {
    // We listen on the send button. If tracking is ON, we:
    // 1. Get compose data
    // 2. Register with server
    // 3. Inject pixel into body
    // 4. Then allow the send to happen

    // Use capture=true so we run before Gmail's own handler
    sendBtn.addEventListener('click', async (e) => {
      if (trackBtn.getAttribute('data-tracking') !== 'true') return; // tracking off, ignore

      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();

      const composeData = extractComposeData(dialog);

      // Update button to show it's working
      trackBtn.querySelector('.et-label').textContent = 'Registering...';
      trackBtn.style.color = '#b5800a';
      trackBtn.style.background = '#fef7e0';
      trackBtn.style.borderColor = '#f9ab00';

      try {
        // Register email with server
        const emailId = await registerEmail(composeData);

        // Inject pixel into compose body
        injectPixel(dialog, emailId);

        // Wrap links if any
        const links = wrapLinks(dialog, emailId);

        // Register those links with the server
        if (links.length > 0) {
          await registerLinks(emailId, links);
        }

        trackBtn.querySelector('.et-label').textContent = '✓ Tracked';
        trackBtn.style.color = '#137333';
        trackBtn.style.background = '#e6f4ea';
        trackBtn.style.borderColor = '#34a853';

      } catch (err) {
        console.error('[EmailTracker] Registration failed:', err);
        trackBtn.querySelector('.et-label').textContent = '⚠ Server offline';
        trackBtn.style.color = '#c5221f';
        // Still send even if tracking fails
      }

      // Wait a tick then re-trigger send
      setTimeout(() => {
        sendBtn.click();
      }, 150);

    }, true); // capture phase
  }

  // ── EXTRACT COMPOSE DATA ─────────────────────────────────────────────────────

  function extractComposeData(dialog) {
    // To field
    const toField = dialog.querySelector('[data-hovercard-id]')?.getAttribute('data-hovercard-id')
      || dialog.querySelector('[name="to"]')?.value
      || dialog.querySelector('.vO')?.innerText?.trim()
      || '';

    // To name (display name in Gmail's chips)
    const toName = dialog.querySelector('[data-hovercard-id]')?.innerText?.trim()
      || dialog.querySelector('.vN')?.innerText?.trim()
      || '';

    // Subject
    const subjectField = dialog.querySelector('[name="subjectbox"]')
      || dialog.querySelector('input[placeholder="Subject"]');
    const subject = subjectField?.value || '';

    return { to_email: toField, to_name: toName, subject };
  }

  // ── SERVER CALLS ─────────────────────────────────────────────────────────────

  async function registerEmail({ to_email, to_name, subject }) {
    const res = await fetch(`${serverUrl}/api/emails`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ to_email, to_name, subject }),
    });
    if (!res.ok) throw new Error('Server returned ' + res.status);
    const data = await res.json();
    return data.id;
  }

  async function registerLinks(emailId, links) {
    await fetch(`${serverUrl}/api/emails/${emailId}/links`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ links }),
    });
  }

  // ── PIXEL INJECTION ──────────────────────────────────────────────────────────

  function injectPixel(dialog, emailId) {
    // Find the compose body div
    const body = dialog.querySelector('[contenteditable="true"][g_editable="true"]')
      || dialog.querySelector('[aria-label="Message Body"]')
      || dialog.querySelector('[contenteditable="true"]');

    if (!body) {
      console.warn('[EmailTracker] Could not find compose body');
      return;
    }

    // Cache-bust with timestamp so Google proxy re-fetches each time
    const pixelUrl = `${serverUrl}/t/${emailId}/open.gif?cb=${Date.now()}`;

    // Insert pixel as last element - invisible 1x1
    const pixelImg = document.createElement('img');
    pixelImg.src = pixelUrl;
    pixelImg.width = 1;
    pixelImg.height = 1;
    pixelImg.style.cssText = 'width:1px;height:1px;display:block;border:0;margin:0;padding:0;';
    pixelImg.alt = '';
    pixelImg.setAttribute('data-et', 'pixel');

    body.appendChild(pixelImg);
  }

  // ── LINK WRAPPING ────────────────────────────────────────────────────────────

  function wrapLinks(dialog, emailId) {
    const body = dialog.querySelector('[contenteditable="true"][g_editable="true"]')
      || dialog.querySelector('[aria-label="Message Body"]')
      || dialog.querySelector('[contenteditable="true"]');

    if (!body) return [];

    const links = body.querySelectorAll('a[href]');
    const registered = [];
    let linkIdx = 0;

    links.forEach(link => {
      const originalUrl = link.href;

      // Skip tracking pixel and mailto/tel links
      if (
        originalUrl.includes(serverUrl) ||
        originalUrl.startsWith('mailto:') ||
        originalUrl.startsWith('tel:') ||
        link.getAttribute('data-et') === 'wrapped'
      ) return;

      const linkId = 'l' + linkIdx++;
      const trackUrl = `${serverUrl}/t/${emailId}/click/${linkId}`;

      link.href = trackUrl;
      link.setAttribute('data-et', 'wrapped');
      link.setAttribute('data-original-href', originalUrl);

      registered.push({ linkId, url: originalUrl });
    });

    return registered;
  }

})();
