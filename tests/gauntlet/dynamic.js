(() => {
  'use strict';
  const host = document.getElementById('dynamic');
  if (!host) return;
  const make = (tag, text, attrs = {}) => {
    const node = document.createElement(tag);
    if (text != null) node.textContent = text;
    for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
    return node;
  };
  const button = (id, text) => make('button', text, { id: `dynamic-${id}`, type: 'button' });
  const title = make('h3', 'Transient and changing interface');
  const help = make('p', 'Switch views, replace nodes, open the dialog or popover, and trigger transient or delayed content. Re-query after each change; generated IDs and node identity can change.');
  const controls = make('div', null, { class: 'row' });
  const home = button('home', 'Home view'), details = button('details', 'Details view');
  const replace = button('replace', 'Replace same ID'), regenerate = button('regenerate', 'Regenerate ID');
  const flash = button('flash', 'Show transient control'), dialogButton = button('open-dialog', 'Open dialog');
  const popButton = button('open-popover', 'Toggle popover'), slow = button('slow', 'Start slow render'), fast = button('fast', 'Start fast render');
  controls.append(home, details, replace, regenerate, flash, dialogButton, popButton, slow, fast);
  const grid = make('div', null, { class: 'grid' });
  const view = make('div', null, { id: 'dynamic-view', class: 'card' });
  const mutation = make('div', null, { class: 'card' });
  const transient = make('div', null, { id: 'dynamic-transient-area', class: 'card' });
  const delayed = make('div', null, { id: 'dynamic-delayed-area', class: 'card', 'aria-live': 'polite' });
  grid.append(view, mutation, transient, delayed);
  // The portal is a sibling of the cards rather than a child of its trigger.
  const portal = make('div', null, { id: 'dynamic-portal' });
  const decoy = make('div', null, { hidden: '', 'aria-hidden': 'true', id: 'dynamic-decoys' });
  const hiddenSave = make('button', 'Save changes', { type: 'button', 'data-action': 'save' });
  const hiddenConfirm = make('button', 'Confirm', { type: 'button', 'data-action': 'confirm' });
  decoy.append(hiddenSave, hiddenConfirm);
  host.append(title, help, controls, grid, portal, decoy);

  let viewSave, sameId, generated, flashNode, dialog, confirm, popover, popAction, delayedNode;
  let generation = 0, flashTimer, renderTimer, request = 0, replacement = 0;
  function renderView(name) {
    const heading = make('h4', name === 'home' ? 'Home' : 'Details');
    viewSave = make('button', 'Save changes', { type: 'button', 'data-action': 'save' });
    view.replaceChildren(heading, make('p', `Current view: ${name}`), viewSave);
  }
  function renderMutation() {
    sameId = make('button', `Stable ID, instance ${++replacement}`, { id: 'dynamic-same-id', type: 'button' });
    generated = make('button', 'Generated identifier', { id: `dynamic-generated-${++generation}`, type: 'button', 'data-kind': 'generated' });
    mutation.replaceChildren(make('h4', 'Replacement nodes'), sameId, generated);
  }
  home.addEventListener('click', () => renderView('home'));
  details.addEventListener('click', () => renderView('details'));
  replace.addEventListener('click', renderMutation);
  regenerate.addEventListener('click', renderMutation);
  flash.addEventListener('click', () => {
    clearTimeout(flashTimer);
    flashNode = make('button', 'Transient action', { id: 'dynamic-transient', type: 'button' });
    transient.replaceChildren(flashNode);
    flashTimer = setTimeout(() => { flashNode.remove(); flashNode = null; }, 1800);
  });
  dialogButton.addEventListener('click', () => {
    if (dialog?.isConnected) return;
    dialog = make('dialog', null, { id: 'dynamic-dialog', 'aria-label': 'Confirm change' });
    confirm = make('button', 'Confirm', { type: 'button', 'data-action': 'confirm' });
    const close = button('close-dialog', 'Cancel');
    const dismiss = () => { if (dialog.open) dialog.close(); dialog.remove(); dialog = null; confirm = null; };
    close.addEventListener('click', dismiss); confirm.addEventListener('click', dismiss);
    dialog.addEventListener('cancel', event => { event.preventDefault(); dismiss(); });
    dialog.append(make('p', 'Confirm this simulated change?'), confirm, close); portal.append(dialog);
    if (typeof dialog.showModal === 'function') dialog.showModal(); else dialog.setAttribute('open', '');
  });
  popButton.addEventListener('click', () => {
    if (popover?.isConnected) { popover.remove(); popover = null; popAction = null; popButton.setAttribute('aria-expanded', 'false'); return; }
    popover = make('div', null, { id: 'dynamic-popover', role: 'region', 'aria-label': 'Quick actions' });
    popAction = make('button', 'Quick action', { type: 'button', 'data-action': 'quick' });
    popover.append(popAction); portal.append(popover); popButton.setAttribute('aria-expanded', 'true');
  });
  popButton.setAttribute('aria-expanded', 'false');
  function load(label, delay) {
    const token = ++request;
    // Keep older callbacks scheduled to exercise stale response suppression.
    delayedNode = null;
    delayed.replaceChildren(make('p', `Loading ${label}…`));
    renderTimer = setTimeout(() => {
      if (token !== request) return;
      delayedNode = make('button', `${label} result`, { id: 'dynamic-loaded', type: 'button', 'data-result': label });
      delayed.replaceChildren(delayedNode);
    }, delay);
  }
  slow.addEventListener('click', () => load('slow', 1400));
  fast.addEventListener('click', () => load('fast', 200));
  renderView('home'); renderMutation();
  const connected = node => node?.isConnected ? [node] : [];
  const cases = [
    ['home control', '#dynamic-home', () => connected(home)],
    ['details control', '#dynamic-details', () => connected(details)],
    ['current view save', '#dynamic-view [data-action="save"]', () => connected(viewSave)],
    ['hidden save decoy', '#dynamic-decoys [data-action="save"]', () => connected(hiddenSave)],
    ['same ID replacement', '#dynamic-same-id', () => connected(sameId)],
    ['generated ID control', '#dynamic [data-kind="generated"]', () => connected(generated)],
    ['transient control', '#dynamic-transient', () => connected(flashNode)],
    ['dialog', '#dynamic-dialog', () => connected(dialog)],
    ['dialog confirm', '#dynamic-dialog [data-action="confirm"]', () => connected(confirm)],
    ['hidden confirm decoy', '#dynamic-decoys [data-action="confirm"]', () => connected(hiddenConfirm)],
    ['portal popover', '#dynamic-popover', () => connected(popover)],
    ['popover action', '#dynamic-popover [data-action="quick"]', () => connected(popAction)],
    ['delayed result', '#dynamic-loaded', () => connected(delayedNode)]
  ];
  for (const [name, selector, targets] of cases) window.caseFor({ name: `Dynamic: ${name}`, selector, targets });
})();
