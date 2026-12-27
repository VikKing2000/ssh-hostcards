'use strict';
const api = window.hostcards;
const { t } = I18n;
const $ = (id) => document.getElementById(id);
const state = { file: null, config: null, selected: -1, collapsed: new Set(), query: '', folder: null, openGroups: new Set() };

function el(tag, className, ...children) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...children.filter((c) => c !== null && c !== undefined && c !== ''));
  return node;
}

const names = (block) => {
  if (block.type === 'global') return '';
  return block.type === 'match' ? `Match ${block.condition}` : block.patterns.join(' ');
};
function heading(block) {
  if (block.title) return block.title;
  if (block.type === 'global') return t('card.global');
  if (block.type === 'host' && block.patterns.join() === '*') return t('card.all');
  return names(block);
}
// Ключ, по которому карточка узнаётся после повторного чтения файла.
const identity = (block) => `${block.type}:${block.disabled}:${names(block)}`;

function matches(block) {
  if (!state.query) return true;
  const hay = [heading(block), block.description, names(block),
    ...block.items.map((i) => (i.kind === 'param' ? `${i.name} ${i.value} ${i.note}` : i.text))];
  return hay.join('\n').toLowerCase().includes(state.query);
}
const visible = () => state.config.blocks.filter(matches);

function paramRow(item) {
  if (item.kind === 'comment') return el('li', 'leaf comment', item.text);
  const row = el('li', item.disabled ? 'leaf off' : 'leaf',
    el('span', 'key', item.name), ' ', el('span', 'value', item.value));
  if (item.disabled) row.title = t('card.offParam');
  return row;
}

function card(block) {
  const open = !state.collapsed.has(identity(block));
  const selected = block.id === state.selected;
  const node = el('article', `card${selected ? ' selected' : ''}${block.disabled ? ' off' : ''}`);
  node.dataset.id = block.id;

  const toggle = el('button', `toggle${open ? ' open' : ''}`);
  toggle.type = 'button';
  toggle.tabIndex = -1;
  toggle.setAttribute('aria-expanded', String(open));
  toggle.setAttribute('aria-label', open ? t('card.collapse') : t('card.expand'));
  toggle.addEventListener('click', (e) => { e.stopPropagation(); setOpen(block, !open); });

  const title = heading(block);
  const host = names(block);
  const head = el('button', 'head',
    el('span', 'title', title),
    host && host !== title ? el('span', 'host', host) : null,
    block.disabled ? el('span', 'tag', t('card.commented')) : null);
  head.type = 'button';
  head.setAttribute('aria-pressed', String(selected));
  node.append(toggle, head);
  if (block.type === 'host' && !block.disabled) node.append(ConnectionForm.editButton(block));
  if (open && block.items.length) node.append(el('ul', 'tree', ...block.items.map(paramRow)));
  node.addEventListener('click', () => {
    if (!String(window.getSelection())) select(block.id);
  });
  return node;
}

function setOpen(block, open) {
  if (open) state.collapsed.delete(identity(block));
  else state.collapsed.add(identity(block));
  renderCards();
}
function setAll(open) {
  state.collapsed = new Set(open ? [] : state.config.blocks.map(identity));
  renderCards();
}

function renderCards() {
  const list = visible();
  const total = state.config.blocks.length;
  const hadFocus = $('cards').contains(document.activeElement);
  const scroll = $('cards').scrollTop;
  $('cards').replaceChildren(...list.map(card));
  if (!list.length) $('cards').append(el('p', 'none', state.query ? t('list.notFound') : t('list.empty')));
  for (const err of state.query ? [] : state.config.errors) {
    $('cards').append(el('p', 'warn', t('list.badLine', err)));
  }
  $('cards').scrollTop = scroll;
  if (hadFocus) focusSelected();
  $('count').textContent = state.query ? t('list.found', { found: list.length, total }) : t('list.count', { n: total });
  const anyOpen = state.config.blocks.some((b) => !state.collapsed.has(identity(b)));
  $('toggle-all').textContent = anyOpen ? t('list.collapseAll') : t('list.expandAll');
}
function focusSelected() {
  const node = $('cards').querySelector('.selected .head');
  if (node) node.focus();
}

