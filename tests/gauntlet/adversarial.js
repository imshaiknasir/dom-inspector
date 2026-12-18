(() => {
  'use strict';
  const section = document.getElementById('adversarial');
  if (!section) return;
  section.innerHTML = `
    <h2>Adversarial selectors and labels</h2>
    <p>Similar-looking local targets challenge selector escaping and association.</p>
    <div class="grid">
      <div class="card" data-case="duplicates"><h3>Duplicate IDs</h3>
        <button id="adversarial-duplicate" data-copy="first">First duplicate</button>
        <button id="adversarial-duplicate" data-copy="second">Second duplicate</button>
      </div>
      <div class="card" data-case="case"><h3>Case sensitivity</h3>
        <button data-code="Review">Uppercase</button><button data-code="review">Lowercase</button><button data-code="REVIEW">All caps</button>
      </div>
      <div class="card" data-case="unicode"><h3>International text</h3>
        <button data-key="café">café</button><button data-key="café">café</button>
        <button dir="rtl" data-key="مرحبا">مرحبا بالعالم</button><button data-key="日本語">日本語</button>
      </div>
      <div class="card" data-case="escaping"><h3>Escaped attributes</h3>
        <input id="adversarial-colon:dot.id" name='order["item"]' data-value='back\\slash "quote" &amp; ampersand'>
        <button data-value="a b">Space</button><button data-value="a-b">Hyphen</button>
      </div>
      <div class="card" data-case="literal"><h3>Locator-looking literal text</h3>
        <button id="adversarial-role-literal">Example .getByRole('heading')</button>
        <button id="adversarial-filter-literal">Example .filter({hasText: 'hello'})</button>
        <button data-expression="page.locator(&quot;button&quot;)">Looks like code</button>
      </div>
      <div class="card" data-case="labels"><h3>Competing labels</h3>
        <label for="adversarial-explicit">Account</label><input id="adversarial-explicit" aria-label="Override account">
        <label>Account <input id="adversarial-wrapped"></label>
        <span id="adversarial-reference">Referenced account</span><input id="adversarial-referenced" aria-labelledby="adversarial-reference" aria-label="Other account">
        <label for="adversarial-hidden" hidden>Hidden account</label><input id="adversarial-hidden" placeholder="Account">
      </div>
    </div>
    <nav aria-label="Responsive navigation" class="card" id="adversarial-nav">
      <ul><li><span>Products</span><ul><li><span>Desktop</span><ul><li><button data-route="desktop-settings">Settings</button></li><li><button data-route="desktop-help">Help</button></li></ul></li>
      <li><span>Mobile</span><ul><li><button data-route="mobile-settings">Settings</button></li><li><button data-route="mobile-help">Help</button></li></ul></li></ul></li></ul>
    </nav>`;

  // Capture references from the fixture structure independently of selectors
  // being checked; the oracle compares exact nodes, not only match counts.
  const cards = section.querySelectorAll('.grid > .card');
  const duplicate = cards[0].querySelectorAll('button');
  const cases = cards[1].querySelectorAll('button');
  const unicode = cards[2].querySelectorAll('button');
  const escaped = cards[3].querySelectorAll('input, button');
  const literal = cards[4].querySelectorAll('button');
  const labels = cards[5].querySelectorAll('input');
  const routes = section.querySelectorAll('#adversarial-nav button');
  const add = (name, selector, targets) => window.caseFor({ name: `Adversarial: ${name}`, selector, targets });
  add('duplicate IDs', '#adversarial-duplicate', [duplicate[0], duplicate[1]]);
  add('second duplicate in context', '[data-case="duplicates"] [id="adversarial-duplicate"][data-copy="second"]', [duplicate[1]]);
  add('case-sensitive attribute', '[data-case="case"] [data-code="review"]', [cases[1]]);
  add('case-insensitive attribute', '[data-case="case"] [data-code="review" i]', [cases[0], cases[1], cases[2]]);
  add('composed unicode', '[data-case="unicode"] [data-key="café"]', [unicode[0]]);
  add('decomposed unicode', '[data-case="unicode"] [data-key="café"]', [unicode[1]]);
  add('RTL attribute', '[data-case="unicode"] [data-key="مرحبا"]', [unicode[2]]);
  add('CJK attribute', '[data-case="unicode"] [data-key="日本語"]', [unicode[3]]);
  add('escaped identifier', '#adversarial-colon\\:dot\\.id', [escaped[0]]);
  add('quoted name', '[data-case="escaping"] input[name="order[\\"item\\"]"]', [escaped[0]]);
  add('space versus hyphen', '[data-case="escaping"] [data-value="a b"]', [escaped[1]]);
  add('literal role text button', '#adversarial-role-literal', [literal[0]]);
  add('literal filter text button', '#adversarial-filter-literal', [literal[1]]);
  add('locator-looking attribute', '[data-expression="page.locator(\\"button\\")"]', [literal[2]]);
  add('explicit label sibling', '[data-case="labels"] label[for="adversarial-explicit"] + input', [labels[0]]);
  add('wrapped label input', '[data-case="labels"] label > input', [labels[1]]);
  add('labelled-by association', '[data-case="labels"] input[aria-labelledby="adversarial-reference"]', [labels[2]]);
  add('deep desktop and mobile settings', '#adversarial-nav button[data-route$="-settings"]', [routes[0], routes[2]]);
  add('deep mobile help', '#adversarial-nav li:has(> span + ul button[data-route="mobile-help"]) button[data-route="mobile-help"]', [routes[3]]);
})();
