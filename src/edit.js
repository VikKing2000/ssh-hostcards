'use strict';
// Добавление и правка блоков Host в тексте config. Меняются только строки самого блока,
// все остальные строки, их отступы и переводы строк остаются прежними.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./parser.js'));
  else root.SshEdit = factory(root.SshConfig);
})(typeof self !== 'undefined' ? self : this, function (SshConfig) {
  const { parse, splitDirective, splitWords, unquote, cleanTitle, RAW_VALUE } = SshConfig;
  // Здесь значение всегда одно, поэтому кавычки вокруг пробелов программа ставит сама.
  const SINGLE = new Set(['hostname', 'user', 'identityfile', 'certificatefile', 'identityagent', 'controlpath',
    'revokedhostkeys', 'securitykeyprovider', 'pkcs11provider', 'xauthlocation']);

  // Строка параметра по частям: «отступ и ключ», значение, хвост с комментарием.
  function pieces(raw) {
    const { key, value } = splitDirective(raw);
    const [, prefix, rest] = /^(\s*"?[A-Za-z][A-Za-z0-9]*"?(?:\s*=\s*|\s+))(.*)$/.exec(raw);
    return { key, prefix, value, tail: rest.slice(value.length) };
  }
  const shown = (key, value) => (SINGLE.has(key) ? unquote(value) : value);
  function written(key, text, wasQuoted) {
    if (!SINGLE.has(key)) return text;
    const plain = unquote(text);
    return wasQuoted || /[\s#]/.test(plain) ? `"${plain}"` : plain;
  }

  // Постоянные поля формы, в этом порядке они записываются в новый блок.
  const FIXED = [['hostname', 'HostName'], ['user', 'User']];

  // То, что показывает форма. params: действующие параметры, кроме первых HostName и User.
  function read(text, block) {
    const { lines } = parse(text);
    const params = block.items.filter((i) => i.kind === 'param' && !i.disabled)
      .map((i) => ({ line: i.line, name: i.name, value: shown(i.key, pieces(lines[i.line - 1]).value) }));
    const fixed = {};
    for (const [field, name] of FIXED) {
      const at = params.findIndex((p) => p.name === name);
      const [found] = at < 0 ? [null] : params.splice(at, 1);
      fixed[field] = found ? found.value : '';
      fixed[`${field}Line`] = found ? found.line : null;
    }
    return {
      headLine: block.headLine,
      title: block.title,
      host: pieces(lines[block.headLine - 1]).value,
      ...fixed,
      params,
    };
  }

  // Общим блокам вроде «Host *» адрес и имя пользователя не навязываем: они подействовали бы на все подключения.
  const isConnection = (host) => splitWords(host).some((p) => !/[*?!]/.test(p));

  function closedQuotes(value) {
    let quote = '';
    for (let i = 0; i < value.length; i++) {
      if (value[i] === '\\' && /["'\\]/.test(value[i + 1] || '')) i++;
      else if (quote) { if (value[i] === quote) quote = ''; }
      else if (value[i] === '"' || value[i] === "'") quote = value[i];
    }
    return !quote;
  }

  const fail = (field, error) => ({ error, field });
  // eslint-disable-next-line no-control-regex
  const CONTROL = /[\x00-\x08\x0a-\x1f\x7f]/;

  function check(form, blocks, target) {
    if (!form.title) return fail('title', 'Напишите комментарий, он станет заголовком карточки.');
    if (CONTROL.test(form.title) || !/[\p{L}\p{N}]/u.test(form.title)) {
      return fail('title', 'В комментарии нужна хотя бы одна буква или цифра.');
    }
    if (!form.host) return fail('host', 'Укажите хост.');
    if (CONTROL.test(form.host) || !closedQuotes(form.host) || /^[-#=]/.test(form.host)) {
      return fail('host', 'Такое имя хоста ssh не примет.');
    }
    const others = blocks.filter((b) => b !== target && b.type === 'host' && !b.disabled).flatMap((b) => b.patterns);
    const own = target ? target.patterns : [];
    const taken = splitWords(form.host).find((p) => !own.includes(p) && others.includes(p));
    if (taken) return fail('host', `Хост ${taken} уже есть в этом файле.`);
    const required = isConnection(form.host);
    if (!form.hostname && required) return fail('hostname', 'Укажите адрес сервера.');
    if (!form.user && required) return fail('user', 'Укажите имя пользователя.');
    const bad = (key, value) => CONTROL.test(value) ||
      (!RAW_VALUE.has(key) && !closedQuotes(written(key, value, false))) ||
      (SINGLE.has(key) && unquote(value).includes('"'));
    if (bad('hostname', form.hostname) || /\s/.test(form.hostname)) return fail('hostname', 'Такой адрес сервера ssh не примет.');
    if (bad('user', form.user)) return fail('user', 'Такое имя пользователя ssh не примет.');
    for (const [i, p] of form.params.entries()) {
      if (!/^[A-Za-z][A-Za-z0-9]*$/.test(p.name) || /^(host|match)$/i.test(p.name)) return fail(i, 'Выберите параметр.');
      if (!p.value) return fail(i, 'Укажите значение или уберите параметр.');
      if (bad(p.name.toLowerCase(), p.value)) return fail(i, 'Проверьте кавычки в значении.');
    }
    return null;
  }

  // Текст вместе с исходными переводами строк.
  function splitLines(text) {
    const rows = [];
    for (const m of text.matchAll(/([^\r\n]*)(\r\n|\n|\r|$)/g)) {
      if (m[0]) rows.push({ text: m[1], eol: m[2] });
    }
    return rows;
  }
  function insert(rows, at, texts, eol) {
    const added = texts.map((text) => ({ text, eol }));
    if (at === rows.length && at > 0 && !rows[at - 1].eol) {
      rows[at - 1].eol = eol;
      added[added.length - 1].eol = '';
    }
    rows.splice(at, 0, ...added);
  }

  const paramLine = (indent, name, value) => `${indent}${name} ${written(name.toLowerCase(), value, false)}`;
  const indentOf = (raw) => /^\s*/.exec(raw)[0];

  // form: { headLine, title, host, hostname, user, params: [{ line, name, value }] }.
  // Без headLine блок новый. Ответ: { text, headLine } или { error, field },
  // field: 'title', 'host', 'hostname', 'user', номер параметра или '' для ошибки без поля.
  function apply(text, input) {
    const form = {
      ...input, title: cleanTitle(input.title.trim()), host: input.host.trim(),
      hostname: input.hostname.trim(), user: input.user.trim(),
      params: input.params.map((p) => ({ ...p, value: p.value.trim() })),
    };
    const before = parse(text);
    const target = form.headLine ? before.blocks.find((b) => b.headLine === form.headLine) : null;
    if (form.headLine && (!target || target.type !== 'host' || target.disabled)) {
      return fail('', 'Это соединение не найдено в файле.');
    }
    const problem = check(form, before.blocks, target);
    if (problem) return problem;

    const bom = text.startsWith('\uFEFF') ? '\uFEFF' : '';
    const rows = splitLines(text.slice(bom.length));
    const eol = (rows.find((r) => r.eol) || { eol: '\n' }).eol;
    const headLine = target
      ? change(rows, eol, form, before.lines, target)
      : add(rows, eol, form, before);
    const result = bom + rows.map((r) => r.text + r.eol).join('');
    return verify(before, parse(result), form, target, headLine) || { text: result, headLine };
  }

  // Параметры до первого Host действуют на все подключения. Новый блок встаёт сразу после них:
  // выше он забрал бы их себе.
  function add(rows, eol, form, { blocks, lines }) {
    const at = blocks[0] && blocks[0].type === 'global' ? blocks[0].endLine : 0;
    const sample = blocks.filter((b) => b.type === 'host' && !b.disabled).flatMap((b) => b.items)
      .find((i) => i.kind === 'param' && !i.disabled);
    const indent = sample ? indentOf(lines[sample.line - 1]) : '  ';
    const texts = [`# ${form.title}`, `Host ${form.host}`];
    for (const [field, name] of FIXED) if (form[field]) texts.push(paramLine(indent, name, form[field]));
    texts.push(...form.params.map((p) => paramLine(indent, p.name, p.value)));
    const gap = at > 0 && lines[at - 1].trim() ? 1 : 0;
    if (gap) texts.unshift('');
    if (at < lines.length && lines[at].trim()) texts.push('');
    insert(rows, at, texts, eol);
    return at + gap + 2;
  }

  function change(rows, eol, form, lines, target) {
    const old = read(lines.join('\n'), target);
    const { prefix: headPrefix, tail: headTail } = pieces(lines[target.headLine - 1]);
    if (form.host !== old.host) rows[target.headLine - 1].text = headPrefix + form.host + headTail;

    const fixed = (values) => FIXED.map(([field, name]) => ({ line: old[`${field}Line`], name, value: values[field] }));
    const oldParams = [...fixed(old).filter((p) => p.line), ...old.params];
    const newParams = [...fixed(form).filter((p) => p.value), ...form.params];
    const removed = new Set(oldParams.map((p) => p.line));
    const added = [];
    for (const p of newParams) {
      const was = p.line && oldParams.find((o) => o.line === p.line);
      if (!was) { added.push(p); continue; }
      removed.delete(p.line);
      if (was.name === p.name && was.value === p.value) continue;
      const raw = lines[p.line - 1];
      const part = pieces(raw);
      const key = p.name.toLowerCase();
      rows[p.line - 1].text = key === part.key
        ? part.prefix + written(key, p.value, /^"/.test(part.value)) + part.tail
        : paramLine(indentOf(raw), p.name, p.value) + part.tail;
    }

    // Снизу вверх, чтобы номера строк выше не сдвигались.
    const inside = target.items.filter((i) => i.kind === 'param');
    const sample = inside.find((i) => !i.disabled) || inside[0];
    const indent = sample ? indentOf(lines[sample.line - 1]) : `${indentOf(lines[target.headLine - 1])}  `;
    const last = inside.length ? inside[inside.length - 1].line : target.headLine;
    if (added.length) insert(rows, last, added.map((p) => paramLine(indent, p.name, p.value)), eol);
    for (const line of [...removed].sort((a, b) => b - a)) rows.splice(line - 1, 1);

    if (form.title === target.title) return target.headLine;
    if (target.titleLine) {
      const row = rows[target.titleLine - 1];
      const at = row.text.indexOf(target.title);
      row.text = row.text.slice(0, at) + form.title + row.text.slice(at + target.title.length);
      return target.headLine;
    }
    insert(rows, target.headLine - 1, [`${indentOf(lines[target.headLine - 1])}# ${form.title}`], eol);
    return target.headLine + 1;
  }

  // Последняя проверка перед записью: читаем получившийся текст заново и убеждаемся,
  // что в блоке именно то, что ввели, а остальные блоки не изменились.
  function verify(before, after, form, target, headLine) {
    const block = after.blocks.find((b) => b.headLine === headLine);
    if (!block || block.title !== form.title) {
      return fail('title', 'Такой комментарий читается как параметр ssh. Измените текст.');
    }
    const now = read(after.lines.join('\n'), block);
    if (now.host !== form.host) return fail('host', 'Такое имя хоста ssh не примет.');
    if (now.hostname !== unquote(form.hostname)) return fail('hostname', 'Такой адрес сервера ssh не примет.');
    if (now.user !== unquote(form.user)) return fail('user', 'Такое имя пользователя ssh не примет.');
    const value = (p) => shown(p.name.toLowerCase(), p.value);
    const left = [...now.params];
    for (const [i, p] of form.params.entries()) {
      const at = left.findIndex((n) => n.name.toLowerCase() === p.name.toLowerCase() && n.value === value(p));
      if (at < 0) return fail(i, 'Такое значение ssh прочитает иначе. Проверьте «#» и «=».');
      left.splice(at, 1);
    }
    const kept = (b) => JSON.stringify(b.items.filter((i) => i.kind === 'comment' || i.disabled).map((i) => [i.name, i.text, i.value]));
    const rest = ({ blocks, errors }, skip) => JSON.stringify([blocks.filter((b) => b !== skip), errors],
      (key, v) => (/^(id|line|\w+Line)$/.test(key) ? undefined : v));
    const same = !left.length && rest(before, target) === rest(after, block) &&
      (!target || (kept(target) === kept(block) && target.description === block.description));
    return same ? null : fail('', 'Правка задела бы другие части файла, поэтому ничего не записано.');
  }

  return { read, apply };
});
