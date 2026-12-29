import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import vm from 'node:vm';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ROUTE, createHandler } from '../lib/index.js';

const CLIENT_PATH = new URL('../lib/client.js', import.meta.url);
const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

// ---------------------------------------------------------------------------
// Tiny DOM used by the prebuilt browser bundle.
// ---------------------------------------------------------------------------

class FakeElement {
  constructor(tagName) {
    this.tagName = String(tagName).toUpperCase();
    this.childNodes = [];
    this.parentNode = null;
    this.attributes = Object.create(null);
    this.listeners = Object.create(null);
    this.id = '';
    this.className = '';
    this.textContent = '';
    const classes = new Set();
    this.classList = {
      add: (name) => { classes.add(name); },
      remove: (name) => { classes.delete(name); },
      contains: (name) => classes.has(name),
    };
  }

  get firstChild() {
    return this.childNodes[0] || null;
  }

  appendChild(child) {
    return this.insertAt(child, this.childNodes.length);
  }

  prepend(child) {
    return this.insertAt(child, 0);
  }

  insertAt(child, index) {
    if (child.parentNode) child.parentNode.removeChild(child);
    child.parentNode = this;
    this.childNodes.splice(index, 0, child);
    return child;
  }

  removeChild(child) {
    const index = this.childNodes.indexOf(child);
    if (index >= 0) {
      this.childNodes.splice(index, 1);
      child.parentNode = null;
    }
    return child;
  }

  remove() {
    if (this.parentNode) this.parentNode.removeChild(this);
  }

  setAttribute(name, value) {
    this.attributes[String(name)] = String(value);
  }

  getAttribute(name) {
    return Object.prototype.hasOwnProperty.call(this.attributes, String(name))
      ? this.attributes[String(name)]
      : null;
  }

  hasAttribute(name) {
    return Object.prototype.hasOwnProperty.call(this.attributes, String(name));
  }

  removeAttribute(name) {
    delete this.attributes[String(name)];
  }

  contains(node) {
    let current = node;
    while (current) {
      if (current === this) return true;
      current = current.parentNode;
    }
    return false;
  }

  addEventListener(type, listener) {
    (this.listeners[type] || (this.listeners[type] = [])).push(listener);
  }
}

function findElementById(node, id) {
  if (node.id === id) return node;
  for (const child of node.childNodes) {
    const found = findElementById(child, id);
    if (found) return found;
  }
  return null;
}

function createFakeDocument() {
  const head = new FakeElement('head');
  const body = new FakeElement('body');
  const root = new FakeElement('div');
  root.id = 'root';
  body.appendChild(root);
  return {
    head,
    body,
    createElement(tagName) {
      return new FakeElement(tagName);
    },
    getElementById(id) {
      return findElementById(head, id) || findElementById(body, id);
    },
  };
}

// ---------------------------------------------------------------------------
// Mini React runtime: enough hooks and element resolution to mount the panel.
// ---------------------------------------------------------------------------

function createMiniReact() {
  let hooks = [];
  let hookIndex = 0;
  let rootComponent = null;
  let currentTree = null;
  let mounted = false;
  let scheduled = false;
  let rendering = false;

  function renderRoot() {
    scheduled = false;
    hookIndex = 0;
    rendering = true;
    let tree;
    try {
      tree = rootComponent();
    } finally {
      rendering = false;
    }
    currentTree = tree;
    // Effects run after the render and only once (all effects in the page use []).
    for (let i = 0; i < hooks.length; i += 1) {
      const hook = hooks[i];
      if (hook && hook.effect && !hook.effectRan) {
        hook.effectRan = true;
        const cleanup = hook.effect();
        hook.cleanup = typeof cleanup === 'function' ? cleanup : null;
      }
    }
  }

  function scheduleRender() {
    if (scheduled || !mounted) return;
    scheduled = true;
    queueMicrotask(() => {
      if (!mounted) return;
      renderRoot();
    });
  }

  const React = {
    createElement(type, props, ...children) {
      const nextProps = Object.assign({}, props || {});
      if (children.length === 1) nextProps.children = children[0];
      else if (children.length > 1) nextProps.children = children;
      return { type, props: nextProps };
    },
    useState(initial) {
      const index = hookIndex;
      hookIndex += 1;
      if (!Object.prototype.hasOwnProperty.call(hooks, index)) {
        hooks[index] = { value: typeof initial === 'function' ? initial() : initial };
      }
      const hook = hooks[index];
      const setValue = (next) => {
        const value = typeof next === 'function' ? next(hook.value) : next;
        if (Object.is(value, hook.value)) return;
        hook.value = value;
        scheduleRender();
      };
      return [hook.value, setValue];
    },
    useEffect(effect, deps) {
      const index = hookIndex;
      hookIndex += 1;
      if (!Object.prototype.hasOwnProperty.call(hooks, index)) {
        hooks[index] = { effect, effectRan: false, cleanup: null };
      }
    },
    useRef(initial) {
      const index = hookIndex;
      hookIndex += 1;
      if (!Object.prototype.hasOwnProperty.call(hooks, index)) {
        hooks[index] = { current: initial };
      }
      return hooks[index];
    },
  };

  return {
    React,
    mount(component) {
      rootComponent = component;
      hooks = [];
      mounted = true;
      renderRoot();
      return {
        getTree() {
          return currentTree;
        },
        unmount() {
          mounted = false;
          for (const hook of hooks) {
            if (hook && typeof hook.cleanup === 'function') hook.cleanup();
          }
          hooks = [];
          currentTree = null;
        },
      };
    },
    get rendering() {
      return rendering;
    },
  };
}

