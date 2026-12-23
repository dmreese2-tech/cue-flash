// Starts the real server on a spare port and drives it over HTTP and
// WebSocket. Skipped until `npm install` has been run.
var test = require('node:test');
var assert = require('node:assert');

var haveDeps = true;
try { require.resolve('express'); require.resolve('ws'); } catch (e) { haveDeps = false; }

test('server: flash, display ack, timer and clear', { skip: !haveDeps && 'run npm install first' }, async function () {
  var WebSocket = require('ws');
  var srv = require('../server.js');
  await new Promise(function (r) { srv.server.listen(0, r); });
  var base = 'http://127.0.0.1:' + srv.server.address().port;
  try {
    var ws = new WebSocket(base.replace('http', 'ws'));
    var snaps = [];
    ws.on('message', function (m) { snaps.push(JSON.parse(String(m))); });
    await new Promise(function (r) { ws.on('open', r); });
    ws.send(JSON.stringify({ type: 'hello', role: 'display', name: 'Test' }));
    await new Promise(function (r) { setTimeout(r, 50); });
    var state = await (await fetch(base + '/api/state')).json();
    assert.strictEqual(state.displays, 1);

    var res = await (await fetch(base + '/api/flash?message=WRAP+UP&mode=urgent&flash=1')).json();
    assert.ok(res.ok);
    assert.strictEqual(res.state.message, 'WRAP UP');
    await new Promise(function (r) { setTimeout(r, 50); });
    var last = snaps[snaps.length - 1];
    assert.strictEqual(last.state.id, res.state.id);

    ws.send(JSON.stringify({ type: 'ack', id: res.state.id }));
    await new Promise(function (r) { setTimeout(r, 50); });
    assert.strictEqual(snaps[snaps.length - 1].ack.id, res.state.id);

    var t = await (await fetch(base + '/api/timer', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ minutes: 2 }) })).json();
    assert.strictEqual(t.state.kind, 'timer');
    assert.strictEqual((await (await fetch(base + '/api/flash')).json()).ok, false);
    assert.ok((await (await fetch(base + '/api/clear')).json()).ok);
    ws.close();
  } finally {
    srv.wss.clients.forEach(function (c) { c.terminate(); });
    await new Promise(function (r) { srv.server.close(r); });
  }
});
