/**
 * lky-tech-wallpaper-switcher — host half.
 *
 * Owns the plugin's durable state and imported local image files, and exposes
 * them to the browser half over the DSH web server:
 *
 *   GET    /dsh-wallpaper/api/state              current public state
 *   POST   /dsh-wallpaper/api/settings           { currentId?, autoRotate?, intervalMinutes? }
 *   POST   /dsh-wallpaper/api/url                { url, name? }              -> adds a network image
 *   POST   /dsh-wallpaper/api/local?name=...     raw image bytes             -> imports a local image
 *   DELETE /dsh-wallpaper/api/items/<id>         removes an item and its file
 *   GET    /dsh-wallpaper/files/<name>           serves an imported local image
 *
 * Only Node built-ins are imported: the package is loaded straight from the
 * DSH profile directory without a bundling step. Imported files live under
 * `$DSH_HOME/wallpaper-switcher/files`; metadata lives in `state.json` beside
 * them (atomically replaced). Binary data never enters configuration fields.
 */
import { createReadStream } from 'node:fs';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { randomBytes, randomUUID } from 'node:crypto';
import { homedir } from 'node:os';
import { extname, join } from 'node:path';

export const name = 'wallpaper-switcher';
export const inject = ['webServer'];

/** Mount point of the plugin's HTTP surface. */
export const ROUTE = '/dsh-wallpaper';

/** Maximum accepted local image size (25 MB). */
export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

/** Auto-rotation intervals the UI offers, in minutes. */
export const ALLOWED_INTERVALS = Object.freeze([1, 5, 10, 30, 60]);

/** Default auto-rotation interval, in minutes. */
export const DEFAULT_INTERVAL_MINUTES = 10;

const STATE_VERSION = 1;
const MAX_JSON_BYTES = 64 * 1024;
const MAX_URL_LENGTH = 4096;
const MAX_NAME_LENGTH = 160;

const MIME_BY_EXT = Object.freeze({
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
});

/** Resolve the plugin data directory for the active DSH home. */
export function resolveDataDir(env = process.env) {
  const home = typeof env.DSH_HOME === 'string' && env.DSH_HOME.trim() !== ''
    ? env.DSH_HOME
    : join(homedir(), '.dsh');
  return join(home, 'wallpaper-switcher');
}

function emptyState() {
  return {
    version: STATE_VERSION,
    items: [],
    currentId: null,
    autoRotate: false,
    intervalMinutes: DEFAULT_INTERVAL_MINUTES,
  };
}

class HttpError extends Error {
  constructor(status, message, headers) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.headers = headers;
  }
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function normalizeInterval(value) {
  const number = Number(value);
  return ALLOWED_INTERVALS.includes(number) ? number : DEFAULT_INTERVAL_MINUTES;
}

function cleanDisplayName(raw, fallback) {
  if (typeof raw !== 'string') return fallback;
  // Keep it a single-line label: strip path separators and control characters.
  let name = raw.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/[\\/]+/g, '_').trim();
  name = name.replace(/\s+/g, ' ');
  if (name.length > MAX_NAME_LENGTH) name = name.slice(0, MAX_NAME_LENGTH);
  return name || fallback;
}

function ensureImageExtension(name, ext) {
  const current = extname(name).toLowerCase();
  if (current === '.jpg' || current === '.jpeg' || current === '.png' || current === '.webp') return name;
  return name + ext;
}

/** Local imports know the real format from file bytes, so align the label's extension with it. */
function replaceImageExtension(name, ext) {
  if (/\.(?:jpe?g|png|webp)$/i.test(name)) return name.replace(/\.(?:jpe?g|png|webp)$/i, '') + ext;
  return name + ext;
}

/** Parse and validate a network wallpaper URL. Returns the parsed URL. */
export function parseNetworkUrl(raw) {
  if (typeof raw !== 'string') throw new HttpError(400, '请输入网络图片地址');
  const text = raw.trim();
  if (!text) throw new HttpError(400, '请输入网络图片地址');
  if (text.length > MAX_URL_LENGTH) throw new HttpError(400, '网络图片地址过长');
  let parsed;
  try {
    parsed = new URL(text);
  } catch {
    throw new HttpError(400, '网络图片地址格式无效');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new HttpError(400, '仅支持 http:// 或 https:// 开头的网络图片地址');
  }
  if (!parsed.hostname) throw new HttpError(400, '网络图片地址缺少主机名');
  parsed.hash = '';
  return parsed;
}

