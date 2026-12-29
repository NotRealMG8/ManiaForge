// Motor de audio: decodificación, waveform, detección automática de BPM/Offset, curva de energía y hitsounds

window.AudioEngine = (function () {
  let ctx = null;
  let audioBuffer = null;
  let rawBytes = null;
  let fileName = 'audio.mp3';
  let sourceNode = null;
  let gainNode = null;
  let isPlaying = false;
  let startedAtCtx = 0;
  let pausedAtMs = 0;
  let volume = 0.7;

  // Datos cacheados del análisis (audio principal)
  let peaks = null;        // Float32Array normalizado (para dibujar waveform)
  let energyCurve = null;  // Array de { timeMs, energy (0..1), band }
  let onsetEnv = null;     // Float32Array de fuerza de ataque
  let envHopSec = 0.01;    // 10 ms por bin

  // Stems independientes (drums, vocals, bass, melody)
  const stems = {};        // { [stemId]: { id, fileName, durationMs, peaks, rms, onsetEnv, energyCurve } }

  function ensureCtx() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      ctx = new AC();
      gainNode = ctx.createGain();
      gainNode.gain.value = volume;
      gainNode.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }

  async function loadFile(file) {
    const arr = await file.arrayBuffer();
    return loadBytes(new Uint8Array(arr), file.name || 'audio.mp3');
  }

  async function loadBytes(bytes, name = 'audio.mp3') {
    ensureCtx();
    stop();
    fileName = name;
    rawBytes = bytes instanceof Uint8Array ? new Uint8Array(bytes.slice(0)) : new Uint8Array(bytes);
    const decodeCopy = rawBytes.buffer.slice(rawBytes.byteOffset, rawBytes.byteOffset + rawBytes.byteLength);
    audioBuffer = await ctx.decodeAudioData(decodeCopy);
    pausedAtMs = 0;

    buildAnalysisData();
    const detected = detectBpmAndOffset();
    return {
      fileName,
      durationMs: audioBuffer.duration * 1000,
      sampleRate: audioBuffer.sampleRate,
      channels: audioBuffer.numberOfChannels,
      detectedBpm: detected.bpm,
      detectedOffset: detected.offset,
      bpmCandidates: detected.candidates
    };
  }

  function getMonoSamples() {
    const ch0 = audioBuffer.getChannelData(0);
    if (audioBuffer.numberOfChannels === 1) return ch0;
    const ch1 = audioBuffer.getChannelData(1);
    const len = ch0.length;
    const mono = new Float32Array(len);
    for (let i = 0; i < len; i++) mono[i] = 0.5 * (ch0[i] + ch1[i]);
    return mono;
  }

  function buildAnalysisData() {
    const sr = audioBuffer.sampleRate;
    const mono = getMonoSamples();
    const len = mono.length;

    // 1. Peaks para waveform (cada ~10 ms) + filtro pasa-bajos simple (~160 Hz) para detectar kicks
    const hopSamples = Math.max(1, Math.round(sr * envHopSec));
    const numBins = Math.ceil(len / hopSamples);
    peaks = new Float32Array(numBins);
    const rms = new Float32Array(numBins);
    const lowRms = new Float32Array(numBins);

    // Filtro IIR de 1 polo (~160 Hz) para aislar el bombo/bajo
    const rc = 1 / (2 * Math.PI * 160);
    const dt = 1 / sr;
    const alpha = dt / (rc + dt);
    let lp = 0;

    let maxPeak = 1e-6;
    let maxRms = 1e-6;
    let maxLow = 1e-6;
    for (let b = 0; b < numBins; b++) {
      const start = b * hopSamples;
      const end = Math.min(len, start + hopSamples);
      let pk = 0, sumSq = 0, lowSq = 0;
      for (let i = start; i < end; i++) {
        const v = mono[i];
        const a = v < 0 ? -v : v;
        if (a > pk) pk = a;
        sumSq += v * v;
        lp += alpha * (v - lp);
        lowSq += lp * lp;
      }
      const n = Math.max(1, end - start);
      peaks[b] = pk;
      rms[b] = Math.sqrt(sumSq / n);
      lowRms[b] = Math.sqrt(lowSq / n);
      if (pk > maxPeak) maxPeak = pk;
      if (rms[b] > maxRms) maxRms = rms[b];
      if (lowRms[b] > maxLow) maxLow = lowRms[b];
    }
    for (let b = 0; b < numBins; b++) {
      peaks[b] /= maxPeak;
      rms[b] /= maxRms;
      lowRms[b] /= maxLow;
    }

    // 2. Envolvente de onsets combinada (70% graves/kick + 30% banda completa)
    onsetEnv = new Float32Array(numBins);
    let maxOnset = 1e-6;
    for (let b = 1; b < numBins; b++) {
      const dFull = Math.max(0, rms[b] - rms[b - 1]);
      const dLow = Math.max(0, lowRms[b] - lowRms[b - 1]);
      const d = dLow * 0.7 + dFull * 0.3;
      onsetEnv[b] = d;
      if (d > maxOnset) maxOnset = d;
    }
    for (let b = 0; b < numBins; b++) onsetEnv[b] /= maxOnset;

    // 3. Curva de energía en ventanas de 0.5 s (para decidir intensidad por sección)
    const winBins = Math.round(0.5 / envHopSec);
    energyCurve = [];
    let maxE = 1e-6;
    for (let b = 0; b < numBins; b += winBins) {
      let s = 0, cnt = 0;
      for (let k = b; k < Math.min(numBins, b + winBins); k++) {
        s += rms[k];
        cnt++;
      }
      const e = s / Math.max(1, cnt);
      if (e > maxE) maxE = e;
      energyCurve.push({ timeMs: b * envHopSec * 1000, energy: e });
    }
    for (const pt of energyCurve) {
      pt.energy = pt.energy / maxE;
    }
  }

  function detectBpmAndOffset(customOnsetEnv = null) {
    const env = customOnsetEnv || onsetEnv;
    if (!env || env.length < 100) {
      return { bpm: 120, offset: 0, candidates: [120] };
    }

    // Analizar hasta los primeros 100s para mayor estabilidad sin sacrificar velocidad
    const maxBins = Math.min(env.length, Math.round(100 / envHopSec));
    const startBin = env.length > Math.round(20 / envHopSec) ? Math.round(3 / envHopSec) : 0;

    // 1. Autocorrelación de onsetEnv para lags entre 70 y 210 BPM
    const minBpm = 70, maxBpm = 210;
    const minLag = Math.floor((60 / maxBpm) / envHopSec);
    const maxLag = Math.ceil((60 / minBpm) / envHopSec);

    const scores = [];
    for (let lag = minLag; lag <= maxLag; lag++) {
      let sum = 0;
      for (let i = startBin; i < maxBins - lag; i++) {
        sum += env[i] * env[i + lag];
      }
      const lag2 = lag * 2;
      if (lag2 < maxBins - startBin) {
        let sum2 = 0;
        for (let i = startBin; i < maxBins - lag2; i += 2) {
          sum2 += env[i] * env[i + lag2];
        }
        sum += sum2 * 0.45;
      }
      const bpm = 60 / (lag * envHopSec);
      const center = 140;
      const weight = 1 - Math.min(0.25, Math.abs(bpm - center) / 280);
      scores.push({ lag, bpm, score: sum * weight });
    }

    scores.sort((a, b) => b.score - a.score);
    const best = scores[0];

    // Función auxiliar para puntuar (bpm, offsetMs) midiendo alineamiento REAL desde t = 0
    const evalStartMs = startBin * envHopSec * 1000;
    const evalEndMs = Math.min(env.length - 2, maxBins) * envHopSec * 1000;

    function scoreGrid(testBpm, offsetMs) {
      const beatMs = 60000 / testBpm;
      const firstBeat = Math.ceil((evalStartMs - offsetMs) / beatMs);
      let sc = 0;
      let cnt = 0;
      for (let k = firstBeat; ; k++) {
        const tMs = offsetMs + k * beatMs;
        if (tMs >= evalEndMs) break;
        const b = (tMs / 1000) / envHopSec;
        const idx = Math.floor(b);
        if (idx < 1 || idx + 2 >= env.length) continue;
        const frac = b - idx;
        const v = env[idx] * (1 - frac) + env[idx + 1] * frac;
        // Ventana muy estrecha para clavar el ataque exacto (evita adelantarse o atrasarse)
        const vPrev = env[idx - 1] * 0.25;
        const vNext = env[idx + 1] * 0.15;
        sc += v + vPrev + vNext;
        cnt++;
      }
      return cnt > 0 ? sc / cnt : 0;
    }

    // 2. Refinamiento fino de BPM (priorizando enteros y 0.5 BPM primero para evitar deriva)
    const refineCenter = Math.round(best.bpm);
    let bestBpm = refineCenter;
    let bestOffsetMs = 0;
    let bestPhaseScore = -1;

    // Paso A: probar BPM enteros y medios en ±4 BPM
    for (let bpm = refineCenter - 4; bpm <= refineCenter + 4; bpm += 0.5) {
      const beatMs = 60000 / bpm;
      const steps = Math.max(24, Math.min(60, Math.round(beatMs / 10)));
      for (let p = 0; p < steps; p++) {
        const off = (p / steps) * beatMs;
        const sc = scoreGrid(bpm, off);
        // Pequeño sesgo hacia BPM entero (evita ruido de 0.5 BPM cuando el puntaje empata)
        const intBias = Math.abs(bpm - Math.round(bpm)) < 0.01 ? 1.015 : 1.0;
        if (sc * intBias > bestPhaseScore) {
          bestPhaseScore = sc * intBias;
          bestBpm = bpm;
          bestOffsetMs = off;
        }
      }
    }

    // Paso B: probar 0.1 BPM alrededor del ganador (solo si mejora significativamente)
    const rawBaseScore = scoreGrid(bestBpm, bestOffsetMs);
    const fineCenter = bestBpm;
    for (let bpm = fineCenter - 0.4; bpm <= fineCenter + 0.4; bpm += 0.1) {
      const rBpm = Math.round(bpm * 10) / 10;
      const beatMs = 60000 / rBpm;
      for (let d = -20; d <= 20; d += 4) {
        const off = ((bestOffsetMs + d) % beatMs + beatMs) % beatMs;
        const sc = scoreGrid(rBpm, off);
        if (sc > rawBaseScore * 1.03 && sc > bestPhaseScore) {
          bestPhaseScore = sc;
          bestBpm = rBpm;
          bestOffsetMs = off;
        }
      }
    }

    // Paso C: micro-ajuste final de offset en pasos de 1 ms alrededor del ganador
    const finalBeatMs = 60000 / bestBpm;
    let fineBestOff = bestOffsetMs;
    let fineBestSc = scoreGrid(bestBpm, bestOffsetMs);
    for (let d = -18; d <= 18; d += 1) {
      const off = ((bestOffsetMs + d) % finalBeatMs + finalBeatMs) % finalBeatMs;
      const sc = scoreGrid(bestBpm, off);
      if (sc > fineBestSc) {
        fineBestSc = sc;
        fineBestOff = off;
      }
    }

    bestOffsetMs = Math.round(((fineBestOff % finalBeatMs) + finalBeatMs) % finalBeatMs);

    // Ofrecer candidatos alternativos (mitad, doble, cercanos)
    const candidates = [bestBpm];
    if (bestBpm * 0.5 >= 65) candidates.push(Math.round(bestBpm * 50) / 100);
    if (bestBpm * 2 <= 260) candidates.push(Math.round(bestBpm * 200) / 100);
    for (const s of scores.slice(1, 10)) {
      const r = Math.round(s.bpm);
      if (candidates.every(c => Math.abs(c - r) >= 4) && candidates.length < 5) {
        candidates.push(r);
      }
    }

    return { bpm: bestBpm, offset: bestOffsetMs, candidates };
  }

  // Permite recalcular BPM/offset desde el stem de drums si está cargado (mucho más preciso)
  function redetectTiming(preferDrums = true) {
    if (preferDrums && stems.drums && stems.drums.onsetEnv) {
      return { ...detectBpmAndOffset(stems.drums.onsetEnv), source: 'drums' };
    }
    return { ...detectBpmAndOffset(onsetEnv), source: 'master' };
  }

  function getEnergyAt(timeMs) {
    if (!energyCurve || energyCurve.length === 0) return 0.5;
    const idx = Math.max(0, Math.min(energyCurve.length - 1, Math.floor(timeMs / 500)));
    return energyCurve[idx].energy;
  }

  function getOnsetAt(timeMs) {
    if (!onsetEnv) return 0;
    const idx = Math.max(0, Math.min(onsetEnv.length - 1, Math.floor((timeMs / 1000) / envHopSec)));
    return onsetEnv[idx];
  }

  // Encuentra el mejor inicio cuantizado al grid (BPM/offset/snap) cerca del cursor
  // donde los acentos del patrón coincidan mejor con los ataques reales del audio.
  function findBestPatternSyncStart(cursorMs, bpm, offset, snap, pattern) {
    const beatMs = 60000 / Math.max(20, bpm);
    const stepMs = beatMs / Math.max(1, snap);
    const baseIdx = Math.round((cursorMs - offset) / stepMs);
    const baseStart = Math.max(0, Math.round(offset + baseIdx * stepMs));

    if (!onsetEnv || !audioBuffer) {
      return { startMs: baseStart, shiftMs: 0, matchedOnset: 0 };
    }

    const rows = (pattern && pattern.rows) ? pattern.rows : [];
    const activeSteps = [];
    for (let r = 0; r < rows.length; r++) {
      const row = rows[r];
      if (Array.isArray(row) && row.length > 0) {
        activeSteps.push({ r, weight: Math.min(2, row.length) });
      } else if (row && typeof row === 'object' && ((row.cols && row.cols.length) || (row.lns && row.lns.length))) {
        const w = (row.cols ? row.cols.length : 0) + (row.lns ? row.lns.length : 0);
        activeSteps.push({ r: r + (row.offset || 0), weight: Math.min(2, w) });
      }
    }

    // Buscar hasta ±1 compás (o ±4 pasos) para alinear con el ataque musical más fuerte
    const searchRadius = Math.max(2, Math.min(snap, 8));
    let bestStart = baseStart;
    let bestScore = -1;
    let bestShiftSteps = 0;

    for (let d = -searchRadius; d <= searchRadius; d++) {
      const candStart = Math.round(offset + (baseIdx + d) * stepMs);
      if (candStart < 0 || candStart > audioBuffer.duration * 1000) continue;

      let score = 0;
      let wSum = 0;
      for (const st of activeSteps) {
        const t = candStart + st.r * stepMs;
        if (t < 0 || t > audioBuffer.duration * 1000) continue;
        // Ventana pequeña (±20ms) para tolerar ligeras variaciones humanas/swing
        const o0 = getOnsetAt(t);
        const o1 = getOnsetAt(t - 15);
        const o2 = getOnsetAt(t + 15);
        const localOnset = Math.max(o0, o1 * 0.85, o2 * 0.85);
        const localEnergy = getEnergyAt(t);
        score += (localOnset * 0.72 + localEnergy * 0.28) * st.weight;
        wSum += st.weight;
      }

      if (wSum > 0) score /= wSum;
      // Preferir el punto más cercano al cursor cuando el puntaje sea muy parecido
      const proximityBias = 1 - (Math.abs(d) / (searchRadius + 1)) * 0.14;
      const finalScore = score * proximityBias;

      if (finalScore > bestScore) {
        bestScore = finalScore;
        bestStart = candStart;
        bestShiftSteps = d;
      }
    }

    return {
      startMs: bestStart,
      shiftMs: Math.round(bestStart - baseStart),
      shiftSteps: bestShiftSteps,
      matchedOnset: Math.round(Math.max(0, bestScore) * 100)
    };
  }

  function play(fromMs = pausedAtMs) {
    if (!audioBuffer) return;
    ensureCtx();
    stopSourceOnly();
    const clamped = Math.max(0, Math.min(audioBuffer.duration * 1000 - 10, fromMs));
    sourceNode = ctx.createBufferSource();
    sourceNode.buffer = audioBuffer;
    sourceNode.connect(gainNode);
    startedAtCtx = ctx.currentTime - clamped / 1000;
    sourceNode.start(0, clamped / 1000);
    isPlaying = true;
    sourceNode.onended = () => {
      if (isPlaying && getCurrentTimeMs() >= audioBuffer.duration * 1000 - 50) {
        isPlaying = false;
        pausedAtMs = 0;
      }
    };
  }

  function pause() {
    if (!isPlaying) return;
    pausedAtMs = getCurrentTimeMs();
    stopSourceOnly();
    isPlaying = false;
  }

  function stop() {
    stopSourceOnly();
    isPlaying = false;
    pausedAtMs = 0;
  }

  function stopSourceOnly() {
    if (sourceNode) {
      try { sourceNode.stop(); } catch (_) {}
      sourceNode.disconnect();
      sourceNode = null;
    }
  }

  function seek(ms) {
    const dur = audioBuffer ? audioBuffer.duration * 1000 : 0;
    const clamped = Math.max(0, Math.min(dur || 1e9, ms));
    if (isPlaying) {
      play(clamped);
    } else {
      pausedAtMs = clamped;
    }
  }

  function getCurrentTimeMs() {
    if (!audioBuffer) return 0;
    if (!isPlaying) return pausedAtMs;
    const t = (ctx.currentTime - startedAtCtx) * 1000;
    return Math.max(0, Math.min(audioBuffer.duration * 1000, t));
  }

  function setVolume(v) {
    volume = Math.max(0, Math.min(1, v));
    if (gainNode) gainNode.gain.value = volume;
  }

  // Síntesis ligera de hitsound / metrónomo (sin archivos externos)
  function playTick(kind = 'hit') {
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    if (kind === 'downbeat') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(1100, now);
      g.gain.setValueAtTime(0.18, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
    } else if (kind === 'beat') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(780, now);
      g.gain.setValueAtTime(0.12, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.04);
    } else {
      // clap/tick seco para notas
      osc.type = 'square';
      osc.frequency.setValueAtTime(1450, now);
      osc.frequency.exponentialRampToValueAtTime(320, now + 0.03);
      g.gain.setValueAtTime(0.075, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.035);
    }
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.05);
  }

  function analyzeBuffer(buf) {
    const sr = buf.sampleRate;
    const ch0 = buf.getChannelData(0);
    let mono = ch0;
    if (buf.numberOfChannels > 1) {
      const ch1 = buf.getChannelData(1);
      mono = new Float32Array(ch0.length);
      for (let i = 0; i < ch0.length; i++) mono[i] = 0.5 * (ch0[i] + ch1[i]);
    }
    const len = mono.length;
    const hopSamples = Math.max(1, Math.round(sr * envHopSec));
    const numBins = Math.ceil(len / hopSamples);
    const pkArr = new Float32Array(numBins);
    const rmsArr = new Float32Array(numBins);

    let maxPeak = 1e-6;
    let maxRms = 1e-6;
    for (let b = 0; b < numBins; b++) {
      const start = b * hopSamples;
      const end = Math.min(len, start + hopSamples);
      let pk = 0, sumSq = 0;
      for (let i = start; i < end; i++) {
        const v = mono[i];
        const a = v < 0 ? -v : v;
        if (a > pk) pk = a;
        sumSq += v * v;
      }
      pkArr[b] = pk;
      rmsArr[b] = Math.sqrt(sumSq / Math.max(1, end - start));
      if (pk > maxPeak) maxPeak = pk;
      if (rmsArr[b] > maxRms) maxRms = rmsArr[b];
    }
    for (let b = 0; b < numBins; b++) {
      pkArr[b] /= maxPeak;
      rmsArr[b] /= maxRms;
    }

    const onArr = new Float32Array(numBins);
    let maxOnset = 1e-6;
    for (let b = 1; b < numBins; b++) {
      const d = rmsArr[b] - rmsArr[b - 1];
      if (d > 0) {
        onArr[b] = d;
        if (d > maxOnset) maxOnset = d;
      }
    }
    for (let b = 0; b < numBins; b++) onArr[b] /= maxOnset;

    const winBins = Math.round(0.5 / envHopSec);
    const eCurve = [];
    let maxE = 1e-6;
    for (let b = 0; b < numBins; b += winBins) {
      let s = 0, cnt = 0;
      for (let k = b; k < Math.min(numBins, b + winBins); k++) {
        s += rmsArr[k];
        cnt++;
      }
      const e = s / Math.max(1, cnt);
      if (e > maxE) maxE = e;
      eCurve.push({ timeMs: b * envHopSec * 1000, energy: e });
    }
    for (const pt of eCurve) pt.energy /= maxE;

    return { peaks: pkArr, rms: rmsArr, onsetEnv: onArr, energyCurve: eCurve };
  }

  async function loadStem(stemId, file) {
    ensureCtx();
    const arr = await file.arrayBuffer();
    const stemRaw = new Uint8Array(arr.slice(0));
    const decoded = await ctx.decodeAudioData(arr);
    const analyzed = analyzeBuffer(decoded);
    stems[stemId] = {
      id: stemId,
      fileName: file.name || `${stemId}.mp3`,
      rawBytes: stemRaw,
      durationMs: decoded.duration * 1000,
      ...analyzed
    };

    // Si aún no hay audio principal cargado, usar este stem como referencia de reproducción y BPM
    let masterAutoLoaded = false;
    if (!audioBuffer) {
      fileName = file.name || `${stemId}.mp3`;
      rawBytes = null;
      audioBuffer = decoded;
      peaks = analyzed.peaks;
      onsetEnv = analyzed.onsetEnv;
      energyCurve = analyzed.energyCurve;
      pausedAtMs = 0;
      masterAutoLoaded = true;
    }

    return {
      id: stemId,
      fileName: stems[stemId].fileName,
      durationMs: stems[stemId].durationMs,
      masterAutoLoaded
    };
  }

  function removeStem(stemId) {
    delete stems[stemId];
  }

  function getStemEnergyAt(stemId, timeMs) {
    const st = stems[stemId];
    if (!st || !st.rms || !st.rms.length) return 0;
    const idx = Math.max(0, Math.min(st.rms.length - 1, Math.floor((timeMs / 1000) / envHopSec)));
    return st.rms[idx];
  }

  function getStemOnsetAt(stemId, timeMs) {
    const st = stems[stemId];
    if (!st || !st.onsetEnv || !st.onsetEnv.length) return 0;
    const idx = Math.max(0, Math.min(st.onsetEnv.length - 1, Math.floor((timeMs / 1000) / envHopSec)));
    // Tomar el pico máximo en una ventana pequeña (±10ms) para no perder ataques entre bins
    let best = st.onsetEnv[idx];
    if (idx > 0 && st.onsetEnv[idx - 1] > best) best = st.onsetEnv[idx - 1];
    if (idx + 1 < st.onsetEnv.length && st.onsetEnv[idx + 1] > best) best = st.onsetEnv[idx + 1];
    return best;
  }

  function getDominantStemAt(timeMs, stemConfigs, prioritySections = []) {
    // Si hay secciones solapadas, priorizar la más específica (menor duración; empate = la más reciente)
    let activeSec = null;
    if (prioritySections && prioritySections.length > 0) {
      let bestSpan = Infinity;
      for (const sec of prioritySections) {
        if (timeMs >= sec.startMs && timeMs < sec.endMs) {
          const span = sec.endMs - sec.startMs;
          if (span <= bestSpan) {
            bestSpan = span;
            activeSec = sec;
          }
        }
      }
    }

    // Modo forzado (3.5× / domina): si el stem de la sección está cargado y activo, manda directamente
    if (activeSec && (activeSec.boost ?? 2.5) >= 3.0) {
      const secCfg = stemConfigs.find(c => c.id === activeSec.stemId);
      if (secCfg && secCfg.enabled && stems[secCfg.id]) {
        const energy = getStemEnergyAt(secCfg.id, timeMs);
        const onset = getStemOnsetAt(secCfg.id, timeMs);
        if (energy >= 0.03 || onset >= 0.04) {
          return {
            id: secCfg.id,
            score: Math.max(energy, onset) * (activeSec.boost ?? 3.5),
            secPattern: activeSec.pattern || null,
            secDiff: activeSec.difficulty || null,
            secSnap: activeSec.snap || null
          };
        }
      }
    }

    let bestId = null;
    let bestScore = 0;
    for (const cfg of stemConfigs) {
      if (!cfg.enabled || !stems[cfg.id]) continue;
      const energy = getStemEnergyAt(cfg.id, timeMs);
      const onset = getStemOnsetAt(cfg.id, timeMs);
      // Combinar energía sostenida + ataque; escalar por sensibilidad, prioridad global y prioridad de sección
      const sens = cfg.sensitivity ?? 1.0;
      let priority = cfg.priority ?? 1.0;
      let secFactor = 1.0;
      if (activeSec) {
        if (activeSec.stemId === cfg.id) {
          priority *= (activeSec.boost ?? 2.5);
        } else {
          // Reducir suavemente a los demás stems dentro de esta sección
          secFactor = 0.55;
        }
      }
      const score = (onset * 0.65 + energy * 0.35) * sens * priority * secFactor;
      const threshold = 0.22 / Math.max(0.25, sens * Math.sqrt(Math.max(0.2, priority)));
      if (score >= threshold && score > bestScore) {
        bestScore = score;
        bestId = cfg.id;
      }
    }
    return bestId
      ? {
          id: bestId,
          score: bestScore,
          secPattern: (activeSec && activeSec.stemId === bestId) ? (activeSec.pattern || null) : null,
          secDiff: (activeSec && activeSec.stemId === bestId) ? (activeSec.difficulty || null) : null,
          secSnap: (activeSec && activeSec.stemId === bestId) ? (activeSec.snap || null) : null
        }
      : null;
  }

  function getLoadedStemIds() {
    return Object.keys(stems);
  }

  function hasAnyStem() {
    return Object.keys(stems).length > 0;
  }

  function getStemInfo(stemId) {
    return stems[stemId] || null;
  }

  function getMaxStemDurationMs() {
    let m = 0;
    for (const id of Object.keys(stems)) {
      if (stems[id].durationMs > m) m = stems[id].durationMs;
    }
    return m;
  }

  // Auto-detecta secciones de la canción analizando qué stem predomina en cada bloque musical (4 compases)
  function autoDetectSections(stemConfigs, bpm = 120, offset = 0, durationMs = 0) {
    const active = stemConfigs.filter(c => c.enabled && stems[c.id]);
    if (active.length === 0) return [];

    const totalMs = durationMs > 1000 ? durationMs : Math.max(getDurationMs(), getMaxStemDurationMs());
    if (totalMs < 2000) return [];

    const beatMs = 60000 / Math.max(40, bpm);
    // Bloques de 4 compases (~16 beats), acotados entre 4s y 10s para buena legibilidad
    const blockMs = Math.max(4000, Math.min(10000, Math.round(beatMs * 16)));
    const startBase = Math.max(0, Math.round(offset));

    // Calcular promedio global por stem para normalizar (evita que drums aplaste siempre a vocals/melody)
    const stemStats = {};
    for (const cfg of active) {
      const st = stems[cfg.id];
      let sum = 0;
      const step = Math.max(1, Math.floor(st.rms.length / 400));
      let cnt = 0;
      for (let i = 0; i < st.rms.length; i += step) {
        sum += st.rms[i] * 0.6 + st.onsetEnv[i] * 0.4;
        cnt++;
      }
      stemStats[cfg.id] = { mean: Math.max(0.05, sum / Math.max(1, cnt)) };
    }

    const rawBlocks = [];
    for (let t0 = startBase; t0 < totalMs - 500; t0 += blockMs) {
      const t1 = Math.min(Math.round(totalMs), t0 + blockMs);
      const samples = 12;
      let bestId = active[0].id;
      let bestScore = -1;
      let blockTotalE = 0;

      for (const cfg of active) {
        let sE = 0, sO = 0;
        for (let k = 0; k < samples; k++) {
          const ts = t0 + ((k + 0.5) / samples) * (t1 - t0);
          sE += getStemEnergyAt(cfg.id, ts);
          sO += getStemOnsetAt(cfg.id, ts);
        }
        const avgE = sE / samples;
        const avgO = sO / samples;
        blockTotalE += avgE;

        const rawActivity = avgE * 0.6 + avgO * 0.4;
        // Comparar qué tan activo está este stem respecto a su propio promedio + prioridad del usuario
        const relScore = (rawActivity / stemStats[cfg.id].mean) * (0.75 + 0.25 * (cfg.priority ?? 1.0));
        if (rawActivity > 0.04 && relScore > bestScore) {
          bestScore = relScore;
          bestId = cfg.id;
        }
      }

      const normTotalE = blockTotalE / active.length;
      const chosenCfg = active.find(c => c.id === bestId) || active[0];

      // Sugerir un patrón coherente con el tipo de sección y energía
      let pattern = chosenCfg.pattern || 'stream';
      let boost = normTotalE > 0.55 ? 3.5 : 2.5;
      if (bestId === 'drums') {
        pattern = normTotalE > 0.62 ? 'jumpstream' : (normTotalE > 0.40 ? (chosenCfg.pattern || 'jacks') : 'single');
      } else if (bestId === 'vocals') {
        pattern = normTotalE > 0.55 ? 'stream' : (normTotalE < 0.28 ? 'ln' : (chosenCfg.pattern || 'stairs'));
      } else if (bestId === 'bass') {
        pattern = normTotalE > 0.58 ? 'chordjack' : (chosenCfg.pattern || 'pedalling');
      } else if (bestId === 'melody') {
        pattern = normTotalE > 0.55 ? 'stairs' : (normTotalE < 0.28 ? 'ln' : (chosenCfg.pattern || 'split_roll'));
      }

      rawBlocks.push({ startMs: Math.round(t0), endMs: Math.round(t1), stemId: bestId, boost, pattern });
    }

    // Fusionar bloques consecutivos con el mismo (stemId, pattern)
    const merged = [];
    for (const blk of rawBlocks) {
      const prev = merged[merged.length - 1];
      if (prev && prev.stemId === blk.stemId && prev.pattern === blk.pattern) {
        prev.endMs = blk.endMs;
        prev.boost = Math.max(prev.boost, blk.boost);
      } else {
        merged.push({
          id: 'sec_auto_' + merged.length + '_' + Date.now(),
          ...blk
        });
      }
    }

    return merged;
  }

  return {
    loadFile,
    loadBytes,
    loadStem,
    removeStem,
    getStemInfo,
    getStemEnergyAt,
    getStemOnsetAt,
    getDominantStemAt,
    autoDetectSections,
    getLoadedStemIds,
    hasAnyStem,
    getMaxStemDurationMs,
    play,
    pause,
    stop,
    seek,
    getCurrentTimeMs,
    setVolume,
    playTick,
    getEnergyAt,
    getOnsetAt,
    redetectTiming,
    findBestPatternSyncStart,
    getPeaks: () => peaks,
    getHopSec: () => envHopSec,
    getDurationMs: () => (audioBuffer ? audioBuffer.duration * 1000 : 0),
    getFileName: () => fileName,
    getMasterFileName: () => (rawBytes ? fileName : null),
    hasMasterAudio: () => !!rawBytes,
    getRawBytes: () => rawBytes,
    getExportAudio: () => {
      if (rawBytes && rawBytes.length > 0) {
        return { bytes: rawBytes, fileName, isMaster: true };
      }
      const firstStemId = Object.keys(stems)[0];
      if (firstStemId && stems[firstStemId].rawBytes && stems[firstStemId].rawBytes.length > 0) {
        return { bytes: stems[firstStemId].rawBytes, fileName: stems[firstStemId].fileName, isMaster: false };
      }
      return null;
    },
    hasAudio: () => !!audioBuffer,
    getIsPlaying: () => isPlaying
  };
})();
