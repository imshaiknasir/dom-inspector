(() => {
  'use strict';
  const root = document.querySelector('#widgets');
  if (!root) return;
  root.innerHTML = `
    <style>
      #widgets [role=listbox], #widgets [role=tree], #widgets [role=menu] { border: 1px solid #888; padding: .35rem; margin: .35rem 0; }
      #widgets [role=option], #widgets [role=treeitem], #widgets [role=menuitem], #widgets [role=tab] { cursor: pointer; padding: .3rem .6rem; }
      #widgets [aria-selected=true], #widgets [aria-current=true] { background: #dceaff; color: #172d50; }
      #widgets [hidden] { display: none; }
      #widgets input { max-width: 100%; }
    </style>
    <h2>Widget playground</h2>
    <div class="grid">
      <article class="card"><h3>Travel search</h3>
        <label for="widgets-city">City</label>
        <input id="widgets-city" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="widgets-city-list" autocomplete="off">
        <div id="widgets-city-list" role="listbox" aria-label="City suggestions" hidden></div>
        <label for="widgets-airport">Airport</label>
        <input id="widgets-airport" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="widgets-airport-list" autocomplete="off">
        <div id="widgets-airport-list" role="listbox" aria-label="Airport suggestions" hidden></div>
      </article>
      <article class="card"><h3>Choose a color</h3>
        <div id="widgets-colors" role="listbox" aria-label="Colors" tabindex="0" aria-activedescendant="widgets-color-red">
          <div id="widgets-color-red" role="option" aria-selected="true">Red</div>
          <div id="widgets-color-blue" role="option" aria-selected="false">Blue</div>
          <div id="widgets-color-green" role="option" aria-selected="false">Green</div>
        </div><output id="widgets-color-output">Red</output>
      </article>
      <article class="card"><h3>Files</h3>
        <div id="widgets-tree" role="tree" aria-label="Files">
          <div id="widgets-folder" role="treeitem" tabindex="0" aria-expanded="true">Projects
            <div role="group"><div id="widgets-file" role="treeitem" tabindex="-1">Notes.txt</div></div>
          </div>
        </div>
      </article>
      <article class="card"><h3>Details</h3>
        <div role="tablist" aria-label="Details">
          <button id="widgets-tab-overview" role="tab" aria-selected="true" aria-controls="widgets-panel-overview">Overview</button>
          <button id="widgets-tab-history" role="tab" aria-selected="false" aria-controls="widgets-panel-history" tabindex="-1">History</button>
        </div>
        <div id="widgets-panel-overview" role="tabpanel" aria-labelledby="widgets-tab-overview">Current details</div>
        <div id="widgets-panel-history" role="tabpanel" aria-labelledby="widgets-tab-history" hidden>Previous details</div>
      </article>
      <article class="card"><h3>Actions</h3>
        <button id="widgets-menu-button" aria-haspopup="menu" aria-expanded="false" aria-controls="widgets-menu">Actions</button>
        <div id="widgets-menu" role="menu" aria-label="Actions" hidden>
          <div id="widgets-menu-copy" role="menuitem" tabindex="-1">Copy</div>
          <div id="widgets-menu-archive" role="menuitem" tabindex="-1">Archive</div>
        </div><output id="widgets-action-output"></output>
      </article>
      <article class="card"><h3>Preferences</h3>
        <button id="widgets-switch" role="switch" aria-checked="false">Notifications</button>
        <div id="widgets-check" role="checkbox" aria-checked="mixed" tabindex="0">Select all</div>
      </article>
    </div>`;
  const find = id => root.querySelector('#widgets-' + id);
  function suggestions(kind, values) {
    const input = find(kind), list = find(kind + '-list');
    let active = -1;
    const update = () => {
      const matches = values.filter(value => value.toLowerCase().includes(input.value.toLowerCase()));
      list.replaceChildren(...matches.map((value, index) => {
        const item = document.createElement('div');
        item.id = `widgets-${kind}-option-${index}`; item.role = 'option'; item.textContent = value;
        item.setAttribute('aria-selected', 'false');
        item.addEventListener('mousedown', event => event.preventDefault());
        item.addEventListener('click', () => choose(item));
        return item;
      }));
      active = -1; input.removeAttribute('aria-activedescendant');
      list.hidden = false; input.setAttribute('aria-expanded', 'true');
    };
    const close = () => { list.hidden = true; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); };
    const choose = item => { input.value = item.textContent; close(); input.focus(); };
    input.addEventListener('focus', update); input.addEventListener('input', update);
    input.addEventListener('keydown', event => {
      const options = [...list.children];
      if (event.key === 'Escape') { close(); return; }
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault(); if (list.hidden) update();
        const choices = [...list.children]; if (!choices.length) return;
        active = (active + (event.key === 'ArrowDown' ? 1 : choices.length - 1)) % choices.length;
        choices.forEach((item, index) => item.setAttribute('aria-selected', String(index === active)));
        input.setAttribute('aria-activedescendant', choices[active].id);
      } else if (event.key === 'Enter' && !list.hidden && options[active]) { event.preventDefault(); choose(options[active]); }
    });
    input.addEventListener('blur', close);
  }
  suggestions('city', ['Portland', 'Paris', 'Prague', 'Springfield']);
  suggestions('airport', ['Portland International', 'Paris Charles de Gaulle', 'Prague Airport', 'Springfield Airport']);
  const colors = find('colors');
  function selectColor(option) {
    [...colors.children].forEach(item => item.setAttribute('aria-selected', String(item === option)));
    colors.setAttribute('aria-activedescendant', option.id); find('color-output').textContent = option.textContent;
  }
  colors.addEventListener('click', event => { const option = event.target.closest('[role=option]'); if (option) selectColor(option); });
  colors.addEventListener('keydown', event => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault(); const items = [...colors.children]; let index = items.findIndex(item => item.id === colors.getAttribute('aria-activedescendant'));
    index = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : (index + (event.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length;
    selectColor(items[index]);
  });
  const folder = find('folder'), file = find('file');
  function expand(value) { folder.setAttribute('aria-expanded', String(value)); folder.querySelector('[role=group]').hidden = !value; }
  folder.addEventListener('click', event => { if (event.target === folder) expand(folder.getAttribute('aria-expanded') !== 'true'); });
  folder.addEventListener('keydown', event => {
    if (event.target !== folder) return;
    if (event.key === 'ArrowRight') { event.preventDefault(); if (folder.getAttribute('aria-expanded') === 'false') expand(true); else file.focus(); }
    if (event.key === 'ArrowLeft') { event.preventDefault(); expand(false); }
  });
  file.addEventListener('keydown', event => { if (event.key === 'ArrowLeft') { event.preventDefault(); folder.focus(); } });
  const tabs = [find('tab-overview'), find('tab-history')];
  function selectTab(tab) { tabs.forEach(item => { const selected = item === tab; item.setAttribute('aria-selected', String(selected)); item.tabIndex = selected ? 0 : -1; document.getElementById(item.getAttribute('aria-controls')).hidden = !selected; }); }
  tabs.forEach((tab, index) => { tab.addEventListener('click', () => selectTab(tab)); tab.addEventListener('keydown', event => { if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') { event.preventDefault(); const next = tabs[1 - index]; selectTab(next); next.focus(); } }); });
  const menuButton = find('menu-button'), menu = find('menu'), menuItems = [...menu.children];
  function menuOpen(open) { menu.hidden = !open; menuButton.setAttribute('aria-expanded', String(open)); if (open) menuItems[0].focus(); }
  menuButton.addEventListener('click', () => menuOpen(menu.hidden));
  menuButton.addEventListener('keydown', event => { if (event.key === 'ArrowDown') { event.preventDefault(); menuOpen(true); } });
  menu.addEventListener('keydown', event => { if (event.key === 'Escape') { menuOpen(false); menuButton.focus(); } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); const index = menuItems.indexOf(document.activeElement); menuItems[(index + (event.key === 'ArrowDown' ? 1 : menuItems.length - 1)) % menuItems.length].focus(); } else if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); document.activeElement.click(); } });
  menuItems.forEach(item => item.addEventListener('click', () => { find('action-output').textContent = item.textContent; menuOpen(false); menuButton.focus(); }));
  const toggle = (element, attr) => element.setAttribute(attr, String(element.getAttribute(attr) !== 'true'));
  find('switch').addEventListener('click', () => toggle(find('switch'), 'aria-checked'));
  const check = find('check'); check.addEventListener('click', () => toggle(check, 'aria-checked'));
  check.addEventListener('keydown', event => { if (event.key === ' ') { event.preventDefault(); check.click(); } });
  // Capture nodes by fixture structure, independently of the challenge selectors.
  const cards = root.children[2].children;
  const travel = cards[0].children, colorList = cards[1].children[1];
  const tree = cards[2].children[1], tabNodes = [...cards[3].children[1].children];
  const actionCard = cards[4].children, preferences = cards[5].children;
  const colorNodes = [...colorList.children], actionNodes = [...actionCard[2].children];
  [
    ['City combobox', '#widgets-city', () => [travel[2]]],
    ['Airport combobox', '#widgets-airport', () => [travel[5]]],
    ['City suggestion list', '#widgets-city-list', () => [travel[3]]],
    ['Airport suggestion list', '#widgets-airport-list', () => [travel[6]]],
    ['Color options', '#widgets-colors [role="option"]', () => colorNodes],
    ['Selected color', '#widgets-colors [aria-selected="true"]', () => colorNodes.filter(item => item.getAttribute('aria-selected') === 'true')],
    ['File tree', '#widgets-tree', () => [tree]],
    ['Tree folder', '#widgets-folder', () => [tree.children[0]]],
    ['Detail tabs', '[role="tablist"][aria-label="Details"] [role="tab"]', () => tabNodes],
    ['Selected detail tab', '[role="tablist"][aria-label="Details"] [aria-selected="true"]', () => tabNodes.filter(tab => tab.getAttribute('aria-selected') === 'true')],
    ['Actions menu button', '#widgets-menu-button', () => [actionCard[1]]],
    ['Actions menu items', '#widgets-menu [role="menuitem"]', () => actionNodes],
    ['Notification switch', '#widgets-switch', () => [preferences[1]]],
    ['Select all checkbox', '#widgets-check', () => [preferences[2]]]
  ].forEach(([name, selector, targets]) => window.caseFor({ name, selector, targets }));
})();