function nameFromUrl(parsed) {
  const segments = parsed.pathname.split('/').filter(Boolean);
  const last = segments.length > 0 ? segments[segments.length - 1] : '';
  if (last) {
    let decoded = last;
    try {
      decoded = decodeURIComponent(last);
    } catch {
      // Keep the raw segment when it is not valid percent-encoding.
    }
    const cleaned = cleanDisplayName(decoded, '');
    if (cleaned) return cleaned;
  }
  return parsed.hostname.slice(0, MAX_NAME_LENGTH);
}

/** Identify accepted raster formats by signature bytes, never by filename. */
export function detectImageFormat(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { ext: '.jpg', mime: 'image/jpeg' };
  }
  if (
    buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47
    && buffer[4] === 0x0d && buffer[5] === 0x0a && buffer[6] === 0x1a && buffer[7] === 0x0a
  ) {
    return { ext: '.png', mime: 'image/png' };
  }
  if (
    buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return { ext: '.webp', mime: 'image/webp' };
  }
  return null;
}

function sanitizeStoredState(raw) {
  const state = emptyState();
  if (!isPlainObject(raw)) return state;
  const seen = new Set();
  const items = [];
  if (Array.isArray(raw.items)) {
    for (const candidate of raw.items) {
      if (!isPlainObject(candidate)) continue;
      const id = typeof candidate.id === 'string' ? candidate.id : '';
      if (!id || id.length > 128 || seen.has(id)) continue;
      const addedAt = Number.isFinite(Number(candidate.addedAt)) ? Number(candidate.addedAt) : Date.now();
      const itemName = cleanDisplayName(candidate.name, candidate.type === 'url' ? '网络图片' : '本地图片');
      if (candidate.type === 'local') {
        const file = typeof candidate.file === 'string' ? candidate.file : '';
        if (!/^[A-Za-z0-9-]+\.(?:jpg|png|webp)$/.test(file)) continue;
        items.push({
          id,
          type: 'local',
          name: itemName,
          file,
          size: Number.isFinite(Number(candidate.size)) ? Number(candidate.size) : 0,
          addedAt,
        });
      } else if (candidate.type === 'url') {
        let parsed;
        try {
          parsed = parseNetworkUrl(candidate.url);
        } catch {
          continue;
        }
        items.push({
          id,
          type: 'url',
          name: itemName,
          url: parsed.href,
          addedAt,
        });
      } else {
        continue;
      }
      seen.add(id);
    }
  }
  state.items = items;
  state.currentId = typeof raw.currentId === 'string' && seen.has(raw.currentId) ? raw.currentId : null;
  state.autoRotate = raw.autoRotate === true;
  state.intervalMinutes = normalizeInterval(raw.intervalMinutes);
  return state;
}

function publicItem(item) {
  const base = {
    id: item.id,
    type: item.type,
    name: item.name,
    addedAt: item.addedAt,
  };
  if (item.type === 'local') {
    base.src = ROUTE + '/files/' + encodeURIComponent(item.file);
  } else {
    base.src = item.url;
  }
  return base;
}

function publicState(state) {
  return {
    items: state.items.map(publicItem),
    currentId: state.currentId,
    autoRotate: state.autoRotate,
    intervalMinutes: state.intervalMinutes,
  };
}

async function loadState(dataDir) {
  try {
    const text = await readFile(join(dataDir, 'state.json'), 'utf8');
    return sanitizeStoredState(JSON.parse(text));
  } catch {
    return emptyState();
  }
}

async function saveState(dataDir, state) {
  await mkdir(dataDir, { recursive: true });
  const target = join(dataDir, 'state.json');
  const temp = target + '.' + process.pid + '.' + randomBytes(4).toString('hex') + '.tmp';
  const payload = JSON.stringify({
    version: STATE_VERSION,
    items: state.items,
    currentId: state.currentId,
    autoRotate: state.autoRotate,
    intervalMinutes: state.intervalMinutes,
  }, null, 2) + '\n';
  try {
    await writeFile(temp, payload, { mode: 0o600 });
    await rename(temp, target);
  } catch (error) {
    await rm(temp, { force: true }).catch(() => {});
    throw error;
  }
}

async function readBody(req, limit) {
  const chunks = [];
  let size = 0;
  let tooLarge = false;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) {
      tooLarge = true;
      chunks.length = 0;
      continue;
    }
    if (!tooLarge) chunks.push(chunk);
  }
  return { buffer: tooLarge ? Buffer.alloc(0) : Buffer.concat(chunks), tooLarge, size };
}

async function readJsonBody(req) {
  const { buffer, tooLarge } = await readBody(req, MAX_JSON_BYTES);
  if (tooLarge) throw new HttpError(413, '请求内容过大');
  if (buffer.length === 0) return {};
  try {
    const parsed = JSON.parse(buffer.toString('utf8'));
    if (!isPlainObject(parsed)) throw new Error('not an object');
    return parsed;
  } catch {
    throw new HttpError(400, '请求内容不是有效的 JSON');
  }
}

