(() => {
  'use strict';
  const section = document.getElementById('interactions');
  if (!section) return;
  const style = document.createElement('style');
  style.textContent = `
    #interactions .interactions-zones { display:flex; flex-wrap:wrap; gap:1rem; }
    #interactions .interactions-zone { min-width:9rem; min-height:5rem; padding:.6rem; border:2px dashed #658; }
    #interactions .interactions-token { cursor:grab; padding:.5rem; border:1px solid #658; background:#eef; }
    #interactions .interactions-hover:hover, #interactions .interactions-hover:focus-visible { outline:3px solid #75a; }
    #interactions .interactions-editor { min-height:4rem; padding:.5rem; border:1px solid #777; }
    #interactions .interactions-pad { touch-action:none; border:1px solid #777; background:#fafafa; max-width:100%; }
    #interactions .interactions-scroll { width:min(100%, 24rem); height:7rem; overflow:auto; border:1px solid #777; resize:both; }
    #interactions .interactions-scroll-inner { min-width:32rem; padding:.5rem; }
    #interactions .interactions-resize { resize:both; overflow:auto; width:14rem; height:5rem; max-width:100%; border:1px solid #777; }
  `;
  section.append(style);
  const content = document.createElement('div');
  content.innerHTML = `
    <h2>Interaction stress lab</h2>
    <p>Drag the token between zones, or focus it and press Enter to move it. All examples are synthetic and remain on this page.</p>
    <div class="grid">
      <div class="card"><h3>Drag and keyboard</h3><div class="interactions-zones">
        <div class="interactions-zone" id="interactions-source" aria-label="Source zone"><strong>Source</strong><div id="interactions-token" class="interactions-token" draggable="true" tabindex="0" role="button" aria-label="Move token">Move token</div></div>
        <div class="interactions-zone" id="interactions-destination" aria-label="Destination zone"><strong>Destination</strong></div>
      </div><p id="interactions-drag-status" role="status">Token in source</p></div>
      <div class="card"><h3>Hover and focus</h3><button id="interactions-hover" class="interactions-hover" type="button">Hover or focus me</button><p id="interactions-hover-status" role="status">Idle</p></div>
      <div class="card"><h3>Editable text</h3><div id="interactions-editor" class="interactions-editor" contenteditable="true" role="textbox" aria-multiline="true" aria-label="Rich text editor"><p>Editable <strong>synthetic</strong> text.</p></div><p id="interactions-edit-status" role="status">Not edited</p></div>
      <div class="card"><h3>Pointer and touch canvas</h3><p>Draw with mouse, pen, or touch.</p><canvas id="interactions-canvas" class="interactions-pad" width="300" height="120" tabindex="0" aria-label="Drawing canvas">Drawing canvas</canvas><p id="interactions-pointer-status" role="status">No pointer input</p><button id="interactions-canvas-clear" type="button">Clear drawing</button></div>
      <div class="card"><h3>Scrolling and resizing</h3><p>Scroll in either direction; drag the lower corner to resize.</p><div id="interactions-scroll" class="interactions-scroll" tabindex="0" role="region" aria-label="Scrollable region"><div class="interactions-scroll-inner"><p>First synthetic row</p><p>Second synthetic row</p><p>Third synthetic row</p><p>Fourth synthetic row</p><button id="interactions-scroll-end" type="button">End of scroll region</button></div></div><div id="interactions-resize" class="interactions-resize" tabindex="0" role="region" aria-label="Resizable region">Resizable region</div><p id="interactions-scroll-status" role="status">Not scrolled</p></div>
      <div class="card"><h3>Local audio</h3><audio id="interactions-audio" controls aria-label="Synthetic tone"></audio><p>A generated tone; no network request.</p></div>
    </div>`;
  section.append(content);
  const byId = name => document.getElementById(`interactions-${name}`);
  const source = byId('source'), destination = byId('destination'), token = byId('token');
  const move = zone => { zone.append(token); byId('drag-status').textContent = `Token in ${zone === source ? 'source' : 'destination'}`; };
  token.addEventListener('dragstart', event => { event.dataTransfer.setData('text/plain', 'synthetic-token'); event.dataTransfer.effectAllowed = 'move'; });
  for (const zone of [source, destination]) {
    zone.addEventListener('dragover', event => { event.preventDefault(); event.dataTransfer.dropEffect = 'move'; });
    zone.addEventListener('drop', event => { event.preventDefault(); if (event.dataTransfer.getData('text/plain') === 'synthetic-token') move(zone); });
  }
  token.addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); move(token.parentElement === source ? destination : source); token.focus(); } });
  const hover = byId('hover'), hoverStatus = byId('hover-status');
  hover.addEventListener('pointerenter', () => { hoverStatus.textContent = 'Pointer entered'; });
  hover.addEventListener('pointerleave', () => { hoverStatus.textContent = 'Pointer left'; });
  hover.addEventListener('focus', () => { hoverStatus.textContent = 'Focused'; });
  hover.addEventListener('blur', () => { hoverStatus.textContent = 'Focus left'; });
  byId('editor').addEventListener('input', () => { byId('edit-status').textContent = 'Edited'; });
  const canvas = byId('canvas'), ctx = canvas.getContext('2d');
  let drawing = false;
  function point(event) { const rect = canvas.getBoundingClientRect(); return [(event.clientX - rect.left) * canvas.width / rect.width, (event.clientY - rect.top) * canvas.height / rect.height]; }
  canvas.addEventListener('pointerdown', event => { drawing = true; canvas.setPointerCapture(event.pointerId); const [x, y] = point(event); ctx.beginPath(); ctx.moveTo(x, y); byId('pointer-status').textContent = `Drawing with ${event.pointerType || 'pointer'}`; });
  canvas.addEventListener('pointermove', event => { if (!drawing) return; const [x, y] = point(event); ctx.lineTo(x, y); ctx.stroke(); });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) canvas.addEventListener(type, () => { drawing = false; });
  byId('canvas-clear').addEventListener('click', () => { ctx.clearRect(0, 0, canvas.width, canvas.height); byId('pointer-status').textContent = 'Drawing cleared'; });
  const scroll = byId('scroll');
  scroll.addEventListener('scroll', () => { byId('scroll-status').textContent = `Scrolled ${Math.round(scroll.scrollLeft)}, ${Math.round(scroll.scrollTop)}`; });
  // A short local PCM WAV, created in memory without fetching or persisting data.
  const rate = 8000, count = 1600, bytes = new Uint8Array(44 + count), view = new DataView(bytes.buffer);
  const ascii = (offset, value) => { for (let i = 0; i < value.length; i++) bytes[offset + i] = value.charCodeAt(i); };
  ascii(0, 'RIFF'); view.setUint32(4, 36 + count, true); ascii(8, 'WAVEfmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true); view.setUint32(24, rate, true); view.setUint32(28, rate, true); view.setUint16(32, 1, true); view.setUint16(34, 8, true); ascii(36, 'data'); view.setUint32(40, count, true);
  for (let i = 0; i < count; i++) bytes[44 + i] = 128 + Math.round(30 * Math.sin(2 * Math.PI * 440 * i / rate));
  const audioUrl = URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' }));
  byId('audio').src = audioUrl;
  window.addEventListener('pagehide', () => URL.revokeObjectURL(audioUrl), { once: true });
  const cases = [
    ['drag token', '#interactions-token', () => [token]],
    ['source zone', '#interactions-source', () => [source]],
    ['destination zone', '#interactions-destination', () => [destination]],
    ['token in source', '#interactions-source #interactions-token', () => token.parentElement === source ? [token] : []],
    ['token in destination', '#interactions-destination #interactions-token', () => token.parentElement === destination ? [token] : []],
    ['hover control', '#interactions-hover', () => [hover]],
    ['rich editor', '#interactions-editor[contenteditable="true"]', () => [byId('editor')]],
    ['canvas', '#interactions-canvas', () => [canvas]],
    ['canvas clear', '#interactions-canvas-clear', () => [byId('canvas-clear')]],
    ['scroll region', '#interactions-scroll', () => [scroll]],
    ['scroll end', '#interactions-scroll-end', () => [byId('scroll-end')]],
    ['resizable region', '#interactions-resize', () => [byId('resize')]],
    ['audio', '#interactions-audio', () => [byId('audio')]]
  ];
  for (const [name, selector, targets] of cases) window.caseFor({ name: `Interactions: ${name}`, selector, targets });
})();
