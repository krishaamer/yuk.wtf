// Run with node --test tests/visit-analytics.test.mjs.
// The real Google script is never requested during these tests.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { randomUUID } from 'node:crypto';
import * as jsx from 'react/jsx-runtime';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const home = 'https://www.yuk.wtf/platform';
const key = 'haam-project-analytics-consent';
const browserKey = 'haam-project-analytics-client';
const source = fileURLToPath(new URL('../components/VisitAnalytics.tsx', import.meta.url));
const require = createRequire(import.meta.url);
const out = mkdtempSync(join(tmpdir(), 'visit-analytics-'));
let code;
try {
  execFileSync(process.execPath, [
    join(require.resolve('typescript/package.json'), '..', 'bin', 'tsc'), source, '--jsx', 'react-jsx', '--target', 'es2022',
    '--module', 'node16', '--strict', '--skipLibCheck', '--outDir', out,
  ], { cwd: out, stdio: 'inherit' });
  code = readFileSync(join(out, 'VisitAnalytics.js'), 'utf8');
} finally {
  rmSync(out, { recursive: true, force: true });
}

function mount({ href = home, framed = false, store = new Map(), blocked = false, navigator = {} } = {}) {
  const values = [];
  let index, effect;
  const react = {
    useState(initial) {
      const i = index++;
      if (!(i in values)) values[i] = initial;
      return [values[i], next => { values[i] = next; }];
    },
    useEffect(fn) { effect = fn; },
  };
  const handlers = new Map();
  const window = {
    addEventListener: (k, fn) => handlers.set(k, fn),
    removeEventListener: (k) => handlers.delete(k),
  };
  window.top = framed ? {} : window;
  const location = { href };
  const localStorage = blocked ? {} : {
    getItem: k => store.get(k), setItem: (k,v) => store.set(k,v), removeItem: k => store.delete(k),
  };
  const exports = {};
  runInNewContext(code, {
    exports, window, location, localStorage, navigator, crypto: { randomUUID }, HTMLIFrameElement: { prototype: { sandbox: '' } },
    require: name => ({ react, 'react/jsx-runtime': jsx })[name],
  });
  const render = () => { index = 0; return exports.default().props.children; };
  const frame = () => render().find(child => child?.type === 'iframe')?.props;
  assert.equal(frame(), undefined);
  const cleanup = effect();
  const click = label => render().find(child => child?.props?.children === label).props.onClick();
  return { frame, click, handlers, store, location, cleanup };
}

test('no tag on embedded, preview, query, hash, input or result URLs, even after consent', () => {
  for (const href of [home + '?source=private', home + '#section', 'https://www.yuk.wtf/', 'https://www.yuk.wtf/map', 'https://www.yuk.wtf/history',
    home.replace('https://', 'http://'), home.replace('www.', ''), 'https://preview.vercel.app/']) {
    const app = mount({ href, store: new Map([[key, 'granted']]) });
    app.click('Allow');
    assert.equal(app.frame(), undefined);
    assert.equal(app.store.has(browserKey), false);
  }
  assert.equal(mount({ framed: true, store: new Map([[key, 'granted']]) }).frame(), undefined);
});

test('one isolated landing page view after opt-in, no data leakage, and withdrawal across tabs', () => {
  const app = mount();
  assert.equal(app.frame(), undefined);
  assert.equal(app.store.size, 0);
  app.click('Allow');
  const f = app.frame();
  assert.equal(f.sandbox, 'allow-scripts');
  assert.equal(f.referrerPolicy, 'no-referrer');
  assert.match(f.srcDoc, /gtag\/js\?id=G-2JS9WPRSJB/);
  const window = {};
  runInNewContext(f.srcDoc.match(/<script>([\s\S]*?)<\/script>/)[1], { window });
  const events = window.dataLayer.map(args => Array.from(args));
  assert.equal(events.filter(([k,v]) => k === 'event' && v === 'page_view').length, 1);
  const config = events.find(([k]) => k === 'config')[2];
  assert.equal(config.page_location, home);
  assert.equal(config.page_referrer, '');
  assert.equal(config.send_page_view, false);
  assert.equal(config.allow_google_signals, false);
  assert.equal(config.client_id, app.store.get(browserKey));
  const other = mount({ store: app.store });
  assert.equal(other.frame().srcDoc, f.srcDoc);
  app.click('Decline');
  assert.equal(app.frame(), undefined);
  assert.equal(app.store.has(browserKey), false);
  other.handlers.get('storage')();
  assert.equal(other.frame(), undefined);
  app.cleanup();
  assert.equal(app.handlers.size, 0);
});

test('fails closed until explicit consent with blocked storage, invalid ID or altered URL', () => {
  const app = mount({ blocked: true });
  assert.equal(app.frame(), undefined);
  app.click('Allow');
  assert.ok(app.frame());
  app.click('Decline');
  assert.equal(app.frame(), undefined);
  const tampered = mount({ store: new Map([[key, 'granted'], [browserKey, 'STOLEN</script>']]) });
  assert.doesNotMatch(tampered.frame().srcDoc, /STOLEN/);
  tampered.location.href += '#private';
  tampered.handlers.get('hashchange')();
  assert.equal(tampered.frame(), undefined);
});

test('respects privacy signals and explicit refusal', () => {
  for (const navigator of [{ doNotTrack: '1' }, { globalPrivacyControl: true }]) {
    const app = mount({ navigator, store: new Map([[key, 'granted']]) });
    app.click('Allow');
    assert.equal(app.frame(), undefined);
    assert.equal(app.store.has(browserKey), false);
  }
  const declined = mount();
  declined.click('Decline');
  assert.equal(declined.frame(), undefined);
  assert.equal(declined.store.has(browserKey), false);
});
