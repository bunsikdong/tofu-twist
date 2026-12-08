const beat = 60 / 108;
const melody = [76, 79, null, 81, 79, 76, 74, null, 72, 76, null, 79, 76, 74, 72, null,
  74, 77, null, 81, 77, 76, 74, null, 71, 74, null, 79, 77, 74, 71, null];
const chords = [[48, 55, 64], [45, 52, 60], [50, 57, 65], [43, 55, 62]];
const hertz = (note) => 440 * 2 ** ((note - 69) / 12);

export function createAudio() {
  let context, output, timer;
  let audible = false, music = false, pulse = 0, nextBeat = 0;
  const notes = new Set(), effects = new Set(), events = {};

  function tone(pool, time, from, to, duration, gain, type = 'sine') {
    const oscillator = context.createOscillator(), envelope = context.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(from, time);
    if (from !== to) oscillator.frequency.exponentialRampToValueAtTime(to, time + duration * 0.78);
    envelope.gain.setValueAtTime(0.0001, time);
    envelope.gain.exponentialRampToValueAtTime(gain, time + Math.min(0.032, duration * 0.14));
    envelope.gain.exponentialRampToValueAtTime(0.0001, time + duration);
    oscillator.connect(envelope).connect(output);
    pool.add(oscillator);
    oscillator.onended = () => { pool.delete(oscillator); oscillator.disconnect(); envelope.disconnect(); };
    oscillator.start(time);
    oscillator.stop(time + duration + 0.014);
  }

  function schedule() {
    const now = context.currentTime;
    if (nextBeat < now) nextBeat = now + 0.025;
    while (nextBeat < now + 0.16) {
      const note = melody[pulse], chord = chords[Math.floor(pulse / 8)], position = pulse % 8;
      if (note !== null) {
        tone(notes, nextBeat, hertz(note), hertz(note), beat * 0.68, 0.024, 'triangle');
        tone(notes, nextBeat + 0.038, hertz(note + 12), hertz(note + 12), beat * 0.36, 0.006);
      }
      if (position === 0 || position === 4) tone(notes, nextBeat, hertz(chord[0]), hertz(chord[0]), beat * 1.38, 0.036);
      if (position === 2 || position === 6) chord.slice(1).forEach((midi, index) => {
        tone(notes, nextBeat + index * 0.028, hertz(midi), hertz(midi), beat * 0.97, 0.018);
      });
      pulse = (pulse + 1) % melody.length;
      nextBeat += beat / 2;
    }
  }

  function silence(pool) {
    for (const oscillator of pool) oscillator.stop();
    pool.clear();
  }

  function sync() {
    if (!context) return;
    if (audible && music && context.state === 'running') {
      if (timer === undefined) {
        nextBeat = context.currentTime + 0.040;
        schedule();
        timer = setInterval(schedule, 50);
      }
    } else if (timer !== undefined) {
      clearInterval(timer);
      timer = undefined;
      silence(notes);
    }
    if (!audible) silence(effects);
  }

  return {
    unlock() {
      try {
        if (!context) {
          const Audio = window.AudioContext || window.webkitAudioContext;
          if (!Audio) return;
          context = new Audio();
          output = context.createGain();
          output.gain.value = 0.67;
          output.connect(context.destination);
          context.addEventListener('statechange', sync);
        }
        if (context.state !== 'running') context.resume().then(sync).catch(() => {});
      } catch {}
    },
    setState(nextAudible, nextMusic) {
      audible = nextAudible;
      music = nextMusic;
      sync();
    },
    play(name) {
      if (!audible || context?.state !== 'running') return;
      const time = context.currentTime + 0.012;
      events[name] = (events[name] ?? 0) + 1;
      const effect = (delay, from, to, duration, gain, type) => tone(effects, time + delay, from, to, duration, gain, type);
      if (name === 'land') {
        effect(0, 310, 126, 0.18, 0.17);
        effect(0.024, 452, 241, 0.09, 0.042, 'triangle');
      } else if (name === 'coin') {
        [84, 88, 91].forEach((note, index) => effect(index * 0.058, hertz(note), hertz(note), 0.29, 0.074));
      } else if (name === 'fail') {
        effect(0, 300, 172, 0.19, 0.10, 'triangle');
        effect(0.10, 207, 105, 0.26, 0.10);
      } else if (name === 'clear') {
        [72, 76, 79, 84, 88].forEach((note, index) => effect(0.065 + index * 0.106, hertz(note), hertz(note), 0.46, 0.072, 'triangle'));
        [60, 67, 76].forEach((note) => effect(0.49, hertz(note), hertz(note), 0.74, 0.039));
      }
    },
    status: () => ({context: context?.state ?? 'locked', music: timer !== undefined, effects: effects.size, events: {...events}}),
  };
}
