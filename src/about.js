'use strict';
// Окно «О программе». Системное окно macOS берёт слова из языка системы, поэтому оно своё.
window.About = (() => {
  async function open() {
    const { version, license } = await api.about();
    if (document.querySelector('dialog[open]')) return;
    const close = el('button', 'primary', t('about.close'));
    close.type = 'submit';
    const form = el('form', '',
      el('h1', '', 'SSH HostCards'),
      el('div', 'form-body',
        el('p', '', t('about.version', { version })),
        el('p', '', t('about.text')),
        el('p', '', /^Copyright.*$/m.exec(license)[0]),
        el('p', '', t('about.license')),
        el('details', '', el('summary', '', t('about.licenseText')), el('pre', 'license', license)),
        el('p', 'note', t('about.electron'))),
      el('div', 'form-foot', close));
    form.method = 'dialog';
    const dialog = el('dialog', 'form about', form);
    dialog.setAttribute('aria-label', t('menu.about'));
    dialog.addEventListener('close', () => dialog.remove());
    document.body.append(dialog);
    dialog.showModal();
    close.focus();
  }
  return { open };
})();