function resolveNode(node) {
  if (node === null || node === undefined || typeof node === 'boolean') return null;
  if (Array.isArray(node)) {
    const result = [];
    for (const item of node) {
      const resolved = resolveNode(item);
      if (Array.isArray(resolved)) result.push(...resolved);
      else if (resolved !== null) result.push(resolved);
    }
    return result;
  }
  if (typeof node !== 'object') return node;
  if (typeof node.type === 'function') return resolveNode(node.type(node.props));
  return node;
}

function flatten(root) {
  const result = [];
  const visit = (node) => {
    const resolved = resolveNode(node);
    if (resolved === null) return;
    if (Array.isArray(resolved)) {
      resolved.forEach(visit);
      return;
    }
    if (typeof resolved !== 'object') return;
    result.push(resolved);
    if (resolved.props && resolved.props.children !== undefined) visit(resolved.props.children);
  };
  visit(root);
  return result;
}

function findOne(tree, predicate, label) {
  const found = flatten(tree).find(predicate);
  if (!found) throw new Error(`element not found: ${label || 'unknown'}`);
  return found;
}

function textOf(tree) {
  const parts = [];
  const visit = (node) => {
    const resolved = resolveNode(node);
    if (resolved === null) return;
    if (Array.isArray(resolved)) {
      resolved.forEach(visit);
      return;
    }
    if (typeof resolved === 'string' || typeof resolved === 'number') {
      parts.push(String(resolved));
      return;
    }
    if (typeof resolved === 'object' && resolved.props && resolved.props.children !== undefined) {
      visit(resolved.props.children);
    }
  };
  visit(tree);
  return parts.join(' ');
}

function byAriaLabel(tree, label) {
  return findOne(tree, (node) => node.props && node.props['aria-label'] === label, label);
}

// ---------------------------------------------------------------------------
// Harness: real host HTTP server + prebuilt client bundle inside a VM.
// ---------------------------------------------------------------------------

async function startHost(dataDir, options = {}) {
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
  return {
    base: `http://127.0.0.1:${port}`,
    errors,
    async close() {
      await new Promise((resolve) => {
        server.close(resolve);
        server.closeAllConnections?.();
      });
    },
  };
}

async function hostState(host) {
  const response = await fetch(`${host.base}${ROUTE}/api/state`);
  assert.equal(response.status, 200);
  return response.json();
}

