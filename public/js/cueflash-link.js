/* Cue Flash link: how a page talks to the hub.
   transport "server": WebSocket to the Cue Flash server, falling back to
   polling /api/state, with HTTP POST for commands.
   transport "demo":   no server at all. Pages in the same browser talk
   over BroadcastChannel (or localStorage events on older browsers), and
   the control panel runs the hub itself. Used by the GitHub Pages demo.
   ES5 only, so the iPad display (iOS 9+) can load it. */
(function (root) {
  'use strict';

  var CFG = root.CUEFLASH_CONFIG || {};
  var TRANSPORT = CFG.transport === 'demo' ? 'demo' : 'server';
  var API_BASE = String(CFG.apiBase || '').replace(/\/+$/, '');

  function randomId() {
    return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
  }

  function noop() {}

  // ---------------------------------------------------------------- server
  function openServer(opts) {
    var role = opts.role;
    var id = randomId();
    var onSnapshot = opts.onSnapshot || noop;
    var onStatus = opts.onStatus || noop;
    var ws = null, wsOpen = false, generation = 0;
    var pollTimer = null, polling = false, backoff = 1000, lastHeard = 0, staleTimer = null;

    function status(s) { onStatus(s); }

    function wsUrl() {
      if (API_BASE) return API_BASE.replace(/^http/, 'ws');
      return (root.location.protocol === 'https:' ? 'wss://' : 'ws://') + root.location.host;
    }

    function handle(text) {
      var msg;
      try { msg = JSON.parse(text); } catch (e) { return; }
      lastHeard = Date.now();
      if (msg && msg.type === 'state') onSnapshot(msg);
    }

    function xhr(method, url, body, cb) {
      var req = new XMLHttpRequest();
      req.open(method, API_BASE + url, true);
      req.setRequestHeader('Content-Type', 'application/json');
      var token = opts.token ? opts.token() : '';
      if (token) req.setRequestHeader('X-CueFlash-Token', token);
      req.onreadystatechange = function () {
        if (req.readyState !== 4) return;
        var data = null;
        try { data = JSON.parse(req.responseText); } catch (e) {}
        if (req.status >= 200 && req.status < 300) cb(null, data);
        else cb({ status: req.status, error: (data && data.error) || (req.status ? 'HTTP ' + req.status : 'no server') }, data);
      };
      req.send(body ? JSON.stringify(body) : null);
    }

    function poll() {
      if (!polling) return;
      var url = '/api/state?client=' + id + '&role=' + role + '&t=' + Date.now();
      xhr('GET', url, null, function (err, data) {
        if (!polling) return;
        if (!err && data) { lastHeard = Date.now(); onSnapshot(data); status('poll'); }
        else status('down');
        pollTimer = setTimeout(poll, role === 'display' ? 1000 : 2000);
      });
    }
    function startPolling() {
      if (polling) return;
      polling = true;
      poll();
    }
    function stopPolling() {
      polling = false;
      if (pollTimer) { clearTimeout(pollTimer); pollTimer = null; }
    }

    function connect() {
      var gen = ++generation;
      try { ws = new WebSocket(wsUrl()); } catch (e) { ws = null; startPolling(); retry(); return; }
      ws.onopen = function () {
        if (gen !== generation) return;
        wsOpen = true; backoff = 1000; lastHeard = Date.now();
        stopPolling();
        ws.send(JSON.stringify({ type: 'hello', role: role, name: opts.name || '' }));
        status('live');
      };
      ws.onmessage = function (evt) { if (gen === generation) handle(evt.data); };
      ws.onerror = function () {};
      ws.onclose = function () {
        if (gen !== generation) return;
        wsOpen = false; ws = null;
        startPolling();
        retry();
      };
    }
    function retry() {
      setTimeout(connect, backoff);
      backoff = Math.min(backoff * 2, 10000);
    }

    // The server sends a heartbeat every 15 s. If 35 s pass in silence
    // the socket is dead even if the browser has not noticed yet.
    staleTimer = setInterval(function () {
      if (wsOpen && Date.now() - lastHeard > 35000) {
        try { ws.close(); } catch (e) {}
      }
    }, 5000);

    connect();

    return {
      transport: 'server',
      send: function (action, payload, cb) {
        xhr('POST', '/api/' + action, payload || {}, cb || noop);
      },
      ack: function (cueId) {
        if (wsOpen && ws) ws.send(JSON.stringify({ type: 'ack', id: cueId, name: opts.name || '' }));
        else xhr('POST', '/api/ack', { id: cueId, name: opts.name || '' }, noop);
      },
      apiBase: function () { return API_BASE || (root.location.protocol + '//' + root.location.host); }
    };
  }

  // ------------------------------------------------------------------ demo
  function makeBus(onMessage) {
    var KEY = 'cueflash-demo-bus';
    if (typeof root.BroadcastChannel === 'function') {
      var ch = new root.BroadcastChannel('cueflash-demo');
      ch.onmessage = function (e) { onMessage(e.data); };
      return { post: function (m) { ch.postMessage(m); } };
    }
    root.addEventListener('storage', function (e) {
      if (e.key !== KEY || !e.newValue) return;
      try { onMessage(JSON.parse(e.newValue).m); } catch (err) {}
    });
    return {
      post: function (m) {
        try { root.localStorage.setItem(KEY, JSON.stringify({ m: m, n: randomId() })); } catch (err) {}
      }
    };
  }

  function openDemo(opts) {
    var role = opts.role;
    var id = randomId();
    var onSnapshot = opts.onSnapshot || noop;
    var onStatus = opts.onStatus || noop;
    var bus, hub = null, lastHeard = 0;

    function post(msg) { msg.from = id; bus.post(msg); }

    if (role === 'control') {
      hub = new root.CueCore.Hub({
        onChange: function (snap) { post({ type: 'state', snap: snap }); onSnapshot(snap); }
      });
      bus = makeBus(function (msg) {
        if (!msg || msg.from === id) return;
        if (msg.type === 'hello') {
          hub.join(msg.from, msg.role, msg.name);
          hub.clients[msg.from].seen = Date.now();
          post({ type: 'state', snap: hub.snapshot() });
        } else if (msg.type === 'bye') {
          hub.leave(msg.from);
        } else if (msg.type === 'ack') {
          hub.acknowledge(msg.id, msg.name);
        } else if (msg.type === 'state' && msg.snap) {
          // another control panel tab sent a newer cue
          if (hub.adopt(msg.snap)) onSnapshot(hub.snapshot());
        }
      });
      setInterval(function () { hub.prune(12000); }, 4000);
      setTimeout(function () { onStatus('demo'); onSnapshot(hub.snapshot()); }, 0);
      post({ type: 'state', snap: hub.snapshot() });
    } else {
      bus = makeBus(function (msg) {
        if (!msg || msg.type !== 'state' || !msg.snap) return;
        lastHeard = Date.now();
        onStatus('demo');
        onSnapshot(msg.snap);
      });
      var hello = function () { post({ type: 'hello', role: role, name: opts.name || '' }); };
      hello();
      setInterval(hello, 4000);
      setInterval(function () { if (Date.now() - lastHeard > 12000) onStatus('down'); }, 2000);
      setTimeout(function () { if (!lastHeard) onStatus('down'); }, 1500);
      root.addEventListener('pagehide', function () { post({ type: 'bye' }); });
    }

    return {
      transport: 'demo',
      send: function (action, payload, cb) {
        cb = cb || noop;
        if (!hub || typeof hub[action] !== 'function' || ['flash', 'timer', 'clear'].indexOf(action) < 0) {
          return setTimeout(function () { cb({ error: 'not available' }); }, 0);
        }
        var result = hub[action](payload || {});
        setTimeout(function () { result.ok ? cb(null, result) : cb({ error: result.error }, result); }, 0);
      },
      ack: function (cueId) { post({ type: 'ack', id: cueId, name: opts.name || '' }); },
      apiBase: function () { return 'http://<booth-computer>:3000'; }
    };
  }

  root.CueLink = {
    transport: TRANSPORT,
    open: function (opts) { return TRANSPORT === 'demo' ? openDemo(opts) : openServer(opts); }
  };
})(this);
