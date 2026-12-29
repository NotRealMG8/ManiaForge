// Generador automático híbrido para osu!mania 4K
// Combina la curva de energía del audio, patrones del glosario VSRG y perfiles de mapas de referencia.

window.MapGenerator = (function () {
  const DIFF_PRESETS = {
    easy:     { label: 'Easy',      maxChord: 2, jumpProb: 0.06, handProb: 0.00, quadProb: 0.00, lnRate: 0.22, jackAllowed: false, densityScale: 0.45 },
    normal:   { label: 'Normal',    maxChord: 2, jumpProb: 0.24, handProb: 0.00, quadProb: 0.00, lnRate: 0.08, jackAllowed: false, densityScale: 0.65 },
    hard:     { label: 'Hard',      maxChord: 2, jumpProb: 0.20, handProb: 0.02, quadProb: 0.00, lnRate: 0.08, jackAllowed: false, densityScale: 0.85 },
    insane:   { label: 'Insane',    maxChord: 3, jumpProb: 0.28, handProb: 0.09, quadProb: 0.00, lnRate: 0.08, jackAllowed: true,  densityScale: 1.00 },
    extra:    { label: 'Extra',     maxChord: 4, jumpProb: 0.36, handProb: 0.18, quadProb: 0.04, lnRate: 0.10, jackAllowed: true,  densityScale: 1.18 },
    extreme:  { label: 'Extreme',   maxChord: 4, jumpProb: 0.44, handProb: 0.28, quadProb: 0.08, lnRate: 0.10, jackAllowed: true,  densityScale: 1.40 },
    overdose: { label: 'Overdose',  maxChord: 4, jumpProb: 0.52, handProb: 0.38, quadProb: 0.16, lnRate: 0.12, jackAllowed: true,  densityScale: 1.68 },
    god:      { label: 'God / Dan', maxChord: 4, jumpProb: 0.58, handProb: 0.48, quadProb: 0.28, lnRate: 0.12, jackAllowed: true,  densityScale: 2.00 }
  };

  // Selección ergonómica basada en tiempo real desde el último golpe de cada columna (anti-jack estricto)
  function pickFlowCols(count, prevCols, lastColTime, t, minJackGapMs, allowJack, style, colBusyUntil = [0, 0, 0, 0]) {
    const all = [0, 1, 2, 3].filter(c => t >= colBusyUntil[c] + 15);
    if (all.length === 0) return [];
    const target = Math.min(count, all.length);
    if (target === all.length) return all.sort((a, b) => a - b);

    // Ordenar candidatas priorizando columnas que no hayan sido tocadas recientemente
    const isFresh = c => !prevCols.includes(c) && (t - lastColTime[c]) >= minJackGapMs;
    const isNotPrev = c => !prevCols.includes(c);

    let pool;
    if (allowJack) {
      pool = all.slice();
    } else {
      const fresh = all.filter(isFresh);
      if (fresh.length >= target) {
        pool = fresh;
      } else {
        const notPrev = all.filter(isNotPrev);
        if (notPrev.length >= target) {
          pool = notPrev;
        } else {
          // Último recurso: ordenar por mayor tiempo de descanso desde el último golpe
          pool = all.slice().sort((a, b) => lastColTime[a] - lastColTime[b]);
          return pool.slice(0, target).sort((a, b) => a - b);
        }
      }
    }

    // Jumps ergonómicos: priorizar transiciones mano-opuesta (2<->12, 4<->3, 3<->12 estilo Hero/Devastation)
    if (target === 2 && style !== 'chordjack') {
      if (!allowJack && prevCols.length >= 1) {
        const prevLeft = prevCols.includes(0) || prevCols.includes(1);
        const prevRight = prevCols.includes(2) || prevCols.includes(3);
        const isPureLeft = prevLeft && !prevRight;
        const isPureRight = prevRight && !prevLeft;

        // 2->12 / 3->12 o 4->3 / 12->3 (cero solapamiento de dedos)
        if (isPureLeft || isPureRight) {
          const oppJump = isPureLeft ? [2, 3] : [0, 1];
          const jsBias = (style === 'jumpstream') ? 0.80 : (style === 'devastation' ? 0.72 : 0.48);
          if (pool.includes(oppJump[0]) && pool.includes(oppJump[1]) && Math.random() < jsBias) {
            return oppJump;
          }
        }
      }
      if (Math.random() < 0.72) {
        const pairs = [[0, 2], [1, 3], [0, 3], [1, 2]]
          .filter(p => pool.includes(p[0]) && pool.includes(p[1]));
        if (pairs.length > 0) {
          return pairs[Math.floor(Math.random() * pairs.length)];
        }
      }
    }

    // En chordjack, favorecer un solapamiento intencional
    const chosen = [];
    if (style === 'chordjack' && allowJack && prevCols.length > 0 && target >= 2) {
      const reusable = prevCols.filter(c => pool.includes(c));
      if (reusable.length > 0) {
        const reuse = reusable[Math.floor(Math.random() * reusable.length)];
        chosen.push(reuse);
        pool = pool.filter(c => c !== reuse);
      }
    }

    // Para notas individuales tras un jump puro ([0,1] o [2,3]), priorizar mano opuesta (12->2 / 3->4 / 3->8)
    if (target === 1 && prevCols.length >= 1 && !allowJack) {
      const prevLeft = prevCols.includes(0) || prevCols.includes(1);
      const prevRight = prevCols.includes(2) || prevCols.includes(3);
      if (prevLeft !== prevRight) {
        const oppCols = prevLeft ? [2, 3] : [0, 1];
        const filteredOpp = pool.filter(c => oppCols.includes(c));
        if (filteredOpp.length > 0 && Math.random() < (style === 'jumpstream' ? 0.85 : 0.72)) {
          pool = filteredOpp;
        }
      }
    }

    // Elegir priorizando las columnas más descansadas con un poco de aleatoriedad natural
    while (chosen.length < target && pool.length > 0) {
      pool.sort((a, b) => (lastColTime[a] - lastColTime[b]) + (Math.random() - 0.5) * 40);
      chosen.push(pool.shift());
    }
    return chosen.sort((a, b) => a - b);
  }

  function pickCols(count, prevCols, allowJack, style) {
    return pickFlowCols(count, prevCols, [-9999, -9999, -9999, -9999], 10000, 0, allowJack, style);
  }

  function applyRefBias(preset, refProfile) {
    if (!refProfile) return { ...preset };
    const cd = refProfile.chordDist || { 1: 0.8, 2: 0.2, 3: 0, 4: 0 };
    return {
      ...preset,
      jumpProb: Math.max(0.03, Math.min(0.55, cd[2] || preset.jumpProb)),
      handProb: Math.max(0, Math.min(0.35, cd[3] || 0)),
      quadProb: Math.max(0, Math.min(0.10, cd[4] || 0)),
      lnRate: Math.max(0, Math.min(0.45, refProfile.lnRatio ?? preset.lnRate)),
      jackAllowed: (refProfile.jackRatio || 0) > 0.01 || preset.jackAllowed,
      maxChord: (cd[4] || 0) > 0.01 ? 4 : (cd[3] || 0) > 0.01 ? 3 : 2
    };
  }

  function generate(options) {
    const {
      bpm,
      offset,
      startMs,
      endMs,
      snap = 4,
      difficulty = 'hard',
      style = 'balanced',
      lnRateOverride = null,
      antiJack = true,
      audioSensitivity = 1.0,
      refProfile = null
    } = options;

    const beatMs = 60000 / Math.max(20, bpm);
    const stepMs = beatMs / snap;
    let cfg = DIFF_PRESETS[difficulty] || DIFF_PRESETS.hard;

    if (style === 'reference' && refProfile) {
      cfg = applyRefBias(cfg, refProfile);
    }
    if (lnRateOverride !== null && !Number.isNaN(lnRateOverride)) {
      cfg.lnRate = Math.max(0, Math.min(0.6, lnRateOverride));
    }

    const allowJack = !antiJack || (style === 'chordjack' || style === 'tech') || (style === 'reference' && refProfile && refProfile.jackRatio > 0.02);
    const minJackGapMs = Math.max(beatMs * 0.45, 135);

    const notes = [];
    let prevCols = [];
    let lastColTime = [-9999, -9999, -9999, -9999];
    let colBusyUntil = [0, 0, 0, 0];

    // Alinear el inicio al snap
    const firstIdx = Math.ceil((startMs - offset) / stepMs);
    const lastIdx = Math.floor((endMs - offset) / stepMs);

    // Memoria corta para trills / escaleras
    let patternQueue = [];
    let queueDir = 1;

    for (let idx = firstIdx; idx <= lastIdx; idx++) {
      const t = Math.round(offset + idx * stepMs);
      if (t < 0 || t > endMs) continue;

      const rawEnergy = window.AudioEngine.hasAudio()
        ? window.AudioEngine.getEnergyAt(t)
        : 0.65;
      const rawOnset = window.AudioEngine.hasAudio()
        ? window.AudioEngine.getOnsetAt(t)
        : 0.5;
      const energy = Math.min(1, rawEnergy * audioSensitivity);
      const onset = Math.min(1, rawOnset * audioSensitivity);

      const beatPos = ((idx % snap) + snap) % snap;
      const isDownbeat = beatPos === 0;
      const isHalfBeat = snap >= 2 && beatPos === Math.floor(snap / 2);
      const isQuarterStep = !isDownbeat && !isHalfBeat;

      // Decidir si colocamos nota en este paso según energía y dificultad
      let activeProb = 0.0;
      if (isDownbeat) {
        activeProb = energy > 0.10 ? 0.96 : 0.45;
      } else if (isHalfBeat) {
        activeProb = energy > 0.22 ? 0.85 * cfg.densityScale : 0.20;
      } else {
        // 1/4 steps (streams)
        if (difficulty === 'easy') {
          activeProb = 0;
        } else if (difficulty === 'normal') {
          activeProb = energy > 0.62 && onset > 0.28 ? 0.45 : 0.08;
        } else if (style === 'chordjack') {
          activeProb = energy > 0.78 && onset > 0.45 ? 0.14 : 0.04;
        } else {
          activeProb = energy > 0.42 ? (0.68 + 0.25 * energy) * cfg.densityScale : (onset > 0.35 ? 0.45 : 0.12);
        }
      }

      if (style === 'ln_hybrid' && isQuarterStep) {
        activeProb *= 0.45;
      }

      if (Math.random() > Math.min(0.99, activeProb)) {
        continue;
      }

      // Calcular cuántos acordes colocar (1..4)
      let chordSize = 1;
      const r = Math.random();
      const boost = isDownbeat ? 1.35 : isHalfBeat ? 1.0 : 0.55;

      if (style === 'stream') {
        chordSize = (isDownbeat && r < cfg.jumpProb * 0.6) ? 2 : 1;
      } else if (style === 'devastation') {
        // Proporción real de Camellia - Tornado [Devastation]: ~60% 1K / 29% 2K / 10% 3K / 1% 4K
        if (isDownbeat && energy > 0.85 && cfg.maxChord >= 4 && r < 0.06) chordSize = 4;
        else if ((isDownbeat || isHalfBeat) && cfg.maxChord >= 3 && r < 0.24 * boost) chordSize = 3;
        else if (r < 0.34 * (isDownbeat ? 1.35 : isHalfBeat ? 1.05 : 0.65) && cfg.maxChord >= 2) chordSize = 2;
        else chordSize = 1;
      } else if (style === 'chordjack') {
        // Chordjack cómodo: mayormente 1/2 en 2K, hands en downbeats fuertes, pocos 1/4
        if (isQuarterStep) {
          chordSize = (r < 0.28 && cfg.maxChord >= 2) ? 2 : 1;
        } else if (isDownbeat && energy > 0.72 && cfg.maxChord >= 4 && r < 0.05) {
          chordSize = 4;
        } else if (isDownbeat && energy > 0.52 && cfg.maxChord >= 3 && r < 0.24) {
          chordSize = 3;
        } else if (r < (isDownbeat ? 0.78 : 0.64) && cfg.maxChord >= 2) {
          chordSize = 2;
        } else {
          chordSize = 1;
        }
      } else if (style === 'jumpstream') {
        // Proporción real de Helblinde - Holding out for a Hero [H]: ~51% 1K / 44% 2K / 5% 3K / 0% 4K
        if (isDownbeat && energy > 0.78 && cfg.maxChord >= 3 && r < 0.14) chordSize = 3;
        else if (r < (isDownbeat ? 0.62 : isHalfBeat ? 0.48 : 0.28) && cfg.maxChord >= 2) chordSize = 2;
        else chordSize = 1;
      } else {
        // Balanced / Tech / Reference
        if (r < cfg.quadProb * boost && energy > 0.82 && cfg.maxChord >= 4) chordSize = 4;
        else if (r < (cfg.quadProb + cfg.handProb) * boost && energy > 0.60 && cfg.maxChord >= 3) chordSize = 3;
        else if (r < (cfg.quadProb + cfg.handProb + cfg.jumpProb) * boost && cfg.maxChord >= 2) chordSize = 2;
      }

      // Si hay un pequeño buffer de patrón (escalera/roll/trill) y chordSize === 1, úsalo evitando jacks accidentales
      let cols;
      if (chordSize === 1 && patternQueue.length > 0) {
        const queued = patternQueue.shift();
        const collides = !allowJack && (prevCols.includes(queued) || (t - lastColTime[queued]) < minJackGapMs || t < colBusyUntil[queued] + 15);
        cols = collides
          ? pickFlowCols(1, prevCols, lastColTime, t, minJackGapMs, allowJack, style, colBusyUntil)
          : [queued];
      } else {
        cols = pickFlowCols(chordSize, prevCols, lastColTime, t, minJackGapMs, allowJack, style, colBusyUntil);

        // Sembrar frases limpias (escalera / roll / split roll / trill) para mejor flow
        if (chordSize === 1 && cols.length === 1 && Math.random() < 0.36 && style !== 'chordjack') {
          const base = cols[0];
          const pType = Math.random();
          if (pType < 0.38) {
            // Staircase
            const next1 = Math.max(0, Math.min(3, base + queueDir));
            const next2 = Math.max(0, Math.min(3, next1 + queueDir));
            const next3 = Math.max(0, Math.min(3, next2 + queueDir));
            if (next1 === base) queueDir *= -1;
            patternQueue = [next1, next2, next3].filter((v, i, a) => (i === 0 ? v !== base : v !== a[i - 1]));
          } else if (pType < 0.68) {
            // Roll
            patternQueue = [(base + 1) % 4, (base + 2) % 4, (base + 3) % 4];
          } else if (pType < 0.85) {
            // Split roll (alternando manos)
            const splitSeq = [0, 2, 1, 3];
            const pos = splitSeq.indexOf(base);
            patternQueue = [splitSeq[(pos + 1) % 4], splitSeq[(pos + 2) % 4], splitSeq[(pos + 3) % 4]];
          } else {
            // Two-hand trill
            const alt = base < 2 ? 2 + (base % 2) : (base % 2);
            patternQueue = [alt, base, alt];
          }
        }
      }

      // Filtrar columnas ocupadas por un LN previo
      cols = cols.filter(c => t >= colBusyUntil[c] + 15);
      if (cols.length === 0) continue;

      // Decidir si alguna nota se vuelve LN (Long Note)
      const canBeLN = (energy < 0.65 || style === 'ln_hybrid' || isDownbeat);
      const useLN = canBeLN && Math.random() < cfg.lnRate;

      for (const c of cols) {
        let endTime = null;
        if (useLN && c === cols[0]) {
          const beatsLen = isDownbeat ? (Math.random() < 0.5 ? 0.5 : 1.0) : 0.5;
          const dur = Math.round(beatsLen * beatMs);
          if (dur >= 90 && t + dur <= endMs) {
            endTime = t + dur;
            colBusyUntil[c] = endTime;
          }
        }
        notes.push({ time: t, col: c, endTime });
        lastColTime[c] = t;
      }

      prevCols = cols;
    }

    const sorted = notes.sort((a, b) => a.time - b.time || a.col - b.col);
    return (!allowJack && antiJack)
      ? smoothUnwantedJacks(sorted, Math.max(beatMs * 0.48, 150))
      : sorted;
  }

  // Inserta una plantilla de VSRG_PATTERNS en el tiempo actual
  function instantiatePattern(pattern, startMs, bpm, snap = 4, mirror = false) {
    const stepMs = (60000 / Math.max(20, bpm)) / snap;
    const out = [];
    const rows = pattern.rows || [];

    for (let r = 0; r < rows.length; r++) {
      const row = rows[r];
      if (Array.isArray(row)) {
        const t = Math.round(startMs + r * stepMs);
        for (const cRaw of row) {
          const col = mirror ? (3 - cRaw) : cRaw;
          out.push({ time: t, col, endTime: null });
        }
      } else if (row && typeof row === 'object') {
        const offsetSteps = row.offset || 0;
        const t = Math.round(startMs + (r + offsetSteps) * stepMs);
        for (const cRaw of (row.cols || [])) {
          const col = mirror ? (3 - cRaw) : cRaw;
          out.push({ time: t, col, endTime: null });
        }
        for (const ln of (row.lns || [])) {
          const col = mirror ? (3 - ln.col) : ln.col;
          const endTime = Math.round(t + (ln.len || 2) * stepMs);
          out.push({ time: t, col, endTime });
        }
      }
    }
    return out;
  }

  // Generador guiado por stems: asigna el patrón según qué instrumento domina en cada instante
  function generateFromStems(options) {
    const {
      bpm,
      offset,
      startMs,
      endMs,
      snap = 4,
      difficulty = 'hard',
      stemConfigs = [],
      prioritySections = [],
      lnRateOverride = null,
      antiJack = true
    } = options;

    const activeConfigs = stemConfigs.filter(c => c.enabled && window.AudioEngine.getStemInfo(c.id));
    if (activeConfigs.length === 0) return [];

    // Calcular un grid común (MCM) para respetar el snap individual de cada stem y cada sección
    function gcd(a, b) { return b === 0 ? a : gcd(b, a % b); }
    function lcm(a, b) { return (a * b) / gcd(a, b); }
    let gridSnap = Math.max(1, snap);
    for (const c of activeConfigs) {
      const s = (c.snap && c.snap !== 'auto') ? parseInt(c.snap, 10) : snap;
      if (s > 0) gridSnap = Math.min(24, lcm(gridSnap, s));
    }
    for (const sec of prioritySections) {
      if (sec.snap && sec.snap !== 'auto') {
        const s = parseInt(sec.snap, 10);
        if (s > 0) gridSnap = Math.min(24, lcm(gridSnap, s));
      }
    }

    const beatMs = 60000 / Math.max(20, bpm);
    const stepMs = beatMs / gridSnap;
    const globalDiffCfg = DIFF_PRESETS[difficulty] || DIFF_PRESETS.hard;

    const firstIdx = Math.ceil((startMs - offset) / stepMs);
    const lastIdx = Math.floor((endMs - offset) / stepMs);

    const notes = [];
    const minJackGapMs = Math.max(beatMs * 0.45, 135);
    let prevCols = [];
    let lastColTime = [-9999, -9999, -9999, -9999];
    let colBusyUntil = [0, 0, 0, 0];
    let stairCol = Math.floor(Math.random() * 4);
    let stairDir = 1;
    let jackCol = 1;
    let jackStreak = 0;
    let trillState = 0;
    let lastStemId = null;
    let flowQueue = [];

    for (let idx = firstIdx; idx <= lastIdx; idx++) {
      const t = Math.round(offset + idx * stepMs);
      if (t < 0 || t > endMs) continue;

      const dom = window.AudioEngine.getDominantStemAt(t, activeConfigs, prioritySections);
      if (!dom) {
        jackStreak = 0;
        continue;
      }

      const stCfg = activeConfigs.find(c => c.id === dom.id);
      const stemSnap = (dom.secSnap && dom.secSnap !== 'auto')
        ? parseInt(dom.secSnap, 10)
        : ((stCfg.snap && stCfg.snap !== 'auto') ? parseInt(stCfg.snap, 10) : snap);
      const stemStep = gridSnap / stemSnap;
      // Saltar si este instante no cae en la división de snap propia del stem/sección
      if (Number.isInteger(stemStep)) {
        if (((idx % stemStep) + stemStep) % stemStep !== 0) continue;
      } else {
        const beatPosRaw = ((t - offset) / beatMs) * stemSnap;
        if (Math.abs(beatPosRaw - Math.round(beatPosRaw)) > 0.08) continue;
      }

      const stemIdx = Math.round(((t - offset) / beatMs) * stemSnap);
      const stemDiff = (dom.secDiff && dom.secDiff !== 'auto')
        ? dom.secDiff
        : ((stCfg.difficulty && stCfg.difficulty !== 'auto') ? stCfg.difficulty : difficulty);
      const diffCfg = DIFF_PRESETS[stemDiff] || globalDiffCfg;
      const pattern = (dom.secPattern && dom.secPattern !== 'auto') ? dom.secPattern : (stCfg.pattern || 'stream');
      const stemEnergy = window.AudioEngine.getStemEnergyAt(dom.id, t);
      const stemOnset = window.AudioEngine.getStemOnsetAt(dom.id, t);

      const beatPos = ((stemIdx % stemSnap) + stemSnap) % stemSnap;
      const isDownbeat = beatPos === 0;
      const isHalfBeat = stemSnap >= 2 && beatPos === Math.floor(stemSnap / 2);

      // Si cambió de stem, reiniciar rachas locales y cola de patrón para evitar saltos bruscos/jacks
      if (dom.id !== lastStemId) {
        jackStreak = 0;
        flowQueue = [];
        lastStemId = dom.id;
      }

      // Decidir si se emite nota en este paso (las dificultades extreme/overdose/god permiten mucha más densidad)
      const isHighTier = ['extreme', 'overdose', 'god'].includes(stemDiff);
      let emitProb = Math.min(0.99, 0.72 * diffCfg.densityScale);
      if (isDownbeat) emitProb = Math.min(0.99, (isHighTier ? 0.96 : 0.85) + stemOnset * 0.25);
      else if (isHalfBeat) emitProb = Math.min(0.99, (0.55 + stemEnergy * 0.35) * diffCfg.densityScale);
      else {
        if (stemDiff === 'easy') emitProb = 0;
        else if (stemDiff === 'normal') emitProb = stemOnset > 0.42 ? 0.55 : 0.12;
        else emitProb = Math.min(0.98, (0.35 + stemOnset * 0.55) * diffCfg.densityScale);
      }

      if (pattern === 'ln') emitProb = isDownbeat ? 0.88 : (isHalfBeat ? Math.min(0.85, 0.38 * diffCfg.densityScale) : (isHighTier ? 0.35 : 0.08));
      if (pattern === 'single') emitProb = isDownbeat ? 0.92 : (isHalfBeat ? Math.min(0.88, 0.45 * diffCfg.densityScale) : (isHighTier ? 0.42 : 0.12));
      if (pattern === 'chordjack') {
        if (isDownbeat) emitProb = Math.min(0.96, 0.82 + stemOnset * 0.15);
        else if (isHalfBeat) emitProb = Math.min(0.88, (0.58 + stemEnergy * 0.26) * Math.min(1.15, diffCfg.densityScale));
        else emitProb = isHighTier ? (stemOnset > 0.48 ? 0.16 : 0.05) : (stemOnset > 0.58 ? 0.07 : 0.01);
      }

      if (Math.random() > emitProb) continue;

      let cols = [];
      let makeLN = false;
      const isExplicitJack = (pattern === 'jacks' || pattern === 'chordjack');
      const allowJackHere = isExplicitJack || !antiJack;

      if (pattern === 'jacks') {
        if (jackStreak === 0 || jackStreak >= (isHighTier ? 5 : 4)) {
          const candidates = [0, 1, 2, 3].filter(c => c !== jackCol);
          jackCol = candidates[Math.floor(Math.random() * candidates.length)];
          jackStreak = 1;
        } else {
          jackStreak++;
        }
        cols = [jackCol];
        if (isDownbeat && diffCfg.maxChord >= 2 && (stemEnergy > 0.65 || isHighTier) && Math.random() < Math.min(0.85, 0.38 * diffCfg.densityScale)) {
          const other = [0, 1, 2, 3].filter(c => c !== jackCol);
          cols.push(other[Math.floor(Math.random() * other.length)]);
          if (diffCfg.maxChord >= 3 && isHighTier && Math.random() < diffCfg.handProb) {
            const rem = other.filter(c => !cols.includes(c));
            if (rem.length) cols.push(rem[Math.floor(Math.random() * rem.length)]);
          }
          cols.sort((a, b) => a - b);
        }
      } else if (pattern === 'chordjack') {
        // Chordjack cómodo y jugable: predominan jumps (2K) en 1/2, hands (3K) en downbeats, quads raros
        const r = Math.random();
        let size = 1;
        const isQuarter = !isDownbeat && !isHalfBeat;
        if (isQuarter) {
          size = (isHighTier && r < 0.28 && diffCfg.maxChord >= 2) ? 2 : 1;
        } else if (isDownbeat && diffCfg.maxChord >= 4 && isHighTier && (stemEnergy > 0.82 || stemDiff === 'god') && r < 0.07) {
          size = 4;
        } else if (isDownbeat && diffCfg.maxChord >= 3 && (stemEnergy > 0.58 || isHighTier) && r < (isHighTier ? 0.30 : 0.20)) {
          size = 3;
        } else if (isHalfBeat && diffCfg.maxChord >= 3 && isHighTier && r < 0.14) {
          size = 3;
        } else if (r < (isDownbeat ? 0.78 : 0.62) && diffCfg.maxChord >= 2) {
          size = 2;
        }
        cols = pickFlowCols(size, prevCols, lastColTime, t, minJackGapMs, true, 'chordjack', colBusyUntil);
      } else if (pattern === 'stream') {
        if (flowQueue.length > 0) {
          const q = flowQueue.shift();
          cols = (!allowJackHere && (prevCols.includes(q) || (t - lastColTime[q]) < minJackGapMs))
            ? pickFlowCols(1, prevCols, lastColTime, t, minJackGapMs, false, 'stream', colBusyUntil)
            : [q];
        } else {
          cols = pickFlowCols(1, prevCols, lastColTime, t, minJackGapMs, false, 'stream', colBusyUntil);
          if (cols.length === 1 && Math.random() < 0.55) {
            const base = cols[0];
            if (Math.random() < 0.5) {
              // Mini staircase
              const d = base <= 1 ? 1 : -1;
              flowQueue = [base + d, base + d * 2].filter(c => c >= 0 && c <= 3);
            } else {
              // Split roll
              const seq = [0, 2, 1, 3];
              const p = seq.indexOf(base);
              flowQueue = [seq[(p + 1) % 4], seq[(p + 2) % 4], seq[(p + 3) % 4]];
            }
          }
        }
      } else if (pattern === 'jumpstream') {
        // Flujo real de Helblinde - Holding out for a Hero [H]: ~51% 1K / 44% 2K / 5% 3K / 0% 4K (2<->12, 4<->3, 3<->12)
        const r = Math.random();
        let size = 1;
        if (isDownbeat && (stemEnergy > 0.72 || isHighTier) && diffCfg.maxChord >= 3 && r < Math.max(0.10, diffCfg.handProb * 0.45)) size = 3;
        else if (r < (isDownbeat ? 0.68 : isHalfBeat ? 0.50 : 0.30) && diffCfg.maxChord >= 2) size = 2;
        cols = pickFlowCols(size, prevCols, lastColTime, t, minJackGapMs, allowJackHere, 'jumpstream', colBusyUntil);
      } else if (pattern === 'devastation') {
        // Flujo inspirado en Camellia - Tornado [Devastation]: 60% 1K / 29% 2K / 10% 3K / 1% 4K
        const r = Math.random();
        let size = 1;
        if (isDownbeat && stemEnergy > 0.82 && diffCfg.maxChord >= 4 && r < Math.max(0.05, diffCfg.quadProb * 0.5)) size = 4;
        else if ((isDownbeat || isHalfBeat) && diffCfg.maxChord >= 3 && r < (isDownbeat ? 0.28 : 0.14) * Math.max(0.8, diffCfg.densityScale * 0.8)) size = 3;
        else if (r < (isDownbeat ? 0.55 : isHalfBeat ? 0.36 : 0.18) && diffCfg.maxChord >= 2) size = 2;
        cols = pickFlowCols(size, prevCols, lastColTime, t, minJackGapMs, allowJackHere, 'devastation', colBusyUntil);
      } else if (pattern === 'handstream') {
        let size = 1;
        if (isDownbeat && diffCfg.maxChord >= 3 && Math.random() < Math.max(0.65, diffCfg.handProb * 1.4)) size = 3;
        else if (isHalfBeat && diffCfg.maxChord >= 2 && Math.random() < Math.max(0.55, diffCfg.jumpProb)) size = 2;
        if (isDownbeat && isHighTier && diffCfg.maxChord >= 4 && Math.random() < diffCfg.quadProb) size = 4;
        cols = pickFlowCols(size, prevCols, lastColTime, t, minJackGapMs, allowJackHere, 'balanced', colBusyUntil);
      } else if (pattern === 'split_roll') {
        const seq = [0, 2, 1, 3];
        const cand = seq[((idx % 4) + 4) % 4];
        cols = (!allowJackHere && (prevCols.includes(cand) || (t - lastColTime[cand]) < minJackGapMs))
          ? pickFlowCols(1, prevCols, lastColTime, t, minJackGapMs, false, 'stream', colBusyUntil)
          : [cand];
      } else if (pattern === 'pedalling') {
        const pedalCol = 0;
        if (idx % 2 === 0) {
          cols = [pedalCol];
        } else {
          const others = [1, 2, 3].filter(c => !prevCols.includes(c));
          cols = [others.length ? others[Math.floor(Math.random() * others.length)] : 2];
        }
      } else if (pattern === 'stairs') {
        stairCol += stairDir;
        if (stairCol >= 3) { stairCol = 3; stairDir = -1; }
        else if (stairCol <= 0) { stairCol = 0; stairDir = 1; }
        cols = (!allowJackHere && (prevCols.includes(stairCol) || (t - lastColTime[stairCol]) < minJackGapMs))
          ? pickFlowCols(1, prevCols, lastColTime, t, minJackGapMs, false, 'stream', colBusyUntil)
          : [stairCol];
      } else if (pattern === 'trill') {
        trillState = 1 - trillState;
        const pair = (stemEnergy > 0.6 && isDownbeat) ? [0, 3] : [1, 2];
        const cand = pair[trillState];
        cols = (!allowJackHere && prevCols.includes(cand))
          ? pickFlowCols(1, prevCols, lastColTime, t, minJackGapMs, false, 'stream', colBusyUntil)
          : [cand];
      } else if (pattern === 'ln') {
        const size = (isDownbeat && diffCfg.maxChord >= 2 && Math.random() < Math.max(0.2, diffCfg.jumpProb * 0.7)) ? 2 : 1;
        cols = pickFlowCols(size, prevCols, lastColTime, t, minJackGapMs, allowJackHere, 'balanced', colBusyUntil);
        makeLN = true;
      } else {
        // single (escalando jumps/hands si la dificultad del stem es muy alta)
        let size = 1;
        if (isDownbeat && diffCfg.maxChord >= 2 && Math.random() < Math.max(0.22, diffCfg.jumpProb)) size = 2;
        if (isDownbeat && isHighTier && diffCfg.maxChord >= 3 && Math.random() < diffCfg.handProb) size = 3;
        cols = pickFlowCols(size, prevCols, lastColTime, t, minJackGapMs, allowJackHere, 'balanced', colBusyUntil);
      }

      // Evitar colisión con LNs activos
      cols = cols.filter(c => t >= colBusyUntil[c] + 15);
      if (cols.length === 0) continue;

      const extraLN = !makeLN && lnRateOverride !== null && !Number.isNaN(lnRateOverride) && lnRateOverride > 0 && Math.random() < lnRateOverride;
      const shouldCreateLN = makeLN || extraLN;

      for (const c of cols) {
        let endTime = null;
        if (shouldCreateLN && c === cols[0]) {
          const beatsLen = isDownbeat ? (stemEnergy > 0.55 ? 1.0 : 0.5) : 0.5;
          const dur = Math.round(beatsLen * beatMs);
          if (dur >= 90 && t + dur <= endMs) {
            endTime = t + dur;
            colBusyUntil[c] = endTime;
          }
        }
        notes.push({ time: t, col: c, endTime, stemId: dom.id, isJackPattern: isExplicitJack });
        lastColTime[c] = t;
      }
      prevCols = cols;
    }

    const sorted = notes.sort((a, b) => a.time - b.time || a.col - b.col);
    const cleaned = antiJack
      ? smoothUnwantedJacks(sorted, Math.max(beatMs * 0.48, 150))
      : sorted;
    return cleaned.map(({ isJackPattern, ...rest }) => rest);
  }

  // Post-paso anti-minijack: reasigna cualquier nota no intencional que repita columna muy rápido
  // (< minGapMs) hacia la columna libre más descansada del momento.
  function smoothUnwantedJacks(sortedNotes, minGapMs) {
    const lastHit = [-9999, -9999, -9999, -9999];
    const lnBusyUntil = [-9999, -9999, -9999, -9999];

    // Agrupar por timestamp exacto (filas)
    const rows = [];
    for (const n of sortedNotes) {
      if (rows.length === 0 || rows[rows.length - 1].time !== n.time) {
        rows.push({ time: n.time, items: [n] });
      } else {
        rows[rows.length - 1].items.push(n);
      }
    }

    const out = [];
    for (const row of rows) {
      const t = row.time;
      const usedCols = new Set();

      // Primero registrar las notas que no son jack (o las que son jack intencional)
      for (const n of row.items) {
        const gap = t - lastHit[n.col];
        const canKeep = n.isJackPattern || gap >= minGapMs;
        if (canKeep && !usedCols.has(n.col)) {
          usedCols.add(n.col);
        } else {
          n._needsMove = true;
        }
      }

      // Reubicar notas que formarían un minijack accidental
      for (const n of row.items) {
        if (n._needsMove) {
          delete n._needsMove;
          const candidates = [0, 1, 2, 3]
            .filter(c => !usedCols.has(c) && t >= lnBusyUntil[c] + 15)
            .sort((a, b) => lastHit[a] - lastHit[b]); // la que lleva más tiempo descansando primero

          if (candidates.length > 0) {
            n.col = candidates[0];
          }
          usedCols.add(n.col);
        }
        lastHit[n.col] = t;
        if (n.endTime && n.endTime > t) {
          lnBusyUntil[n.col] = Math.max(lnBusyUntil[n.col], n.endTime);
        }
        out.push(n);
      }
    }

    return out.sort((a, b) => a.time - b.time || a.col - b.col);
  }

  // Genera un mapa completamente nuevo respetando las secciones reales (chordjack/jumpstream/stream/etc.)
  // y las transiciones (Markov) del mapa de referencia.
  function generateFromReference(options) {
    const {
      refProfile,
      bpm,
      offset,
      startMs,
      endMs,
      snap = 4,
      snapOverride = false,
      antiJack = true
    } = options;

    // Si el mapa de referencia tiene secciones detectadas, generar cada tramo con su patrón original
    if (refProfile && Array.isArray(refProfile.sections) && refProfile.sections.length > 0) {
      const beatMs = 60000 / Math.max(20, bpm);
      const allNotes = [];
      for (const sec of refProfile.sections) {
        const s0 = Math.max(startMs, sec.startMs);
        const s1 = Math.min(endMs, sec.endMs);
        if (s1 <= s0) continue;

        const secSnap = snapOverride
          ? snap
          : (parseInt(sec.snap, 10) || snap);
        const pat = sec.pattern || 'balanced';
        const diff = sec.difficulty || 'hard';

        let styleForGen = 'balanced';
        if (pat === 'chordjack') styleForGen = 'chordjack';
        else if (pat === 'jumpstream') styleForGen = 'jumpstream';
        else if (pat === 'devastation') styleForGen = 'devastation';
        else if (pat === 'stream' || pat === 'stairs') styleForGen = 'stream';
        else if (pat === 'ln') styleForGen = 'ln_hybrid';
        else if (pat === 'handstream' || pat === 'jacks') styleForGen = 'tech';
        else styleForGen = 'reference';

        const secNotes = generate({
          bpm,
          offset,
          startMs: s0,
          endMs: s1,
          snap: secSnap,
          difficulty: diff,
          style: styleForGen,
          lnRateOverride: pat === 'ln' ? 0.35 : (pat === 'chordjack' || pat === 'jumpstream' ? Math.min(0.08, refProfile.lnRatio ?? 0.02) : null),
          antiJack: pat === 'chordjack' || pat === 'jacks' ? false : antiJack,
          audioSensitivity: sec.sensitivity ?? 1.0,
          refProfile
        });

        for (const n of secNotes) {
          allNotes.push({
            ...n,
            isJackPattern: pat === 'chordjack' || pat === 'jacks'
          });
        }
      }

      const sortedSec = allNotes.sort((a, b) => a.time - b.time || a.col - b.col);
      const cleanedSec = antiJack
        ? smoothUnwantedJacks(sortedSec, Math.max(beatMs * 0.48, 150))
        : sortedSec;
      return cleanedSec.map(({ isJackPattern, ...rest }) => rest);
    }

    if (!refProfile || !refProfile.transitions || Object.keys(refProfile.transitions).length === 0) {
      return generate({
        bpm,
        offset,
        startMs,
        endMs,
        snap,
        difficulty: 'hard',
        style: 'reference',
        antiJack,
        refProfile
      });
    }

    const beatMs = 60000 / Math.max(20, bpm);
    const stepMs = beatMs / Math.max(1, snap);
    const firstIdx = Math.ceil((startMs - offset) / stepMs);
    const lastIdx = Math.floor((endMs - offset) / stepMs);

    // Construir mapa de transiciones prevMask -> [{ mask, weight }]
    const transMap = {};
    for (const [key, count] of Object.entries(refProfile.transitions)) {
      const [pStr, nStr] = key.split('->');
      const pMask = parseInt(pStr, 10);
      const nMask = parseInt(nStr, 10);
      if (!nMask || Number.isNaN(pMask) || Number.isNaN(nMask)) continue;
      if (!transMap[pMask]) transMap[pMask] = [];
      transMap[pMask].push({ mask: nMask, weight: count });
    }

    function maskToCols(mask) {
      const cols = [];
      for (let c = 0; c < 4; c++) {
        if (mask & (1 << c)) cols.push(c);
      }
      return cols;
    }

    function sampleTransition(prevMask) {
      const list = transMap[prevMask];
      if (!list || list.length === 0) return null;
      const total = list.reduce((s, it) => s + it.weight, 0);
      let r = Math.random() * total;
      for (const it of list) {
        r -= it.weight;
        if (r <= 0) return it.mask;
      }
      return list[0].mask;
    }

    const notes = [];
    const colBusyUntil = [0, 0, 0, 0];
    const lastColTime = [-9999, -9999, -9999, -9999];
    const minJackGapMs = Math.max(beatMs * 0.45, 135);
    const allowJack = !antiJack || (refProfile.jackRatio || 0) > 0.08;
    const lnRate = refProfile.lnRatio ?? 0.04;
    const cd = refProfile.chordDist || { 1: 0.6, 2: 0.3, 3: 0.1, 4: 0 };

    let prevCols = [];
    let prevMask = 1;

    for (let idx = firstIdx; idx <= lastIdx; idx++) {
      const t = Math.round(offset + idx * stepMs);
      if (t < 0 || t > endMs) continue;

      const energy = window.AudioEngine.hasAudio() ? window.AudioEngine.getEnergyAt(t) : 0.65;
      const onset = window.AudioEngine.hasAudio() ? window.AudioEngine.getOnsetAt(t) : 0.5;
      const beatPos = ((idx % snap) + snap) % snap;
      const isDownbeat = beatPos === 0;
      const isHalfBeat = snap >= 2 && beatPos === Math.floor(snap / 2);

      // Densidad adaptada a la energía real de la canción
      let activeProb = 0.0;
      if (isDownbeat) activeProb = energy > 0.10 ? 0.96 : 0.42;
      else if (isHalfBeat) activeProb = energy > 0.20 ? Math.min(0.95, 0.58 + energy * 0.38) : 0.18;
      else activeProb = energy > 0.38 ? Math.min(0.92, 0.45 + energy * 0.45) : (onset > 0.38 ? 0.38 : 0.08);

      if (Math.random() > activeProb) continue;

      // Elegir siguiente patrón desde la matriz de Markov real del .osz de referencia
      let cols = null;
      const nextMask = sampleTransition(prevMask);
      if (nextMask) {
        const candCols = maskToCols(nextMask);
        const overlapsPrev = candCols.some(c => prevCols.includes(c));
        if (candCols.length > 0 && (allowJack || !overlapsPrev)) {
          cols = candCols;
        }
      }

      // Respaldo ergonómico usando la distribución exacta de acordes del .osz
      if (!cols) {
        const r = Math.random();
        let size = 1;
        if (r < (cd[4] || 0) && isDownbeat && energy > 0.78) size = 4;
        else if (r < (cd[4] || 0) + (cd[3] || 0) && (isDownbeat || energy > 0.6)) size = 3;
        else if (r < (cd[4] || 0) + (cd[3] || 0) + (cd[2] || 0.25)) size = 2;
        cols = pickFlowCols(size, prevCols, lastColTime, t, minJackGapMs, allowJack, 'balanced', colBusyUntil);
      }

      cols = cols.filter(c => t >= colBusyUntil[c] + 15);
      if (cols.length === 0) continue;

      const useLN = (energy < 0.65 || isDownbeat) && Math.random() < lnRate;
      let newMask = 0;
      for (const c of cols) {
        let endTime = null;
        if (useLN && c === cols[0]) {
          const dur = Math.round((isDownbeat ? 0.5 : 0.5) * beatMs);
          if (dur >= 90 && t + dur <= endMs) {
            endTime = t + dur;
            colBusyUntil[c] = endTime;
          }
        }
        notes.push({ time: t, col: c, endTime });
        lastColTime[c] = t;
        newMask |= (1 << c);
      }

      prevCols = cols;
      prevMask = newMask || prevMask;
    }

    const sorted = notes.sort((a, b) => a.time - b.time || a.col - b.col);
    return (!allowJack && antiJack)
      ? smoothUnwantedJacks(sorted, Math.max(beatMs * 0.48, 150))
      : sorted;
  }

  return {
    DIFF_PRESETS,
    generate,
    generateFromStems,
    generateFromReference,
    instantiatePattern
  };
})();
