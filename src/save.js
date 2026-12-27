'use strict';
// Запись config на диск: проверка, что файл не изменился, копия прежнего файла, потом сама запись.
const fs = require('node:fs');
const path = require('node:path');
const { decode, encodeLike } = require('./decode.js');
const edit = require('./edit.js');
const { t, has } = require('./i18n.js');

const KEEP = 20;

function backup(file, bytes, folder) {
  fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const copy = path.join(folder, `${stamp}-${path.basename(file)}`);
  fs.writeFileSync(copy, bytes, { mode: 0o600 });
  for (const name of fs.readdirSync(folder).sort().slice(0, -KEEP)) fs.rmSync(path.join(folder, name), { force: true });
  return copy;
}

// before: текст, по которому открыли форму. Ответ: { headLine } или { error, field }.
function saveConnection(file, before, form, backupFolder) {
  const fail = (error) => ({ error, field: '' });
  try {
    const bytes = fs.readFileSync(file);
    const text = decode(bytes);
    if (text === null || !encodeLike(text, bytes)?.equals(bytes)) {
      return fail(t('save.encoding'));
    }
    // Новому блоку чужие изменения не мешают, а при правке номера строк могли сдвинуться.
    if (form.headLine && text !== before) {
      return fail(t('save.changed'));
    }
    const result = edit.apply(text, form);
    if (result.error) return result;
    const next = encodeLike(result.text, bytes);
    if (!next) return fail(t('save.cp1251'));
    if (next.equals(bytes)) return { headLine: result.headLine };

    // Пишем в тот же файл, а не подменяем его новым: сохраняются права, владелец и символическая ссылка.
    fs.accessSync(file, fs.constants.W_OK);
    const copy = backup(file, bytes, backupFolder);
    try {
      fs.writeFileSync(file, next, { flush: true });
    } catch (e) {
      try { fs.writeFileSync(file, bytes); } catch {
        return fail(t('save.interrupted', { path: copy }));
      }
      throw e;
    }
    return { headLine: result.headLine };
  } catch (e) {
    return fail(has(`save.${e.code}`) ? t(`save.${e.code}`) : t('save.failed', { reason: e.message }));
  }
}

module.exports = { saveConnection };
