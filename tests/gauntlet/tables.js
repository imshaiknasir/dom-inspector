(() => {
  'use strict';
  const host = document.getElementById('tables');
  if (!host) return;
  const records = Array.from({ length: 24 }, (_, i) => ({
    key: `r${String(i + 1).padStart(2, '0')}`,
    name: i % 3 === 0 ? 'Alex Kim' : `Member ${i + 1}`,
    team: i % 2 ? 'Blue' : 'Green', score: 100 - i, selected: false
  }));
  let order = records.slice(), page = 0, filter = '', ascending = true, extra = true;
  const pageSize = 5, rendered = new Map();
  const make = (tag, text, attrs = {}) => {
    const el = document.createElement(tag);
    if (text != null) el.textContent = text;
    for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
    return el;
  };
  const title = make('h3', 'Dynamic member grid');
  const instructions = make('p', 'Challenge: identify the second row’s Edit button, then use Move second row to end. Find the same member’s Edit button again by its stable row key by paging to the last page. Sorting, filtering, paging and editing re-render every row.');
  const controls = make('div', null, { class: 'row' });
  const searchLabel = make('label', 'Filter members ');
  const search = make('input', null, { id: 'tables-filter', type: 'search', 'aria-label': 'Filter members' });
  searchLabel.append(search);
  const sort = make('button', 'Sort by score', { id: 'tables-sort', type: 'button' });
  const reorder = make('button', 'Move second row to end', { id: 'tables-reorder', type: 'button' });
  const columns = make('button', 'Toggle team column', { id: 'tables-columns', type: 'button' });
  const prev = make('button', 'Previous', { id: 'tables-prev', type: 'button' });
  const next = make('button', 'Next', { id: 'tables-next', type: 'button' });
  const status = make('span', null, { id: 'tables-status', role: 'status' });
  controls.append(searchLabel, sort, reorder, columns, prev, next, status);
  const table = make('table', null, { id: 'tables-grid', 'aria-label': 'Members' });
  const head = make('thead'), body = make('tbody');
  table.append(head, body);
  host.append(title, instructions, controls, table);
  function visible() { return order.filter(record => `${record.name} ${record.team} ${record.key}`.toLowerCase().includes(filter)); }
  function render() {
    const filtered = visible();
    page = Math.min(page, Math.max(0, Math.ceil(filtered.length / pageSize) - 1));
    const slice = filtered.slice(page * pageSize, (page + 1) * pageSize);
    rendered.clear(); head.replaceChildren(); body.replaceChildren();
    const heading = make('tr');
    for (const label of ['Select', 'Member', ...(extra ? ['Team'] : []), 'Score', 'Actions']) heading.append(make('th', label, { scope: 'col' }));
    head.append(heading);
    for (const record of slice) {
      const row = make('tr', null, { 'data-row-key': record.key });
      const selectionCell = make('td'), select = make('input', null, { type: 'checkbox', 'aria-label': `Select ${record.key}` });
      select.checked = record.selected;
      select.addEventListener('change', () => { record.selected = select.checked; render(); });
      selectionCell.append(select);
      const member = make('td', record.name, { 'data-column': 'member' });
      const team = make('td', record.team, { 'data-column': 'team' });
      const score = make('td', String(record.score), { 'data-column': 'score' });
      const actions = make('td');
      const edit = make('button', 'Edit', { type: 'button', 'data-action': 'edit', 'aria-label': `Edit ${record.key}` });
      const remove = make('button', 'Remove', { type: 'button', 'data-action': 'remove', 'aria-label': `Remove ${record.key}` });
      edit.addEventListener('click', () => {
        const editor = make('input', null, { 'aria-label': `Name for ${record.key}` });
        editor.value = record.name;
        const save = make('button', 'Save', { type: 'button' });
        save.addEventListener('click', () => { record.name = editor.value; render(); });
        member.replaceChildren(editor, save); editor.focus();
      });
      remove.addEventListener('click', () => { order = order.filter(item => item !== record); render(); });
      actions.append(edit, remove);
      row.append(selectionCell, member); if (extra) row.append(team); row.append(score, actions);
      body.append(row);
      rendered.set(record.key, { row, select, member, team, score, edit, remove });
    }
    prev.disabled = page === 0; next.disabled = (page + 1) * pageSize >= filtered.length;
    status.textContent = `Page ${page + 1} · ${filtered.length} members · ${order.filter(r => r.selected).length} selected`;
  }
  search.addEventListener('input', () => { filter = search.value.toLowerCase(); page = 0; render(); });
  sort.addEventListener('click', () => { order.sort((a, b) => ascending ? a.score - b.score : b.score - a.score); ascending = !ascending; page = 0; render(); });
  reorder.addEventListener('click', () => {
    const second = visible()[page * pageSize + 1];
    if (second) { order = order.filter(item => item !== second); order.push(second); render(); }
  });
  columns.addEventListener('click', () => { extra = !extra; render(); });
  prev.addEventListener('click', () => { page--; render(); });
  next.addEventListener('click', () => { page++; render(); });
  render();
  const current = key => rendered.get(key);
  const node = (key, part) => { const item = current(key); return item && item[part]?.isConnected ? [item[part]] : []; };
  const all = part => Array.from(rendered.values(), item => item[part]).filter(el => el?.isConnected);
  const cases = [
    ['tables grid', '#tables-grid', () => [table]],
    ['tables filter', '#tables-filter', () => [search]],
    ['tables sort', '#tables-sort', () => [sort]],
    ['tables reorder', '#tables-reorder', () => [reorder]],
    ['tables first member edit', '#tables-grid [data-row-key="r01"] [data-action="edit"]', () => node('r01', 'edit')],
    ['tables second member edit', '#tables-grid [data-row-key="r02"] [data-action="edit"]', () => node('r02', 'edit')],
    ['tables second member checkbox', '#tables-grid [data-row-key="r02"] input[type="checkbox"]', () => node('r02', 'select')],
    ['tables repeated edit buttons', '#tables-grid tbody [data-action="edit"]', () => all('edit')],
    ['tables repeated remove buttons', '#tables-grid tbody [data-action="remove"]', () => all('remove')],
    ['tables visible rows', '#tables-grid tbody tr', () => all('row')],
    ['tables second visible row', '#tables-grid tbody tr:nth-child(2)', () => { const row = Array.from(rendered.values())[1]?.row; return row ? [row] : []; }],
    ['tables team cells', '#tables-grid tbody [data-column="team"]', () => all('team')]
  ];
  for (const [name, selector, targets] of cases) window.caseFor({ name, selector, targets });
})();
