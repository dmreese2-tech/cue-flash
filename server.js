// Cue Flash server
// Serves the control panel (any desktop or phone browser) and the display
// (iPad/iPhone, iOS 9+), pushes cues over WebSocket with a polling
// fallback, and exposes a plain HTTP API for Bitfocus Companion or
// anything else that can send a GET or POST request.

var express = require('express');
var path = require('path');
var http = require('http');
var os = require('os');
var crypto = require('crypto');
var WebSocket = require('ws');
var CueCore = require('./public/js/cueflash-core.js');
var pkg = require('./package.json');

var app = express();
var server = http.createServer(app);
var wss = new WebSocket.Server({ server: server, maxPayload: 4096 });

app.disable('x-powered-by');
app.use(express.json({ limit: '4kb' }));
app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'] }));

// ---- Optional shared-secret token for write endpoints ----
// Unset (the default) means no token is needed, which suits a booth LAN.
// Set CUEFLASH_TOKEN before exposing the server beyond the local network.
var CUEFLASH_TOKEN = process.env.CUEFLASH_TOKEN || '';

function sameSecret(a, b) {
  var ha = crypto.createHash('sha256').update(String(a)).digest();
  var hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

function checkToken(req, res, next) {
  if (!CUEFLASH_TOKEN) return next();
  var supplied = req.get('x-cueflash-token') || req.query.token || (req.body && req.body.token) || '';
  if (!sameSecret(supplied, CUEFLASH_TOKEN)) {
    return res.status(401).json({ ok: false, error: 'invalid or missing token' });
  }
  next();
}

// ---- State ----
var hub = new CueCore.Hub({ onChange: broadcast });

function broadcast(snap) {
  var payload = JSON.stringify(snap || hub.snapshot());
  wss.clients.forEach(function (client) {
    if (client.readyState === WebSocket.OPEN) client.send(payload);
  });
}

function input(req) {
  // Query string for Companion GET buttons, JSON body for POST.
  var q = req.query || {};
  var b = req.body || {};
  var out = {};
  ['message', 'mode', 'flash', 'clear', 'clearAfter', 'seconds', 'minutes', 'label'].forEach(function (k) {
    out[k] = b[k] != null ? b[k] : q[k];
  });
  if (out.clearAfter == null) out.clearAfter = out.clear;
  return out;
}

function reply(res, result) {
  if (!result.ok) return res.status(400).json(result);
  res.json({ ok: true, state: hub.state, displays: hub.displayCount() });
}

// ---- HTTP API ----

// GET /api/flash?message=WRAP+UP&mode=urgent&flash=1&clear=10
app.all('/api/flash', checkToken, function (req, res) {
  reply(res, hub.flash(input(req)));
});

// GET /api/timer?minutes=5&label=TIME+LEFT   (or seconds=300)
app.all('/api/timer', checkToken, function (req, res) {
  reply(res, hub.timer(input(req)));
});

// GET or POST /api/clear
app.all('/api/clear', checkToken, function (req, res) {
  reply(res, hub.clear());
});

// Polling fallback for displays, and a status read for Companion
// feedback or a status page. Read-only, so it is open to other origins.
app.get('/api/state', function (req, res) {
  res.set('Access-Control-Allow-Origin', '*');
  res.set('Cache-Control', 'no-store');
  var id = req.query.client;
  if (id && /^[a-z0-9]{4,40}$/i.test(id)) hub.join('poll-' + id, req.query.role, req.query.name);
  res.json(hub.snapshot());
});

// A performer tapped the display. No token: it only marks the current
// cue as seen, and the display never holds the token.
app.post('/api/ack', function (req, res) {
  var b = req.body || {};
  res.json(hub.acknowledge(b.id, b.name));
});

app.get('/api/version', function (req, res) {
  res.json({ name: 'Cue Flash', version: pkg.version });
});

app.get('/', function (req, res) {
  res.redirect('/control.html');
});

// ---- WebSocket ----
var nextClient = 1;
wss.on('connection', function (ws) {
  ws.clientId = 'ws-' + (nextClient++);
  ws.isAlive = true;
  ws.on('pong', function () { ws.isAlive = true; });
  ws.on('message', function (raw) {
    var msg;
    try { msg = JSON.parse(String(raw)); } catch (e) { return; }
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'hello') hub.join(ws.clientId, msg.role, msg.name);
    else if (msg.type === 'ack') hub.acknowledge(msg.id, msg.name);
  });
  ws.on('close', function () { hub.leave(ws.clientId); });
  ws.send(JSON.stringify(hub.snapshot()));
});

// Every 15 s: drop dead sockets (an iPad that slept), forget polling
// clients we have not heard from, and send a heartbeat snapshot so
// clients can tell a quiet link from a broken one.
var heartbeat = setInterval(function () {
  wss.clients.forEach(function (ws) {
    if (!ws.isAlive) { hub.leave(ws.clientId); return ws.terminate(); }
    ws.isAlive = false;
    ws.ping();
  });
  var cutoff = Date.now() - 10000;
  Object.keys(hub.clients).forEach(function (k) {
    if (k.indexOf('poll-') === 0 && hub.clients[k].seen < cutoff) hub.leave(k);
  });
  broadcast();
}, 15000);
server.on('close', function () { clearInterval(heartbeat); });

function lanAddresses() {
  var out = [];
  var nets = os.networkInterfaces();
  Object.keys(nets).forEach(function (name) {
    (nets[name] || []).forEach(function (n) {
      if ((n.family === 'IPv4' || n.family === 4) && !n.internal) out.push(n.address);
    });
  });
  return out.length ? out : ['localhost'];
}

var PORT = Number(process.env.PORT) || 3000;
if (require.main === module) {
  server.listen(PORT, function () {
    console.log('Cue Flash ' + pkg.version + ' listening on port ' + PORT + (CUEFLASH_TOKEN ? ' (token required)' : ''));
    lanAddresses().forEach(function (ip) {
      var base = 'http://' + ip + ':' + PORT;
      console.log('');
      console.log('  Control panel:  ' + base + '/control.html');
      console.log('  Display:        ' + base + '/display.html');
      console.log('  Companion:      ' + base + '/api/flash?message=WRAP+UP&mode=urgent&flash=1');
    });
  });
}

module.exports = { app: app, server: server, hub: hub, wss: wss };
