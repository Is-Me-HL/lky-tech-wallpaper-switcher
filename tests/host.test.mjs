import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  ALLOWED_INTERVALS,
  DEFAULT_INTERVAL_MINUTES,
  MAX_UPLOAD_BYTES,
  ROUTE,
  apply,
  createHandler,
  detectImageFormat,
  parseNetworkUrl,
  resolveDataDir,
} from '../lib/index.js';

const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);
const JPEG_BYTES = Buffer.concat([
  Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]),
  Buffer.from('JFIF\0'),
  Buffer.alloc(32, 0x11),
  Buffer.from([0xff, 0xd9]),
]);
const WEBP_BYTES = Buffer.concat([
  Buffer.from('RIFF'),
  Buffer.from([0x20, 0x00, 0x00, 0x00]),
  Buffer.from('WEBPVP8 '),
  Buffer.alloc(24, 0x22),
]);

async function startServer(dataDir, options) {
  const errors = [];
  const handler = createHandler(dataDir, {
    reportError: (error) => errors.push(error),
    ...options,
  });
  const server = http.createServer((req, res) => {
    handler(req, res).catch((error) => {
      errors.push(error);
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;
  return {
    base,
    errors,
    handler,
    async close() {
      await new Promise((resolve) => {
        server.close(resolve);
        server.closeAllConnections?.();
      });
    },
  };
}

async function jsonRequest(url, init) {
  const response = await fetch(url, init);
  const body = await response.json();
  return { response, body };
}

async function withServer(fn) {
  const dataDir = await mkdtemp(join(tmpdir(), 'dsh-wallpaper-test-'));
  const server = await startServer(dataDir);
  try {
    await fn({ dataDir, server });
  } finally {
    await server.close();
    await rm(dataDir, { recursive: true, force: true });
  }
}

test('resolveDataDir honors DSH_HOME and falls back to ~/.dsh', () => {
  assert.equal(resolveDataDir({ DSH_HOME: '/custom/home' }), join('/custom/home', 'wallpaper-switcher'));
  assert.equal(resolveDataDir({ DSH_HOME: '   ' }), join(homedir(), '.dsh', 'wallpaper-switcher'));
  assert.equal(resolveDataDir({}), join(homedir(), '.dsh', 'wallpaper-switcher'));
});

test('parseNetworkUrl accepts only absolute http/https URLs', () => {
  assert.equal(parseNetworkUrl('  https://example.com/a.jpg#frag  ').href, 'https://example.com/a.jpg');
  assert.equal(parseNetworkUrl('http://example.com:8080/a.png?x=1#y').href, 'http://example.com:8080/a.png?x=1');
  for (const bad of ['', '   ', 'not a url', 'ftp://example.com/a.jpg', 'file:///etc/passwd', 'javascript:alert(1)', 'data:image/png;base64,AAAA', '//example.com/a.jpg', 'https://', null, 42]) {
    assert.throws(() => parseNetworkUrl(bad), (error) => error instanceof Error, `should reject ${String(bad)}`);
  }
  assert.throws(() => parseNetworkUrl('https://example.com/' + 'a'.repeat(5000)), /过长/);
});

test('detectImageFormat identifies accepted raster formats by signature only', () => {
  assert.deepEqual(detectImageFormat(PNG_1X1), { ext: '.png', mime: 'image/png' });
  assert.deepEqual(detectImageFormat(JPEG_BYTES), { ext: '.jpg', mime: 'image/jpeg' });
  assert.deepEqual(detectImageFormat(WEBP_BYTES), { ext: '.webp', mime: 'image/webp' });
  assert.equal(detectImageFormat(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>')), null);
  assert.equal(detectImageFormat(Buffer.from('GIF89a' + '0'.repeat(20))), null);
  assert.equal(detectImageFormat(Buffer.alloc(0)), null);
  assert.equal(detectImageFormat(null), null);
});

test('state route returns empty defaults and does not create files yet', async () => {
  await withServer(async ({ dataDir, server }) => {
    const { response, body } = await jsonRequest(`${server.base}${ROUTE}/api/state`);
    assert.equal(response.status, 200);
    assert.deepEqual(body, {
      items: [],
      currentId: null,
      autoRotate: false,
      intervalMinutes: DEFAULT_INTERVAL_MINUTES,
    });
    assert.equal(existsSync(join(dataDir, 'state.json')), false);
    assert.deepEqual(ALLOWED_INTERVALS, [1, 5, 10, 30, 60]);
  });
});

test('URL items: add, validate, deduplicate and persist', async () => {
  await withServer(async ({ dataDir, server }) => {
    const first = await jsonRequest(`${server.base}${ROUTE}/api/url`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url: ' https://cdn.example.com/photos/forest.png?w=1600#top ' }),
    });
    assert.equal(first.response.status, 200);
    assert.equal(first.body.item.type, 'url');
    assert.equal(first.body.item.name, 'forest.png');
    assert.equal(first.body.item.src, 'https://cdn.example.com/photos/forest.png?w=1600');
    assert.equal(first.body.state.currentId, first.body.item.id);
    assert.equal(first.body.state.items.length, 1);

    const id = first.body.item.id;

    for (const url of ['ftp://example.com/a.jpg', 'file:///tmp/a.jpg', 'javascript:alert(1)', 'hello', '']) {
      const bad = await jsonRequest(`${server.base}${ROUTE}/api/url`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ url }),
      });
      assert.equal(bad.response.status, 400, `rejects ${JSON.stringify(url)}`);
      assert.equal(typeof bad.body.error, 'string');
    }

    const duplicate = await jsonRequest(`${server.base}${ROUTE}/api/url`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url: 'https://cdn.example.com/photos/forest.png?w=1600#other' }),
    });
    assert.equal(duplicate.response.status, 409);

    const second = await jsonRequest(`${server.base}${ROUTE}/api/url`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url: 'http://images.example.org/abstract', name: '抽象图' }),
    });
    assert.equal(second.response.status, 200);
    assert.equal(second.body.item.name, '抽象图.jpg');
    assert.equal(second.body.state.items.length, 2);

    const stored = JSON.parse(await readFile(join(dataDir, 'state.json'), 'utf8'));
    assert.equal(stored.items[0].id, id);
    assert.equal(stored.items[0].url, 'https://cdn.example.com/photos/forest.png?w=1600');
    assert.equal(stored.currentId, second.body.item.id);
    assert.equal(JSON.stringify(stored).includes('data:image'), false);
  });
});

