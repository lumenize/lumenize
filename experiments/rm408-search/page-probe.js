// Runs in the page before its own code. It notes when each frame crosses the socket, when each state
// of the page is first painted, and how long each key press takes to its painted result.
(() => {
  const probe = globalThis.__probe = { sent: [], received: [], states: {}, keys: [], saves: [], events: [], long: [] };
  const Real = globalThis.WebSocket;
  globalThis.WebSocket = class extends Real {
    constructor(...args) {
      super(...args);
      this.addEventListener('message', (e) => {
        const at = performance.now();
        probe.received.push({ at, size: e.data.length ?? 0 });
        if (probe.onMessage) probe.onMessage(at, e.data);
      });
    }
    send(data) { probe.sent.push({ at: performance.now(), size: data.length, sync: typeof data === 'string' && data.includes('"sync"') }); super.send(data); }
  };
  /** Call back once the frame now being made has been painted: the first task after its rendering. */
  const painted = probe.painted = (then) => requestAnimationFrame(() => { const { port1, port2 } = new MessageChannel(); port1.onmessage = () => then(performance.now()); port2.postMessage(0); });
  const count = () => document.querySelector('[data-testid=count]')?.textContent;
  // The states of the page: its box, the skeleton that says the list is not here yet, and the first result.
  const note = (name) => { if (!(name in probe.states)) { probe.states[name] = undefined; painted((at) => { probe.states[name] = at; }); } };
  const watch = new MutationObserver(() => {
    if (document.querySelector('input[type=search]')) note('box');
    if (document.querySelector('.skeleton')) note('skeleton');
    if (count()) { note('result'); probe.first ??= { count: count(), rows: document.querySelectorAll('li').length }; watch.disconnect(); }
  });
  watch.observe(document, { childList: true, subtree: true });
  let pressed;
  addEventListener('keydown', (e) => { pressed = e.timeStamp; }, true);
  addEventListener('input', (e) => {
    const from = pressed, box = e.target;
    painted((at) => probe.keys.push({ word: box.value, ms: at - from, count: count(), rows: document.querySelectorAll('li').length }));
  }, true);
  new PerformanceObserver((l) => { for (const e of l.getEntries()) if (e.name === 'keydown') probe.events.push({ at: e.startTime, ms: e.duration }); }).observe({ type: 'event', durationThreshold: 16 });
  new PerformanceObserver((l) => { for (const e of l.getEntries()) probe.long.push({ at: e.startTime, ms: e.duration }); }).observe({ type: 'longtask' });
})();
