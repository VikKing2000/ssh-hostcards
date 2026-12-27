'use strict';
// Запись config на диск: проверка, что файл не изменился, копия прежнего файла, потом сама запись.
const fs = require('node:fs');
const path = require('node:path');
const { decode, encodeLike } = require('./decode.js');
const edit = require('./edit.js');

const KEEP = 20;
const REASONS = {
  ENOENT: 'Файл не найден. Возможно, его переместили или удалили.',
  EACCES: 'Нет прав на запись в этот файл.',
  EPERM: 'Система не разрешила записать этот файл.',
  EROFS: 'Диск доступен только для чтения.',
  ENOSPC: 'На диске не осталось места.',
};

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
      return fail('Кодировка файла не позволяет сохранить его без потерь. Пересохраните файл в UTF-8.');
    }
    // Новому блоку чужие изменения не мешают, а при правке номера строк могли сдвинуться.
    if (form.headLine && text !== before) {
      return fail('Файл изменился, пока форма была открыта. Закройте её и откройте заново.');
    }
    const result = edit.apply(text, form);
    if (result.error) return result;
    const next = encodeLike(result.text, bytes);
    if (!next) return fail('Файл в кодировке Windows-1251, в ней нет некоторых введённых символов.');
    if (next.equals(bytes)) return { headLine: result.headLine };

    // Пишем в тот же файл, а не подменяем его новым: сохраняются права, владелец и символическая ссылка.
    fs.accessSync(file, fs.constants.W_OK);
    const copy = backup(file, bytes, backupFolder);
    try {
      fs.writeFileSync(file, next, { flush: true });
    } catch (e) {
      try { fs.writeFileSync(file, bytes); } catch {
        return fail(`Запись прервалась. Прежний файл сохранён здесь: ${copy}`);
      }
      throw e;
    }
    return { headLine: result.headLine };
  } catch (e) {
    return fail(REASONS[e.code] || `Не удалось сохранить файл: ${e.message}`);
  }
}

module.exports = { saveConnection };