// Примеры в команде (файл, порт) можно поправить прямо в строке, копируется уже исправленная.
function commandLine(cmd) {
  const code = el('code', '', ...cmd.parts.map((part) => {
    if (typeof part === 'string') return part;
    const field = el('span', 'ph', part.ph);
    field.contentEditable = 'plaintext-only';
    field.title = t('command.editable');
    field.setAttribute('role', 'textbox');
    field.setAttribute('aria-label', `${cmd.title}: ${part.ph}`);
    field.addEventListener('keydown', (e) => { if (e.key === 'Enter') e.preventDefault(); });
    return field;
  }));
  const value = () => code.textContent.replace(/\s*[\r\n]+\s*/g, ' ').trim();
  const copy = el('button', '', t('command.copy'));
  copy.type = 'button';
  copy.setAttribute('aria-label', t('command.copyLabel', cmd));
  copy.addEventListener('click', async () => {
    await api.copy(value());
    copy.textContent = t('command.copied');
    setTimeout(() => { copy.textContent = t('command.copy'); }, 1500);
  });
  const run = el('button', cmd.main ? 'primary' : '', t('command.run'));
  run.type = 'button';
  run.title = t('command.runHint');
  run.setAttribute('aria-label', t('command.runLabel', cmd));
  const box = el('div', 'command', code, el('div', 'actions', copy, run));
  run.addEventListener('click', async () => {
    run.disabled = true;
    const error = await api.run(value());
    run.disabled = false;
    box.querySelector('.warn')?.remove();
    if (error) {
      const message = el('p', 'warn', error);
      message.setAttribute('role', 'alert');
      box.append(message);
    }
  });
  return box;
}

function folderRow() {
  const button = (label, action) => {
    const node = el('button', '', label);
    node.type = 'button';
    node.addEventListener('click', async () => {
      state.folder = await action();
      renderFolder();
    });
    return node;
  };
  const { path, isDefault } = state.folder;
  return el('div', 'folder',
    el('div', 'folder-path', el('div', 'note', isDefault ? t('folder.default') : t('folder.title')), el('div', 'value', path)),
    el('div', 'actions', button(t('folder.choose'), api.chooseFolder), isDefault ? null : button(t('folder.reset'), api.resetFolder)));
}
function renderFolder() {
  const old = document.querySelector('.folder');
  if (old) old.replaceWith(folderRow());
}

function commandGroup(group) {
  const box = el('details', 'group', el('summary', '', group.title),
    ...group.commands.map((cmd) => el('div', 'recipe',
      el('div', 'recipe-title', cmd.title), commandLine(cmd), cmd.note ? el('div', 'note', cmd.note) : null)));
  // При запуске всё свёрнуто, открытые группы остаются открытыми до закрытия окна.
  box.open = state.openGroups.has(group.id);
  box.addEventListener('toggle', () => state.openGroups[box.open ? 'add' : 'delete'](group.id));
  return box;
}

function renderDetail() {
  const block = state.config.blocks[state.selected];
  if (!block || !matches(block)) {
    $('detail').replaceChildren(el('p', 'none', t('detail.pick')));
    return;
  }
  const parts = [el('h1', '', heading(block))];
  if (block.description) parts.push(el('p', 'description', block.description));
  if (names(block) && names(block) !== heading(block)) parts.push(el('p', 'host', names(block)));
  if (block.disabled) parts.push(el('p', 'warn', t('detail.commented')));

  const commands = SshCommands.build(block, { ...state.file, platform: api.platform });
  if (commands) {
    parts.push(folderRow(), el('h2', '', t('detail.login')), commandLine(commands.login), ...commands.groups.map(commandGroup));
  } else if (!block.disabled) {
    parts.push(el('p', 'none', t('detail.none')));
  }
  $('detail').replaceChildren(...parts);
}

function select(id) {
  if (id !== state.selected) $('detail').scrollTop = 0;
  state.selected = id;
  renderCards();
  renderDetail();
}

function showEmpty(title, text) {
  $('work').hidden = true;
  $('empty').hidden = false;
  $('empty-title').textContent = title;
  $('empty-text').textContent = text;
}

function show(result) {
  state.shown = true;
  if (!result) {
    showEmpty(t('empty.title'), api.platform === 'win32'
      ? t('empty.windows')
      : t('empty.mac'));
    return;
  }
  const sameFile = state.file && state.file.path === result.path;
  const previous = sameFile && state.config ? state.config.blocks[state.selected] : null;
  state.file = result;
  $('path').textContent = result.path;
  $('path').title = result.path;
  $('reload').hidden = false;
  $('new').hidden = Boolean(result.error);
  document.title = `${result.path.split(/[\\/]/).pop()} · HostCards`;
  if (result.error) {
    state.config = null;
    showEmpty(t('empty.failed'), result.error);
    return;
  }
  state.config = SshConfig.parse(result.text);
  if (!sameFile) {
    state.collapsed.clear();
    state.query = $('search').value = '';
  }
  const again = previous ? state.config.blocks.findIndex((b) => identity(b) === identity(previous)) : -1;
  const firstHost = state.config.blocks.findIndex((b) => b.type === 'host');
  state.selected = again >= 0 ? again : Math.max(firstHost, 0);
  $('empty').hidden = true;
  $('work').hidden = false;
  renderCards();
  renderDetail();
}

