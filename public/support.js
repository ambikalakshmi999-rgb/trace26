const $ = selector => document.querySelector(selector);
const escape = value => String(value ?? '').replace(/[&<>"']/g, char =>
  ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[char]);
const notice = $('#notice');
const editor = $('#editor');
const login = $('#login');
const workspace = $('#workspace');
let config;
let state;
let busy = false;
let sample = false;
const rows = kind => (state.records[kind] || []).filter(row => Boolean(row.sample) === sample);
const source = row => row.sample ? 'Sample' : 'Workspace';
const displayTime = value => Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleString() : value;
const editButton = (kind, row, label = 'Edit') => config.tables[kind].readonly ||
  (config.tables[kind].admin && state.role !== 'admin') ? '' :
  '<button data-edit="' + kind + '" data-id="' + (row?.id ?? '') + '">' + escape(label) + '</button>';
const actionButton = (action, label, row) => sample || (state.role !== 'admin' && [...(config.actions || []), ...Object.values(config.tables).flatMap(table => table.rowActions || [])].some(spec => spec.id === action && spec.admin)) ? '' :
  '<button data-op="' + action + '" data-id="' + (row?.id ?? '') + '">' + escape(label) + '</button>';

async function request(path, value) {
  const response = await fetch('/api/' + path, value === undefined ? {} : {
    method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(value)
  });
  const result = await response.json();
  if (!response.ok) throw Object.assign(new Error(result.error), {status:response.status});
  return result;
}
function showLogin() {
  state = null;
  sample = false;
  $('#source').value = 'workspace';
  if (editor.open) editor.close();
  workspace.hidden = true;
  login.hidden = false;
  $('#account').textContent = '';
}
async function refresh() {
  state = await request('state');
  $('#account').textContent = state.name + ' · ' + state.role;
  login.hidden = true;
  workspace.hidden = false;
  render();
}
async function run(task) {
  if (busy) return;
  busy = true;
  notice.textContent = 'Working…';
  try { notice.textContent = await task() || ''; }
  catch (error) {
    if (error.status === 401 && state) showLogin();
    notice.textContent = error.message;
  } finally { busy = false; }
}
function field(key, type, value) {
  const name = escape(key);
  if (Array.isArray(type)) return '<label>' + name + '<select name="' + name + '">' +
    type.map(option => '<option' + (option === value ? ' selected' : '') + '>' + escape(option) + '</option>').join('') + '</select></label>';
  if (['note','document','optional-note'].includes(type)) return '<label>' + name + '<textarea name="' + name +
    '" ' + (type === 'optional-note' ? '' : 'required') + ' maxlength="' + (type === 'document' ? 40000 : 2000) + '">' + escape(value) + '</textarea></label>';
  const inputType = ['number','date'].includes(type) ? type : 'text';
  return '<label>' + name + '<input type="' + inputType + '" name="' + name + '" value="' + escape(value) +
    '" required ' + (type === 'number' ? 'min="0" max="1000000000" step="any"' : 'maxlength="2000"') + '></label>';
}
function formDialog(title, schema, data, submit, remove) {
  editor.querySelector('h2').textContent = title;
  const body = editor.querySelector('.dialog-body');
  body.innerHTML = '<form>' + Object.entries(schema).map(([key,type]) => field(key,type,data[key])).join('') +
    '<div class="controls"><button>Save</button>' +
    (remove ? '<button type="button" class="delete">Delete</button>' : '') + '</div></form>';
  const form = body.querySelector('form');
  form.onsubmit = event => {
    event.preventDefault();
    const value = Object.fromEntries(new FormData(form));
    for (const input of form.querySelectorAll('input[type=number]')) value[input.name] = input.valueAsNumber;
    run(() => submit(value));
  };
  if (remove) body.querySelector('.delete').onclick = () => {
    if (confirm('Delete this record?')) run(remove);
  };
  editor.showModal();
}
async function operate(action, id, data = {}) {
  const result = await request('action', {action, id, data});
  if (editor.open) editor.close();
  await refresh();
  if (result.document !== undefined && typeof preview === 'function') preview(result.document, id);
  return result.message || 'Operation completed';
}
function bindAppearance() {
  const picker = $('#appearance');
  const system = matchMedia('(prefers-color-scheme: dark)');
  let preference = 'System';
  try { preference = localStorage.getItem('appearance') || preference; } catch {}
  if (['System','Light','Dark'].includes(preference)) picker.value = preference;
  const update = () => {
    const value = picker.value;
    document.documentElement.dataset.theme = value === 'System' ? (system.matches ? 'dark' : 'light') : value.toLowerCase();
  };
  picker.onchange = () => {
    try { localStorage.setItem('appearance', picker.value); } catch {}
    update();
  };
  system.addEventListener('change', update);
  update();
}
function bindWorkspace() {
  bindAppearance();
  login.querySelector('form').onsubmit = event => {
    event.preventDefault();
    const form = event.currentTarget;
    run(async () => {
      await request('login', Object.fromEntries(new FormData(form)));
      form.reset();
      await refresh();
      $('main h1').focus();
    });
  };
  $('#sign-out').onclick = () => run(async () => {
    await request('logout', {});
    showLogin();
    login.querySelector('input').focus();
  });
  $('#samples').onclick = () => run(async () => {
    await request('sample', {});
    sample = true;
    $('#source').value = 'sample';
    await refresh();
    return 'Sample data selected';
  });
  $('#source').onchange = event => {
    sample = event.target.value === 'sample';
    render();
  };
  editor.addEventListener('close', () => {
    editor.querySelector('.dialog-body').replaceChildren();
    if (!workspace.hidden && document.activeElement === document.body) $('main h1').focus();
  });
  workspace.addEventListener('click', event => {
    const button = event.target.closest('button[data-edit],button[data-op]');
    if (!button || busy) return;
    const {edit, op} = button.dataset;
    const id = Number(button.dataset.id) || undefined;
    if (edit) {
      const row = rows(edit).find(item => item.id === id);
      const table = config.tables[edit];
      const save = async (path, data) => {
        await request(path, {kind:edit,id,data});
        editor.close();
        if (path === 'save' && !id && sample) { sample = false; $('#source').value = 'workspace'; }
        await refresh();
        return path === 'save' ? 'Saved' : 'Deleted';
      };
      formDialog(table.label, table.fields, row?.data || {}, data => save('save', data),
        id ? () => save('delete') : null);
    } else {
      const spec = [...(config.actions || []), ...Object.values(config.tables).flatMap(table => table.rowActions || [])]
        .find(item => item.id === op);
      if (spec?.fields) formDialog(spec.label, spec.fields, {}, data => operate(op,id,data));
      else run(() => operate(op,id));
    }
  });
  run(async () => {
    config = await request('config');
    try { await refresh(); }
    catch (error) {
      if (error.status !== 401) throw error;
      showLogin();
    }
  });
}
document.addEventListener('DOMContentLoaded', bindWorkspace);
