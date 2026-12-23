/* Cue Flash core: the message state and the rules for changing it.
   Shared by the Node server (server.js) and the browser demo, so both
   behave the same way. Written in ES5 so the iPad display (iOS 9+) can
   load it too. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CueCore = factory();
})(this, function () {
  'use strict';

  var MAX_MESSAGE = 80;
  var MAX_LABEL = 40;
  var MAX_TIMER_SECONDS = 99 * 60 + 59;
  var MODES = ['dark', 'light', 'urgent'];

  function now() { return Date.now(); }

  function newId() {
    return now().toString(36) + Math.random().toString(36).slice(2, 7);
  }

  function cleanText(text, max) {
    return String(text == null ? '' : text)
      .replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, '')
      .replace(/^\s+|\s+$/g, '')
      .slice(0, max);
  }

  function cleanMode(mode) {
    return MODES.indexOf(mode) !== -1 ? mode : 'dark';
  }

  function truthy(v) {
    return v === true || v === 1 || v === '1' || v === 'true' || v === 'on' || v === 'yes';
  }

  function clampSeconds(v) {
    var n = Math.round(Number(v));
    if (!isFinite(n) || n <= 0) return 0;
    return Math.min(n, MAX_TIMER_SECONDS);
  }

  function blankState() {
    return { active: false, kind: 'none', id: '', message: '', mode: 'dark', flash: false, endsAt: 0, clearAt: 0, ts: now() };
  }

  // "5:00", "12:30", "+0:07" (overtime)
  function formatClock(ms) {
    var over = ms < 0;
    var total = Math.ceil(Math.abs(ms) / 1000);
    if (over) total = Math.floor(Math.abs(ms) / 1000);
    var m = Math.floor(total / 60);
    var s = total % 60;
    return (over ? '+' : '') + m + ':' + (s < 10 ? '0' : '') + s;
  }

  // The hub owns the state. The server runs one; in the browser demo the
  // control panel runs one. onChange gets a snapshot to send to everyone.
  function Hub(opts) {
    opts = opts || {};
    this.state = blankState();
    this.ack = null;
    this.clients = {};
    this.onChange = opts.onChange || function () {};
    this.setTimer = opts.setTimeout || function (fn, ms) { return setTimeout(fn, ms); };
    this.clearTimer = opts.clearTimeout || function (t) { clearTimeout(t); };
    this._autoClear = null;
  }

  Hub.prototype._set = function (state) {
    var self = this;
    this.state = state;
    this.ack = null;
    if (this._autoClear) { this.clearTimer(this._autoClear); this._autoClear = null; }
    if (state.active && state.clearAt) {
      var id = state.id;
      this._autoClear = this.setTimer(function () {
        self._autoClear = null;
        if (self.state.id === id) self.clear();
      }, Math.max(0, state.clearAt - now()));
    }
    this.onChange(this.snapshot());
    return state;
  };

  // input: { message, mode, flash, clearAfter (seconds) }
  Hub.prototype.flash = function (input) {
    input = input || {};
    var message = cleanText(input.message, MAX_MESSAGE);
    if (!message) return { ok: false, error: 'message is required' };
    var clearAfter = clampSeconds(input.clearAfter);
    var t = now();
    var state = {
      active: true, kind: 'message', id: newId(), message: message,
      mode: cleanMode(input.mode), flash: truthy(input.flash),
      endsAt: 0, clearAt: clearAfter ? t + clearAfter * 1000 : 0, ts: t
    };
    return { ok: true, state: this._set(state) };
  };

  // input: { seconds | minutes, label, mode, flash }
  Hub.prototype.timer = function (input) {
    input = input || {};
    var seconds = clampSeconds(input.seconds != null && input.seconds !== '' ? input.seconds : Number(input.minutes) * 60);
    if (!seconds) return { ok: false, error: 'seconds (or minutes) is required' };
    var t = now();
    var state = {
      active: true, kind: 'timer', id: newId(), message: cleanText(input.label, MAX_LABEL),
      mode: cleanMode(input.mode), flash: truthy(input.flash),
      endsAt: t + seconds * 1000, clearAt: 0, ts: t
    };
    return { ok: true, state: this._set(state) };
  };

  Hub.prototype.clear = function () {
    this._set(blankState());
    return { ok: true };
  };

  // A performer tapped the display to say they saw the current cue.
  Hub.prototype.acknowledge = function (id, by) {
    if (!this.state.active || !id || id !== this.state.id) return { ok: false, error: 'not the current cue' };
    if (!this.ack) {
      this.ack = { id: id, at: now(), by: cleanText(by, 24) };
      this.onChange(this.snapshot());
    }
    return { ok: true };
  };

  Hub.prototype.join = function (clientId, role, name) {
    var known = this.clients[clientId];
    this.clients[clientId] = { role: role === 'display' ? 'display' : 'control', name: cleanText(name, 24), seen: now() };
    if (!known || known.role !== this.clients[clientId].role) this.onChange(this.snapshot());
  };

  Hub.prototype.leave = function (clientId) {
    if (this.clients[clientId]) {
      delete this.clients[clientId];
      this.onChange(this.snapshot());
    }
  };

  // Drop clients not heard from in maxAgeMs (used for polling and the demo).
  Hub.prototype.prune = function (maxAgeMs) {
    var cutoff = now() - maxAgeMs, changed = false;
    for (var k in this.clients) {
      if (this.clients.hasOwnProperty(k) && this.clients[k].seen < cutoff) { delete this.clients[k]; changed = true; }
    }
    if (changed) this.onChange(this.snapshot());
  };

  Hub.prototype.displayCount = function () {
    var n = 0;
    for (var k in this.clients) if (this.clients.hasOwnProperty(k) && this.clients[k].role === 'display') n++;
    return n;
  };

  Hub.prototype.snapshot = function () {
    return { type: 'state', state: this.state, ack: this.ack, displays: this.displayCount(), serverTime: now() };
  };

  // Take over a newer state from another hub (second control tab in the demo).
  Hub.prototype.adopt = function (snap) {
    if (!snap || !snap.state || snap.state.ts <= this.state.ts) return false;
    this.state = snap.state;
    this.ack = snap.ack || null;
    return true;
  };

  return {
    MAX_MESSAGE: MAX_MESSAGE,
    MAX_LABEL: MAX_LABEL,
    MAX_TIMER_SECONDS: MAX_TIMER_SECONDS,
    MODES: MODES,
    Hub: Hub,
    blankState: blankState,
    formatClock: formatClock,
    newId: newId,
    truthy: truthy
  };
});