async function flush(times = 8) {
  for (let i = 0; i < times; i += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
}

/** Poll until an async UI/host condition holds (real localhost round trips). */
async function waitFor(check, label, timeoutMs = 3000) {
  const startedAt = Date.now();
  let lastError = null;
  while (Date.now() - startedAt < timeoutMs) {
    try {
      const result = await check();
      if (result) {
        await flush(4);
        return result;
      }
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error(`waitFor timed out: ${label}${lastError ? ` (${lastError.message})` : ''}`);
}

async function loadBundle(env) {
  const source = await readFile(CLIENT_PATH, 'utf8');
  let definition = null;
  const context = vm.createContext({
    console,
    URL,
    window: {
      location: { href: 'http://localhost/' },
      __ModuleLoader__: {
        load(candidate) {
          definition = candidate;
        },
      },
    },
    document: env.document,
    fetch: env.fetch,
    Image: env.Image,
    setTimeout: env.setTimeout,
    clearTimeout: env.clearTimeout,
    requestAnimationFrame(callback) {
      callback(16);
      return 1;
    },
  });
  vm.runInContext(source, context, { filename: 'lib/client.js' });
  assert.ok(definition, 'window.__ModuleLoader__.load was called');
  assert.equal(definition.id, 'lky-tech-wallpaper-switcher');
  assert.equal(typeof definition.factory, 'function');
  const client = definition.factory((request) => {
    if (request === 'react') return env.React;
    throw new Error(`unexpected require: ${request}`);
  });
  return { client, context };
}

function createSlotsContext() {
  const effects = [];
  const slotInjections = [];
  const registrations = [];
  const ctx = {
    effect(callback, label) {
      const dispose = callback();
      effects.push({ label, dispose });
      return () => {
        if (typeof dispose === 'function') dispose();
      };
    },
    slots: {
      inject(slotName, callback) {
        slotInjections.push({ slotName, callback });
        const dispose = callback();
        return () => {
          if (typeof dispose === 'function') dispose();
        };
      },
      register(options, component) {
        const entry = { options, component, disposed: false };
        registrations.push(entry);
        return () => {
          entry.disposed = true;
        };
      },
    },
  };
  return { ctx, effects, slotInjections, registrations };
}

function createHarnessEnv(host, options = {}) {
  const failSrcs = new Set(options.failSrcs || []);
  const images = [];
  const timers = new Map();
  const clearedTimers = [];
  let nextTimerId = 1;
  let nextImageId = 1;

  class FakeImage {
    constructor() {
      this.id = nextImageId;
      nextImageId += 1;
      this.onload = null;
      this.onerror = null;
      this.className = '';
      this.parentNode = null;
      this._src = '';
      const classes = new Set();
      this.classList = {
        add: (name) => { classes.add(name); },
        contains: (name) => classes.has(name),
      };
      images.push(this);
    }

    get src() {
      return this._src;
    }

    set src(value) {
      this._src = value;
      const self = this;
      queueMicrotask(async () => {
        try {
          if (failSrcs.has(value)) throw new Error('simulated image failure');
          if (typeof value === 'string' && value.startsWith(ROUTE + '/')) {
            const response = await fetch(host.base + value);
            if (!response.ok) throw new Error(`image HTTP ${response.status}`);
            const bytes = Buffer.from(await response.arrayBuffer());
            if (bytes.length === 0) throw new Error('empty image');
          }
          if (self.onload) self.onload();
        } catch (error) {
          if (self.onerror) self.onerror(error);
        }
      });
    }
  }

  const fetchCalls = [];
  async function clientFetch(input, init) {
    fetchCalls.push({ input, method: (init && init.method) || 'GET', init });
    return fetch(host.base + input, init);
  }

  function fakeSetTimeout(callback, delay) {
    const id = nextTimerId;
    nextTimerId += 1;
    timers.set(id, { callback, delay, cleared: false });
    return id;
  }

  function fakeClearTimeout(id) {
    const timer = timers.get(id);
    if (timer) {
      timer.cleared = true;
      clearedTimers.push(id);
      timers.delete(id);
    }
  }

  return {
    failSrcs,
    images,
    timers,
    clearedTimers,
    fetchCalls,
    document: createFakeDocument(),
    fetch: clientFetch,
    Image: FakeImage,
    setTimeout: fakeSetTimeout,
    clearTimeout: fakeClearTimeout,
  };
}

function localFile(name, bytes) {
  return {
    name,
    type: 'image/png',
    size: bytes.length,
    async arrayBuffer() {
      return new Uint8Array(bytes).buffer;
    },
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

test('client bundle exports the expected plugin face and registers main + sidebar slots', async () => {
  const host = { base: 'http://127.0.0.1:1' };
  const env = createHarnessEnv(host);
  env.fetch = async (input) => {
    if (String(input).endsWith('/api/state')) {
      return { ok: true, status: 200, async text() { return JSON.stringify({ items: [], currentId: null, autoRotate: false, intervalMinutes: 10 }); } };
    }
    throw new Error('unexpected fetch ' + input);
  };
  const mini = createMiniReact();
  env.React = mini.React;
  const { client } = await loadBundle(env);
  assert.equal(client.name, 'wallpaper-switcher');
  assert.deepEqual(Array.from(client.inject), ['slots']);
  assert.equal(typeof client.apply, 'function');

  const slots = createSlotsContext();
  client.apply(slots.ctx);
  assert.deepEqual(slots.slotInjections.map((item) => item.slotName), ['main', 'sidebar.panellist']);
  assert.equal(slots.registrations.length, 2);

  const main = slots.registrations[0];
  assert.equal(main.options.name, 'main');
  assert.equal(main.options.key, 'wallpaper');
  assert.equal(typeof main.component, 'function');
  assert.equal(main.options.inject, undefined);
  assert.equal(main.options.children, undefined);

  const sidebar = slots.registrations[1];
  assert.equal(sidebar.options.name, 'sidebar.panellist');
  assert.equal(sidebar.options.id, 'wallpaper');
  assert.equal(sidebar.options.order, 1);
  assert.equal(sidebar.options.label(), '桌面背景');
  assert.equal(typeof sidebar.component, 'function');

  // The sidebar icon renders an inline SVG at the size the sidebar asks for.
  const icon = resolveNode(sidebar.component({ size: 20, active: true }));
  assert.equal(icon.type, 'svg');
  assert.equal(icon.props.width, 20);
  assert.equal(icon.props.height, 20);
  assert.equal(icon.props['aria-hidden'], true);
  const svgChildren = flatten(icon.props.children).map((child) => child.type);
  assert.ok(svgChildren.includes('rect'));
  assert.ok(svgChildren.includes('circle'));
  assert.ok(svgChildren.includes('path'));

  // A single background-layer effect owns the DOM and cleans up on dispose.
  assert.equal(slots.effects.length, 1);
  assert.match(slots.effects[0].label, /background layer/);
  assert.equal(env.document.body.getAttribute('data-dsh-wallpaper'), null);
  assert.ok(env.document.getElementById('dsh-wallpaper-layer'));
  assert.ok(env.document.getElementById('dsh-wallpaper-style'));
  slots.effects[0].dispose();
  assert.equal(env.document.getElementById('dsh-wallpaper-layer'), null);
  assert.equal(env.document.getElementById('dsh-wallpaper-style'), null);
  assert.equal(env.document.body.getAttribute('data-dsh-wallpaper'), null);
  assert.equal(env.document.body.childNodes.length, 1);
  assert.equal(env.document.body.firstChild.id, 'root');
});

test('full UI flow: add URL/local, switch, auto-rotate, failure placeholder, delete, restore default', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'dsh-wallpaper-client-test-'));
  const host = await startHost(dataDir);
  const mini = createMiniReact();
  const env = createHarnessEnv(host, { failSrcs: ['https://broken.example/missing.jpg'] });
  env.React = mini.React;
  try {
    const { client } = await loadBundle(env);
    const slots = createSlotsContext();
    client.apply(slots.ctx);
    await flush();

    const mainReg = slots.registrations.find((entry) => entry.options.name === 'main');
    const sidebarReg = slots.registrations.find((entry) => entry.options.name === 'sidebar.panellist');
    assert.ok(mainReg);
    assert.ok(sidebarReg);

    const page = mini.mount(mainReg.component);
    await waitFor(() => textOf(page.getTree()).includes('还没有壁纸'), 'empty state rendered');

    // --- Loading + mounted empty state ------------------------------------
    assert.ok(env.fetchCalls.some((call) => call.input === ROUTE + '/api/state'));
    let tree = page.getTree();
    let text = textOf(tree);
    assert.match(text, /桌面背景/);
    assert.match(text, /还没有壁纸/);
    assert.match(text, /默认背景/);
    assert.equal(env.document.body.getAttribute('data-dsh-wallpaper'), null);
    assert.equal(env.timers.size, 0);
    const style = env.document.getElementById('dsh-wallpaper-style');
    assert.ok(style.textContent.includes('body[data-dsh-wallpaper="on"]'));
    assert.ok(style.textContent.includes('.dsh-wp-page'));
    assert.ok(style.textContent.includes('[data-dsh-wallpaper="on"] > #dsh-wallpaper-layer::after'));

    // --- Add a network image via the URL form -----------------------------
    const urlInput = byAriaLabel(tree, '网络图片地址');
    urlInput.props.onChange({ target: { value: ' https://cdn.example.com/photos/hills.png?w=600#frag ' } });
    await flush(2);
    tree = page.getTree();
    const form = findOne(tree, (node) => node.type === 'form', 'url form');
    await form.props.onSubmit({ preventDefault() {} });
    await waitFor(async () => (await hostState(host)).items.length === 1, 'URL item persisted');
    await waitFor(() => textOf(page.getTree()).includes('使用中'), 'URL wallpaper applied in UI');

    let state = await hostState(host);
    assert.equal(state.items.length, 1);
    assert.equal(state.items[0].type, 'url');
    assert.equal(state.items[0].name, 'hills.png');
    assert.equal(state.items[0].src, 'https://cdn.example.com/photos/hills.png?w=600');
    assert.equal(state.currentId, state.items[0].id);
    const urlItemId = state.items[0].id;

    // Background painted and panel shows the active item.
    assert.equal(env.document.body.getAttribute('data-dsh-wallpaper'), 'on');
    let layer = env.document.getElementById('dsh-wallpaper-layer');
    assert.equal(env.document.body.firstChild, layer);
    assert.equal(layer.childNodes.length, 1);
    assert.equal(layer.childNodes[0].src, 'https://cdn.example.com/photos/hills.png?w=600');
    assert.equal(layer.childNodes[0].classList.contains('is-loaded'), true);
    tree = page.getTree();
    text = textOf(tree);
    assert.match(text, /hills\.png/);
    assert.match(text, /使用中/);
    assert.match(text, /2 张|1 张/);
    assert.match(text, /1 张/);

    // --- Add a local image through the hidden multi-file input ------------
    const fileInput = findOne(tree, (node) => node.type === 'input' && node.props.type === 'file', 'file input');
    assert.equal(fileInput.props.multiple, true);
    assert.match(fileInput.props.accept, /image\/jpeg/);
    assert.match(fileInput.props.accept, /image\/png/);
    assert.match(fileInput.props.accept, /image\/webp/);
    fileInput.props.onChange({
      target: {
        files: [localFile('桌面壁纸.png', PNG_1X1), localFile('notes.txt', Buffer.from('not an image'))],
        value: 'C:\\fakepath\\desktop.png',
      },
    });
    await waitFor(async () => (await hostState(host)).items.length === 2, 'local image persisted');
    await waitFor(() => textOf(page.getTree()).includes('桌面壁纸.png'), 'local image listed in UI');

    state = await hostState(host);
    assert.equal(state.items.length, 2);
    const localItem = state.items[1];
    assert.equal(localItem.type, 'local');
    assert.equal(localItem.name, '桌面壁纸.png');
    assert.match(localItem.src, /^\/dsh-wallpaper\/files\/[A-Za-z0-9-]+\.png$/);
    assert.equal(state.currentId, localItem.id, 'last successfully added file becomes current');
    assert.equal(existsSync(join(dataDir, 'files', localItem.src.split('/').pop())), true);
    assert.equal((await stat(join(dataDir, 'files', localItem.src.split('/').pop()))).size, PNG_1X1.length);

    tree = page.getTree();
    text = textOf(tree);
    assert.match(text, /其他|notes\.txt/);
    assert.match(text, /notes\.txt/);
    assert.match(text, /notes\.txt：仅支持 JPG、PNG、WebP 格式的图片/);
    assert.match(text, /2 张/);
    layer = env.document.getElementById('dsh-wallpaper-layer');
    assert.equal(layer.childNodes.length, 1);
    assert.equal(layer.childNodes[0].src, localItem.src);
    assert.equal(env.document.body.getAttribute('data-dsh-wallpaper'), 'on');

    // --- Click the URL tile to switch back immediately ---------------------
    const useUrl = byAriaLabel(tree, '使用壁纸：hills.png');
    useUrl.props.onClick({});
    await waitFor(async () => (await hostState(host)).currentId === urlItemId, 'switched back to URL item');
    await waitFor(() => {
      const current = env.document.getElementById('dsh-wallpaper-layer').childNodes[0];
      return current && current.src === 'https://cdn.example.com/photos/hills.png?w=600' && current.classList.contains('is-loaded');
    }, 'URL background painted');
    state = await hostState(host);
    assert.equal(state.currentId, urlItemId);
    layer = env.document.getElementById('dsh-wallpaper-layer');
    assert.equal(layer.childNodes[0].src, 'https://cdn.example.com/photos/hills.png?w=600');

    // Clicking the already active tile makes no settings request.
    tree = page.getTree();
    const settingsPostCountBefore = env.fetchCalls.filter((call) => call.input === ROUTE + '/api/settings').length;
    byAriaLabel(tree, '当前壁纸：hills.png').props.onClick({});
    await flush();
    assert.equal(
      env.fetchCalls.filter((call) => call.input === ROUTE + '/api/settings').length,
      settingsPostCountBefore,
    );

    // --- Auto rotation: default off; toggle on; change interval; tick ------
    tree = page.getTree();
    const autoSwitch = byAriaLabel(tree, '自动轮换');
    assert.equal(autoSwitch.props.role, 'switch');
    assert.equal(autoSwitch.props['aria-checked'], 'false');
    assert.equal(env.timers.size, 0);

    autoSwitch.props.onClick({});
    await waitFor(async () => (await hostState(host)).autoRotate === true, 'auto rotation enabled');
    await waitFor(() => env.timers.size === 1, 'rotation timer scheduled');
    state = await hostState(host);
    assert.equal(state.autoRotate, true);
    assert.equal(state.intervalMinutes, 10);
    assert.equal(env.timers.size, 1);
    let [timerId, timer] = Array.from(env.timers.entries())[0];
    assert.equal(timer.delay, 10 * 60 * 1000);

    tree = page.getTree();
    const intervalSelect = byAriaLabel(tree, '自动轮换间隔');
    assert.equal(intervalSelect.props.value, 10);
    assert.deepEqual(
      flatten(intervalSelect.props.children).map((option) => option.props.children),
      ['1 分钟', '5 分钟', '10 分钟', '30 分钟', '1 小时'],
    );
    intervalSelect.props.onChange({ target: { value: '30' } });
    await waitFor(async () => (await hostState(host)).intervalMinutes === 30, 'interval updated');
    await waitFor(() => env.timers.size === 1 && Array.from(env.timers.values())[0].delay === 30 * 60 * 1000, 'timer rescheduled');
    state = await hostState(host);
    assert.equal(state.intervalMinutes, 30);
    assert.equal(env.clearedTimers.includes(timerId), true);
    assert.equal(env.timers.size, 1);
    [timerId, timer] = Array.from(env.timers.entries())[0];
    assert.equal(timer.delay, 30 * 60 * 1000);

    // Tick: rotates from URL item to the next item (local), then reschedules.
    // A fired timer is no longer pending, so remove it before invoking it.
    env.timers.delete(timerId);
    timer.callback();
    await waitFor(async () => (await hostState(host)).currentId === localItem.id, 'rotation switched item');
    await waitFor(() => {
      const current = env.document.getElementById('dsh-wallpaper-layer').childNodes[0];
      return current && current.src === localItem.src && current.classList.contains('is-loaded');
    }, 'rotated background painted');
    await waitFor(() => env.timers.size === 1, 'next rotation scheduled');
    state = await hostState(host);
    assert.equal(state.currentId, localItem.id);
    layer = env.document.getElementById('dsh-wallpaper-layer');
    assert.equal(layer.childNodes[0].src, localItem.src);
    assert.equal(env.timers.size, 1);
    assert.equal(Array.from(env.timers.values())[0].delay, 30 * 60 * 1000);

    // Toggle off clears the timer.
    tree = page.getTree();
    byAriaLabel(tree, '自动轮换').props.onClick({});
    await waitFor(async () => (await hostState(host)).autoRotate === false, 'auto rotation disabled');
    await waitFor(() => env.timers.size === 0, 'rotation timer cleared');
    state = await hostState(host);
    assert.equal(state.autoRotate, false);
    assert.equal(env.timers.size, 0);

    // --- A failing network URL shows an error placeholder and a banner,
    //     restores the native background, and leaves other wallpapers usable.
    tree = page.getTree();
    const badInput = byAriaLabel(tree, '网络图片地址');
    badInput.props.onChange({ target: { value: 'https://broken.example/missing.jpg' } });
    await flush(2);
    tree = page.getTree();
    await findOne(tree, (node) => node.type === 'form', 'url form').props.onSubmit({ preventDefault() {} });
    await waitFor(async () => (await hostState(host)).items.length === 3, 'broken URL item persisted');
    await waitFor(() => textOf(page.getTree()).includes('当前背景加载失败') || env.document.body.hasAttribute('data-dsh-wallpaper'), 'broken URL attempted');
    await waitFor(() => env.document.body.hasAttribute('data-dsh-wallpaper') === false && textOf(page.getTree()).includes('当前背景加载失败'), 'failed background restored native look');

    state = await hostState(host);
    assert.equal(state.items.length, 3);
    const badItem = state.items[2];
    assert.equal(badItem.src, 'https://broken.example/missing.jpg');
    assert.equal(state.currentId, badItem.id);
    assert.equal(env.document.body.hasAttribute('data-dsh-wallpaper'), false, 'native look restored after background load failure');
    layer = env.document.getElementById('dsh-wallpaper-layer');
    assert.equal(layer.childNodes.length, 0);

    tree = page.getTree();
    // The broken item's thumbnail is already replaced by a placeholder once
    // its background decode fails; a separate thumbnail error event keeps it.
    assert.equal(
      flatten(tree).some((node) => node.type === 'img' && node.props.src === 'https://broken.example/missing.jpg'),
      false,
      'failed thumbnail is replaced by a placeholder',
    );
    text = textOf(tree);
    assert.match(text, /当前背景加载失败/);
    assert.match(text, /无法加载该网络图片/);
    assert.match(text, /加载失败/);
    assert.match(text, /3 张/);
    assert.equal(
      flatten(tree).some((node) => node.type === 'img' && node.props.src === 'https://broken.example/missing.jpg'),
      false,
      'failed thumbnail is replaced by a placeholder',
    );

    // Other wallpapers remain clickable and recover the background.
    const otherTile = byAriaLabel(tree, '使用壁纸：桌面壁纸.png');
    otherTile.props.onClick({});
    await waitFor(async () => (await hostState(host)).currentId === localItem.id, 'switched away from broken item');
    await waitFor(() => {
      const current = env.document.getElementById('dsh-wallpaper-layer').childNodes[0];
      return env.document.body.getAttribute('data-dsh-wallpaper') === 'on' && current && current.src === localItem.src && current.classList.contains('is-loaded');
    }, 'healthy background painted');
    state = await hostState(host);
    assert.equal(state.currentId, localItem.id);
    assert.equal(env.document.body.getAttribute('data-dsh-wallpaper'), 'on');
    layer = env.document.getElementById('dsh-wallpaper-layer');
    assert.equal(layer.childNodes[0].src, localItem.src);
    tree = page.getTree();
    text = textOf(tree);
    assert.doesNotMatch(text, /当前背景加载失败/);
    assert.match(text, /无法加载该网络图片|加载失败/); // the broken item's tile keeps its placeholder

    // --- Delete the broken URL item ----------------------------------------
    const deleteBad = byAriaLabel(tree, '删除 missing.jpg');
    deleteBad.props.onClick({ stopPropagation() {} });
    await waitFor(async () => (await hostState(host)).items.length === 2, 'broken item deleted');
    await waitFor(() => !textOf(page.getTree()).includes('missing.jpg'), 'broken item removed from UI');
    state = await hostState(host);
    assert.equal(state.items.length, 2);
    assert.equal(state.items.some((item) => item.id === badItem.id), false);
    tree = page.getTree();
    assert.equal(textOf(tree).includes('missing.jpg'), false);

    // --- Restore the default background ------------------------------------
    tree = page.getTree();
    const restore = findOne(
      tree,
      (node) => node.type === 'button' && textOf(node).includes('恢复默认'),
      'restore default button',
    );
    restore.props.onClick({});
    await waitFor(async () => (await hostState(host)).currentId === null, 'default restored');
    await waitFor(() => textOf(page.getTree()).includes('默认背景') && !textOf(page.getTree()).includes('使用中'), 'default state rendered');
    state = await hostState(host);
    assert.equal(state.currentId, null);
    assert.equal(state.autoRotate, false);
    assert.equal(env.document.body.hasAttribute('data-dsh-wallpaper'), false);
    layer = env.document.getElementById('dsh-wallpaper-layer');
    assert.equal(layer.childNodes.length, 0);
    tree = page.getTree();
    text = textOf(tree);
    assert.match(text, /默认背景/);
    assert.doesNotMatch(text, /使用中/);
    assert.match(text, /2 张/);

    // --- Deleting the remaining items empties the list ---------------------
    for (const name of ['hills.png', '桌面壁纸.png']) {
      tree = page.getTree();
      byAriaLabel(tree, '删除 ' + name).props.onClick({ stopPropagation() {} });
      await waitFor(async () => !(await hostState(host)).items.some((item) => item.name === name), `deleted ${name}`);
      await waitFor(() => !textOf(page.getTree()).includes(name), `${name} removed from UI`);
    }
    state = await hostState(host);
    assert.deepEqual(state.items, []);
    assert.equal(state.currentId, null);
    tree = page.getTree();
    assert.match(textOf(tree), /还没有壁纸/);

    // --- Teardown removes every trace of the plugin ------------------------
    page.unmount();
    slots.effects[0].dispose();
    assert.equal(env.document.getElementById('dsh-wallpaper-layer'), null);
    assert.equal(env.document.getElementById('dsh-wallpaper-style'), null);
    assert.equal(env.document.body.hasAttribute('data-dsh-wallpaper'), false);
    assert.equal(env.document.body.childNodes.length, 1);
    assert.equal(env.document.body.firstChild.id, 'root');
    assert.equal(env.timers.size, 0);
    assert.deepEqual(host.errors, []);
  } finally {
    await host.close();
    await rm(dataDir, { recursive: true, force: true });
  }
});

test('host API unavailable: the panel reports the error and offers retry', async () => {
  const env = createHarnessEnv({ base: 'http://127.0.0.1:1' });
  let fail = true;
  env.fetch = async (input) => {
    if (String(input).endsWith('/api/state')) {
      if (fail) throw new TypeError('connection refused');
      return {
        ok: true,
        status: 200,
        async text() {
          return JSON.stringify({
            items: [{ id: 'url:x', type: 'url', name: 'x.png', src: 'https://img.example/x.png', addedAt: 1 }],
            currentId: 'url:x',
            autoRotate: false,
            intervalMinutes: 10,
          });
        },
      };
    }
    throw new Error('unexpected fetch ' + input);
  };
  const mini = createMiniReact();
  env.React = mini.React;
  const { client } = await loadBundle(env);
  const slots = createSlotsContext();
  client.apply(slots.ctx);
  await flush();
  const page = mini.mount(slots.registrations.find((entry) => entry.options.name === 'main').component);
  await flush();

  let text = textOf(page.getTree());
  assert.match(text, /无法读取壁纸/);
  assert.match(text, /无法连接到插件服务/);
  assert.equal(env.document.body.hasAttribute('data-dsh-wallpaper'), false);

  // Retry succeeds and paints the wallpaper once the host is reachable.
  fail = false;
  const retry = findOne(page.getTree(), (node) => node.type === 'button' && textOf(node) === '重试', 'retry button');
  retry.props.onClick({});
  await waitFor(() => env.document.body.getAttribute('data-dsh-wallpaper') === 'on' && /x\.png/.test(textOf(page.getTree())), 'retry recovered');
  await flush(4);
  text = textOf(page.getTree());
  assert.doesNotMatch(text, /无法读取壁纸/);
  assert.match(text, /x\.png/);
  assert.equal(env.document.body.getAttribute('data-dsh-wallpaper'), 'on');
  const layer = env.document.getElementById('dsh-wallpaper-layer');
  assert.equal(layer.childNodes.length, 1);
  assert.equal(layer.childNodes[0].src, 'https://img.example/x.png');

  page.unmount();
  slots.effects[0].dispose();
  assert.equal(env.document.body.hasAttribute('data-dsh-wallpaper'), false);
});

test('auto rotation stays idle with fewer than two wallpapers', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'dsh-wallpaper-single-test-'));
  const host = await startHost(dataDir);
  const mini = createMiniReact();
  const env = createHarnessEnv(host);
  env.React = mini.React;
  try {
    // Seed state through the host API: one URL item, auto-rotate on, 1 minute.
    await fetch(`${host.base}${ROUTE}/api/url`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url: 'https://cdn.example.com/only.png' }),
    });
    await fetch(`${host.base}${ROUTE}/api/settings`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ autoRotate: true, intervalMinutes: 1 }),
    });

    const { client } = await loadBundle(env);
    const slots = createSlotsContext();
    client.apply(slots.ctx);
    await waitFor(() => env.document.body.getAttribute('data-dsh-wallpaper') === 'on', 'single wallpaper painted');
    assert.equal(env.timers.size, 0, 'no rotation timer is scheduled with a single item');

    const page = mini.mount(slots.registrations.find((entry) => entry.options.name === 'main').component);
    await waitFor(() => textOf(page.getTree()).includes('至少需要 2 张壁纸才会自动轮换'), 'single-item hint rendered');
    await flush(4);
    assert.equal(env.timers.size, 0);
    const text = textOf(page.getTree());
    assert.match(text, /至少需要 2 张壁纸才会自动轮换/);
    assert.equal(env.timers.size, 0);

    page.unmount();
    slots.effects[0].dispose();
    assert.equal(env.document.body.hasAttribute('data-dsh-wallpaper'), false);
    assert.equal(env.document.getElementById('dsh-wallpaper-layer'), null);
    assert.deepEqual(host.errors, []);
  } finally {
    await host.close();
    await rm(dataDir, { recursive: true, force: true });
  }
});
