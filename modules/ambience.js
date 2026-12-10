export const AMBIENCE_PRESETS = [
  { id: 'none',     label: 'Off' },
  { id: 'rain',     label: 'Rain' },
  { id: 'waves',    label: 'Waves' },
  { id: 'campfire', label: 'Campfire' },
  { id: 'brown',    label: 'Brown' },
];
let ctx = null;
let masterGain = null;
let activeNodes = [];
let crackleTimer = 0;
let currentType = 'none';
let currentVolume = 0.5;
function ensureContext() {
  if (!ctx) {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    ctx = new AudioCtx();
    masterGain = ctx.createGain();
    masterGain.gain.value = currentVolume * 0.45;
    masterGain.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') {
    ctx.resume().catch(() => {});
  }
  return ctx;
}
function createNoiseBuffer(audioCtx, mode = 'pink', seconds = 4) {
  const length = audioCtx.sampleRate * seconds;
  const buffer = audioCtx.createBuffer(2, length, audioCtx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    let lastOut = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      if (mode === 'brown') {
        lastOut = (lastOut + 0.02 * white) / 1.02;
        data[i] = lastOut * 3.2;
      } else {
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.96900 * b2 + white * 0.1538520;
        b3 = 0.86650 * b3 + white * 0.3104856;
        b4 = 0.55000 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.0168980;
        data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.055;
        b6 = white * 0.115926;
      }
    }
  }
  return buffer;
}
function stopCurrentNodes() {
  if (crackleTimer) {
    clearInterval(crackleTimer);
    crackleTimer = 0;
  }
  for (const node of activeNodes) {
    try {
      if (typeof node.stop === 'function') node.stop();
      node.disconnect();
    } catch {
    }
  }
  activeNodes = [];
}
function buildSoundscape(audioCtx, type) {
  const nodes = [];
  if (type === 'rain') {
    const src = audioCtx.createBufferSource();
    src.buffer = createNoiseBuffer(audioCtx, 'pink', 5);
    src.loop = true;
    const hp = audioCtx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 320;
    const lp = audioCtx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 3800;
    src.connect(hp);
    hp.connect(lp);
    lp.connect(masterGain);
    src.start();
    nodes.push(src, hp, lp);
  } else if (type === 'waves') {
    const src = audioCtx.createBufferSource();
    src.buffer = createNoiseBuffer(audioCtx, 'pink', 6);
    src.loop = true;
    const lp = audioCtx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 620;
    const waveGain = audioCtx.createGain();
    waveGain.gain.value = 0.65;
    const lfo = audioCtx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 0.12;
    const lfoGain = audioCtx.createGain();
    lfoGain.gain.value = 0.35;
    const freqLfoGain = audioCtx.createGain();
    freqLfoGain.gain.value = 320;
    lfo.connect(lfoGain);
    lfoGain.connect(waveGain.gain);
    lfo.connect(freqLfoGain);
    freqLfoGain.connect(lp.frequency);
    src.connect(lp);
    lp.connect(waveGain);
    waveGain.connect(masterGain);
    src.start();
    lfo.start();
    nodes.push(src, lp, waveGain, lfo, lfoGain, freqLfoGain);
  } else if (type === 'campfire') {
    const src = audioCtx.createBufferSource();
    src.buffer = createNoiseBuffer(audioCtx, 'brown', 5);
    src.loop = true;
    const lp = audioCtx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 340;
    src.connect(lp);
    lp.connect(masterGain);
    src.start();
    nodes.push(src, lp);
    crackleTimer = window.setInterval(() => {
      if (!ctx || currentType !== 'campfire' || Math.random() > 0.42) return;
      try {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        const bp = ctx.createBiquadFilter();
        osc.type = 'triangle';
        osc.frequency.value = 900 + Math.random() * 2400;
        bp.type = 'bandpass';
        bp.frequency.value = 1800 + Math.random() * 1400;
        const now = ctx.currentTime;
        const peak = 0.05 + Math.random() * 0.09;
        g.gain.setValueAtTime(0.0001, now);
        g.gain.exponentialRampToValueAtTime(peak, now + 0.006);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.045);
        osc.connect(bp);
        bp.connect(g);
        g.connect(masterGain);
        osc.start(now);
        osc.stop(now + 0.05);
      } catch {
      }
    }, 240);
  } else if (type === 'brown') {
    const src = audioCtx.createBufferSource();
    src.buffer = createNoiseBuffer(audioCtx, 'brown', 5);
    src.loop = true;
    const lp = audioCtx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 520;
    src.connect(lp);
    lp.connect(masterGain);
    src.start();
    nodes.push(src, lp);
  }
  return nodes;
}
export function setAmbience(type) {
  const valid = AMBIENCE_PRESETS.some((p) => p.id === type) ? type : 'none';
  currentType = valid;
  stopCurrentNodes();
  if (valid === 'none') return;
  const audioCtx = ensureContext();
  if (!audioCtx) return;
  activeNodes = buildSoundscape(audioCtx, valid);
}
export function setAmbienceVolume(vol) {
  const numeric = Number(vol);
  currentVolume = Number.isFinite(numeric) ? Math.max(0, Math.min(1, numeric)) : 0.5;
  if (masterGain && ctx) {
    masterGain.gain.setTargetAtTime(currentVolume * 0.45, ctx.currentTime, 0.04);
  }
}
export function getAmbienceState() {
  return { type: currentType, volume: currentVolume };
}

export function playChime(notes = [523.25, 659.25, 783.99]) {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ac = new AudioCtx();
    notes.forEach((freq, i) => {
      const osc = ac.createOscillator();
      const gain = ac.createGain();
      const t0 = ac.currentTime + i * 0.14;
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t0);
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(0.14, t0 + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.88);
      osc.connect(gain);
      gain.connect(ac.destination);
      osc.start(t0);
      osc.stop(t0 + 0.92);
    });
    window.setTimeout(() => ac.close().catch(() => {}), 1900);
  } catch { /* ignore */ }
}
