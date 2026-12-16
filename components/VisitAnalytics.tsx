'use client';

import { useEffect, useState } from 'react';

// Only this public landing page may embed the tag. A sandbox without
// allow-same-origin isolates controls, app history, cookies and storage.
const home = 'https://www.yuk.wtf/platform';
const key = 'haam-project-analytics-consent';
type Choice = 'granted' | 'denied' | null;
const browserKey = 'haam-project-analytics-client';
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

// An opted-in browser has one random ID across visits. Never expose an
// arbitrary stored string to the frame, even when local storage is modified.
function browserId() {
  let value;
  try { value = localStorage.getItem(browserKey); } catch { /* Memory only. */ }
  if (value && uuid.test(value)) return value;
  const fresh = crypto.randomUUID();
  try { localStorage.setItem(browserKey, fresh); } catch { /* Memory only. */ }
  return fresh;
}

const documentSource = (clientId: string) => `<!doctype html>
<meta name="referrer" content="no-referrer">
<title>YUK.WTF Platform</title>
<script>
  const id = 'G-2JS9WPRSJB';
  window.dataLayer = [];
  function gtag() { window.dataLayer.push(arguments); }
  gtag('consent', 'default', {
    analytics_storage: 'denied', ad_storage: 'denied',
    ad_user_data: 'denied', ad_personalization: 'denied'
  });
  gtag('consent', 'update', { analytics_storage: 'granted' });
  gtag('js', new Date());
  gtag('config', id, {
    send_page_view: false, allow_google_signals: false,
    allow_ad_personalization_signals: false,
    client_id: '${clientId}', page_title: 'YUK.WTF Platform',
    page_location: '${home}', page_referrer: ''
  });
  gtag('event', 'page_view', { send_to: id });
</script>
<script async referrerpolicy="no-referrer"
  src="https://www.googletagmanager.com/gtag/js?id=G-2JS9WPRSJB"></script>`;

function eligible() {
  return window.top === window && location.href === home
    && navigator.doNotTrack !== '1'
    && !('globalPrivacyControl' in navigator && navigator.globalPrivacyControl === true)
    && typeof crypto.randomUUID === 'function' && 'sandbox' in HTMLIFrameElement.prototype;
}

export default function VisitAnalytics() {
  const [available, setAvailable] = useState(false);
  const [choice, setChoice] = useState<Choice>(null);
  const [client, setClient] = useState('');

  function apply(value: Choice) {
    setChoice(value);
    setClient(value === 'granted' ? browserId() : '');
  }

  useEffect(() => {
    function refresh() {
      const allowed = eligible();
      setAvailable(allowed);
      let value = null;
      if (allowed) {
        try { value = localStorage.getItem(key); } catch { /* No stored permission. */ }
      }
      apply(value === 'granted' || value === 'denied' ? value : null);
    }
    refresh();
    const events = ['storage', 'pageshow', 'popstate', 'hashchange'];
    for (const event of events) window.addEventListener(event, refresh);
    return () => {
      for (const event of events) window.removeEventListener(event, refresh);
    };
  }, []);

  function choose(value: Exclude<Choice, null>) {
    if (!eligible()) {
      setAvailable(false);
      return;
    }
    try { localStorage.setItem(key, value); } catch {
      try { localStorage.removeItem(key); } catch { /* Use this page only. */ }
    }
    if (value === 'denied') {
      try { localStorage.removeItem(browserKey); } catch { /* Storage blocked. */ }
    }
    apply(value);
  }

  const button = {
    color: 'inherit', background: 'transparent', border: '1px solid currentColor',
    borderRadius: '6px', minHeight: 44, padding: '0.5rem 1rem', cursor: 'pointer', font: 'inherit',
  };
  return (
    <details hidden={!available} style={{ paddingBlock: '1rem', fontSize: '0.875rem', lineHeight: 1.5 }}>
      <summary style={{ cursor: 'pointer', paddingBlock: '0.75rem' }}>Analytics preferences</summary>
      <p style={{ marginBlock: '0.5rem' }}>
        Allow Google Analytics to count visits to this page? Allow saves a random browser ID.
        Decline removes the ID and stops tracking. Uploads, locations and reports stay separate.
      </p>
      <button type="button" style={button} aria-pressed={choice === 'granted'}
        onClick={() => choose('granted')}>Allow</button>{' '}
      <button type="button" style={button} aria-pressed={choice === 'denied'}
        onClick={() => choose('denied')}>Decline</button>{' '}
      <span role="status">{choice === 'granted' ? 'Allowed' : choice === 'denied' ? 'Declined' : ''}</span>
      {available && choice === 'granted' && client && (
        <iframe hidden title="Page analytics" sandbox="allow-scripts"
          referrerPolicy="no-referrer" srcDoc={documentSource(client)} />
      )}
    </details>
  );
}
