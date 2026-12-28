(() => {
  const section = document.getElementById('usage');
  const toggle = section?.querySelector('.yu-toggle');
  if (!toggle) return;
  const options = Array.from(toggle.querySelectorAll('button'));
  const panels = section.querySelectorAll('[data-account]');
  for (const button of options) button.addEventListener('click', () => {
    for (const tab of options) tab.setAttribute('aria-pressed', String(tab === button));
    for (const panel of panels) panel.hidden = panel.dataset.account !== button.dataset.scope;
  });
  toggle.hidden = false;
})();