test('local image import stores validated files, serves them, and rejects bad input', async () => {
  await withServer(async ({ dataDir, server }) => {
    const upload = await fetch(
      `${server.base}${ROUTE}/api/local?select=1&name=${encodeURIComponent('我的 壁纸.png')}`,
      { method: 'POST', headers: { 'content-type': 'image/png' }, body: PNG_1X1 },
    );
    assert.equal(upload.status, 200);
    const uploaded = await upload.json();
    assert.equal(uploaded.item.type, 'local');
    assert.equal(uploaded.item.name, '我的 壁纸.png');
    assert.match(uploaded.item.src, /^\/dsh-wallpaper\/files\/[A-Za-z0-9-]+\.png$/);
    assert.equal(uploaded.state.currentId, uploaded.item.id);

    const fileResponse = await fetch(server.base + uploaded.item.src);
    assert.equal(fileResponse.status, 200);
    assert.equal(fileResponse.headers.get('content-type'), 'image/png');
    assert.equal(fileResponse.headers.get('x-content-type-options'), 'nosniff');
    assert.deepEqual(Buffer.from(await fileResponse.arrayBuffer()), PNG_1X1);

    const head = await fetch(server.base + uploaded.item.src, { method: 'HEAD' });
    assert.equal(head.status, 200);
    assert.equal(Number(head.headers.get('content-length')), PNG_1X1.length);

    // Extension comes from actual bytes, not the submitted filename.
    const mislabeled = await fetch(
      `${server.base}${ROUTE}/api/local?select=0&name=${encodeURIComponent('photo.png')}`,
      { method: 'POST', headers: { 'content-type': 'image/png' }, body: JPEG_BYTES },
    );
    assert.equal(mislabeled.status, 200);
    const mislabeledBody = await mislabeled.json();
    assert.equal(mislabeledBody.item.name, 'photo.jpg', 'label extension follows the detected bytes');
    assert.match(mislabeledBody.item.src, /\.jpg$/);
    assert.equal(mislabeledBody.state.currentId, uploaded.item.id, 'select=0 leaves current wallpaper alone');

    const webp = await fetch(
      `${server.base}${ROUTE}/api/local?select=0&name=${encodeURIComponent('../../bad\u0000name.webp')}`,
      { method: 'POST', headers: { 'content-type': 'image/webp' }, body: WEBP_BYTES },
    );
    assert.equal(webp.status, 200);
    const webpBody = await webp.json();
    assert.equal(webpBody.item.name, '.._.._bad name.webp');
    const servedWebp = await fetch(server.base + webpBody.item.src);
    assert.equal(servedWebp.headers.get('content-type'), 'image/webp');
    assert.deepEqual(Buffer.from(await servedWebp.arrayBuffer()), WEBP_BYTES);

    // Rejected payloads.
    const notImage = await fetch(`${server.base}${ROUTE}/api/local?name=evil.png`, {
      method: 'POST',
      headers: { 'content-type': 'image/png' },
      body: Buffer.from('<script>alert(1)</script>'),
    });
    assert.equal(notImage.status, 400);

    const gif = await fetch(`${server.base}${ROUTE}/api/local?name=anim.gif`, {
      method: 'POST',
      headers: { 'content-type': 'image/gif' },
      body: Buffer.from('GIF89a' + '0'.repeat(32)),
    });
    assert.equal(gif.status, 400);

    const empty = await fetch(`${server.base}${ROUTE}/api/local?name=empty.png`, {
      method: 'POST',
      headers: { 'content-type': 'image/png' },
      body: Buffer.alloc(0),
    });
    assert.equal(empty.status, 400);

    const wrongMethod = await fetch(`${server.base}${ROUTE}/api/local`);
    assert.equal(wrongMethod.status, 405);

    // Traversal-ish names and unknown files cannot read arbitrary data.
    for (const badFile of ['state.json', '..%2Fstate.json', 'nope.png', '.DS_Store']) {
      const attempt = await fetch(`${server.base}${ROUTE}/files/${badFile}`);
      assert.equal(attempt.status, 404, badFile);
    }

    // Files are actually on disk under the plugin data dir.
    const stored = JSON.parse(await readFile(join(dataDir, 'state.json'), 'utf8'));
    assert.equal(stored.items.length, 3);
    assert.ok(existsSync(join(dataDir, 'files', stored.items[0].file)));
  });
});

