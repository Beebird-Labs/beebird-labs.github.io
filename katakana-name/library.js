import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from './supabase-config.js?v=aa122fda4c54';

const CACHE_NAME = 'kana-name-library';

function assertConfigured() {
  if (SUPABASE_URL.includes('YOUR-PROJECT-REF') || SUPABASE_PUBLISHABLE_KEY.includes('YOUR-PUBLISHABLE-KEY')) {
    throw new Error('Supabase is not configured. Set dist/supabase-config.js.');
  }
}

function authHeaders() {
  return { apikey: SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${SUPABASE_PUBLISHABLE_KEY}` };
}

// A tiny request: one integer from library_version. Each database change bumps it.
async function fetchVersion(fetchImpl) {
  const response = await fetchImpl(`${SUPABASE_URL}/rest/v1/library_version?select=version&id=eq.1`, {
    headers: authHeaders(),
  });
  if (!response.ok) throw new Error(`Version request failed: ${response.status}`);
  const [row] = await response.json();
  if (!row) throw new Error('Library version is missing.');
  return String(row.version);
}

function cacheKey(version) {
  return `${SUPABASE_URL}/library-cache/${version}`;
}

async function openCache(cacheStorage) {
  try {
    return cacheStorage ? await cacheStorage.open(CACHE_NAME) : null;
  } catch {
    return null;
  }
}

// Loads the whole name library and returns { names, meta }, the shape the app expects.
// The library is cached under its version. A cached copy is used only when the database
// version matches, so stale data is never shown. If the version check or the cache fails,
// the library is downloaded as usual.
export async function loadLibrary(fetchImpl = fetch, cacheStorage = globalThis.caches) {
  assertConfigured();
  const cache = await openCache(cacheStorage);

  let version = null;
  try {
    version = await fetchVersion(fetchImpl);
  } catch {
    version = null;
  }

  if (cache && version) {
    try {
      const hit = await cache.match(cacheKey(version));
      if (hit) {
        const { names, meta } = await hit.json();
        return { names, meta };
      }
    } catch {
      // A damaged cache entry is treated as a miss.
    }
  }

  const response = await fetchImpl(`${SUPABASE_URL}/rest/v1/rpc/library_snapshot`, {
    method: 'POST',
    headers: { ...authHeaders(), 'Content-Type': 'application/json' },
    body: '{}',
  });
  if (!response.ok) throw new Error(`Library request failed: ${response.status}`);
  const { version: snapshotVersion, names, meta } = await response.json();

  if (cache && snapshotVersion != null) {
    const key = cacheKey(snapshotVersion);
    try {
      await cache.put(key, new Response(JSON.stringify({ names, meta }), {
        headers: { 'Content-Type': 'application/json' },
      }));
      // Keep only the current version, so old copies do not pile up.
      for (const request of await cache.keys()) {
        if (request.url !== key) await cache.delete(request);
      }
    } catch {
      // Storage full or unavailable: the library still loads, just without caching.
    }
  }

  return { names, meta };
}
