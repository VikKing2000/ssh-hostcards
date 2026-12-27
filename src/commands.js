'use strict';
// Готовые команды ssh для выбранного подключения. Приложение их показывает, копирует и открывает в терминале.
// Команда хранится кусками: строка идёт как есть, { ph } это пример, который пользователь заменит.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./parser.js'), require('./i18n.js'));
  else root.SshCommands = factory(root.SshConfig, root.I18n);
})(typeof self !== 'undefined' ? self : this, function (SshConfig, { t }) {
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
      cmd(t('cmd.upload'), '', `scp ${cfg}`, ph('file.txt'), ` ${remote}:`, ph('~/')),
      cmd(t('cmd.download'), t('cmd.downloadNote'), `scp ${cfg}${remote}:`, ph('~/file.txt'), ' .'),
      cmd(t('cmd.uploadFolder'), '', `scp -r ${cfg}`, ph('folder'), ` ${remote}:`, ph('~/')),
    ];
    if (!windows && (isDefault || !path.includes("'"))) {
      const shell = isDefault ? '' : `-e 'ssh -F "${path}"' `;
      files.push(cmd(t('cmd.sync'), t('cmd.syncNote'),
        `rsync -avz ${shell}`, ph('folder/'), ` ${remote}:`, ph('~/folder/')));
    }
    files.push(cmd(t('cmd.sftp'), '', `sftp ${cfg}${remote}`));

    const tunnels = [
      cmd(t('cmd.local'), t('cmd.localNote'),
        `ssh ${cfg}-N -L `, ph('8080'), ':', ph('localhost:80'), ` ${name}`),
      cmd(t('cmd.remote'), t('cmd.remoteNote'),
        `ssh ${cfg}-N -R `, ph('8080'), ':', ph('localhost:3000'), ` ${name}`),
      cmd(t('cmd.socks'), t('cmd.socksNote'),
        `ssh ${cfg}-N -D `, ph('1080'), ` ${name}`),
    ];

    const key = publicKey(block, home, windows);
    const append = `ssh ${cfg}${name} "umask 077; mkdir -p ~/.ssh && cat >> ~/.ssh/authorized_keys"`;
    const keyNote = key ? t('cmd.copyKeyNote') : t('cmd.copyKeyNone');
    const keyPart = key || ph(`${home}${windows ? '\\.ssh\\' : '/.ssh/'}id_ed25519.pub`);
    const keys = [
      !windows && isDefault
        ? cmd(t('cmd.copyKey'), keyNote, 'ssh-copy-id -i "', keyPart, `" ${name}`)
        : cmd(t('cmd.copyKey'), keyNote, `${windows ? 'type' : 'cat'} "`, keyPart, `" | ${append}`),
    ];
    const known = knownHost(block, name);
    if (known) {
      keys.push(cmd(t('cmd.forget'), t('cmd.forgetNote'),
        `ssh-keygen -R "${known}"`));
    }

    return {
      login: { ...cmd(t('cmd.login'), '', `ssh ${cfg}${name}`), main: true },
      groups: [
        { id: 'files', title: t('cmd.files'), commands: files },
        { id: 'tunnels', title: t('cmd.tunnels'), commands: tunnels },
        { id: 'keys', title: t('cmd.keys'), commands: keys },
        {
          id: 'more', title: t('cmd.more'),
          commands: [
            cmd(t('cmd.one'), '', `ssh ${cfg}${name} "`, ph('uptime'), '"'),
            cmd(t('cmd.verbose'), t('cmd.verboseNote'), `ssh ${cfg}-v ${name}`),
            cmd(t('cmd.effective'), t('cmd.effectiveNote'), `ssh ${cfg}-G ${name}`),
          ],
        },
      ],
    };
  }

  const text = (command) => command.parts.map((p) => (typeof p === 'string' ? p : p.ph)).join('');
  return { build, text };
});
