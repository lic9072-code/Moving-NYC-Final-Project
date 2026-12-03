// Storage: Upstash Redis over REST when configured, otherwise a JSON file for local preview.
import { mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';

const remoteUrl = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
const remoteToken = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
export const isHosted = Boolean(process.env.VERCEL);
export const storageMode = remoteUrl && remoteToken ? 'shared' : 'local';
const dataDir = process.env.STUDY_DATA_DIR || new URL('../.local-data/', import.meta.url).pathname;

let local = {}, loaded = false, chain = Promise.resolve();
async function load() {
  if (loaded) return;
  await mkdir(dataDir, { recursive: true });
  try { local = JSON.parse(await readFile(dataDir + '/records.json', 'utf8')); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  loaded = true;
}

async function remote(path, body) {
  const response = await fetch(remoteUrl + path, {
    method: 'POST',
    headers: { Authorization: `Bearer ${remoteToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw Error('The results database is temporarily unavailable.');
  return response.json();
}

function localCommand(args) {
  const [verb, key, ...rest] = args;
  switch (verb) {
    case 'GET': return [local[key] ?? null, false];
    case 'MGET': return [[key, ...rest].map(k => local[k] ?? null), false];
    case 'SET':
      if (rest.includes('NX') && key in local) return [null, false];
      local[key] = rest[0]; return ['OK', true];
    case 'INCR': local[key] = Number(local[key] || 0) + 1; return [local[key], true];
    case 'SADD': {
      const set = new Set(local[key] || []); const before = set.size;
      rest.forEach(x => set.add(x)); local[key] = [...set]; return [set.size - before, true];
    }
    case 'SMEMBERS': return [local[key] || [], false];
    case 'HINCRBY': {
      const hash = local[key] || (local[key] = {});
      hash[rest[0]] = Number(hash[rest[0]] || 0) + Number(rest[1]); return [hash[rest[0]], true];
    }
    case 'HGETALL': return [Object.entries(local[key] || {}).flat().map(String), false];
    case 'DEL': { const had = key in local; delete local[key]; return [had ? 1 : 0, had]; }
    case 'EXPIRE': return [1, false];
    default: throw Error('Unsupported storage operation: ' + verb);
  }
}

export async function command(...args) {
  if (storageMode === 'shared') {
    const result = await remote('', args);
    if (result.error) throw Error('The results database rejected a request.');
    return result.result;
  }
  if (isHosted) throw Error('The shared results database has not been connected yet.');
  const op = chain.then(async () => {
    await load();
    const [value, dirty] = localCommand(args);
    if (dirty) {
      await writeFile(dataDir + '/records.tmp', JSON.stringify(local));
      await rename(dataDir + '/records.tmp', dataDir + '/records.json');
    }
    return value;
  });
  chain = op.catch(() => {});
  return op;
}

// Several commands in one round trip (Upstash /pipeline); sequential locally.
export async function pipeline(commands) {
  if (!commands.length) return [];
  if (storageMode === 'shared') {
    const results = await remote('/pipeline', commands);
    if (!Array.isArray(results) || results.some(r => r.error)) throw Error('The results database rejected a request.');
    return results.map(r => r.result);
  }
  const out = [];
  for (const c of commands) out.push(await command(...c));
  return out;
}

export async function getJson(key) { const v = await command('GET', key); return v ? JSON.parse(v) : null; }
export async function setJson(key, value, nx = false) { return command('SET', key, JSON.stringify(value), ...(nx ? ['NX'] : [])); }
export async function mgetJson(keys) {
  const out = [];
  for (let i = 0; i < keys.length; i += 60) {
    const part = await command('MGET', ...keys.slice(i, i + 60));
    out.push(...part.map(v => (v ? JSON.parse(v) : null)));
  }
  return out;
}
export async function hgetall(key) {
  const flat = await command('HGETALL', key);
  if (!Array.isArray(flat)) return flat || {};
  const out = {};
  for (let i = 0; i < flat.length; i += 2) out[flat[i]] = Number(flat[i + 1]);
  return out;
}

export async function adminPassword() {
  if (process.env.ADMIN_PASSWORD) return process.env.ADMIN_PASSWORD;
  if (isHosted) throw Object.assign(Error('The researcher password has not been set yet.'), { status: 503, expose: true });
  const existing = await command('GET', 'local-admin-password');
  if (existing) return existing;
  await command('SET', 'local-admin-password', 'study-' + randomBytes(9).toString('hex'), 'NX');
  return command('GET', 'local-admin-password');
}
