'use strict';
// Окно «Новое соединение» и «Изменить соединение». Использует el, state, show и select из app.js.
window.ConnectionForm = (() => {
  const COMMON = ['Port', 'IdentityFile', 'IdentitiesOnly', 'ProxyJump', 'ProxyCommand', 'ForwardAgent',
    'LocalForward', 'RemoteForward', 'DynamicForward', 'ServerAliveInterval', 'ServerAliveCountMax',
    'ConnectTimeout', 'StrictHostKeyChecking', 'AddKeysToAgent', 'UseKeychain', 'RequestTTY', 'RemoteCommand'];
  // Эти параметры можно указать в одном блоке несколько раз, у остальных ssh берёт только первый.
  const REPEATABLE = new Set(['IdentityFile', 'CertificateFile', 'LocalForward', 'RemoteForward',
    'DynamicForward', 'SendEnv', 'Include']);
  const OTHER = SshConfig.KEYWORDS.filter((k) => !COMMON.includes(k) && !['Host', 'Match', 'HostName', 'User'].includes(k));
  let counter = 0;

  function button(label, action, className = '') {
    const node = el('button', className, label);
    node.type = 'button';
    node.addEventListener('click', action);
    return node;
  }
  function input(value, className = '') {
    const node = el('input', className);
    node.type = 'text';
    node.value = value;
    node.autocomplete = 'off';
    return node;
  }
  function field(label, node, hint) {
    const box = el('label', 'field', el('span', '', label), node);
    if (hint) {
      const note = el('div', 'note', hint);
      note.id = `hint-${++counter}`;
      node.setAttribute('aria-describedby', note.id);
      box.append(note);
    }
    return { box, node };
  }

  // block: карточка для правки, без него форма создаёт новое соединение.
  function open(block) {
    const file = state.file;
    const start = block ? SshEdit.read(file.text, block)
      : { headLine: null, title: '', host: '', hostname: '', user: '', params: [] };
    const rows = [];

    const title = field('Комментарий', input(start.title), 'Станет заголовком карточки');
    const host = field('Хост', input(start.host, 'mono'), 'Короткое имя для команды ssh');
    const hostname = field('HostName', input(start.hostname, 'mono'), 'Настоящий адрес сервера: IP или домен');
    const user = field('Имя пользователя', input(start.user, 'mono'));
    const list = el('div', '');
    const problem = el('p', 'problem');
    problem.setAttribute('role', 'alert');

    const taken = (name, except) => !REPEATABLE.has(name) && rows.some((r) => r !== except && r.select.value === name);
    function refresh() {
      for (const row of rows) {
        for (const option of row.select.options) option.disabled = taken(option.value, row);
        row.note.textContent = window.DESCRIPTIONS[row.select.value.toLowerCase()] || '';
        row.value.setAttribute('aria-label', `Значение ${row.select.value}`);
      }
    }
    // Назначение видно у каждого параметра прямо в списке, в закрытом поле его скрывает form.css.
    function option(name) {
      const node = el('option', '', el('span', 'option-name', name),
        el('span', 'option-hint', window.DESCRIPTIONS[name.toLowerCase()] || ''));
      node.value = name;
      return node;
    }
    function addRow({ line = null, name, value }) {
      const group = (label, items) => {
        const node = el('optgroup', '', ...items.map(option));
        node.label = label;
        return node;
      };
      const known = COMMON.includes(name) || OTHER.includes(name);
      const select = el('select', '', el('button', '', document.createElement('selectedcontent')), known ? null : option(name), group('Частые', COMMON), group('Остальные', OTHER));
      select.value = name;
      select.setAttribute('aria-label', 'Параметр');
      const row = { line, select, value: input(value, 'mono'), note: el('div', 'note') };
      const remove = button('Убрать', () => {
        rows.splice(rows.indexOf(row), 1);
        row.box.remove();
        refresh();
        add.focus();
      });
      row.box = el('div', 'param', select, row.value, remove, row.note);
      select.addEventListener('change', refresh);
      rows.push(row);
      list.append(row.box);
      refresh();
      return row;
    }
    const add = button('+ Добавить параметр', () => {
      const name = [...COMMON, ...OTHER].find((k) => !rows.some((r) => r.select.value === k));
      const row = addRow({ name: name || 'IdentityFile', value: '' });
      row.box.scrollIntoView({ block: 'nearest' });
      row.select.focus();
    });
    start.params.forEach(addRow);

    const off = block ? block.items.filter((i) => i.kind === 'param' && i.disabled).map((i) => i.name) : [];
    const save = el('button', 'primary', 'Сохранить');
    save.type = 'submit';
    const form = el('form', '',
      el('h1', '', block ? 'Изменить соединение' : 'Новое соединение'),
      el('div', 'form-body', title.box, host.box, hostname.box, user.box, el('h2', '', 'Параметры'), list, add,
        off.length ? el('div', 'note', `Выключенные параметры останутся в файле как есть: ${off.join(', ')}.`) : null),
      el('div', 'form-foot', problem, button('Отмена', () => dialog.close()), save));
    form.noValidate = true;
    const dialog = el('dialog', 'form', form);
    dialog.setAttribute('aria-label', block ? 'Изменить соединение' : 'Новое соединение');

    function clearProblem() {
      problem.textContent = '';
      form.querySelectorAll('.form-body .problem').forEach((n) => n.remove());
      form.querySelectorAll('[aria-invalid]').forEach((n) => n.removeAttribute('aria-invalid'));
    }
    function showProblem({ error, field: where }) {
      const target = typeof where === 'number' ? { box: rows[where].box, node: rows[where].value }
        : { title, host, hostname, user }[where];
      if (!target) { problem.textContent = error; return; }
      const message = el('p', 'problem', error);
      message.setAttribute('role', 'alert');
      target.box.append(message);
      target.node.setAttribute('aria-invalid', 'true');
      target.node.focus();
    }

    form.addEventListener('input', clearProblem);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (save.disabled) return;
      clearProblem();
      save.disabled = true;
      const answer = await api.save(file.path, file.text, {
        headLine: start.headLine, title: title.node.value, host: host.node.value,
        hostname: hostname.node.value, user: user.node.value,
        params: rows.map((r) => ({ line: r.line, name: r.select.value, value: r.value.value })),
      });
      save.disabled = false;
      if (answer.error) { showProblem(answer); return; }
      dialog.close();
      show(answer.config);
      reveal(answer.headLine);
    });
    dialog.addEventListener('close', () => dialog.remove());
    document.body.append(dialog);
    dialog.showModal();
    title.node.focus();
  }

  // Выбрать сохранённую карточку, даже если её скрывал поиск.
  function reveal(headLine) {
    const block = state.config && state.config.blocks.find((b) => b.headLine === headLine);
    if (!block) return;
    if (!matches(block)) state.query = $('search').value = '';
    select(block.id);
    focusSelected();
    $('cards').querySelector('.selected').scrollIntoView({ block: 'nearest' });
  }

  function editButton(block) {
    const node = button('Изменить', (e) => { e.stopPropagation(); open(block); }, 'edit');
    node.setAttribute('aria-label', `Изменить соединение ${heading(block)}`);
    return node;
  }

  function openNew() {
    if (state.config && !document.querySelector('dialog[open]')) open(null);
  }
  $('new').addEventListener('click', openNew);
  return { openNew, editButton };
})();
