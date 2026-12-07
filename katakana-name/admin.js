import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from './supabase-config.js';
import { buildPayload, exactFilter, similarFilter, LANGUAGES, SOURCES, EVIDENCE_TYPES, DEFAULT_SOURCE_URL, capitalizeWords } from './admin-lib.js';

// Security model: this page holds only the publishable key and the signed-in user's own
// session. Every write goes through the admin_save_name / admin_delete_name RPCs, which
// check the admin_users allowlist in the database. Hiding or exposing this page changes nothing.

const $ = s => document.querySelector(s);
const SESSION_KEY = 'kana-admin-session';
let session = null;
let editingId = null;
let toastTimer;

function toast(text) {
  const t = $('#toast');
  t.textContent = text;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 3500);
}

// ---------- auth (Supabase Auth REST: magic link, session kept for this tab only) ----------

const baseHeaders = { apikey: SUPABASE_PUBLISHABLE_KEY, 'Content-Type': 'application/json' };

function saveSession(s) {
  session = s;
  if (s) sessionStorage.setItem(SESSION_KEY, JSON.stringify(s));
  else sessionStorage.removeItem(SESSION_KEY);
}

function takeSessionFromHash() {
  const query = new URLSearchParams(location.search);
  if (query.get('error_description')) {
    const message = query.get('error_description').replace(/\+/g, ' ');
    history.replaceState(null, '', location.pathname);
    return { error: message };
  }
  const params = new URLSearchParams(location.hash.slice(1));
  if (!params.size) return null;
  history.replaceState(null, '', location.pathname + location.search);
  if (params.get('error_description')) return { error: params.get('error_description').replace(/\+/g, ' ') };
  const access_token = params.get('access_token');
  const refresh_token = params.get('refresh_token');
  if (!access_token || !refresh_token) return null;
  return { access_token, refresh_token, expires_at: Number(params.get('expires_at')) || 0 };
}

async function refreshSession() {
  if (!session?.refresh_token) return false;
  const response = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=refresh_token`, {
    method: 'POST', headers: baseHeaders, body: JSON.stringify({ refresh_token: session.refresh_token }),
  });
  if (!response.ok) { saveSession(null); return false; }
  const data = await response.json();
  saveSession({ access_token: data.access_token, refresh_token: data.refresh_token, expires_at: data.expires_at });
  return true;
}

async function authed(path, options = {}) {
  if (session && session.expires_at && session.expires_at - 60 < Date.now() / 1000) await refreshSession();
  if (!session) throw new Error('Signed out. Sign in again.');
  const response = await fetch(`${SUPABASE_URL}${path}`, {
    ...options, headers: { ...baseHeaders, Authorization: `Bearer ${session.access_token}`, ...options.headers },
  });
  if (response.status === 401 && await refreshSession()) return authed(path, options);
  return response;
}

async function problem(response) {
  let message = `Request failed (${response.status}).`;
  try { const body = await response.json(); message = body.message || body.msg || message; } catch { /* keep default */ }
  return new Error(message);
}

function emailFromToken(token) {
  try { return JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).email || ''; } catch { return ''; }
}

async function sendLink(email) {
  const redirect = encodeURIComponent(location.origin + location.pathname);
  const response = await fetch(`${SUPABASE_URL}/auth/v1/otp?redirect_to=${redirect}`, {
    method: 'POST', headers: baseHeaders, body: JSON.stringify({ email, create_user: false }),
  });
  if (!response.ok) throw await problem(response);
}

function signInWithGoogle() {
  const redirect = encodeURIComponent(location.origin + location.pathname);
  location.assign(`${SUPABASE_URL}/auth/v1/authorize?provider=google&redirect_to=${redirect}`);
}

async function signOut() {
  if (session) { try { await authed('/auth/v1/logout', { method: 'POST' }); } catch { /* signing out anyway */ } }
  saveSession(null);
  show('signin');
}

// ---------- views ----------

function show(view) {
  for (const name of ['signin', 'denied', 'home', 'maintenance']) $(`#${name}-panel`).hidden = view !== name;
  $('#sign-out').hidden = view === 'signin';
}

