'use strict';
// Разбор ssh_config. Сам файл здесь не меняется, правка блоков лежит в edit.js.
// Работает и в Node, и в окне приложения, без зависимостей.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SshConfig = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const KEYWORDS = `
    AddKeysToAgent AddressFamily BatchMode BindAddress BindInterface CanonicalDomains
    CanonicalizeFallbackLocal CanonicalizeHostname CanonicalizeMaxDots CanonicalizePermittedCNAMEs
    CASignatureAlgorithms CertificateFile ChannelTimeout CheckHostIP Ciphers ClearAllForwardings
    Compression ConnectionAttempts ConnectTimeout ControlMaster ControlPath ControlPersist
    DynamicForward EnableEscapeCommandline EnableSSHKeysign EscapeChar ExitOnForwardFailure
    FingerprintHash ForkAfterAuthentication ForwardAgent ForwardX11 ForwardX11Timeout
    ForwardX11Trusted GatewayPorts GlobalKnownHostsFile GSSAPIAuthentication
    GSSAPIDelegateCredentials HashKnownHosts Host HostbasedAcceptedAlgorithms
    HostbasedAuthentication HostKeyAlgorithms HostKeyAlias HostName IdentitiesOnly IdentityAgent
    IdentityFile IgnoreUnknown Include IPQoS KbdInteractiveAuthentication KbdInteractiveDevices
    KexAlgorithms KnownHostsCommand LocalCommand LocalForward LogLevel LogVerbose MACs Match
    NoHostAuthenticationForLocalhost NumberOfPasswordPrompts ObscureKeystrokeTiming
    PasswordAuthentication PermitLocalCommand PermitRemoteOpen PKCS11Provider Port
    PreferredAuthentications ProxyCommand ProxyJump ProxyUseFdpass PubkeyAcceptedAlgorithms
    PubkeyAcceptedKeyTypes PubkeyAuthentication RekeyLimit RemoteCommand RemoteForward RequestTTY
    RequiredRSASize RevokedHostKeys SecurityKeyProvider SendEnv ServerAliveCountMax
    ServerAliveInterval SessionType SetEnv StdinNull StreamLocalBindMask StreamLocalBindUnlink
    StrictHostKeyChecking SyslogFacility TCPKeepAlive Tag Tunnel TunnelDevice UpdateHostKeys
    UseKeychain User UserKnownHostsFile VerifyHostKeyDNS VersionAddendum VisualHostKey
    XAuthLocation`.trim().split(/\s+/);
  const CANONICAL = new Map(KEYWORDS.map((k) => [k.toLowerCase(), k]));
  // Параметры, у которых в значении обычно несколько слов.
  const MULTIWORD = new Set(['proxycommand', 'localcommand', 'remotecommand', 'knownhostscommand',
    'localforward', 'remoteforward', 'dynamicforward', 'sendenv', 'setenv', 'userknownhostsfile',
    'globalknownhostsfile', 'canonicaldomains', 'include', 'match', 'host', 'rekeylimit', 'ipqos',
    'permitremoteopen', 'channeltimeout', 'controlpersist']);
  // Здесь «#» может быть частью команды, поэтому хвост не отрезаем.
  const RAW_VALUE = new Set(['proxycommand', 'localcommand', 'remotecommand', 'knownhostscommand']);

  // «Ключ значение», «Ключ=значение» и «Ключ = значение».
  function splitDirective(text) {
    const m = /^"?([A-Za-z][A-Za-z0-9]*)"?(?:\s*=\s*|\s+)(.*)$/.exec(text.trim());
    if (!m) return null;
    const key = m[1].toLowerCase();
    let value = m[2].trim();
    let note = '';
    if (!RAW_VALUE.has(key)) [value, note] = cutTrailingComment(value);
    return { key, name: CANONICAL.get(key) || m[1], value, note };
  }

  function cutTrailingComment(value) {
    let quote = '';
    for (let i = 0; i < value.length; i++) {
      const c = value[i];
      if (c === '\\' && quote) i++;
      else if (quote) { if (c === quote) quote = ''; }
      else if (c === '"' || c === "'") quote = c;
      else if (c === '#' && (i === 0 || /\s/.test(value[i - 1]))) {
        return [value.slice(0, i).trim(), value.slice(i).replace(/^#+\s*/, '')];
      }
    }
    return [value, ''];
  }

  function splitWords(value) {
    return (value.match(/"[^"]*"|\S+/g) || []).map((w) => w.replace(/^"(.*)"$/, '$1'));
  }

  function unquote(value) {
    const m = /^"([^"]*)"$/.exec(value);
    return m ? m[1] : value;
  }

  // Отличает выключенный параметр (#ProxyCommand none) от обычного текста (# User guide for ops).
  function parseDisabled(line) {
    const m = /^(\s*)#+(\s*)(.*)$/.exec(line);
    if (!m) return null;
    const d = splitDirective(m[3]);
    if (!d || !d.value || !CANONICAL.has(d.key)) return null;
    if (!m[1] && m[2] === ' ' && !/^[A-Za-z0-9]+\s*=/.test(m[3])) return null;
    if (!MULTIWORD.has(d.key) && splitWords(d.value).length > 1) return null;
    return d;
  }

  const isComment = (line) => /^\s*#/.test(line);
  const isBlank = (line) => /^\s*$/.test(line);
  const commentText = (line) => line.replace(/^\s*#+\s?/, '').trim();
  const isDecoration = (text) => !/[\p{L}\p{N}]/u.test(text);
  const cleanTitle = (text) => text.replace(/^[-=*~_\s]{2,}|[-=*~_#\s]{2,}$/g, '').trim();

  // Начало целиком закомментированного блока: «#Host old», а следом «#  HostName …».
  function parseDisabledHost(lines, i) {
    const m = /^\s*#+\s*((?:host|match)[\s=].*)$/i.exec(lines[i] || '');
    if (!m || !isComment(lines[i + 1] || '')) return null;
    const next = splitDirective(commentText(lines[i + 1]));
    if (!next || !CANONICAL.has(next.key) || next.key === 'host' || next.key === 'match') return null;
    if (!next.value || (!MULTIWORD.has(next.key) && splitWords(next.value).length > 1)) return null;
    return splitDirective(m[1]);
  }

  function parse(source) {
    const text = source.replace(/^\uFEFF/, '');
    const lines = text.split(/\r\n|\n|\r/);
    if (lines.length && lines[lines.length - 1] === '') lines.pop();

    const blocks = [];
    const errors = [];
    const global = makeBlock('global', '', 0, []);
    let current = global;
    let pending = []; // комментарии, которые пока не ясно к чему относятся

    function makeBlock(type, value, line, comments, disabled = false) {
      const meaningful = comments.filter((c) => cleanTitle(c.text) && !isDecoration(c.text));
      const texts = meaningful.map((c) => cleanTitle(c.text));
      return {
        type, disabled,
        patterns: type === 'host' ? splitWords(value) : [],
        condition: type === 'match' ? value : '',
        title: texts[0] || '',
        description: texts.slice(1).join('\n'),
        titleLine: meaningful.length ? meaningful[0].line : 0,
        startLine: comments.length ? comments[0].line : line,
        headLine: line,
        endLine: line,
        items: [],
      };
    }
    // Комментарий не стоит вплотную над Host: оставляем его внутри блока, если он там и записан.
    function flushPending() {
      for (const c of pending) {
        if (c.indented && current !== global && !isDecoration(c.text)) {
          current.items.push({ kind: 'comment', text: c.text, line: c.line });
          current.endLine = c.line;
        }
      }
      pending = [];
    }
    function addParam(d, line, disabled) {
      flushPending();
      current.items.push({
        kind: 'param', name: d.name, key: d.key, value: unquote(d.value), note: d.note,
        known: CANONICAL.has(d.key), disabled, line,
      });
      current.endLine = line;
    }

    for (let i = 0; i < lines.length; i++) {
      const raw = lines[i];
      const line = i + 1;
      if (isBlank(raw)) { flushPending(); continue; }

      if (isComment(raw)) {
        const head = parseDisabledHost(lines, i);
        if (head) {
          const block = makeBlock(head.key, head.value, line, pending, true);
          pending = [];
          while (i + 1 < lines.length && isComment(lines[i + 1]) && !parseDisabledHost(lines, i + 1)) {
            const d = splitDirective(commentText(lines[i + 1]));
            const ok = d && d.value && CANONICAL.has(d.key) &&
              (MULTIWORD.has(d.key) || splitWords(d.value).length === 1);
            if (!ok) break;
            i++;
            block.items.push({ kind: 'param', name: d.name, key: d.key, value: unquote(d.value),
              note: d.note, known: true, disabled: true, line: i + 1 });
            block.endLine = i + 1;
          }
          blocks.push(block);
          continue;
        }
        const d = parseDisabled(raw);
        if (d) { addParam(d, line, true); continue; }
        pending.push({ text: commentText(raw), line, indented: /^\s/.test(raw) });
        continue;
      }

      const d = splitDirective(raw);
      if (!d || !d.value) {
        flushPending();
        errors.push({ line, text: raw.trim() });
        continue;
      }
      if (d.key === 'host' || d.key === 'match') {
        current = makeBlock(d.key, d.value, line, pending);
        pending = [];
        blocks.push(current);
      } else {
        addParam(d, line, false);
      }
    }
    flushPending();

    if (global.items.length) {
      global.startLine = global.headLine = global.items[0].line;
      blocks.unshift(global);
    }
    blocks.forEach((b, i) => { b.id = i; });
    return { blocks, errors, lines };
  }

  // Имя, которое можно набрать в «ssh …»: без масок и отрицаний.
  function connectName(block) {
    if (block.type !== 'host' || block.disabled) return '';
    return block.patterns.find((p) => !/[*?!]/.test(p)) || '';
  }

  return { parse, connectName, splitDirective, splitWords, unquote, cleanTitle, KEYWORDS, RAW_VALUE };
});
