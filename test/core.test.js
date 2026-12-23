// Run with: npm test   (Node 18+, no extra packages)
var test = require('node:test');
var assert = require('node:assert');
var CueCore = require('../public/js/cueflash-core.js');

function hubWithLog() {
  var log = [];
  var timers = [];
  var hub = new CueCore.Hub({
    onChange: function (s) { log.push(s); },
    setTimeout: function (fn, ms) { timers.push({ fn: fn, ms: ms }); return timers.length; },
    clearTimeout: function (i) { if (timers[i - 1]) timers[i - 1].fn = null; }
  });
  return { hub: hub, log: log, timers: timers };
}

test('flash builds a clean, capped message', function () {
  var h = hubWithLog();
  var r = h.hub.flash({ message: '  ' + 'x'.repeat(120) + '\u0007', mode: 'nope', flash: '1' });
  assert.ok(r.ok);
  assert.strictEqual(r.state.message.length, CueCore.MAX_MESSAGE);
  assert.strictEqual(r.state.mode, 'dark');
  assert.strictEqual(r.state.flash, true);
  assert.strictEqual(h.log.length, 1);
});

test('flash with no text is refused', function () {
  var h = hubWithLog();
  assert.strictEqual(h.hub.flash({ message: '   ' }).ok, false);
  assert.strictEqual(h.log.length, 0);
});

test('auto-clear only clears the cue it was set for', function () {
  var h = hubWithLog();
  h.hub.flash({ message: 'ONE', clearAfter: 10 });
  assert.strictEqual(h.timers[0].ms > 9000, true);
  h.hub.flash({ message: 'TWO' });             // replaces ONE, cancels its timer
  assert.strictEqual(h.timers[0].fn, null);
  assert.strictEqual(h.hub.state.message, 'TWO');
  h.hub.flash({ message: 'THREE', clearAfter: 5 });
  h.timers[1].fn();
  assert.strictEqual(h.hub.state.active, false);
});

test('timers take minutes or seconds and cap at 99:59', function () {
  var h = hubWithLog();
  var a = h.hub.timer({ minutes: 5, label: 'TIME LEFT' }).state;
  assert.ok(Math.abs(a.endsAt - a.ts - 300000) < 5);
  assert.strictEqual(a.kind, 'timer');
  var b = h.hub.timer({ seconds: 999999 }).state;
  assert.strictEqual(b.endsAt - b.ts, CueCore.MAX_TIMER_SECONDS * 1000);
  assert.strictEqual(h.hub.timer({ minutes: 0 }).ok, false);
});

test('ack only counts for the current cue, once', function () {
  var h = hubWithLog();
  var s = h.hub.flash({ message: 'WRAP UP' }).state;
  assert.strictEqual(h.hub.acknowledge('old-id').ok, false);
  assert.ok(h.hub.acknowledge(s.id, 'Stage left').ok);
  var n = h.log.length;
  h.hub.acknowledge(s.id);
  assert.strictEqual(h.log.length, n);           // no second broadcast
  assert.strictEqual(h.hub.snapshot().ack.by, 'Stage left');
  h.hub.flash({ message: 'NEXT' });
  assert.strictEqual(h.hub.snapshot().ack, null); // new cue resets ack
});

test('display count follows join, leave and prune', function () {
  var h = hubWithLog();
  h.hub.join('a', 'display'); h.hub.join('b', 'display'); h.hub.join('c', 'control');
  assert.strictEqual(h.hub.displayCount(), 2);
  h.hub.leave('a');
  assert.strictEqual(h.hub.displayCount(), 1);
  h.hub.clients.b.seen -= 60000;
  h.hub.prune(10000);
  assert.strictEqual(h.hub.displayCount(), 0);
});

test('formatClock counts down and shows overtime', function () {
  assert.strictEqual(CueCore.formatClock(300000), '5:00');
  assert.strictEqual(CueCore.formatClock(59001), '1:00');
  assert.strictEqual(CueCore.formatClock(9000), '0:09');
  assert.strictEqual(CueCore.formatClock(0), '0:00');
  assert.strictEqual(CueCore.formatClock(-12500), '+0:12');
});
