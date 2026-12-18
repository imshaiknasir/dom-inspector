'use strict';
window.cases = [];
window.caseFor = ({name, selector, frames = [], targets}) => {
  window.cases.push({name, selector, frames, targets: typeof targets === 'function' ? targets : () => targets});
};
window.fixtureReady = new Promise((resolve, reject) => {
  document.addEventListener('DOMContentLoaded', async () => {
    const byId = id => document.getElementById(id);
    byId('reset').onclick = () => location.reload();
    try {
      await window.boundariesReady;
      const list = byId('challenge');
      const current = () => window.cases[list.selectedIndex];
      const marks = [];
      function clear() {
        while (marks.length) marks.pop().remove();
        byId('answer').textContent = '';
      }
      function show() {
        clear();
        const {frames, selector} = current();
        byId('query').textContent = frames.length
          ? 'page' + frames.map(f => '.frameLocator(' + JSON.stringify(f) + ')').join('') + '.locator(' + JSON.stringify(selector) + ')'
          : selector;
      }
      byId('summary').textContent = window.cases.length + ' challenges across seven stations';
      for (const item of window.cases) list.add(new Option(item.name));
      list.onchange = show;
      byId('clear').onclick = clear;
      byId('key').ontoggle = clear;
      byId('reveal').onclick = () => {
        clear();
        const nodes = current().targets();
        for (const el of nodes) {
          if (!el?.isConnected) throw new Error('Disconnected reference in ' + current().name);
          const mark = new el.ownerDocument.defaultView.Animation(
            new el.ownerDocument.defaultView.KeyframeEffect(el, [{boxShadow:'0 0 0 4px #00ab91'}, {boxShadow:'0 0 0 4px #00ab91'}], {duration:1000,iterations:Infinity})
          );
          mark.play();
          marks.push({remove: () => mark.cancel()});
        }
        byId('answer').textContent = 'Expected nodes now: ' + nodes.length + '. Hidden nodes may have no visible outline.';
        nodes.find(el => el.getClientRects().length)?.scrollIntoView({block:'center'});
      };
      show();
      resolve();
    } catch (err) {
      byId('summary').textContent = 'Fixture error. Reload using the local HTTP server.';
      reject(err);
    }
  });
});
