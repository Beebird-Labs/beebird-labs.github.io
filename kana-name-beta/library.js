import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from './supabase-config.js?v=aa122fda4c54';

const CACHE_NAME = 'kana-name-library';
const STORAGE_BASE = `${SUPABASE_URL}/storage/v1/object/public/library`;

function assertConfigured() {
  if (SUPABASE_URL.includes('YOUR-PROJECT-REF') || SUPABASE_PUBLISHABLE_KEY.includes('YOUR-PUBLISHABLE-KEY')) {
    throw new Error('Supabase is not configured. Set dist/supabase-config.js.');
  }
}

function authHeaders() {
  return { apikey: SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${SUPABASE_PUBLISHABLE_KEY}` };
}

async function openCache(cacheStorage) {
  try {
    return cacheStorage ? await cacheStorage.open(CACHE_NAME) : null;
  } catch {
    return null;
  }
}

async function sha256Hex(bytes) {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
}

async function gunzipToText(bytes) {
  const stream = new Response(bytes).body.pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).text();
}

// Published by scripts/publish_library.mjs: version.json points to an immutable, gzipped file
// whose SHA-256 is recorded in version.json. Cached copies are keyed by that file name.
async function loadFromStorage(fetchImpl, cache) {
  const versionResponse = await fetchImpl(`${STORAGE_BASE}/version.json`);
  if (!versionResponse.ok) throw new Error(`Version request failed: ${versionResponse.status}`);
  const { file, sha256 } = await versionResponse.json();
  const key = `${STORAGE_BASE}/${file}`;

  if (cache) {
    try {
      const hit = await cache.match(key);
      if (hit) {
        const { names, meta } = await hit.json();
        return { names, meta };
      }
    } catch {
      // A damaged cache entry is treated as a miss.
    }
  }

  const fileResponse = await fetchImpl(key);
  if (!fileResponse.ok) throw new Error(`Library file request failed: ${fileResponse.status}`);
  const bytes = new Uint8Array(await fileResponse.arrayBuffer());
  if (sha256 && (await sha256Hex(bytes)) !== sha256) throw new Error('Library file failed its checksum.');
  const text = await gunzipToText(bytes);
  const { names, meta } = JSON.parse(text);

  if (cache) {
    try {
      await cache.put(key, new Response(text, { headers: { 'Content-Type': 'application/json' } }));
      // Keep only the current file, so old copies do not pile up.
      for (const request of await cache.keys()) {
        if (request.url !== key) await cache.delete(request);
      }
    } catch {
      // Storage full or unavailable: the library still loads, just without caching.
    }
  }
  return { names, meta };
}

// Fallback when storage cannot be reached: the database snapshot, downloaded each time.
async function loadFromDatabase(fetchImpl) {
  const response = await fetchImpl(`${SUPABASE_URL}/rest/v1/rpc/library_snapshot`, {
    method: 'POST',
    headers: { ...authHeaders(), 'Content-Type': 'application/json' },
    body: '{}',
  });
  if (!response.ok) throw new Error(`Library request failed: ${response.status}`);
  const { names, meta } = await response.json();
  return { names, meta };
}

// Loads the whole name library and returns { names, meta }, the shape the app expects.
export async function loadLibrary(fetchImpl = fetch, cacheStorage = globalThis.caches) {
  assertConfigured();
  const cache = await openCache(cacheStorage);
  try {
    return await loadFromStorage(fetchImpl, cache);
  } catch {
    return loadFromDatabase(fetchImpl);
  }
}
