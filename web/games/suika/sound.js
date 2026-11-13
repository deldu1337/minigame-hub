/* Original, synthesized drop/merge pops: no recordings or downloads. */
(function (root) {
  'use strict';
  function createSound({ createContext = () => {
    const Context = root.AudioContext || root.webkitAudioContext;
    return Context ? new Context() : null;
  } } = {}) {
    let context, enabled = true;
    const voices = new Map();
    function unlock() {
      if (!enabled) return;
      try {
        context ||= createContext();
        if (context?.state === 'suspended') context.resume().catch(() => {});
      } catch { /* Audio must never prevent gameplay. */ }
    }
    function stop() {
      for (const [voice, entry] of voices) {
        try { voice.stop(); } catch { /* Already stopped. */ }
        try { voice.disconnect(); entry.gain.disconnect(); } catch { /* Device unavailable. */ }
      }
      voices.clear();
    }
    function play(kind, level = 0) {
      // Reserve drop voices so a merge chain cannot swallow input feedback.
      const count = [...voices.values()].filter(v => v.kind === kind).length;
      if (!enabled || context?.state !== 'running' || count >= (kind === 'drop' ? 2 : 6)) return;
      let oscillator, gain;
      try {
        const now = context.currentTime;
        oscillator = context.createOscillator(); gain = context.createGain();
        // A rounded, descending "pop" with a brief bright attack and soft tail.
        const isDrop = kind === 'drop', duration = isDrop ? .12 : .19;
        const pitch = isDrop ? 620 : 520 * Math.pow(2, Math.min(10, Math.max(0, level)) / 36);
        oscillator.type = 'sine';
        oscillator.frequency.setValueAtTime(pitch * (isDrop ? 1.15 : 1.8), now);
        oscillator.frequency.exponentialRampToValueAtTime(pitch, now + .025);
        oscillator.frequency.exponentialRampToValueAtTime(pitch * (isDrop ? .55 : .42), now + duration - .04);
        gain.gain.setValueAtTime(0, now);
        gain.gain.linearRampToValueAtTime(isDrop ? .075 : .12, now + .004);
        gain.gain.exponentialRampToValueAtTime(.001, now + duration - .01);
        oscillator.connect(gain); gain.connect(context.destination);
        voices.set(oscillator, { gain, kind });
        oscillator.onended = () => { voices.delete(oscillator); oscillator.disconnect(); gain.disconnect(); };
        oscillator.start(now); oscillator.stop(now + duration);
      } catch {
        voices.delete(oscillator);
        try { oscillator?.stop(); } catch { /* Not started. */ }
        try { oscillator?.disconnect(); gain?.disconnect(); } catch { /* Device unavailable. */ }
      }
    }
    return { unlock, merge: level => play('merge', level), drop: () => play('drop'), stop,
      setEnabled(value, activate = true) { enabled = Boolean(value); if (!enabled) stop(); else if (activate) unlock(); } };
  }
  const api = { createSound, ...createSound() };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SuikaSound = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
