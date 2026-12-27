'use strict';
// Тексты интерфейса на выбранном языке. Один и тот же файл работает в главном процессе и в окне.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory({
      ru: require('./locales/ru.js'), en: require('./locales/en.js'),
      de: require('./locales/de.js'), zh: require('./locales/zh.js'),
    });
  } else root.I18n = factory(root.LOCALES);
})(typeof self !== 'undefined' ? self : this, function (LOCALES) {
  // В этом порядке языки стоят в настройках.
  const LANGUAGES = ['en', 'zh', 'ru', 'de'];
  let lang = 'en';
  let rules = new Intl.PluralRules(lang);

  function setLanguage(next) {
    lang = LANGUAGES.includes(next) ? next : 'en';
    rules = new Intl.PluralRules(lang);
  }

  // Первый знакомый язык из списка системы, иначе английский.
  function detect(preferred) {
    return preferred.map((tag) => tag.toLowerCase().split(/[-_]/)[0]).find((l) => LANGUAGES.includes(l)) || 'en';
  }

  const has = (key) => key in LOCALES[lang].ui;
  function t(key, values = {}) {
    let text = LOCALES[lang].ui[key];
    if (text === undefined) throw new Error(`Нет текста ${key}`);
    if (typeof text === 'object') text = text[rules.select(values.n)] || text.other;
    return text.replace(/\{(\w+)\}/g, (_, name) => String(values[name]));
  }
  const param = (name) => LOCALES[lang].params[name.toLowerCase()] || '';
  const nameOf = (l) => LOCALES[l].name;

  return { LANGUAGES, LOCALES, setLanguage, detect, has, t, param, nameOf };
});