async function enter() {
  const email = emailFromToken(session.access_token);
  const response = await authed('/rest/v1/rpc/is_admin', { method: 'POST', body: '{}' });
  if (!response.ok || (await response.json()) !== true) {
    $('#denied-email').textContent = email || 'this account';
    show('denied');
    return;
  }
  for (const node of document.querySelectorAll('.admin-email')) node.textContent = email;
  show('home');
  await refreshStatus();
}

// ---------- dirty flag ----------

// The database remembers whether any change is waiting to be published by a rebuild.
async function refreshStatus() {
  let dirty = false;
  try {
    const response = await authed('/rest/v1/rpc/admin_library_status', { method: 'POST', body: '{}' });
    if (response.ok) dirty = (await response.json()).dirty === true;
  } catch { /* leave the warning off if the status cannot be read */ }
  for (const id of ['#dirty-banner', '#maintenance-banner']) {
    const banner = $(id);
    banner.hidden = !dirty;
    if (!dirty) continue;
    banner.replaceChildren(document.createTextNode('Changes have not been published. Visitors still see the previous library until you '));
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'inline-link'; b.textContent = 'rebuild the database'; b.onclick = openRebuild;
    banner.append(b, document.createTextNode('.'));
  }
}

// ---------- rebuild ----------

function openRebuild() {
  $('#rebuild-error').hidden = true;
  $('#rebuild-confirm').disabled = false;
  $('#rebuild-dialog').showModal();
}

async function rebuild() {
  const button = $('#rebuild-confirm');
  button.disabled = true;
  button.textContent = 'Rebuilding…';
  try {
    const response = await authed('/rest/v1/rpc/admin_rebuild_library', { method: 'POST', body: '{}' });
    if (!response.ok) throw await problem(response);
    const result = await response.json();
    $('#rebuild-dialog').close();
    toast(`Database rebuilt: ${Number(result.records).toLocaleString()} names, version ${result.version}.`);
    await refreshStatus();
  } catch (error) {
    $('#rebuild-error').textContent = error.message;
    $('#rebuild-error').hidden = false;
  } finally {
    button.disabled = false;
    button.textContent = 'Rebuild now';
  }
}

// ---------- search ----------

async function findNames(filter, extra) {
  const response = await authed(`/rest/v1/library_names?select=id,name,usage,origins&order=name&${extra}&${filter}`);
  if (!response.ok) throw await problem(response);
  return response.json();
}

function renderSimilar(rows) {
  const list = $('#similar-list');
  list.replaceChildren();
  for (const row of rows) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'result';
    const left = document.createElement('div');
    const n = document.createElement('div'); n.className = 'result-name'; n.textContent = row.name;
    const u = document.createElement('div'); u.className = 'result-language'; u.textContent = row.usage || (row.origins || []).join(' · ') || ' ';
    left.append(n, u);
    b.append(left);
    b.title = 'Opens in a new tab';
    b.onclick = () => window.open(`${location.pathname}?name=${encodeURIComponent(row.name)}`, '_blank');
    list.append(b);
  }
  $('#similar').hidden = !rows.length;
}

async function doSearch(event) {
  event.preventDefault();
  const query = $('#admin-search').value.trim();
  const exact = exactFilter(query);
  if (!exact) return;
  const status = $('#search-status');
  status.textContent = 'Searching…';
  hideForm();
  renderSimilar([]);
  try {
    const [match] = await findNames(exact, 'limit=1');
    if (match) { status.textContent = ''; await loadName(match.id); return; }
    status.textContent = `“${query}” is not in the library. You can add it below.`;
    renderSimilar(await findNames(similarFilter(query), 'limit=8'));
    startNew(capitalizeWords(query));
  } catch (error) {
    status.textContent = error.message;
  }
}

