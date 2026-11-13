/* Original, synthesized merge pop: no external recordings or downloads. */
(function (root) {
  'use strict';
  function createSound({ createContext = () => {
    const Context = root.AudioContext || root.webkitAudioContext;
    return Context ? new Context() : null;
  } } = {}) {
    let context, enabled = true;
    const voices = new Set();
    function unlock() {
      if (!enabled) return;
      try {
        context ||= createContext();
        if (context?.state === 'suspended') context.resume().catch(() => {});
      } catch { /* Audio must never prevent gameplay. */ }
    }
    function stop() {
      for (const voice of voices) {
        try { voice.stop(); } catch { /* Already stopped. */ }
        voice.disconnect();
      }
      voices.clear();
    }
    function merge(level) {
      if (!enabled || context?.state !== 'running' || voices.size >= 6) return;
      try {
        const now = context.currentTime;
        const oscillator = context.createOscillator(), gain = context.createGain();
        // A rounded, descending "pop" with a brief bright attack and soft tail.
        const pitch = 520 * Math.pow(2, Math.min(10, Math.max(0, level)) / 36);
        oscillator.type = 'sine';
        oscillator.frequency.setValueAtTime(pitch * 1.8, now);
        oscillator.frequency.exponentialRampToValueAtTime(pitch, now + .025);
        oscillator.frequency.exponentialRampToValueAtTime(pitch * .42, now + .15);
        gain.gain.setValueAtTime(0, now);
        gain.gain.linearRampToValueAtTime(.12, now + .004);
        gain.gain.exponentialRampToValueAtTime(.001, now + .18);
        oscillator.connect(gain); gain.connect(context.destination);
        voices.add(oscillator);
        oscillator.onended = () => { voices.delete(oscillator); oscillator.disconnect(); gain.disconnect(); };
        oscillator.start(now); oscillator.stop(now + .19);
      } catch { /* Unsupported audio remains silent. */ }
    }
    return { unlock, merge, stop, setEnabled(value) { enabled = Boolean(value); if (!enabled) stop(); else unlock(); } };
  }
  const api = { createSound, ...createSound() };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SuikaSound = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
