// Parser y exportador de archivos .osu (v14, Mode: 3 / 4K) y .osz (ZIP puro JS)

window.OsuIO = (function () {
  function colToX(col, keys = 4) {
    return Math.floor((col + 0.5) * 512 / keys);
  }

  function xToCol(x, keys = 4) {
    return Math.max(0, Math.min(keys - 1, Math.floor((x * keys) / 512)));
  }

  function parseOsu(text, fileName = 'reference.osu') {
    const lines = text.split(/\r?\n/);
    let section = '';
    const meta = {
      title: 'Untitled',
      artist: 'Unknown',
      creator: 'Auto',
      version: 'Generated',
      audioFilename: 'audio.mp3',
      bgFilename: null,
      mode: 3,
      keys: 4,
      hp: 7.5,
      od: 8,
      bpm: 120,
      offset: 0,
      beatLength: 500
    };
    const notes = [];
    const timingPoints = [];
    let gotFirstTiming = false;

    for (let raw of lines) {
      const line = raw.trim();
      if (!line || line.startsWith('//')) continue;
      if (line.startsWith('[') && line.endsWith(']')) {
        section = line.slice(1, -1);
        continue;
      }

      if (section === 'General' || section === 'Metadata' || section === 'Difficulty') {
        const idx = line.indexOf(':');
        if (idx === -1) continue;
        const k = line.slice(0, idx).trim();
        const v = line.slice(idx + 1).trim();
        if (k === 'Title') meta.title = v;
        if (k === 'Artist') meta.artist = v;
        if (k === 'Creator') meta.creator = v;
        if (k === 'Version') meta.version = v;
        if (k === 'AudioFilename') meta.audioFilename = v;
        if (k === 'Mode') meta.mode = parseInt(v, 10);
        if (k === 'CircleSize') meta.keys = Math.max(1, Math.round(parseFloat(v)));
        if (k === 'HPDrainRate') meta.hp = parseFloat(v);
        if (k === 'OverallDifficulty') meta.od = parseFloat(v);
      } else if (section === 'Events') {
        // Extraer archivo de fondo: 0,0,"bg.jpg",0,0
        const bgMatch = line.match(/^0,0,"([^"]+)"/);
        if (bgMatch && !meta.bgFilename) {
          meta.bgFilename = bgMatch[1];
        }
      } else if (section === 'TimingPoints') {
        const p = line.split(',');
        if (p.length >= 2) {
          const offset = parseFloat(p[0]);
          const beatLen = parseFloat(p[1]);
          timingPoints.push({
            raw: line,
            offset,
            beatLen,
            meter: p[2] ? parseInt(p[2], 10) : 4,
            sampleSet: p[3] ? parseInt(p[3], 10) : 1,
            sampleIndex: p[4] ? parseInt(p[4], 10) : 0,
            volume: p[5] ? parseInt(p[5], 10) : 60,
            uninherited: p[6] ? parseInt(p[6], 10) : (beatLen > 0 ? 1 : 0),
            effects: p[7] ? parseInt(p[7], 10) : 0
          });
          if (beatLen > 0 && !gotFirstTiming) {
            meta.offset = Math.round(offset);
            meta.beatLength = beatLen;
            meta.bpm = Math.round((60000 / beatLen) * 100) / 100;
            gotFirstTiming = true;
          }
        }
      } else if (section === 'HitObjects') {
        const p = line.split(',');
        if (p.length < 5) continue;
        const x = parseInt(p[0], 10);
        const time = parseInt(p[2], 10);
        const type = parseInt(p[3], 10);
        const col = xToCol(x, meta.keys);
        const isLN = (type & 128) !== 0;
        let endTime = null;
        if (isLN && p[5]) {
          const endPart = parseInt(p[5].split(':')[0], 10);
          if (!Number.isNaN(endPart) && endPart > time) {
            endTime = endPart;
          }
        }
        notes.push({ time, col, endTime });
      }
    }

    const profile = analyzeMapStyle(notes, meta, fileName);
    return { meta, notes, profile, timingPoints };
  }

  function analyzeMapStyle(notes, meta, label) {
    const keys = meta.keys || 4;
    const rowsMap = new Map();
    let lnCount = 0;
    for (const n of notes) {
      if (n.endTime && n.endTime > n.time) lnCount++;
      const t = Math.round(n.time);
      if (!rowsMap.has(t)) rowsMap.set(t, []);
      const arr = rowsMap.get(t);
      if (!arr.includes(n.col)) arr.push(n.col);
    }

    const times = Array.from(rowsMap.keys()).sort((a, b) => a - b);
    const chordCounts = { 1: 0, 2: 0, 3: 0, 4: 0 };
    const transitions = {};
    let jackHits = 0;
    const rowMasks = [];

    for (let i = 0; i < times.length; i++) {
      const cols = rowsMap.get(times[i]).sort((a, b) => a - b);
      const len = Math.min(4, cols.length);
      chordCounts[len] = (chordCounts[len] || 0) + 1;

      // Máscara bitstring para n-gramas (solo 4K)
      let mask = 0;
      for (const c of cols) mask |= (1 << (c % 4));
      rowMasks.push(mask);

      if (i > 0) {
        const dt = times[i] - times[i - 1];
        const prevCols = rowsMap.get(times[i - 1]);
        if (dt <= 220) {
          for (const c of cols) {
            if (prevCols.includes(c)) jackHits++;
          }
        }
        const prevMask = rowMasks[i - 1];
        const key = `${prevMask}->${mask}`;
        transitions[key] = (transitions[key] || 0) + 1;
      }
    }

    const totalRows = Math.max(1, times.length);
    const totalNotes = Math.max(1, notes.length);
    const chordDist = {
      1: round3(chordCounts[1] / totalRows),
      2: round3(chordCounts[2] / totalRows),
      3: round3(chordCounts[3] / totalRows),
      4: round3(chordCounts[4] / totalRows)
    };
    const lnRatio = round3(lnCount / totalNotes);
    const jackRatio = round3(jackHits / totalNotes);

    // Estimar snap predominante
    let snap2 = 0, snap4 = 0;
    const beatLen = meta.beatLength || (60000 / (meta.bpm || 120));
    for (let i = 1; i < times.length; i++) {
      const dt = times[i] - times[i - 1];
      if (Math.abs(dt - beatLen / 4) < 25) snap4++;
      else if (Math.abs(dt - beatLen / 2) < 30) snap2++;
    }
    const preferredSnap = snap4 > snap2 * 0.45 ? 4 : 2;

    let styleTag = 'Balanced';
    if (lnRatio > 0.22) styleTag = 'LN Hybrid';
    else if (chordDist[3] > 0.12 || chordDist[4] > 0.05) styleTag = 'Handstream / Chordjack';
    else if (jackRatio > 0.08 && chordDist[2] > 0.22) styleTag = 'Dense JS / Minijacks';
    else if (chordDist[2] > 0.18) styleTag = 'Jumpstream';
    else if (preferredSnap === 4) styleTag = 'Stream';

    const sections = analyzeMapSections(times, rowsMap, notes, meta);

    return {
      id: 'ref_' + Date.now() + '_' + Math.floor(Math.random() * 1000),
      name: `${meta.artist} - ${meta.title} [${meta.version}]`,
      fileName: label,
      artist: meta.artist,
      title: meta.title,
      creator: meta.creator,
      version: meta.version,
      keys,
      bpm: meta.bpm,
      offset: meta.offset,
      totalNotes: notes.length,
      totalRows: times.length,
      lnCount,
      lnRatio,
      chordDist,
      jackRatio,
      preferredSnap,
      styleTag,
      transitions,
      sections,
      notesPreview: `${Math.round(chordDist[1]*100)}% simples, ${Math.round(chordDist[2]*100)}% jumps, ${Math.round(chordDist[3]*100)}% hands, ${Math.round(lnRatio*100)}% LN · ${sections.length} secciones.`
    };
  }

  // Analiza el mapa de referencia en bloques de 4 compases para detectar secciones reales
  // (chordjack, jumpstream, handstream, stream, jacks, ln, single, devastation) en orden original.
  function analyzeMapSections(times, rowsMap, notes, meta) {
    if (!times || times.length < 4) return [];
    const beatLen = meta.beatLength || (60000 / (meta.bpm || 120));
    const blockMs = Math.max(4000, Math.min(10000, Math.round(beatLen * 16)));
    const startBase = Math.max(0, Math.round(meta.offset || times[0]));
    const endMax = times[times.length - 1] + 50;

    // Indexar LN por timestamp para contar rápido
    const lnByTime = new Map();
    for (const n of notes) {
      if (n.endTime && n.endTime > n.time) {
        const t = Math.round(n.time);
        lnByTime.set(t, (lnByTime.get(t) || 0) + 1);
      }
    }

    const raw = [];
    let ti = 0;
    for (let t0 = startBase; t0 < endMax; t0 += blockMs) {
      const t1 = Math.min(endMax, t0 + blockMs);
      while (ti < times.length && times[ti] < t0) ti++;
      let k = ti;
      const bTimes = [];
      while (k < times.length && times[k] < t1) {
        bTimes.push(times[k]);
        k++;
      }
      if (bTimes.length < 3) continue;

      let c1 = 0, c2 = 0, c3 = 0, c4 = 0, bNotes = 0, bLN = 0, bJacks = 0;
      let dtQuarter = 0, dtHalf = 0, dtTriplet = 0;
      for (let i = 0; i < bTimes.length; i++) {
        const t = bTimes[i];
        const cols = rowsMap.get(t) || [];
        const len = cols.length;
        bNotes += len;
        bLN += lnByTime.get(t) || 0;
        if (len === 1) c1++;
        else if (len === 2) c2++;
        else if (len === 3) c3++;
        else if (len >= 4) c4++;

        if (i > 0) {
          const prevT = bTimes[i - 1];
          const dt = t - prevT;
          if (Math.abs(dt - beatLen / 4) < beatLen * 0.08) dtQuarter++;
          else if (Math.abs(dt - beatLen / 2) < beatLen * 0.10) dtHalf++;
          else if (Math.abs(dt - beatLen / 3) < beatLen * 0.07 || Math.abs(dt - beatLen / 6) < beatLen * 0.06) dtTriplet++;

          if (dt <= 220) {
            const prevCols = rowsMap.get(prevT) || [];
            for (const c of cols) {
              if (prevCols.includes(c)) bJacks++;
            }
          }
        }
      }

      const bRows = bTimes.length;
      const r1 = c1 / bRows;
      const r2 = c2 / bRows;
      const r3 = c3 / bRows;
      const r4 = c4 / bRows;
      const lnRate = bLN / Math.max(1, bNotes);
      const jackRate = bJacks / Math.max(1, bNotes);
      const dtTotal = Math.max(1, bRows - 1);
      const qRate = dtQuarter / dtTotal;
      const secDur = Math.max(0.5, (t1 - t0) / 1000);
      const nps = bNotes / secDur;

      // Clasificar patrón predominante de la sección
      let pattern = 'single';
      let stemId = 'melody';
      if (lnRate >= 0.30) {
        pattern = 'ln';
        stemId = 'vocals';
      } else if (r2 + r3 + r4 >= 0.42 && jackRate >= 0.08 && qRate < 0.38) {
        pattern = 'chordjack';
        stemId = 'bass';
      } else if (jackRate >= 0.16 && r1 >= 0.55) {
        pattern = 'jacks';
        stemId = 'drums';
      } else if (r3 + r4 >= 0.14) {
        pattern = 'handstream';
        stemId = 'drums';
      } else if (r2 >= 0.20 && r3 >= 0.07 && qRate >= 0.42) {
        pattern = 'devastation';
        stemId = 'drums';
      } else if (r2 >= 0.26) {
        pattern = 'jumpstream';
        stemId = 'drums';
      } else if (qRate >= 0.35 && r1 >= 0.65) {
        pattern = 'stream';
        stemId = 'vocals';
      } else if (nps >= 7) {
        pattern = 'stairs';
        stemId = 'melody';
      }

      // Estimar dificultad de la sección por NPS real
      let difficulty = 'hard';
      if (nps < 4.5) difficulty = 'easy';
      else if (nps < 7.5) difficulty = 'normal';
      else if (nps < 11) difficulty = 'hard';
      else if (nps < 15) difficulty = 'insane';
      else if (nps < 19) difficulty = 'extra';
      else if (nps < 24) difficulty = 'extreme';
      else if (nps < 30) difficulty = 'overdose';
      else difficulty = 'god';

      // Snap dominante de la sección
      let snap = 4;
      if (dtTriplet > dtQuarter * 0.6 && dtTriplet > dtHalf * 0.5) snap = 3;
      else if (dtHalf > dtQuarter * 1.4 && qRate < 0.22) snap = 2;
      else snap = 4;

      raw.push({
        startMs: Math.round(t0),
        endMs: Math.round(t1),
        stemId,
        pattern,
        difficulty,
        snap: String(snap),
        boost: 3.5,
        nps: Math.round(nps * 10) / 10
      });
    }

    // Fusionar bloques consecutivos con el mismo patrón para una lista limpia
    const merged = [];
    for (const blk of raw) {
      const prev = merged[merged.length - 1];
      if (prev && prev.pattern === blk.pattern && prev.difficulty === blk.difficulty && prev.snap === blk.snap) {
        prev.endMs = blk.endMs;
      } else {
        merged.push({
          id: 'osz_sec_' + merged.length + '_' + blk.startMs,
          ...blk
        });
      }
    }
    return merged;
  }

  function round3(n) {
    return Math.round(n * 1000) / 1000;
  }

  // Lee archivos .osu, audio y fondo dentro de un .osz (ZIP) usando DecompressionStream nativo
  async function parseOsz(arrayBuffer) {
    const view = new DataView(arrayBuffer);
    const bytes = new Uint8Array(arrayBuffer);
    // Buscar End of Central Directory (0x06054b50)
    let eocdOffset = -1;
    for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
      if (view.getUint32(i, true) === 0x06054b50) {
        eocdOffset = i;
        break;
      }
    }
    if (eocdOffset === -1) {
      throw new Error('El archivo .osz no parece un ZIP válido.');
    }

    const totalEntries = view.getUint16(eocdOffset + 10, true);
    let cdOffset = view.getUint32(eocdOffset + 16, true);
    const decoder = new TextDecoder('utf-8');
    const maps = [];
    const audioEntries = {};
    const imageEntries = {};

    for (let i = 0; i < totalEntries; i++) {
      if (view.getUint32(cdOffset, true) !== 0x02014b50) break;
      const method = view.getUint16(cdOffset + 10, true);
      const compSize = view.getUint32(cdOffset + 20, true);
      const nameLen = view.getUint16(cdOffset + 28, true);
      const extraLen = view.getUint16(cdOffset + 30, true);
      const commentLen = view.getUint16(cdOffset + 32, true);
      const localHeaderOffset = view.getUint32(cdOffset + 42, true);
      const fileName = decoder.decode(bytes.subarray(cdOffset + 46, cdOffset + 46 + nameLen));
      cdOffset += 46 + nameLen + extraLen + commentLen;

      const lower = fileName.toLowerCase();
      const isOsu = lower.endsWith('.osu');
      const isAudio = /\.(mp3|ogg|wav|flac|m4a)$/i.test(lower);
      const isImg = /\.(jpg|jpeg|png)$/i.test(lower);
      if (!isOsu && !isAudio && !isImg) continue;

      const localNameLen = view.getUint16(localHeaderOffset + 26, true);
      const localExtraLen = view.getUint16(localHeaderOffset + 28, true);
      const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
      const compressed = bytes.subarray(dataStart, dataStart + compSize);

      let outBytes;
      if (method === 0) {
        outBytes = new Uint8Array(compressed.slice(0));
      } else if (method === 8 && typeof DecompressionStream !== 'undefined') {
        const ds = new DecompressionStream('deflate-raw');
        const writer = ds.writable.getWriter();
        writer.write(compressed);
        writer.close();
        const resp = new Response(ds.readable);
        outBytes = new Uint8Array(await resp.arrayBuffer());
      } else {
        continue;
      }

      if (isOsu) {
        const text = decoder.decode(outBytes);
        maps.push(parseOsu(text, fileName));
      } else if (isAudio) {
        audioEntries[lower] = { name: fileName, bytes: outBytes };
      } else if (isImg) {
        imageEntries[lower] = { name: fileName, bytes: outBytes };
      }
    }

    // Vincular audio y fondo exactos a cada mapa (por si hay hitsounds o varias imágenes)
    for (const m of maps) {
      const aKey = (m.meta.audioFilename || '').toLowerCase();
      const bKey = (m.meta.bgFilename || '').toLowerCase();
      m.audioAsset = audioEntries[aKey] || null;
      m.bgAsset = imageEntries[bKey] || null;
    }

    return { maps, audioEntries, imageEntries };
  }

  function exportOsu(notes, meta, timingPointsRaw = null) {
    const keys = meta.keys || 4;
    const bpm = Math.max(20, Number(meta.bpm) || 120);
    const beatLen = 60000 / bpm;
    const offset = Math.round(Number(meta.offset) || 0);
    const sorted = [...notes].sort((a, b) => a.time - b.time || a.col - b.col);

    const lines = [
      'osu file format v14',
      '',
      '[General]',
      `AudioFilename: ${meta.audioFilename || 'audio.mp3'}`,
      'AudioLeadIn: 0',
      `PreviewTime: ${sorted.length ? Math.max(0, Math.round(sorted[Math.floor(sorted.length * 0.35)].time)) : -1}`,
      'Countdown: 0',
      'SampleSet: Normal',
      'StackLeniency: 0.7',
      'Mode: 3',
      'LetterboxInBreaks: 0',
      'SpecialStyle: 0',
      'WidescreenStoryboard: 0',
      '',
      '[Editor]',
      'DistanceSpacing: 1.2',
      'BeatDivisor: 4',
      'GridSize: 32',
      'TimelineZoom: 1.5',
      '',
      '[Metadata]',
      `Title:${meta.title || 'Untitled'}`,
      `TitleUnicode:${meta.title || 'Untitled'}`,
      `Artist:${meta.artist || 'Unknown'}`,
      `ArtistUnicode:${meta.artist || 'Unknown'}`,
      `Creator:${meta.creator || 'ManiaCreator'}`,
      `Version:${meta.version || 'Auto 4K'}`,
      'Source:',
      'Tags:auto generated osu mania 4k',
      'BeatmapID:0',
      'BeatmapSetID:-1',
      '',
      '[Difficulty]',
      `HPDrainRate:${meta.hp ?? 7.5}`,
      `CircleSize:${keys}`,
      `OverallDifficulty:${meta.od ?? 8}`,
      'ApproachRate:5',
      'SliderMultiplier:1.4',
      'SliderTickRate:1',
      '',
      '[Events]',
      '//Background and Video events',
      ...(meta.bgFilename ? [`0,0,"${meta.bgFilename}",0,0`] : []),
      '//Break Periods',
      '//Storyboard Layer 0 (Background)',
      '//Storyboard Layer 1 (Fail)',
      '//Storyboard Layer 2 (Pass)',
      '//Storyboard Layer 3 (Foreground)',
      '//Storyboard Sound Samples',
      '',
      '[TimingPoints]',
      ...(Array.isArray(timingPointsRaw) && timingPointsRaw.length > 0
        ? timingPointsRaw
        : [`${offset},${beatLen.toFixed(12)},4,1,0,60,1,0`]),
      '',
      '[HitObjects]'
    ];

    for (let i = 0; i < sorted.length; i++) {
      const n = sorted[i];
      const x = colToX(n.col, keys);
      const t = Math.round(n.time);
      const isLN = n.endTime && n.endTime > n.time + 20;
      const type = (isLN ? 128 : 1) + (i === 0 ? 4 : 0);
      if (isLN) {
        lines.push(`${x},192,${t},${type},0,${Math.round(n.endTime)}:0:0:0:0:`);
      } else {
        lines.push(`${x},192,${t},${type},0,0:0:0:0:`);
      }
    }

    return lines.join('\r\n');
  }

  // Escritor ZIP minimalista (método STORE, 0 dependencias) para exportar .osz listo para osu!
  const crcTable = (() => {
    const t = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let j = 0; j < 8; j++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      t[i] = c >>> 0;
    }
    return t;
  })();

  function crc32(bytes) {
    let c = 0xFFFFFFFF;
    for (let i = 0; i < bytes.length; i++) {
      c = crcTable[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
    }
    return (c ^ 0xFFFFFFFF) >>> 0;
  }

  function buildZipBlob(files) {
    const encoder = new TextEncoder();
    const localParts = [];
    const cdParts = [];
    let offset = 0;

    for (const f of files) {
      const nameBytes = encoder.encode(f.name);
      const dataBytes = f.data instanceof Uint8Array ? f.data : new Uint8Array(f.data);
      const crc = crc32(dataBytes);
      const size = dataBytes.length;

      // Local file header (30 + name)
      const lh = new ArrayBuffer(30 + nameBytes.length);
      const lv = new DataView(lh);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(4, 20, true);
      lv.setUint16(6, 0x0800, true); // UTF-8 filename flag
      lv.setUint16(8, 0, true); // STORE
      lv.setUint16(10, 0, true);
      lv.setUint16(12, 0, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, size, true);
      lv.setUint32(22, size, true);
      lv.setUint16(26, nameBytes.length, true);
      lv.setUint16(28, 0, true);
      new Uint8Array(lh, 30).set(nameBytes);

      localParts.push(new Uint8Array(lh), dataBytes);

      // Central directory header (46 + name)
      const ch = new ArrayBuffer(46 + nameBytes.length);
      const cv = new DataView(ch);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true); // UTF-8 filename flag
      cv.setUint16(10, 0, true);
      cv.setUint16(12, 0, true);
      cv.setUint16(14, 0, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, size, true);
      cv.setUint32(24, size, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint16(30, 0, true);
      cv.setUint16(32, 0, true);
      cv.setUint16(34, 0, true);
      cv.setUint16(36, 0, true);
      cv.setUint32(38, 0, true);
      cv.setUint32(42, offset, true);
      new Uint8Array(ch, 46).set(nameBytes);
      cdParts.push(new Uint8Array(ch));

      offset += 30 + nameBytes.length + size;
    }

    const cdSize = cdParts.reduce((s, p) => s + p.length, 0);
    const eocd = new ArrayBuffer(22);
    const ev = new DataView(eocd);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, files.length, true);
    ev.setUint16(10, files.length, true);
    ev.setUint32(12, cdSize, true);
    ev.setUint32(16, offset, true);
    ev.setUint16(20, 0, true);

    return new Blob([...localParts, ...cdParts, new Uint8Array(eocd)], { type: 'application/octet-stream' });
  }

  return {
    colToX,
    xToCol,
    parseOsu,
    parseOsz,
    exportOsu,
    buildZipBlob
  };
})();