// ---------- form ----------

function variantCard(v = {}) {
  const card = document.createElement('div');
  card.className = 'variant-card';
  const field = (label, key, attrs = {}) => {
    const id = `v-${Math.random().toString(36).slice(2, 8)}`;
    const wrap = document.createElement('div');
    const l = document.createElement('label'); l.className = 'field-label'; l.htmlFor = id; l.textContent = label;
    const input = document.createElement(attrs.select ? 'select' : 'input');
    input.className = 'text-input'; input.id = id; input.dataset.key = key;
    if (attrs.select) {
      for (const s of attrs.select) { const [value, text] = Array.isArray(s) ? s : [s, s]; const o = document.createElement('option'); o.value = value; o.textContent = text; input.append(o); }
    } else {
      input.autocomplete = 'off';
      if (attrs.lang) input.lang = attrs.lang;
      if (attrs.placeholder) input.placeholder = attrs.placeholder;
    }
    input.value = v[key] ?? attrs.fallback ?? '';
    wrap.append(l, input);
    return wrap;
  };
  const tools = document.createElement('div');
  tools.className = 'variant-tools';
  const title = document.createElement('span'); title.className = 'subtle';
  const buttons = document.createElement('div');
  for (const [text, action] of [['↑', 'up'], ['↓', 'down'], ['Remove', 'remove']]) {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'outline-button'; b.textContent = text; b.dataset.action = action;
    b.setAttribute('aria-label', text === '↑' ? 'Move spelling up' : text === '↓' ? 'Move spelling down' : 'Remove spelling');
    buttons.append(b);
  }
  tools.append(title, buttons);
  // "Use Katakana Name" fills in this project's URL and locks the box; unticking restores what was typed.
  const urlField = field('Source URL', 'url', { placeholder: 'https://…' });
  const urlInput = urlField.querySelector('input');
  const useProject = document.createElement('label');
  useProject.className = 'check-line use-project';
  const useBox = document.createElement('input');
  useBox.type = 'checkbox';
  useBox.checked = urlInput.value === DEFAULT_SOURCE_URL;
  urlInput.readOnly = useBox.checked;
  let typedUrl = '';
  useBox.addEventListener('change', () => {
    if (useBox.checked) { typedUrl = urlInput.value; urlInput.value = DEFAULT_SOURCE_URL; urlInput.readOnly = true; }
    else { urlInput.readOnly = false; urlInput.value = typedUrl; }
  });
  useProject.append(useBox, document.createTextNode('Use Katakana Name'));
  urlField.append(useProject);
  const grid = document.createElement('div');
  grid.className = 'variant-grid';
  grid.append(
    field('Katakana', 'kana', { lang: 'ja', placeholder: 'ジェレッド' }),
    field('Source', 'source', { select: SOURCES, fallback: 'user' }),
    urlField,
    field('Source id', 'id', { placeholder: 'e.g. Wikidata Q-number' }),
    field('Label', 'label', { placeholder: 'e.g. Tuttle · page 4' }),
    field('Source spelling', 'name', { placeholder: 'only if different from the name' }),
  );
  const evidenceType = field('Evidence type', 'evidence_type', { select: [['', 'None'], ...EVIDENCE_TYPES] });
  evidenceType.className = 'variant-wide';
  grid.append(evidenceType);
  const note = document.createElement('p'); note.className = 'input-help'; note.textContent = 'How well this spelling is backed up. Not shown on the site, but public in the raw data and meant for the open dataset.';
  evidenceType.append(note);
  card.append(tools, grid);
  const select = card.querySelector('select');
  if (v.source && ![...select.options].some(o => o.value === v.source)) { const o = document.createElement('option'); o.value = o.textContent = v.source; select.append(o); select.value = v.source; }
  return card;
}

