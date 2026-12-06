import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from './supabase-config.js?v=aa122fda4c54';

// Loads the whole name library in one RPC call. Returns { names, meta }, the same
// shape the app used when it read names.json and meta.json.
export async function loadLibrary(fetchImpl = fetch) {
  if (SUPABASE_URL.includes('YOUR-PROJECT-REF') || SUPABASE_PUBLISHABLE_KEY.includes('YOUR-PUBLISHABLE-KEY')) {
    throw new Error('Supabase is not configured. Set dist/supabase-config.js.');
  }
  const response = await fetchImpl(`${SUPABASE_URL}/rest/v1/rpc/library_snapshot`, {
    method: 'POST',
    headers: {
      apikey: SUPABASE_PUBLISHABLE_KEY,
      Authorization: `Bearer ${SUPABASE_PUBLISHABLE_KEY}`,
      'Content-Type': 'application/json',
    },
    body: '{}',
  });
  if (!response.ok) throw new Error(`Library request failed: ${response.status}`);
  const { names, meta } = await response.json();
  return { names, meta };
}