test('oversized local uploads are rejected with 413', async () => {
  await withServer(async ({ server }) => {
    const huge = Buffer.alloc(MAX_UPLOAD_BYTES + 1, 0x41);
    const response = await fetch(`${server.base}${ROUTE}/api/local?name=huge.png`, {
      method: 'POST',
      headers: { 'content-type': 'image/png' },
      body: huge,
    });
    assert.equal(response.status, 413);
    const body = await response.json();
    assert.match(body.error, /25 MB/);
  });
});

test('settings validate values, and delete cleans up files and selection', async () => {
  await withServer(async ({ dataDir, server }) => {
    const local = await (await fetch(`${server.base}${ROUTE}/api/local?name=one.png`, {
      method: 'POST',
      headers: { 'content-type': 'image/png' },
      body: PNG_1X1,
    })).json();
    const urlItem = await (await fetch(`${server.base}${ROUTE}/api/url`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url: 'https://example.com/two.jpg' }),
    })).json();
    assert.equal(urlItem.state.currentId, urlItem.item.id);

    const invalidInterval = await jsonRequest(`${server.base}${ROUTE}/api/settings`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ intervalMinutes: 15 }),
    });
    assert.equal(invalidInterval.response.status, 400);

    const invalidToggle = await jsonRequest(`${server.base}${ROUTE}/api/settings`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ autoRotate: 'yes' }),
    });
    assert.equal(invalidToggle.response.status, 400);

    const invalidId = await jsonRequest(`${server.base}${ROUTE}/api/settings`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ currentId: 'missing' }),
    });
    assert.equal(invalidId.response.status, 400);

    const configured = await jsonRequest(`${server.base}${ROUTE}/api/settings`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ intervalMinutes: 30, autoRotate: true, currentId: local.item.id }),
    });
    assert.equal(configured.response.status, 200);
    assert.equal(configured.body.autoRotate, true);
    assert.equal(configured.body.intervalMinutes, 30);
    assert.equal(configured.body.currentId, local.item.id);

    // Deleting the selected item selects its neighbour and removes the file.
    const localPath = join(dataDir, 'files', JSON.parse(await readFile(join(dataDir, 'state.json'), 'utf8')).items[0].file);
    assert.equal(existsSync(localPath), true);
    const deletedLocal = await jsonRequest(`${server.base}${ROUTE}/api/items/${encodeURIComponent(local.item.id)}`, { method: 'DELETE' });
    assert.equal(deletedLocal.response.status, 200);
    assert.equal(deletedLocal.body.state.items.length, 1);
    assert.equal(deletedLocal.body.state.currentId, urlItem.item.id);
    assert.equal(existsSync(localPath), false);
    const gone = await fetch(server.base + local.item.src);
    assert.equal(gone.status, 404);

    const missing = await jsonRequest(`${server.base}${ROUTE}/api/items/nope`, { method: 'DELETE' });
    assert.equal(missing.response.status, 404);

    // Restoring the default clears the selection and auto rotation.
    const restored = await jsonRequest(`${server.base}${ROUTE}/api/settings`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ currentId: null, autoRotate: false }),
    });
    assert.equal(restored.response.status, 200);
    assert.equal(restored.body.currentId, null);
    assert.equal(restored.body.autoRotate, false);

    const deletedUrl = await jsonRequest(`${server.base}${ROUTE}/api/items/${encodeURIComponent(urlItem.item.id)}`, { method: 'DELETE' });
    assert.equal(deletedUrl.response.status, 200);
    assert.deepEqual(deletedUrl.body.state.items, []);
    assert.equal(deletedUrl.body.state.currentId, null);

    const unknown = await fetch(`${server.base}${ROUTE}/api/nothing`);
    assert.equal(unknown.status, 404);
  });
});