function renumberVariants() {
  [...$('#f-variants').children].forEach((card, i) => {
    card.querySelector('.variant-tools .subtle').textContent = i === 0 ? 'Spelling 1 · preferred' : `Spelling ${i + 1}`;
  });
}

function readVariants() {
  return [...$('#f-variants').children].map(card => Object.fromEntries(
    [...card.querySelectorAll('[data-key]')].map(input => [input.dataset.key, input.value]),
  ));
}

function setErrors(list) {
  const ul = $('#form-errors');
  ul.replaceChildren(...list.map(text => { const li = document.createElement('li'); li.textContent = text; return li; }));
  ul.hidden = !list.length;
}

function hideForm() {
  $('#name-form').hidden = true;
  editingId = null;
}

function startNew(name) {
  resetForm();
  $('#f-name').value = name;
  $('#name-form').hidden = false;
}

function resetForm() {
  editingId = null;
  $('#form-title').textContent = 'Add name';
  $('#f-name').value = $('#f-usage').value = $('#f-origins').value = $('#f-aliases').value = '';
  $('#f-reviewed').checked = false;
  for (const box of document.querySelectorAll('#f-languages input')) box.checked = false;
  $('#f-variants').replaceChildren(variantCard());
  renumberVariants();
  $('#delete').hidden = true;
  $('#save-status').textContent = '';
  setErrors([]);
}