function sendJson(res, status, payload, headers) {
  const body = JSON.stringify(payload);
  res.writeHead(status, Object.assign({
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  }, headers || {}));
  res.end(body);
}

function sendError(res, error) {
  if (res.headersSent) {
    try {
      res.end();
    } catch {
      // Response is already gone.
    }
    return;
  }
  if (error instanceof HttpError) {
    sendJson(res, error.status, { error: error.message }, error.headers);
    return;
  }
  sendJson(res, 500, { error: '插件服务内部错误，请稍后重试' });
}

/**
 * Create the HTTP handler for one plugin data directory.
 * @param {string} dataDir directory holding `state.json` and `files/`.
 * @param {{ reportError?: (error: unknown) => void }} [options]
 * @returns {(req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse) => Promise<void>}
 */
export function createHandler(dataDir, options = {}) {
  const filesDir = join(dataDir, 'files');
  const reportError = typeof options.reportError === 'function' ? options.reportError : () => {};

  // Serialize read-modify-write cycles; reads stay lock-free.
  let queue = Promise.resolve();
  const enqueue = (task) => {
    const run = queue.then(task, task);
    queue = run.then(() => undefined, () => undefined);
    return run;
  };

  const handler = async (req, res) => {
    try {
      const method = (req.method || 'GET').toUpperCase();
      const url = new URL(req.url || '/', 'http://localhost');
      const pathname = url.pathname;

      // ---- Local image files -------------------------------------------------
      if (pathname.startsWith(ROUTE + '/files/')) {
        if (method !== 'GET' && method !== 'HEAD') {
          throw new HttpError(405, '不支持的请求方法', { allow: 'GET, HEAD' });
        }
        let file;
        try {
          file = decodeURIComponent(pathname.slice((ROUTE + '/files/').length));
        } catch {
          throw new HttpError(400, '无效的文件路径');
        }
        if (!/^[A-Za-z0-9-]+\.(?:jpg|png|webp)$/.test(file)) {
          throw new HttpError(404, '图片不存在');
        }
        const filePath = join(filesDir, file);
        const info = await stat(filePath).catch(() => null);
        if (!info || !info.isFile()) throw new HttpError(404, '图片不存在');
        const mime = MIME_BY_EXT[extname(file).toLowerCase()];
        res.writeHead(200, {
          'content-type': mime,
          'content-length': info.size,
          'cache-control': 'private, max-age=31536000, immutable',
          'x-content-type-options': 'nosniff',
        });
        if (method === 'HEAD') {
          res.end();
          return;
        }
        await new Promise((resolve, reject) => {
          const stream = createReadStream(filePath);
          stream.on('error', reject);
          res.on('finish', resolve);
          res.on('close', resolve);
          stream.pipe(res);
        });
        return;
      }

      // ---- State -------------------------------------------------------------
      if (pathname === ROUTE + '/api/state') {
        if (method !== 'GET') throw new HttpError(405, '不支持的请求方法', { allow: 'GET' });
        const state = await loadState(dataDir);
        sendJson(res, 200, publicState(state));
        return;
      }

      // ---- Settings ----------------------------------------------------------
      if (pathname === ROUTE + '/api/settings') {
        if (method !== 'POST') throw new HttpError(405, '不支持的请求方法', { allow: 'POST' });
        const body = await readJsonBody(req);
        const result = await enqueue(async () => {
          const state = await loadState(dataDir);
          if (Object.prototype.hasOwnProperty.call(body, 'currentId')) {
            if (body.currentId === null) {
              state.currentId = null;
            } else if (typeof body.currentId === 'string' && state.items.some((item) => item.id === body.currentId)) {
              state.currentId = body.currentId;
            } else {
              throw new HttpError(400, '所选壁纸不存在');
            }
          }
          if (Object.prototype.hasOwnProperty.call(body, 'autoRotate')) {
            if (typeof body.autoRotate !== 'boolean') throw new HttpError(400, '自动轮换开关必须是布尔值');
            state.autoRotate = body.autoRotate;
          }
          if (Object.prototype.hasOwnProperty.call(body, 'intervalMinutes')) {
            const minutes = Number(body.intervalMinutes);
            if (!ALLOWED_INTERVALS.includes(minutes)) {
              throw new HttpError(400, '自动轮换间隔无效');
            }
            state.intervalMinutes = minutes;
          }
          await saveState(dataDir, state);
          return publicState(state);
        });
        sendJson(res, 200, result);
        return;
      }

      // ---- Add network image -------------------------------------------------
      if (pathname === ROUTE + '/api/url') {
        if (method !== 'POST') throw new HttpError(405, '不支持的请求方法', { allow: 'POST' });
        const body = await readJsonBody(req);
        const parsed = parseNetworkUrl(body.url);
        const requestedName = typeof body.name === 'string' ? cleanDisplayName(body.name, '') : '';
        const result = await enqueue(async () => {
          const state = await loadState(dataDir);
          if (state.items.some((item) => item.type === 'url' && item.url === parsed.href)) {
            throw new HttpError(409, '该网络图片已在列表中');
          }
          const item = {
            id: 'url:' + randomUUID(),
            type: 'url',
            name: ensureImageExtension(requestedName || nameFromUrl(parsed), '.jpg'),
            url: parsed.href,
            addedAt: Date.now(),
          };
          state.items.push(item);
          state.currentId = item.id;
          await saveState(dataDir, state);
          return { item, state };
        });
        sendJson(res, 200, { item: publicItem(result.item), state: publicState(result.state) });
        return;
      }

      // ---- Import local image ------------------------------------------------
      if (pathname === ROUTE + '/api/local') {
        if (method !== 'POST') throw new HttpError(405, '不支持的请求方法', { allow: 'POST' });
        const { buffer, tooLarge, size } = await readBody(req, MAX_UPLOAD_BYTES);
        if (tooLarge) throw new HttpError(413, '图片不能超过 ' + Math.round(MAX_UPLOAD_BYTES / 1024 / 1024) + ' MB');
        if (size === 0) throw new HttpError(400, '图片文件为空');
        const format = detectImageFormat(buffer);
        if (!format) throw new HttpError(400, '仅支持 JPG、PNG、WebP 格式的图片');
        const queryName = url.searchParams.get('name');
        const displayName = replaceImageExtension(cleanDisplayName(queryName || '', '本地图片'), format.ext);
        const select = url.searchParams.get('select') !== '0';

        const result = await enqueue(async () => {
          const file = randomUUID() + format.ext;
          const filePath = join(filesDir, file);
          await mkdir(filesDir, { recursive: true });
          await writeFile(filePath, buffer, { flag: 'wx', mode: 0o600 });
          try {
            const state = await loadState(dataDir);
            const item = {
              id: 'local:' + randomUUID(),
              type: 'local',
              name: displayName,
              file,
              size: buffer.length,
              addedAt: Date.now(),
            };
            state.items.push(item);
            if (select) state.currentId = item.id;
            await saveState(dataDir, state);
            return { item, state };
          } catch (error) {
            await rm(filePath, { force: true }).catch(() => {});
            throw error;
          }
        });
        sendJson(res, 200, { item: publicItem(result.item), state: publicState(result.state) });
        return;
      }

      // ---- Delete item -------------------------------------------------------
      if (pathname.startsWith(ROUTE + '/api/items/')) {
        if (method !== 'DELETE') throw new HttpError(405, '不支持的请求方法', { allow: 'DELETE' });
        let id;
        try {
          id = decodeURIComponent(pathname.slice((ROUTE + '/api/items/').length));
        } catch {
          throw new HttpError(400, '无效的壁纸 ID');
        }
        if (!id) throw new HttpError(400, '无效的壁纸 ID');
        const result = await enqueue(async () => {
          const state = await loadState(dataDir);
          const index = state.items.findIndex((item) => item.id === id);
          if (index < 0) throw new HttpError(404, '壁纸不存在');
          const [removed] = state.items.splice(index, 1);
          if (state.currentId === removed.id) {
            state.currentId = state.items.length === 0
              ? null
              : state.items[Math.min(index, state.items.length - 1)].id;
          }
          await saveState(dataDir, state);
          if (removed.type === 'local' && typeof removed.file === 'string'
            && /^[A-Za-z0-9-]+\.(?:jpg|png|webp)$/.test(removed.file)) {
            await rm(join(filesDir, removed.file), { force: true }).catch(() => {});
          }
          return publicState(state);
        });
        sendJson(res, 200, { state: result });
        return;
      }

      throw new HttpError(404, '接口不存在');
    } catch (error) {
      if (!(error instanceof HttpError)) reportError(error);
      sendError(res, error);
    }
  };

  return handler;
}

/**
 * Register the plugin's routes on the DSH web server.
 * @param {import('@deepseek-ai/cordis').Context} ctx host context.
 */
export function apply(ctx) {
  const dataDir = resolveDataDir();
  const handler = createHandler(dataDir, {
    reportError: (error) => {
      try {
        ctx.logger?.warn?.('[wallpaper-switcher]', error);
      } catch {
        // Logging must never break request handling.
      }
    },
  });
  ctx.effect(
    () => ctx.webServer.register({ kind: 'prefix', path: ROUTE, handler }),
    'wallpaper-switcher: api and image files',
  );
}