$('open').addEventListener('click', () => api.open());
$('empty-open').addEventListener('click', () => api.open());
$('reload').addEventListener('click', () => api.reload());
$('toggle-all').addEventListener('click', () => {
  setAll(state.config.blocks.every((b) => state.collapsed.has(identity(b))));
});
$('search').addEventListener('input', (e) => {
  state.query = e.target.value.trim().toLowerCase();
  const list = visible();
  if (list.length && !list.some((b) => b.id === state.selected)) state.selected = list[0].id;
  renderCards();
  renderDetail();
});
$('cards').addEventListener('keydown', (e) => {
  const list = visible();
  const at = list.findIndex((b) => b.id === state.selected);
  if (at < 0) return;
  const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
  if (step) {
    e.preventDefault();
    select(list[Math.min(Math.max(at + step, 0), list.length - 1)].id);
    focusSelected();
  } else if (e.key === 'ArrowLeft') setOpen(list[at], false);
  else if (e.key === 'ArrowRight') setOpen(list[at], true);
});

// Граница между столбцами: мышь, стрелки, двойной щелчок возвращает обычную ширину.
const MIN_LEFT = 260;
const MIN_RIGHT = 360;
const splitter = $('splitter');
function setLeftWidth(width) {
  if (!width) {
    $('work').style.removeProperty('--left');
    localStorage.removeItem('leftWidth');
    return;
  }
  const value = Math.round(Math.max(width, MIN_LEFT));
  $('work').style.setProperty('--left', `${value}px`);
  localStorage.setItem('leftWidth', value);
}
const leftWidth = () => document.querySelector('.left').getBoundingClientRect().width;
const maxLeft = () => window.innerWidth - MIN_RIGHT;
splitter.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  e.preventDefault();
  splitter.focus();
  splitter.setPointerCapture(e.pointerId);
  const offset = e.clientX - leftWidth();
  const move = (ev) => setLeftWidth(Math.min(ev.clientX - offset, maxLeft()));
  splitter.addEventListener('pointermove', move);
  splitter.addEventListener('lostpointercapture', () => splitter.removeEventListener('pointermove', move), { once: true });
});
splitter.addEventListener('dblclick', () => setLeftWidth(0));
splitter.addEventListener('keydown', (e) => {
  const step = { ArrowLeft: -20, ArrowRight: 20 }[e.key];
  if (!step) return;
  e.preventDefault();
  setLeftWidth(Math.min(leftWidth() + step, maxLeft()));
});
setLeftWidth(Number(localStorage.getItem('leftWidth')));

api.onConfig(show);
let started;
const ready = new Promise((resolve) => { started = resolve; });
api.onCommand(async (name) => {
  await ready;
  if (name === 'about') About.open();
  if (name === 'settings') Settings.open();
  if (!state.config) return;
  if (name === 'new') ConnectionForm.openNew();
  if (name === 'search') $('search').select();
  if (name === 'expand') setAll(true);
  if (name === 'collapse') setAll(false);
});
// Язык интерфейса: сначала подписи из index.html, потом всё, что уже показано.
function applyLanguage(lang) {
  I18n.setLanguage(lang);
  document.documentElement.lang = lang === 'zh' ? 'zh-Hans' : lang;
  for (const node of document.querySelectorAll('[data-t]')) node.textContent = t(node.dataset.t);
  for (const node of document.querySelectorAll('[data-t-attr]')) {
    for (const pair of node.dataset.tAttr.split(' ')) {
      const [name, key] = pair.split('=');
      node.setAttribute(name, t(key));
    }
  }
  if (!state.shown) return;
  if (state.file && state.file.error) api.reload(); // текст ошибки приходит уже переведённым
  else show(state.file);
}

// Ждём остальные скрипты страницы: карточкам нужна форма из form.js, а она загружается позже.
document.addEventListener('DOMContentLoaded', async () => {
  applyLanguage((await api.settings()).lang);
  state.folder = await api.folder();
  show(await api.start());
  started();
});