test('state survives a fresh handler/server instance (simulated app restart)', async () => {
  await withServer(async ({ dataDir, server }) => {
    const local = await (await fetch(`${server.base}${ROUTE}/api/local?name=keep.png`, {
      method: 'POST',
      headers: { 'content-type': 'image/png' },
      body: PNG_1X1,
    })).json();
    const net = await (await fetch(`${server.base}${ROUTE}/api/url`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url: 'https://example.com/keep.jpg' }),
    })).json();
    await jsonRequest(`${server.base}${ROUTE}/api/settings`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ currentId: local.item.id, autoRotate: true, intervalMinutes: 5 }),
    });

    const restarted = await startServer(dataDir);
    try {
      const { body: state } = await jsonRequest(`${restarted.base}${ROUTE}/api/state`);
      assert.equal(state.items.length, 2);
      assert.equal(state.items[0].id, local.item.id);
      assert.equal(state.items[1].id, net.item.id);
      assert.equal(state.currentId, local.item.id);
      assert.equal(state.autoRotate, true);
      assert.equal(state.intervalMinutes, 5);

      const image = await fetch(restarted.base + state.items[0].src);
      assert.equal(image.status, 200);
      assert.deepEqual(Buffer.from(await image.arrayBuffer()), PNG_1X1);
    } finally {
      await restarted.close();
    }
  });
});

