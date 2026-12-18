(() => {
  'use strict';
  const section = document.querySelector('#boundaries');
  section.innerHTML = `
    <h2>DOM boundaries</h2>
    <p>Open shadows, slots and nested frames can be inspected. Closed and opaque boundaries stop inspection.</p>
    <div class="grid">
      <div class="card"><h3>Open shadow and slot</h3><div id="boundaries-open-host"><button id="boundaries-slotted" slot="actions">Slotted button</button></div></div>
      <div class="card"><h3>Shadow → frame → shadow → frame → shadow</h3><div id="boundaries-frame-host"></div></div>
      <div class="card"><h3>Frame → shadow</h3><iframe id="boundaries-direct-frame" title="Direct frame" src="boundaries-frame.html"></iframe></div>
      <div class="card"><h3>Closed shadow boundary</h3><div id="boundaries-closed-host"></div></div>
      <div class="card"><h3>Opaque sandbox boundary</h3><iframe id="boundaries-opaque-frame" title="Opaque sandbox frame" sandbox="allow-scripts" srcdoc="<!doctype html><button id='boundaries-opaque-inner'>Opaque button</button>"></iframe></div>
      <div class="card"><h3>Namespaces</h3><svg id="boundaries-svg" viewBox="0 0 120 30" width="120" height="30" xmlns="http://www.w3.org/2000/svg"><circle id="boundaries-svg-circle" cx="15" cy="15" r="10"></circle><text id="boundaries-svg-text" x="30" y="20">SVG text</text></svg><math id="boundaries-math" xmlns="http://www.w3.org/1998/Math/MathML"><mi id="boundaries-math-symbol">x</mi><mo>+</mo><mn>1</mn></math></div>
    </div>`;
  const open = section.querySelector('#boundaries-open-host').attachShadow({ mode: 'open' });
  open.innerHTML = '<div class="row"><button id="boundaries-shadow-button">Shadow button</button><slot name="actions"></slot><div id="boundaries-deep-host"></div></div>';
  const deep = open.querySelector('#boundaries-deep-host').attachShadow({ mode: 'open' });
  deep.innerHTML = '<button id="boundaries-deep-button">Deep shadow button</button>';
  const closed = section.querySelector('#boundaries-closed-host').attachShadow({ mode: 'closed' });
  closed.innerHTML = '<button id="boundaries-closed-inner">Closed shadow button</button>';
  const frameShadow = section.querySelector('#boundaries-frame-host').attachShadow({ mode: 'open' });
  frameShadow.innerHTML = '<iframe id="boundaries-shadow-frame" title="Frame in shadow" src="boundaries-frame.html"></iframe>';

  const loaded = frame => new Promise((resolve, reject) => {
    frame.addEventListener('load', () => resolve(), { once: true });
    frame.addEventListener('error', reject, { once: true });
  });
  const shadowFrame = frameShadow.querySelector('#boundaries-shadow-frame');
  const directFrame = section.querySelector('#boundaries-direct-frame');
  const opaqueFrame = section.querySelector('#boundaries-opaque-frame');
  window.boundariesReady = Promise.all([loaded(shadowFrame), loaded(directFrame), loaded(opaqueFrame)])
    .then(() => Promise.all([shadowFrame.contentWindow.boundariesFrameReady, directFrame.contentWindow.boundariesFrameReady]))
    .then(() => {
      const register = (name, selector, targets, frames) => window.caseFor({ name: `Boundaries: ${name}`, selector, targets, ...(frames ? { frames } : {}) });
      // Capture expected nodes by fixture structure, independent of the CSS
      // selectors being tested. Keep the node references for identity checks.
      const cards = section.children[2].children;
      const openHost = cards[0].children[1];
      const shadowButton = open.children[0].children[0];
      const slotted = openHost.firstElementChild;
      const deepButton = deep.firstElementChild;
      const closedHost = cards[3].children[1];
      const svg = cards[5].children[1];
      const math = cards[5].children[2];
      const outerRoot = shadowFrame.contentDocument.body.firstElementChild;
      const outerButton = outerRoot.children[0];
      const outerShadow = outerRoot.children[1].shadowRoot;
      const frameShadowButton = outerShadow.children[0];
      const nestedFrame = outerShadow.children[1];
      const innerHost = nestedFrame.contentDocument.body.firstElementChild;
      const innerButton = innerHost.shadowRoot.firstElementChild;
      const innerSlotted = innerHost.firstElementChild;
      const directRoot = directFrame.contentDocument.body.firstElementChild;
      const directButton = directRoot.children[1].shadowRoot.firstElementChild;
      register('open shadow', '#boundaries-shadow-button', () => [shadowButton]);
      register('nested shadow', '#boundaries-deep-button', () => [deepButton]);
      register('slotted light DOM', '#boundaries-slotted', () => [slotted]);
      register('closed host boundary', '#boundaries-closed-host', () => [closedHost]);
      register('opaque frame boundary', '#boundaries-opaque-frame', () => [opaqueFrame]);
      register('SVG circle', '#boundaries-svg-circle', () => [svg.children[0]]);
      register('SVG text', '#boundaries-svg-text', () => [svg.children[1]]);
      register('MathML symbol', '#boundaries-math-symbol', () => [math.children[0]]);
      register('shadow frame button', '#boundaries-frame-button', () => [outerButton], ['#boundaries-shadow-frame']);
      register('frame shadow button', '#boundaries-frame-shadow-button', () => [frameShadowButton], ['#boundaries-shadow-frame']);
      register('nested frame shadow button', '#boundaries-inner-button', () => [innerButton], ['#boundaries-shadow-frame', '#boundaries-nested-frame']);
      register('nested frame slotted element', '#boundaries-inner-slotted', () => [innerSlotted], ['#boundaries-shadow-frame', '#boundaries-nested-frame']);
      register('direct frame shadow', '#boundaries-frame-shadow-button', () => [directButton], ['#boundaries-direct-frame']);
    });
})();
