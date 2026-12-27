'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { parse } = require('../src/parser.js');
const { build, text } = require('../src/commands.js');

const MAC = { path: '/Users/v/.ssh/config', isDefault: true, home: '/Users/v', platform: 'darwin' };
const WIN = { path: 'C:\\Users\\v\\.ssh\\config', isDefault: true, home: 'C:\\Users\\v', platform: 'win32' };
const block = (src) => parse(src).blocks[0];
const all = (b, env) => {
  const c = build(b, env);
  return [c.login, ...c.groups.flatMap((g) => g.commands)].map(text);
};
const LAB = 'Host homelab\n  HostName 192.0.2.10\n  Port 2222\n  IdentityFile /Users/alex/.ssh/id_homelab';

test('homelab на macOS', () => {
  assert.deepEqual(all(block(LAB), MAC), [
    'ssh homelab',
    'scp file.txt homelab:~/',
    'scp homelab:~/file.txt .',
    'scp -r folder homelab:~/',
    'rsync -avz folder/ homelab:~/folder/',
    'sftp homelab',
    'ssh -N -L 8080:localhost:80 homelab',
    'ssh -N -R 8080:localhost:3000 homelab',
    'ssh -N -D 1080 homelab',
    'ssh-copy-id -i "/Users/alex/.ssh/id_homelab.pub" homelab',
    'ssh-keygen -R "[192.0.2.10]:2222"',
    'ssh homelab "uptime"',
    'ssh -v homelab',
    'ssh -G homelab',
  ]);
});

test('Windows: без ssh-copy-id и rsync', () => {
  const list = all(block('Host a\n  IdentityFile ~/.ssh/k'), WIN);
  assert.ok(list.includes('type "C:\\Users\\v\\.ssh\\k.pub" | ssh a "umask 077; mkdir -p ~/.ssh && cat >> ~/.ssh/authorized_keys"'));
  assert.ok(!list.some((c) => /ssh-copy-id|rsync/.test(c)));
});

test('конфиг не на обычном месте передаётся через -F', () => {
  const list = all(block(LAB), { ...MAC, path: '/tmp/my conf', isDefault: false });
  assert.equal(list[0], 'ssh -F "/tmp/my conf" homelab');
  assert.ok(list.includes('rsync -avz -e \'ssh -F "/tmp/my conf"\' folder/ homelab:~/folder/'));
  for (const c of list) if (!c.startsWith('ssh-keygen')) assert.match(c, /-F "\/tmp\/my conf"/);
});

test('путь к ключу: выключенный, none, .pub и подстановки', () => {
  const key = (src) => all(block(`Host a\n  ${src}`), MAC).find((c) => c.startsWith('ssh-copy-id'));
  const fallback = 'ssh-copy-id -i "/Users/v/.ssh/id_ed25519.pub" a';
  assert.equal(key('#IdentityFile ~/.ssh/k'), fallback);
  assert.equal(key('IdentityFile none'), fallback);
  assert.equal(key('IdentityFile ~/.ssh/%h'), fallback);
  assert.equal(key('IdentityFile ~/.ssh/k.pub'), 'ssh-copy-id -i "/Users/v/.ssh/k.pub" a');
});

test('для масок, выключенных блоков и опасных имён команд нет', () => {
  for (const src of ['Host *', 'Host *.lab', 'Host -oProxyCommand=x', 'Host a;reboot', 'Host $(id)', 'Port 1', '#Host a\n#  Port 1']) {
    assert.equal(build(block(`${src}\n  User u`), MAC), null, src);
  }
});