test('corrupt or hostile state.json is sanitized on read', async () => {
  await withServer(async ({ dataDir, server }) => {
    await writeFile(join(dataDir, 'state.json'), '{ not json', 'utf8');
    let state = (await jsonRequest(`${server.base}${ROUTE}/api/state`)).body;
    assert.deepEqual(state, { items: [], currentId: null, autoRotate: false, intervalMinutes: 10 });

    await writeFile(join(dataDir, 'state.json'), JSON.stringify({
      items: [
        { id: 'ok-url', type: 'url', name: 'ok', url: 'https://example.com/a.jpg', addedAt: 1 },
        { id: 'bad-proto', type: 'url', name: 'bad', url: 'javascript:alert(1)' },
        { id: 'traversal', type: 'local', name: 'x', file: '../../state.json' },
        { id: 'ok-url', type: 'url', name: 'dup', url: 'https://example.com/b.jpg' },
        { id: 'ok-local', type: 'local', name: 'local', file: 'abc-123.webp', size: 5, addedAt: 2 },
        null,
        { id: 'weird', type: 'video', name: 'v' },
      ],
      currentId: 'ok-local',
      autoRotate: 'yes',
      intervalMinutes: 999,
    }), 'utf8');
    state = (await jsonRequest(`${server.base}${ROUTE}/api/state`)).body;
    assert.equal(state.items.length, 2);
    assert.deepEqual(state.items.map((item) => item.id), ['ok-url', 'ok-local']);
    assert.equal(state.currentId, 'ok-local');
    assert.equal(state.autoRotate, false);
    assert.equal(state.intervalMinutes, 10);
  });
});

test('apply registers a prefix web route and removes it through the effect disposer', async () => {
  const oldHome = process.env.DSH_HOME;
  const tempHome = await mkdtemp(join(tmpdir(), 'dsh-home-test-'));
  process.env.DSH_HOME = tempHome;
  try {
    let route = null;
    let routeDisposed = false;
    let effectDisposer = null;
    let effectLabel = '';
    const ctx = {
      logger: { warn() {} },
      webServer: {
        register(candidate) {
          route = candidate;
          return () => { routeDisposed = true; };
        },
      },
      effect(callback, label) {
        effectLabel = label;
        effectDisposer = callback();
        return () => { if (typeof effectDisposer === 'function') effectDisposer(); };
      },
    };
    apply(ctx);
    assert.ok(route);
    assert.equal(route.kind, 'prefix');
    assert.equal(route.path, ROUTE);
    assert.equal(typeof route.handler, 'function');
    assert.match(effectLabel, /wallpaper-switcher/);
    assert.equal(routeDisposed, false);

    // The registered handler serves the plugin state from $DSH_HOME.
    const response = await route.handler({
      method: 'GET',
      url: `${ROUTE}/api/state`,
    }, {
      headersSent: false,
      writeHead(status, headers) { this.status = status; this.headers = headers; },
      end(body) { this.body = body; },
    });
    assert.equal(response, undefined);
    assert.equal(typeof effectDisposer, 'function');
    effectDisposer();
    assert.equal(routeDisposed, true);
    assert.equal(existsSync(join(tempHome, 'wallpaper-switcher')), false);
  } finally {
    if (oldHome === undefined) delete process.env.DSH_HOME;
    else process.env.DSH_HOME = oldHome;
    await rm(tempHome, { recursive: true, force: true });
  }
});
