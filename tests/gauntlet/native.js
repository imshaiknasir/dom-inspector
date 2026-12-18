(() => {
  'use strict';
  const section = document.getElementById('native');
  if (!section) return;
  section.innerHTML = `
    <h2>Native controls and forms</h2>
    <p>Local controls for testing labels, state, validation and repeated elements.</p>
    <form id="native-form" novalidate>
      <fieldset><legend>Text and identifiers</legend><div class="grid">
        <label for="native-text">Text</label><input id="native-text" name="query" type="text" value="sample" required minlength="3">
        <label for="native-search">Search</label><input id="native-search" name="search" type="search" placeholder="Find a record">
        <label for="native-email">Email</label><input id="native-email" name="email" type="email" value="person@example.test" required>
        <label for="native-url">URL</label><input id="native-url" name="url" type="url" value="https://example.test/">
        <label for="native-tel">Telephone</label><input id="native-tel" name="tel" type="tel" pattern="[0-9]{3}-[0-9]{4}" value="123-4567">
        <label for="native-password">Password</label><input id="native-password" name="password" type="password" value="synthetic-password" autocomplete="off">
        <label for="native-textarea">Notes</label><textarea id="native-textarea" name="notes" rows="2">Synthetic notes</textarea>
        <input id="native-hidden" name="hidden" type="hidden" value="synthetic">
      </div></fieldset>
      <fieldset><legend>Numbers, dates and choices</legend><div class="grid">
        <label for="native-number">Quantity</label><input id="native-number" name="quantity" type="number" min="1" max="10" step="2" value="3">
        <label for="native-range">Level</label><input id="native-range" name="level" type="range" min="0" max="10" value="4">
        <label for="native-date">Date</label><input id="native-date" name="date" type="date" value="2025-03-14">
        <label for="native-datetime">Date and time</label><input id="native-datetime" name="datetime" type="datetime-local" value="2025-03-14T09:30">
        <label for="native-month">Month</label><input id="native-month" name="month" type="month" value="2025-03">
        <label for="native-week">Week</label><input id="native-week" name="week" type="week" value="2025-W11">
        <label for="native-time">Time</label><input id="native-time" name="time" type="time" value="09:30">
        <label for="native-color">Color</label><input id="native-color" name="color" type="color" value="#336699">
        <label for="native-file">File</label><input id="native-file" name="file" type="file" accept=".txt" multiple>
        <label for="native-city">City suggestion</label><input id="native-city" name="city" list="native-cities"><datalist id="native-cities"><option value="Oslo"></option><option value="Oxford"></option></datalist>
        <label for="native-select">Plan</label><select id="native-select" name="plan"><optgroup label="Available"><option value="basic">Basic</option><option value="pro" selected>Pro</option></optgroup><optgroup label="Unavailable" disabled><option value="legacy">Legacy</option></optgroup></select>
        <label for="native-multiple">Tags</label><select id="native-multiple" name="tags" multiple size="3"><option selected>Alpha</option><option>Beta</option><option selected>Gamma</option></select>
      </div></fieldset>
      <fieldset><legend>Grouped choices</legend>
        <label><input id="native-check-a" type="checkbox" name="features" value="alpha" checked> Alpha</label>
        <label><input id="native-check-b" type="checkbox" name="features" value="beta"> Beta</label>
        <label><input id="native-mixed" type="checkbox"> Mixed state</label>
        <label><input id="native-radio-a" type="radio" name="native-tier" value="a" checked> Standard</label>
        <label><input id="native-radio-b" type="radio" name="native-tier" value="b"> Premium</label>
      </fieldset>
      <fieldset><legend>Availability and validity</legend>
        <label for="native-readonly">Read only</label><input id="native-readonly" readonly value="fixed">
        <label for="native-disabled">Disabled</label><input id="native-disabled" disabled value="unavailable">
        <fieldset disabled><legend>Disabled group</legend><label for="native-disabled-group">Grouped field</label><input id="native-disabled-group"></fieldset>
        <label for="native-invalid">Required code</label><input id="native-invalid" required pattern="[A-Z]{3}" value="bad">
        <output id="native-output" for="native-number">3</output><progress id="native-progress" max="10" value="4">4 of 10</progress><meter id="native-meter" min="0" max="10" value="7">7 of 10</meter>
      </fieldset>
      <fieldset><legend>Repeated and escaped labels</legend>
        <div class="card" data-record="alpha"><label for="native-alpha">Review</label><input id="native-alpha" name="review"></div>
        <div class="card" data-record="beta"><label for="native-beta">Review</label><input id="native-beta" name="review"></div>
        <label for="native-hidden-label" hidden>Hidden review</label><input id="native-hidden-label" aria-label="Visible accessible name">
        <span id="native-label-first">Combined</span> <span id="native-label-second">name</span><input id="native-labelledby" aria-labelledby="native-label-first native-label-second">
        <label for="native-escaped">Quoted name</label><input id="native-escaped" name='item["quoted"]' data-key='quote"and&apos;apostrophe'>
      </fieldset>
      <div class="row"><button id="native-submit" type="submit">Submit locally</button><button id="native-reset" type="reset">Reset</button><input id="native-input-button" type="button" value="Input button"><input id="native-input-submit" type="submit" value="Input submit"><input id="native-input-reset" type="reset" value="Input reset"><input id="native-image" type="image" alt="Image submit" src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=="></div>
      <p id="native-status" role="status" aria-live="polite">Ready</p>
    </form>`;

  const byId = id => document.getElementById(`native-${id}`);
  const form = byId('form');
  byId('mixed').indeterminate = true;
  form.addEventListener('submit', event => {
    event.preventDefault();
    byId('status').textContent = form.checkValidity() ? 'Valid synthetic submission' : 'Invalid synthetic submission';
  });
  byId('number').addEventListener('input', event => { byId('output').value = event.target.value; });
  form.addEventListener('reset', () => { byId('status').textContent = 'Reset'; });

  const add = (name, selector, targets) => window.caseFor({ name: `Native: ${name}`, selector, targets });
  // Resolve native state when the case is checked, including after reset.
  const checkedFeatures = () => [byId('check-a'), byId('check-b')].filter(el => el.checked);
  const selectedOptions = () => Array.from(byId('multiple').options).filter(el => el.selected);
  const invalidCode = () => byId('invalid').validity.valid ? [] : [byId('invalid')];
  add('duplicate review inputs', '#native-form input[name="review"]', [byId('alpha'), byId('beta')]);
  add('beta review', '#native-form [data-record="beta"] input', [byId('beta')]);
  add('hidden input', '#native-form input[type="hidden"]', [byId('hidden')]);
  add('checked feature', '#native-form input[name="features"]:checked', checkedFeatures);
  add('radio group', '#native-form input[name="native-tier"]', [byId('radio-a'), byId('radio-b')]);
  add('disabled controls', '#native-disabled, #native-disabled-group', [byId('disabled'), byId('disabled-group')]);
  add('quoted attribute value', '#native-escaped[data-key="quote\\"and\'apostrophe"]', [byId('escaped')]);
  add('multiple selected options', '#native-multiple option:checked', selectedOptions);
  add('invalid code', '#native-invalid:invalid', invalidCode);
  add('read-only field', '#native-readonly[readonly]', [byId('readonly')]);
  add('datalist input', '#native-form input[list="native-cities"]', [byId('city')]);
  add('record with beta input', '#native-form .card:has(> #native-beta)', [byId('beta').parentElement]);
  add('label adjacent to beta input', '#native-form .card[data-record="beta"] > label + input', [byId('beta')]);
  add('choice union', '#native-form :is(#native-radio-b, #native-check-b)', [byId('check-b'), byId('radio-b')]);
  add('quoted name attribute', '#native-form input[name="item[\\"quoted\\"]"]', [byId('escaped')]);
  add('second datalist option', '#native-cities > option:nth-of-type(2)', [byId('cities').children[1]]);
})();
