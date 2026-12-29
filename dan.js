// Constructor de Dans 4K para osu!mania
// Permite combinar hasta 4 archivos .osz con sonido de transición (por defecto o personalizado <= 15s)
// y exportar un único paquete .osz perfectamente sincronizado.

window.DanBuilder = (function () {
  const MAX_SLOTS = 4;
  const MAX_SFX_SEC = 15.0;
  const DEFAULT_SFX_URL = 'transition_default.mp3';

  const slots = [null, null, null, null];
  // Cada slot contiene:
  // { oszName, maps: [...parsed], selectedIdx: number }

  let sfxMode = 'default'; // 'default' | 'custom'
  let sfxName = 'transition_default.mp3 (por defecto)';
  let sfxRawBytes = null;
  let sfxBuffer = null;
  let previewSource = null;

  function getAudioCtx() {
    if (!DanBuilder._ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      DanBuilder._ctx = new AC();
    }
    if (DanBuilder._ctx.state === 'suspended') DanBuilder._ctx.resume();
    return DanBuilder._ctx;
  }

  async function ensureDefaultSfxLoaded() {
    if (sfxMode === 'custom' && sfxBuffer) return sfxBuffer;
    if (sfxMode === 'default' && sfxBuffer) return sfxBuffer;
    const resp = await fetch(DEFAULT_SFX_URL);
    if (!resp.ok) {
      throw new Error('No se pudo cargar transition_default.mp3');
    }
    const arr = await resp.arrayBuffer();
    sfxRawBytes = new Uint8Array(arr.slice(0));
    sfxBuffer = await getAudioCtx().decodeAudioData(arr);
    sfxMode = 'default';
    sfxName = 'transition_default.mp3 (por defecto)';
    return sfxBuffer;
  }

  async function loadCustomSfx(file) {
    const arr = await file.arrayBuffer();
    const copy = arr.slice(0);
    const decoded = await getAudioCtx().decodeAudioData(arr);
    if (decoded.duration > MAX_SFX_SEC + 0.25) {
      throw new Error(`El sonido dura ${decoded.duration.toFixed(1)}s. El máximo permitido es ${MAX_SFX_SEC}s.`);
    }
    sfxRawBytes = new Uint8Array(copy);
    sfxBuffer = decoded;
    sfxMode = 'custom';
    sfxName = `${file.name} (${decoded.duration.toFixed(1)}s)`;
    return { name: sfxName, duration: decoded.duration };
  }

  function resetSfxToDefault() {
    sfxMode = 'default';
    sfxName = 'transition_default.mp3 (por defecto)';
    sfxRawBytes = null;
    sfxBuffer = null;
  }

  async function previewSfx(onError) {
    stopPreview();
    try {
      const buf = await ensureDefaultSfxLoaded();
      const ctx = getAudioCtx();
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(ctx.destination);
      src.start();
      previewSource = src;
      src.onended = () => { if (previewSource === src) previewSource = null; };
    } catch (err) {
      if (onError) onError('Sube un sonido de transición o abre la web desde GitHub Pages/HTTPS para usar el sonido por defecto.');
    }
  }

  function stopPreview() {
    if (previewSource) {
      try { previewSource.stop(); } catch (_) {}
      previewSource.disconnect();
      previewSource = null;
    }
  }

  async function loadOszIntoSlot(slotIdx, file) {
    const buf = await file.arrayBuffer();
    const { maps } = await window.OsuIO.parseOsz(buf);
    if (!maps || maps.length === 0) {
      throw new Error('No se encontraron archivos .osu dentro de este .osz.');
    }
    // Preferir dificultades 4K primero
    let bestIdx = maps.findIndex(m => m.meta.mode === 3 && m.meta.keys === 4);
    if (bestIdx === -1) bestIdx = 0;

    slots[slotIdx] = {
      oszName: file.name,
      maps,
      selectedIdx: bestIdx
    };
    return slots[slotIdx];
  }

  function clearSlot(slotIdx) {
    slots[slotIdx] = null;
  }

  function setSlotDiff(slotIdx, diffIdx) {
    if (!slots[slotIdx]) return;
    slots[slotIdx].selectedIdx = Math.max(0, Math.min(slots[slotIdx].maps.length - 1, diffIdx));
  }

  function moveSlot(fromIdx, toIdx) {
    if (fromIdx === toIdx || toIdx < 0 || toIdx >= MAX_SLOTS) return;
    const tmp = slots[toIdx];
    slots[toIdx] = slots[fromIdx];
    slots[fromIdx] = tmp;
  }

  function getActiveMaps() {
    const list = [];
    for (let i = 0; i < MAX_SLOTS; i++) {
      const s = slots[i];
      if (!s) continue;
      const parsed = s.maps[s.selectedIdx] || s.maps[0];
      if (parsed) list.push({ slotIdx: i, parsed, oszName: s.oszName });
    }
    return list;
  }

  // Re-muestrea un AudioBuffer a estéreo con sampleRate uniforme usando OfflineAudioContext
  async function resampleBuffer(audioBuf, targetRate) {
    if (audioBuf.sampleRate === targetRate && audioBuf.numberOfChannels === 2) {
      return audioBuf;
    }
    const targetLen = Math.max(1, Math.ceil(audioBuf.duration * targetRate));
    const offline = new OfflineAudioContext(2, targetLen, targetRate);
    const src = offline.createBufferSource();
    src.buffer = audioBuf;
    src.connect(offline.destination);
    src.start(0);
    return offline.startRendering();
  }

  // Concatena múltiples AudioBuffers estéreo en un archivo WAV PCM 16-bit
  function encodeWavFromBuffers(buffers, sampleRate) {
    let totalFrames = 0;
    for (const b of buffers) totalFrames += b.length;

    const numChannels = 2;
    const bytesPerSample = 2;
    const dataSize = totalFrames * numChannels * bytesPerSample;
    const wavBuf = new ArrayBuffer(44 + dataSize);
    const view = new DataView(wavBuf);

    function writeStr(off, str) {
      for (let i = 0; i < str.length; i++) view.setUint8(off + i, str.charCodeAt(i));
    }

    writeStr(0, 'RIFF');
    view.setUint32(4, 36 + dataSize, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true); // PCM chunk size
    view.setUint16(20, 1, true);  // PCM format
    view.setUint16(22, numChannels, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * numChannels * bytesPerSample, true);
    view.setUint16(32, numChannels * bytesPerSample, true);
    view.setUint16(34, 16, true); // bits per sample
    writeStr(36, 'data');
    view.setUint32(40, dataSize, true);

    let offset = 44;
    for (const b of buffers) {
      const ch0 = b.getChannelData(0);
      const ch1 = b.numberOfChannels > 1 ? b.getChannelData(1) : ch0;
      const len = b.length;
      for (let i = 0; i < len; i++) {
        const s0 = Math.max(-1, Math.min(1, ch0[i]));
        const s1 = Math.max(-1, Math.min(1, ch1[i]));
        view.setInt16(offset, s0 < 0 ? s0 * 0x8000 : s0 * 0x7FFF, true);
        view.setInt16(offset + 2, s1 < 0 ? s1 * 0x8000 : s1 * 0x7FFF, true);
        offset += 4;
      }
    }

    return new Uint8Array(wavBuf);
  }

  function shiftTimingPointLine(tp, shiftMs) {
    const newOff = Math.round(tp.offset + shiftMs);
    return `${newOff},${tp.beatLen},${tp.meter},${tp.sampleSet},${tp.sampleIndex},${tp.volume},${tp.uninherited},${tp.effects}`;
  }

  // Construye el curso completo (notas, timing points, audio WAV unido y fondo)
  async function buildDanCourse(options = {}, onProgress = null) {
    const {
      danTitle = 'My Dan Course',
      danArtist = 'Various Artists',
      danVersion = 'Dan 4K',
      danCreator = 'ManiaForge',
      sampleRate = 32000,
      hp = 8,
      od = 8
    } = options;

    const active = getActiveMaps();
    if (active.length < 2) {
      throw new Error('Carga al menos 2 mapas .osz para crear un Dan.');
    }

    const ctx = getAudioCtx();

    // 1. Cargar sonido de transición (por defecto o personalizado)
    if (onProgress) onProgress('Cargando sonido de transición...');
    let sfxResampled = null;
    try {
      const rawSfx = await ensureDefaultSfxLoaded();
      sfxResampled = await resampleBuffer(rawSfx, sampleRate);
    } catch (_) {
      throw new Error('No se pudo cargar el sonido de transición por defecto (si estás abriendo index.html local sin servidor, súbelo con "Subir ≤15s").');
    }

    // 2. Decodificar cada mapa y construir el audio + notas + timing points sincronizados al sample
    const audioBuffers = [];
    const mergedNotes = [];
    const mergedTimingPoints = [];
    let cursorSamples = 0;
    let firstBg = null;

    for (let i = 0; i < active.length; i++) {
      const { parsed } = active[i];
      if (onProgress) onProgress(`Procesando mapa ${i + 1}/${active.length}: ${parsed.meta.title}...`);

      if (!parsed.audioAsset || !parsed.audioAsset.bytes) {
        throw new Error(`El mapa "${parsed.meta.title}" no contiene audio dentro del .osz.`);
      }

      // Capturar primera imagen de fondo disponible
      if (!firstBg && parsed.bgAsset && parsed.bgAsset.bytes) {
        const extMatch = (parsed.bgAsset.name || '').match(/\.(jpg|jpeg|png)$/i);
        const ext = extMatch ? extMatch[1].toLowerCase() : 'jpg';
        firstBg = { name: `bg.${ext}`, bytes: parsed.bgAsset.bytes };
      }

      const rawCopy = parsed.audioAsset.bytes.buffer.slice(
        parsed.audioAsset.bytes.byteOffset,
        parsed.audioAsset.bytes.byteOffset + parsed.audioAsset.bytes.byteLength
      );
      const decoded = await ctx.decodeAudioData(rawCopy);
      const resampled = await resampleBuffer(decoded, sampleRate);

      // Shift exacto en ms calculado desde samples reales (cero deriva!)
      const shiftMs = (cursorSamples / sampleRate) * 1000;

      // TimingPoints (conservando cambios de BPM y SVs)
      if (Array.isArray(parsed.timingPoints) && parsed.timingPoints.length > 0) {
        for (const tp of parsed.timingPoints) {
          mergedTimingPoints.push(shiftTimingPointLine(tp, shiftMs));
        }
      } else {
        const bl = parsed.meta.beatLength || (60000 / (parsed.meta.bpm || 120));
        mergedTimingPoints.push(`${Math.round((parsed.meta.offset || 0) + shiftMs)},${bl},4,1,0,60,1,0`);
      }

      // HitObjects (normal + LN)
      for (const n of parsed.notes) {
        mergedNotes.push({
          time: Math.round(n.time + shiftMs),
          col: n.col,
          endTime: (n.endTime && n.endTime > n.time) ? Math.round(n.endTime + shiftMs) : null
        });
      }

      audioBuffers.push(resampled);
      cursorSamples += resampled.length;

      // Insertar sonido de transición entre mapas (apenas termine el sonido empieza el siguiente mapa)
      if (i < active.length - 1 && sfxResampled) {
        audioBuffers.push(sfxResampled);
        cursorSamples += sfxResampled.length;
      }
    }

    if (onProgress) onProgress('Uniendo audio WAV de alta precisión...');
    const wavBytes = encodeWavFromBuffers(audioBuffers, sampleRate);
    const totalDurationMs = Math.round((cursorSamples / sampleRate) * 1000);

    const meta = {
      title: danTitle,
      artist: danArtist,
      creator: danCreator,
      version: danVersion,
      hp,
      od,
      keys: 4,
      bpm: active[0].parsed.meta.bpm || 140,
      offset: active[0].parsed.meta.offset || 0,
      audioFilename: 'audio.wav',
      bgFilename: firstBg ? firstBg.name : null
    };

    const osuText = window.OsuIO.exportOsu(mergedNotes, meta, mergedTimingPoints);
    const safeOsuName = `${meta.artist} - ${meta.title} (${meta.creator}) [${meta.version}].osu`.replace(/[\\/:*?"<>|]/g, '_');
    const files = [
      { name: safeOsuName, data: new TextEncoder().encode(osuText) },
      { name: 'audio.wav', data: wavBytes }
    ];
    if (firstBg) {
      files.push({ name: firstBg.name, data: firstBg.bytes });
    }

    const oszBlob = window.OsuIO.buildZipBlob(files);
    const safeOszName = `${meta.artist} - ${meta.title}.osz`.replace(/[\\/:*?"<>|]/g, '_');

    return {
      oszBlob,
      safeOszName,
      wavBytes,
      meta,
      notes: mergedNotes,
      totalDurationMs,
      audioSizeMb: (wavBytes.length / (1024 * 1024)).toFixed(1)
    };
  }

  return {
    MAX_SLOTS,
    MAX_SFX_SEC,
    getSlots: () => slots,
    getActiveMaps,
    loadOszIntoSlot,
    clearSlot,
    setSlotDiff,
    moveSlot,
    loadCustomSfx,
    resetSfxToDefault,
    previewSfx,
    stopPreview,
    getSfxInfo: () => ({ mode: sfxMode, name: sfxName }),
    buildDanCourse
  };
})();
