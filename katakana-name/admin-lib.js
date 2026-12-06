// Pure helpers for the admin page: turn form values into the payload that the
// admin_save_name RPC expects, and catch mistakes before the request is sent.
// The database repeats every check; this only makes the errors friendlier.

export const KANA_RE = /^[ァ-ヺー・]+$/;
export const LANGUAGES = [['en', 'English'], ['es', 'Spanish'], ['pt_BR', 'Brazilian Portuguese']];
export const EVIDENCE_TYPES = [
  ['official-document', 'Official document (passport, residence card, legal papers)'],
  ['published-source', 'Published source (book, dictionary, news)'],
  ['vetted-suggestion', 'Vetted user suggestion'],
  ['self-reported', 'Used by the person with this name'],
  ['native-speaker', 'Japanese speaker’s knowledge'],
  ['other', 'Other'],
];
// The "Use Katakana Name" checkbox fills this in as a spelling's source URL.
export const DEFAULT_SOURCE_URL = 'https://beebirdlabs.com/katakana-name';
export const SOURCES = ['tuttle', 'japanese-with-anime', 'wikidata', 'ut-austin', 'wiktionary', 'jpf', 'kotobank', 'user'];

export const splitList = text => [...new Set(String(text || '').split(/[,\n]/).map(s => s.trim()).filter(Boolean))];

// form: { id?, name, usage, languages[], origins (text), aliases (text), reviewed, variants:[{kana,source,name,id,url,label}] }
export function buildPayload(form) {
  const errors = [];
  const name = String(form.name || '').trim();
  if (!name) errors.push('Enter the name.');
  else if (name.length > 80) errors.push('The name is longer than 80 characters.');

  const variants = [];
  (form.variants || []).forEach((raw, i) => {
    const row = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, String(v ?? '').trim()]));
    const label = `Spelling ${i + 1}`;
    if (!row.kana) { errors.push(`${label}: enter the katakana.`); return; }
    if (!KANA_RE.test(row.kana)) errors.push(`${label}: use katakana characters only (ァ–ヺ, ー, ・).`);
    if (!row.source) errors.push(`${label}: choose a source.`);
    if (!row.url && !row.id) errors.push(`${label}: add a source URL or source id.`);
    if (row.url && !/^https:\/\//.test(row.url)) errors.push(`${label}: the source URL must start with https://.`);
    const out = { kana: row.kana, source: row.source };
    for (const key of ['name', 'id', 'url', 'label', 'evidence_type']) if (row[key]) out[key] = row[key];
    if (row.evidence_type && !EVIDENCE_TYPES.some(([code]) => code === row.evidence_type)) errors.push(`${label}: unknown evidence type.`);
    variants.push(out);
  });
  if (!variants.length) errors.push('Add at least one katakana spelling.');

  const origins = splitList(form.origins);
  const languages = (form.languages || []).filter(l => LANGUAGES.some(([code]) => code === l));
  if (!origins.length && !languages.length) errors.push('Add an origin or a language so the name can be reviewed.');
  if (!form.reviewed) errors.push('Confirm that you reviewed the name’s origin. Japanese-only names are excluded.');

  const payload = { name, languages, origins, aliases: splitList(form.aliases), variants };
  if (String(form.usage || '').trim()) payload.usage = form.usage.trim();
  if (form.id != null && form.id !== '') payload.id = Number(form.id);
  return { payload, errors };
}

// Characters that act as wildcards or separators in a PostgREST ilike filter are removed.
const cleanQuery = query => String(query || '').replace(/[*%_,()\\]/g, ' ').replace(/\s+/g, ' ').trim();

// Whole-name, case-insensitive match (ilike without wildcards).
export function exactFilter(query) {
  const clean = cleanQuery(query);
  return clean ? `name=ilike.${encodeURIComponent(clean)}` : '';
}

// Names that merely contain the text, offered as "similar names" when there is no exact match.
export function similarFilter(query) {
  const clean = cleanQuery(query);
  return clean ? `name=ilike.${encodeURIComponent(`*${clean}*`)}` : '';
}

// Used only to prefill the new-name form from a search that found nothing:
// "mary-jane van smith" -> "Mary-Jane Van Smith". Nothing else is auto-capitalized.
export const capitalizeWords = text => String(text || '').replace(/(^|[\s-])(\p{L})/gu, (match, sep, letter) => sep + letter.toUpperCase());
