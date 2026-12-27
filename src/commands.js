'use strict';
// Готовые команды ssh для выбранного подключения. Приложение их показывает, копирует и открывает в терминале.
// Команда хранится кусками: строка идёт как есть, { ph } это пример, который пользователь заменит.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./parser.js'));
  else root.SshCommands = factory(root.SshConfig);
})(typeof self !== 'undefined' ? self : this, function (SshConfig) {
  const ph = (text) => ({ ph: text });
  const SAFE_NAME = /^[\p{L}\p{N}_.][\p{L}\p{N}_.:@%+-]*$/u;
  // Символы, которые оболочка обработает даже внутри двойных кавычек.
  const quotable = (text) => !/["$`!\r\n]/.test(text);

  function param(block, key) {
    const item = block.items.find((i) => i.kind === 'param' && !i.disabled && i.key === key);
    return item ? item.value : '';
  }

  // Публичная половина ключа из IdentityFile. Пустая строка, если путь не определить.
  function publicKey(block, home, windows) {
    let file = param(block, 'identityfile');
    if (!file || file.toLowerCase() === 'none') return '';
    file = file.replace(/^(~|%d)(?=[\\/])/, () => home);
    if (/^~|%|\$\{/.test(file) || !quotable(file)) return '';
    if (windows) file = file.replace(/\//g, '\\');
    return file.endsWith('.pub') ? file : `${file}.pub`;
  }

  // Запись о сервере в known_hosts: для порта не 22 она выглядит как [адрес]:порт.
  function knownHost(block, name) {
    if (param(block, 'userknownhostsfile')) return '';
    const alias = param(block, 'hostkeyalias');
    const host = alias || param(block, 'hostname').replace(/%h/g, name) || name;
    if (!SAFE_NAME.test(host) || host.includes('%')) return '';
    const port = param(block, 'port');
    return !alias && /^\d+$/.test(port) && port !== '22' ? `[${host}]:${port}` : host;
  }

  function build(block, { path, isDefault, home, platform }) {
    const name = SshConfig.connectName(block);
    if (!SAFE_NAME.test(name) || (!isDefault && !quotable(path))) return null;
    const windows = platform === 'win32';
    const cfg = isDefault ? '' : `-F "${path}" `;
    const remote = name.includes(':') ? `[${name}]` : name;
    const cmd = (title, note, ...parts) => ({ title, note, parts });

    const files = [
      cmd('Файл на сервер', '', `scp ${cfg}`, ph('file.txt'), ` ${remote}:`, ph('~/')),
      cmd('Файл с сервера', 'Сохранится в рабочую папку', `scp ${cfg}${remote}:`, ph('~/file.txt'), ' .'),
      cmd('Папка на сервер', '', `scp -r ${cfg}`, ph('folder'), ` ${remote}:`, ph('~/')),
    ];
    if (!windows && (isDefault || !path.includes("'"))) {
      const shell = isDefault ? '' : `-e 'ssh -F "${path}"' `;
      files.push(cmd('Синхронизация папки', 'Передаёт только изменения, rsync нужен и на сервере',
        `rsync -avz ${shell}`, ph('folder/'), ` ${remote}:`, ph('~/folder/')));
    }
    files.push(cmd('Работа с файлами по SFTP', '', `sftp ${cfg}${remote}`));

    const tunnels = [
      cmd('Порт сервера у себя', 'Сайт с порта 80 сервера откроется на http://localhost:8080',
        `ssh ${cfg}-N -L `, ph('8080'), ':', ph('localhost:80'), ` ${name}`),
      cmd('Свой порт на сервере', 'Программа с вашего порта 3000 станет доступна на сервере на порту 8080',
        `ssh ${cfg}-N -R `, ph('8080'), ':', ph('localhost:3000'), ` ${name}`),
      cmd('SOCKS-прокси через сервер', 'В браузере укажите прокси localhost:1080',
        `ssh ${cfg}-N -D `, ph('1080'), ` ${name}`),
    ];

    const key = publicKey(block, home, windows);
    const append = `ssh ${cfg}${name} "umask 077; mkdir -p ~/.ssh && cat >> ~/.ssh/authorized_keys"`;
    const keyNote = key ? 'Сервер один раз спросит пароль' : 'Ключ в карточке не указан, проверьте файл в команде';
    const keyPart = key || ph(`${home}${windows ? '\\.ssh\\' : '/.ssh/'}id_ed25519.pub`);
    const keys = [
      !windows && isDefault
        ? cmd('Скопировать ключ на сервер', keyNote, 'ssh-copy-id -i "', keyPart, `" ${name}`)
        : cmd('Скопировать ключ на сервер', keyNote, `${windows ? 'type' : 'cat'} "`, keyPart, `" | ${append}`),
    ];
    const known = knownHost(block, name);
    if (known) {
      keys.push(cmd('Забыть старый ключ сервера', 'Если сервер переустановлен и ssh пишет, что его ключ изменился',
        `ssh-keygen -R "${known}"`));
    }

    return {
      login: cmd('Вход', '', `ssh ${cfg}${name}`),
      groups: [
        { id: 'files', title: 'Копирование файлов', commands: files },
        { id: 'tunnels', title: 'Туннели', commands: tunnels },
        { id: 'keys', title: 'Ключи', commands: keys },
        {
          id: 'more', title: 'Запуск и проверка',
          commands: [
            cmd('Выполнить одну команду', '', `ssh ${cfg}${name} "`, ph('uptime'), '"'),
            cmd('Подробный вход', 'Показывает, на каком шаге не получается подключиться', `ssh ${cfg}-v ${name}`),
            cmd('Итоговые параметры', 'Всё, что ssh применит с учётом общих параметров', `ssh ${cfg}-G ${name}`),
          ],
        },
      ],
    };
  }

  const text = (command) => command.parts.map((p) => (typeof p === 'string' ? p : p.ph)).join('');
  return { build, text };
});
