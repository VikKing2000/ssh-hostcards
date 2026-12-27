'use strict';
// Байты файла в текст: UTF-8, UTF-16 с меткой, иначе Windows-1251. null, если файл двоичный.
function encodingOf(buf) {
  if (buf[0] === 0xff && buf[1] === 0xfe) return 'utf-16le';
  if (buf[0] === 0xfe && buf[1] === 0xff) return 'utf-16be';
  if (buf.includes(0)) return null;
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(buf);
    return 'utf-8';
  } catch {
    return 'windows-1251';
  }
}
function decode(buf) {
  const encoding = encodingOf(buf);
  return encoding && new TextDecoder(encoding).decode(buf);
}

// Обратно в байты в той же кодировке, что у прежнего содержимого. null, если символа в ней нет
// или это UTF-16: такой файл ssh всё равно не прочитает.
function encodeLike(text, previous) {
  const encoding = encodingOf(previous);
  if (encoding === 'utf-8') {
    const bom = previous.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf]));
    return Buffer.from((bom ? '\uFEFF' : '') + text, 'utf8');
  }
  if (encoding !== 'windows-1251') return null;
  const table = new Map(Array.from({ length: 256 }, (_, i) => [new TextDecoder(encoding).decode(Uint8Array.of(i)), i]));
  const bytes = Array.from(text, (c) => table.get(c));
  return bytes.includes(undefined) ? null : Buffer.from(bytes);
}
module.exports = { decode, encodeLike };