async function loadName(id) {
  setErrors([]);
  $('#save-status').textContent = 'Loading…';
  try {
    const [nameRes, variantRes] = await Promise.all([
      authed(`/rest/v1/library_names?id=eq.${id}&select=*`),
      authed(`/rest/v1/library_variants?name_id=eq.${id}&select=*&order=position`),
    ]);
    if (!nameRes.ok) throw await problem(nameRes);
    if (!variantRes.ok) throw await problem(variantRes);
    const [row] = await nameRes.json();
    const variants = await variantRes.json();
    if (!row) throw new Error('That name no longer exists.');
    resetForm();
    editingId = row.id;
    $('#form-title').textContent = `Edit ${row.name}`;
    $('#f-name').value = row.name;
    $('#f-usage').value = row.usage || '';
    $('#f-origins').value = (row.origins || []).join(', ');
    $('#f-aliases').value = (row.aliases || []).join(', ');
    for (const box of document.querySelectorAll('#f-languages input')) box.checked = (row.languages || []).includes(box.value);
    $('#f-variants').replaceChildren(...variants.map(v => variantCard({ kana: v.kana, source: v.source, url: v.url, id: v.source_id, label: v.label, name: v.spelling, evidence_type: v.evidence_type })));
    renumberVariants();
    $('#delete').hidden = false;
    $('#save-status').textContent = '';
    renderSimilar([]);
    $('#name-form').hidden = false;
    $('#name-form').scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (error) {
    $('#save-status').textContent = error.message;
  }
}

async function save(event) {
  event.preventDefault();
  const { payload, errors } = buildPayload({
    id: editingId,
    name: $('#f-name').value,
    usage: $('#f-usage').value,
    languages: [...document.querySelectorAll('#f-languages input:checked')].map(b => b.value),
    origins: $('#f-origins').value,
    aliases: $('#f-aliases').value,
    reviewed: $('#f-reviewed').checked,
    variants: readVariants(),
  });
  setErrors(errors);
  if (errors.length) return;
  const button = $('#save');
  button.disabled = true;
  $('#save-status').textContent = 'Saving… rebuilding the library can take a few seconds.';
  try {
    const response = await authed('/rest/v1/rpc/admin_save_name', { method: 'POST', body: JSON.stringify({ payload }) });
    if (!response.ok) throw await problem(response);
    const id = await response.json();
    toast(`Saved ${payload.name}`);
    $('#save-status').textContent = `Saved, but not published yet. To keep npm test passing, add "${payload.name}" to approvedNames in scripts/inputs/name-policy.json.`;
    editingId = id;
    $('#form-title').textContent = `Edit ${payload.name}`;
    $('#delete').hidden = false;
    $('#search-status').textContent = '';
    await refreshStatus();
  } catch (error) {
    setErrors([error.message]);
    $('#save-status').textContent = '';
  } finally {
    button.disabled = false;
  }
}

async function remove() {
  if (editingId == null) return;
  const name = $('#f-name').value;
  if (!confirm(`Permanently delete “${name}” and all of its spellings? This cannot be undone.`)) return;
  try {
    const response = await authed('/rest/v1/rpc/admin_delete_name', { method: 'POST', body: JSON.stringify({ p_id: editingId }) });
    if (!response.ok) throw await problem(response);
    toast(`Deleted ${name}`);
    hideForm();
    $('#search-status').textContent = `Deleted “${name}”. The change is not published until you rebuild the database.`;
    $('#admin-search').value = '';
    await refreshStatus();
  } catch (error) {
    setErrors([error.message]);
  }
}

// ---------- wiring ----------

$('#f-languages').replaceChildren(...LANGUAGES.map(([code, label]) => {
  const l = document.createElement('label');
  const box = document.createElement('input'); box.type = 'checkbox'; box.value = code;
  l.append(box, document.createTextNode(label));
  return l;
}));

$('#search-form').addEventListener('submit', doSearch);
function openMaintenance() { hideForm(); renderSimilar([]); $('#search-status').textContent = ''; show('maintenance'); refreshStatus(); $('#admin-search').focus(); }
$('#open-maintenance').addEventListener('click', openMaintenance);
$('#open-rebuild').addEventListener('click', openRebuild);
$('#back-home').addEventListener('click', () => { show('home'); refreshStatus(); });
$('#rebuild-confirm').addEventListener('click', rebuild);
$('#rebuild-cancel').addEventListener('click', () => $('#rebuild-dialog').close());
$('#add-variant').addEventListener('click', () => { $('#f-variants').append(variantCard()); renumberVariants(); });
$('#f-variants').addEventListener('click', event => {
  const action = event.target.dataset?.action;
  if (!action) return;
  const card = event.target.closest('.variant-card');
  if (action === 'remove') { if ($('#f-variants').children.length > 1) card.remove(); }
  if (action === 'up' && card.previousElementSibling) card.previousElementSibling.before(card);
  if (action === 'down' && card.nextElementSibling) card.nextElementSibling.after(card);
  renumberVariants();
});
$('#name-form').addEventListener('submit', save);
$('#delete').addEventListener('click', remove);
$('#sign-out').addEventListener('click', signOut);
$('#google-signin').addEventListener('click', signInWithGoogle);
$('#signin-form').addEventListener('submit', async event => {
  event.preventDefault();
  const status = $('#signin-status');
  status.textContent = 'Sending…';
  try {
    await sendLink($('#signin-email').value.trim());
    status.textContent = 'Check your email for the sign-in link. You can close this tab.';
  } catch (error) {
    status.textContent = error.message;
  }
});

async function start() {
  const fromLink = takeSessionFromHash();
  if (fromLink?.error) { show('signin'); $('#signin-status').textContent = fromLink.error; return; }
  if (fromLink) saveSession(fromLink);
  else { try { session = JSON.parse(sessionStorage.getItem(SESSION_KEY) || 'null'); } catch { session = null; } }
  if (!session) { show('signin'); return; }
  try {
    await enter();
    // A "similar name" opened in a new tab arrives as ?name=…, so run that search straight away.
    const wanted = new URLSearchParams(location.search).get('name');
    if (wanted && !$('#home-panel').hidden) {
      openMaintenance();
      $('#admin-search').value = wanted;
      $('#search-form').requestSubmit();
    }
  } catch (error) { saveSession(null); show('signin'); $('#signin-status').textContent = error.message; }
}

start();
