'use strict';
// Окно настроек: язык и оформление. Выбор действует сразу, без перезапуска.
window.Settings = (() => {
  async function open() {
    if (document.querySelector('dialog[open]')) return;
    const current = await api.settings();
    if (document.querySelector('dialog[open]')) return;
    const dialog = el('dialog', 'form settings');

    function choice(name, label, options) {
      const select = el('select', '', ...options.map(([value, text]) => new Option(text, value)));
      select.name = name;
      select.value = current[name];
      select.addEventListener('change', async () => {
        const before = current.lang;
        Object.assign(current, await api.saveSettings({ [name]: select.value }));
        if (current.lang !== before) applyLanguage(current.lang);
        fill(name);
      });
      return el('label', 'field', el('span', '', label), select);
    }

    function fill(focus) {
      const done = el('button', 'primary', t('settings.done'));
      done.type = 'submit';
      const form = el('form', '',
        el('h1', '', t('settings.title')),
        el('div', 'form-body',
          choice('language', t('settings.language'),
            [['system', t('settings.system')], ...I18n.LANGUAGES.map((l) => [l, I18n.nameOf(l)])]),
          choice('theme', t('settings.theme'),
            [['system', t('settings.system')], ['light', t('settings.light')], ['dark', t('settings.dark')]])),
        el('div', 'form-foot', done));
      form.method = 'dialog';
      dialog.setAttribute('aria-label', t('settings.title'));
      dialog.replaceChildren(form);
      form.elements[focus].focus();
    }

    dialog.addEventListener('close', () => dialog.remove());
    document.body.append(dialog);
    dialog.showModal();
    fill('language');
  }
  $('settings').addEventListener('click', open);
  return { open };
})();
