// Controlador principal de ManiaForge 4K

(function () {
  // === ESTADO ===
  let notes = []; // { time, col, endTime: number|null }
  let undoStack = [];
  let redoStack = [];
  let references = [...window.BUILTIN_REFERENCES];
  let refRawNotesById = {}; // almacena notas reales cuando el usuario carga un .osu/.osz
  let activeRefId = null;
  let refSections = []; // secciones independientes del .osz (no requieren stems)
  let extractedBg = null; // { name, bytes } extraído de un .osz para incluirlo al exportar

  let bpm = 140;
  let offset = 0;
  let snap = 4;
  let pxPerSec = 280;
  let downscroll = true;
  let lastPlayheadMs = 0;
  let lastBeatIndex = -9999;

  // Arrastre para crear Long Notes (LN)
  let draggingNote = null; // { col, startMs, currentMs }
  let activeKeys = new Set(); // para resaltar teclas D/F/J/K
  let tapTimes = [];

  // Configuración de Stems (pistas separadas por instrumento)
  let prioritySections = []; // { id, startMs, endMs, stemId, boost }
  const stemConfigs = [
    { id: 'drums',  label: 'Drums',  color: '#f87171', pattern: 'jacks',     difficulty: 'auto', snap: 'auto', sensitivity: 1.1, priority: 1.2, enabled: true },
    { id: 'vocals', label: 'Vocals', color: '#a78bfa', pattern: 'stream',    difficulty: 'auto', snap: 'auto', sensitivity: 1.0, priority: 1.0, enabled: true },
    { id: 'bass',   label: 'Bass',   color: '#fbbf24', pattern: 'chordjack', difficulty: 'auto', snap: 'auto', sensitivity: 0.9, priority: 0.9, enabled: true },
    { id: 'melody', label: 'Melodía / Otros', color: '#38bdf8', pattern: 'stairs', difficulty: 'auto', snap: 'auto', sensitivity: 1.0, priority: 1.0, enabled: true }
  ];

  const STEM_SNAP_OPTIONS = [
    { value: 'auto', label: 'Snap: Global' },
    { value: '1',    label: '1/1' },
    { value: '2',    label: '1/2' },
    { value: '3',    label: '1/3' },
    { value: '4',    label: '1/4' },
    { value: '6',    label: '1/6' },
    { value: '8',    label: '1/8' },
    { value: '12',   label: '1/12' }
  ];

  const STEM_DIFF_OPTIONS = [
    { value: 'auto',     label: 'Dif: Global' },
    { value: 'easy',     label: 'Easy' },
    { value: 'normal',   label: 'Normal' },
    { value: 'hard',     label: 'Hard' },
    { value: 'insane',   label: 'Insane' },
    { value: 'extra',    label: 'Extra' },
    { value: 'extreme',  label: 'Extreme' },
    { value: 'overdose', label: 'Overdose' },
    { value: 'god',      label: 'God / Dan' }
  ];

  const STEM_PATTERN_OPTIONS = [
    { value: 'jacks',      label: 'Jacks (Minijacks / Longjacks)' },
    { value: 'chordjack',  label: 'Chordjack (Acordes)' },
    { value: 'stream',     label: 'Stream (Fluido)' },
    { value: 'jumpstream',  label: 'Jumpstream' },
    { value: 'devastation', label: 'Devastation Flow (6★ JS/HS)' },
    { value: 'handstream',  label: 'Handstream (Triples)' },
    { value: 'stairs',     label: 'Staircase / Roll' },
    { value: 'split_roll', label: 'Split Roll' },
    { value: 'trill',      label: 'Trills' },
    { value: 'pedalling',  label: 'Pedalling / Running Man' },
    { value: 'ln',         label: 'Long Notes (LN / Noodles)' },
    { value: 'single',     label: 'Notas simples / Jumps' }
  ];

  // Referencias DOM
  const el = id => document.getElementById(id);
  const editorCanvas = el('editorCanvas');
  const ectx = editorCanvas.getContext('2d');
  const seekCanvas = el('seekCanvas');
  const sctx = seekCanvas.getContext('2d');

  // === HELPERS ===
  function showToast(msg, ms = 2600) {
    const t = el('toast');
    t.textContent = msg;
    t.classList.remove('hidden');
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => t.classList.add('hidden'), ms);
  }

  function pushUndo() {
    undoStack.push(JSON.stringify(notes));
    if (undoStack.length > 40) undoStack.shift();
    redoStack = [];
  }

  function undo() {
    if (!undoStack.length) return;
    redoStack.push(JSON.stringify(notes));
    notes = JSON.parse(undoStack.pop());
    updateStats();
    showToast('Deshecho');
  }

  function redo() {
    if (!redoStack.length) return;
    undoStack.push(JSON.stringify(notes));
    notes = JSON.parse(redoStack.pop());
    updateStats();
    showToast('Rehecho');
  }

  function formatTime(ms) {
    const s = Math.max(0, ms) / 1000;
    const m = Math.floor(s / 60);
    const sec = Math.floor(s % 60);
    const milli = Math.floor(Math.max(0, ms) % 1000);
    return `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}.${String(milli).padStart(3, '0')}`;
  }

  function getBeatMs() {
    return 60000 / Math.max(20, bpm);
  }

  function snapTime(ms) {
    const step = getBeatMs() / snap;
    return Math.round(offset + Math.round((ms - offset) / step) * step);
  }

  function updateStats() {
    const lnCount = notes.filter(n => n.endTime && n.endTime > n.time + 20).length;
    let spanSec = window.AudioEngine.getDurationMs() / 1000;
    if (!spanSec && notes.length > 1) {
      spanSec = (notes[notes.length - 1].time - notes[0].time) / 1000;
    }
    const nps = spanSec > 0 ? (notes.length / spanSec) : 0;
    el('mapStats').textContent = `Notas: ${notes.length} · LNs: ${lnCount} · NPS: ${nps.toFixed(1)}`;
  }

  function readMeta() {
    return {
      title: el('metaTitle').value.trim() || 'Untitled',
      artist: el('metaArtist').value.trim() || 'Unknown',
      creator: el('metaCreator').value.trim() || 'ManiaForge',
      version: el('metaVersion').value.trim() || 'Auto 4K',
      hp: parseFloat(el('metaHp').value) || 7.5,
      od: parseFloat(el('metaOd').value) || 8,
      keys: 4,
      bpm,
      offset,
      audioFilename: window.AudioEngine.getFileName() || 'audio.mp3',
      bgFilename: extractedBg ? extractedBg.name : null
    };
  }

  function syncTimingInputs() {
    el('bpmInput').value = bpm;
    el('offsetInput').value = offset;
    if (el('stemBpmInput')) el('stemBpmInput').value = bpm;
    if (el('stemOffsetInput')) el('stemOffsetInput').value = offset;
  }

  function updateMasterBadges() {
    const masterName = window.AudioEngine.getMasterFileName();
    const stemMasterBadge = el('stemMasterBadge');
    const audioBadge = el('audioBadge');
    if (masterName) {
      const durStr = formatTime(window.AudioEngine.getDurationMs()).slice(0, 5);
      if (audioBadge) {
        audioBadge.textContent = `✓ ${masterName} (${durStr})`;
        audioBadge.classList.add('loaded');
      }
      if (stemMasterBadge) {
        stemMasterBadge.textContent = `✓ ${masterName} (${durStr}) — lista para exportar`;
        stemMasterBadge.classList.remove('warn');
        stemMasterBadge.classList.add('loaded');
      }
    } else if (window.AudioEngine.hasAudio()) {
      const fallback = window.AudioEngine.getFileName();
      if (stemMasterBadge) {
        stemMasterBadge.textContent = `⚠ Usando stem "${fallback}". Carga la canción completa para BPM/offset y .osz`;
        stemMasterBadge.classList.remove('loaded');
        stemMasterBadge.classList.add('warn');
      }
    } else if (stemMasterBadge) {
      stemMasterBadge.textContent = 'Sin canción completa (se usará para BPM, offset y .osz)';
      stemMasterBadge.classList.remove('loaded');
      stemMasterBadge.classList.add('warn');
    }
  }

  // === CARGA DE AUDIO ===
  async function handleAudioFile(file) {
    try {
      showToast('Analizando audio, BPM y offset...');
      const info = await window.AudioEngine.loadFile(file);
      bpm = info.detectedBpm;
      offset = info.detectedOffset;
      syncTimingInputs();
      updateMasterBadges();

      // Sugerir título/artista desde el nombre del archivo
      const cleanName = info.fileName.replace(/\.[^.]+$/, '');
      if (cleanName.includes(' - ')) {
        const [art, tit] = cleanName.split(' - ');
        el('metaArtist').value = art.trim();
        el('metaTitle').value = tit.trim();
      } else {
        el('metaTitle').value = cleanName;
      }

      // Mostrar candidatos de BPM
      const wrap = el('bpmCandidates');
      wrap.innerHTML = '';
      for (const c of info.bpmCandidates) {
        const b = document.createElement('button');
        b.className = 'chip';
        b.textContent = `${c} BPM`;
        b.onclick = () => { bpm = c; syncTimingInputs(); showToast(`BPM ajustado a ${bpm}`); };
        wrap.appendChild(b);
      }

      updateStats();
      showToast(`Audio cargado · Detectado: ${bpm} BPM, Offset ${offset} ms`);
    } catch (err) {
      console.error(err);
      showToast('No se pudo leer ese archivo de audio.');
    }
  }

  function updateBgBadge() {
    const b = el('extractedBgBadge');
    if (!b) return;
    if (extractedBg) {
      b.textContent = `🖼 Fondo listo para exportar: ${extractedBg.name}`;
      b.classList.add('loaded');
      b.classList.remove('hidden');
    } else {
      b.classList.add('hidden');
    }
  }

  // Extrae audio, fondo, BPM, offset y patrones de un .osz y genera un mapa 4K completamente nuevo
  async function remixFromParsedOszMap(parsed) {
    try {
      // 1. Cargar audio si existe en el .osz
      if (parsed.audioAsset && parsed.audioAsset.bytes) {
        await window.AudioEngine.loadBytes(parsed.audioAsset.bytes, parsed.audioAsset.name);
        updateMasterBadges();
      }
      // 2. Guardar fondo si existe en el .osz
      if (parsed.bgAsset && parsed.bgAsset.bytes) {
        const extMatch = (parsed.bgAsset.name || '').match(/\.(jpg|jpeg|png)$/i);
        const ext = extMatch ? extMatch[1].toLowerCase() : 'jpg';
        extractedBg = { name: `bg.${ext}`, bytes: parsed.bgAsset.bytes };
        updateBgBadge();
      }
      // 3. Aplicar BPM, offset, snap y metadatos del .osz
      bpm = parsed.meta.bpm || bpm;
      offset = parsed.meta.offset ?? offset;
      const remixSnapVal = el('remixSnapSelect') ? el('remixSnapSelect').value : 'auto';
      snap = (remixSnapVal && remixSnapVal !== 'auto')
        ? parseInt(remixSnapVal, 10)
        : (parsed.profile.preferredSnap || 4);
      syncTimingInputs();
      el('genSnap').value = snap;
      el('stemGenSnap').value = snap;
      el('metaTitle').value = parsed.meta.title || 'Remix';
      el('metaArtist').value = parsed.meta.artist || 'Unknown';
      el('metaCreator').value = 'ManiaForge';
      el('metaVersion').value = `${parsed.meta.version} (Remix)`;
      el('metaHp').value = parsed.meta.hp ?? 7.5;
      el('metaOd').value = parsed.meta.od ?? 8;

      activeRefId = parsed.profile.id;
      el('genStyle').value = 'reference';

      // Guardar las secciones reales del .osz en la pestaña Refs (sin tocar Stems)
      if (Array.isArray(parsed.profile.sections) && parsed.profile.sections.length > 0) {
        refSections = parsed.profile.sections.map(sec => ({
          ...sec,
          sensitivity: sec.sensitivity ?? 1.0,
          snap: (remixSnapVal && remixSnapVal !== 'auto') ? String(snap) : (sec.snap || String(snap))
        }));
      } else {
        refSections = [];
      }
      renderRefSections();
      renderRefs();

      // 4. Generar un mapa completamente nuevo respetando las secciones y transiciones reales del .osz
      const dur = window.AudioEngine.getDurationMs();
      const lastNoteMs = parsed.notes.length ? parsed.notes[parsed.notes.length - 1].time : 30000;
      const endMs = dur > 1000 ? dur - 500 : Math.max(30000, lastNoteMs);
      pushUndo();
      notes = window.MapGenerator.generateFromReference({
        refProfile: { ...parsed.profile, sections: refSections },
        bpm,
        offset,
        startMs: Math.max(0, offset),
        endMs,
        snap,
        snapOverride: false,
        antiJack: el('chkAntiJack').checked
      });
      updateStats();
      window.AudioEngine.seek(Math.max(0, offset));

      const secCount = Array.isArray(parsed.profile.sections) ? parsed.profile.sections.length : 0;
      const extras = [
        parsed.audioAsset ? 'audio' : null,
        extractedBg ? 'fondo' : null,
        `${bpm} BPM`,
        `offset ${offset}ms`,
        secCount ? `${secCount} secciones` : null
      ].filter(Boolean).join(', ');
      showToast(`✨ Mapa nuevo creado desde "${parsed.meta.version}" (${notes.length} notas · ${extras})`, 5200);
    } catch (err) {
      console.error(err);
      showToast('No se pudo crear el mapa nuevo desde ese .osz.');
    }
  }

  async function handleRemixOszFile(file) {
    if (!file) return;
    try {
      showToast(`Extrayendo audio, fondo y patrones de ${file.name}...`);
      const buf = await file.arrayBuffer();
      const { maps } = await window.OsuIO.parseOsz(buf);
      if (!maps.length) {
        showToast('No se encontraron archivos .osu dentro de ese .osz.');
        return;
      }
      for (const parsed of maps) {
        references.unshift(parsed.profile);
        refRawNotesById[parsed.profile.id] = parsed;
      }
      renderRefs();
      document.querySelector('.tab[data-tab="refs"]').click();
      // Elegir la primera dificultad 4K (o la primera disponible)
      const chosen = maps.find(m => m.meta.mode === 3 && m.meta.keys === 4) || maps[0];
      await remixFromParsedOszMap(chosen);
    } catch (err) {
      console.error(err);
      showToast(`Error extrayendo ${file.name}`);
    }
  }

  // === CARGA DE REFERENCIAS (.osu / .osz) ===
  async function handleRefFiles(fileList) {
    let loadedCount = 0;
    for (const file of fileList) {
      try {
        const lower = file.name.toLowerCase();
        if (lower.endsWith('.osu')) {
          const text = await file.text();
          const parsed = window.OsuIO.parseOsu(text, file.name);
          references.unshift(parsed.profile);
          refRawNotesById[parsed.profile.id] = parsed;
          activeRefId = parsed.profile.id;
          loadedCount++;
        } else if (lower.endsWith('.osz')) {
          showToast(`Extrayendo ${file.name}...`);
          const buf = await file.arrayBuffer();
          const { maps } = await window.OsuIO.parseOsz(buf);
          for (const parsed of maps) {
            references.unshift(parsed.profile);
            refRawNotesById[parsed.profile.id] = parsed;
            activeRefId = parsed.profile.id;
            loadedCount++;
          }
        }
      } catch (err) {
        console.error(err);
        showToast(`Error leyendo ${file.name}`);
      }
    }
    if (loadedCount > 0) {
      renderRefs();
      el('genStyle').value = 'reference';
      document.querySelector('.tab[data-tab="refs"]').click();
      showToast(`${loadedCount} mapa(s) de referencia añadido(s)`);
    }
  }

  // === RENDER DE BIBLIOTECA DE PATRONES ===
  function drawPatternMini(canvas, pattern, mirror) {
    const ctx = canvas.getContext('2d');
    const w = canvas.width, h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    // Guías de columnas
    const cw = w / 4;
    ctx.strokeStyle = '#1f2536';
    ctx.lineWidth = 1;
    for (let c = 1; c < 4; c++) {
      ctx.beginPath();
      ctx.moveTo(c * cw, 0);
      ctx.lineTo(c * cw, h);
      ctx.stroke();
    }

    const rows = pattern.rows;
    const totalRows = Math.max(8, rows.length);
    const rh = (h - 6) / totalRows;

    // Dibujar líneas de beat cada 4 filas
    for (let r = 0; r <= totalRows; r += 4) {
      const y = h - 3 - r * rh;
      ctx.strokeStyle = r % 4 === 0 ? 'rgba(255,255,255,0.14)' : 'rgba(255,255,255,0.05)';
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
    }

    for (let r = 0; r < rows.length; r++) {
      const row = rows[r];
      const yBase = h - 3 - r * rh;
      if (Array.isArray(row)) {
        for (const cRaw of row) {
          const c = mirror ? (3 - cRaw) : cRaw;
          ctx.fillStyle = (c === 0 || c === 3) ? '#f1f5f9' : '#38bdf8';
          ctx.fillRect(c * cw + 2, yBase - Math.max(3, rh * 0.65), cw - 4, Math.max(3, rh * 0.65));
        }
      } else if (row && typeof row === 'object') {
        const yOff = yBase - (row.offset || 0) * rh;
        for (const ln of (row.lns || [])) {
          const c = mirror ? (3 - ln.col) : ln.col;
          const lenPx = (ln.len || 2) * rh;
          ctx.fillStyle = (c === 0 || c === 3) ? 'rgba(241,245,249,0.55)' : 'rgba(56,189,248,0.55)';
          ctx.fillRect(c * cw + 3, yOff - lenPx, cw - 6, lenPx);
          ctx.fillStyle = (c === 0 || c === 3) ? '#ffffff' : '#38bdf8';
          ctx.fillRect(c * cw + 2, yOff - 3, cw - 4, 3);
        }
        for (const cRaw of (row.cols || [])) {
          const c = mirror ? (3 - cRaw) : cRaw;
          ctx.fillStyle = (c === 0 || c === 3) ? '#f1f5f9' : '#38bdf8';
          ctx.fillRect(c * cw + 2, yOff - Math.max(3, rh * 0.65), cw - 4, Math.max(3, rh * 0.65));
        }
      }
    }
  }

  function renderPatterns() {
    const filter = el('patCatFilter').value;
    const mirror = el('chkPatMirror').checked;
    const list = el('patternList');
    list.innerHTML = '';

    for (const pat of window.VSRG_PATTERNS) {
      if (filter !== 'all' && pat.category !== filter) continue;
      const card = document.createElement('div');
      card.className = 'pat-card';

      const cv = document.createElement('canvas');
      cv.className = 'pat-canvas';
      cv.width = 52;
      cv.height = 76;
      drawPatternMini(cv, pat, mirror);

      const info = document.createElement('div');
      info.innerHTML = `
        <div class="pat-head">
          <span class="pat-name">${pat.name}</span>
          <span class="pat-cat">${pat.category}</span>
        </div>
        <div class="pat-desc">${pat.desc}</div>
      `;

      const btn = document.createElement('button');
      btn.className = 'btn btn-xs btn-primary';
      btn.textContent = '+ Insertar aquí';
      btn.onclick = () => {
        pushUndo();
        const cursorMs = window.AudioEngine.getCurrentTimeMs();
        const autoSync = el('chkPatAutoSync') ? el('chkPatAutoSync').checked : true;
        let startMs = snapTime(cursorMs);
        let syncInfo = null;

        if (autoSync && window.AudioEngine.hasAudio()) {
          syncInfo = window.AudioEngine.findBestPatternSyncStart(cursorMs, bpm, offset, snap, pat);
          startMs = syncInfo.startMs;
        }

        const generated = window.MapGenerator.instantiatePattern(pat, startMs, bpm, snap, mirror);
        notes.push(...generated);
        dedupeNotes();
        updateStats();

        // Mover el playhead al inicio exacto donde quedó sincronizado el patrón
        if (autoSync && window.AudioEngine.hasAudio()) {
          window.AudioEngine.seek(startMs);
        }

        if (syncInfo && syncInfo.shiftMs !== 0) {
          const sign = syncInfo.shiftMs > 0 ? '+' : '';
          showToast(`"${pat.name}" sincronizado en ${formatTime(startMs)} (${sign}${syncInfo.shiftMs}ms al ritmo)`);
        } else if (syncInfo) {
          showToast(`"${pat.name}" sincronizado en ${formatTime(startMs)} (en el pulso exacto)`);
        } else {
          showToast(`"${pat.name}" insertado en ${formatTime(startMs)}`);
        }
      };
      info.appendChild(btn);

      card.appendChild(cv);
      card.appendChild(info);
      list.appendChild(card);
    }
  }

  // === RENDER DE REFERENCIAS ===
  // === RENDER DE STEMS ===
  function guessStemId(fileName) {
    const lower = (fileName || '').toLowerCase();
    if (/drum|kick|snare|perc|beat/.test(lower)) return 'drums';
    if (/vocal|voice|vox|acapella|sing/.test(lower)) return 'vocals';
    if (/bass|sub|808/.test(lower)) return 'bass';
    if (/other|melody|synth|guitar|piano|inst|lead|keys/.test(lower)) return 'melody';
    return null;
  }

  async function handleStemFile(stemId, file) {
    try {
      showToast(`Analizando stem (${stemId})...`);
      const res = await window.AudioEngine.loadStem(stemId, file);
      if (res.masterAutoLoaded) {
        const badge = el('audioBadge');
        badge.textContent = `⚠ Stem base: ${res.fileName}`;
        badge.classList.add('loaded');
      }
      updateMasterBadges();
      renderStems();
      updateStats();
      showToast(`Stem "${stemId}" cargado: ${res.fileName}`);
    } catch (err) {
      console.error(err);
      showToast(`Error cargando stem ${file.name}`);
    }
  }

  function renderStems() {
    const list = el('stemList');
    if (!list) return;
    list.innerHTML = '';

    for (const cfg of stemConfigs) {
      const info = window.AudioEngine.getStemInfo(cfg.id);
      const card = document.createElement('div');
      card.className = 'stem-card';
      card.style.setProperty('--stem-color', cfg.color);

      const head = document.createElement('div');
      head.className = 'stem-head';
      head.innerHTML = `
        <label class="stem-title-wrap chk">
          <input type="checkbox" ${cfg.enabled ? 'checked' : ''} />
          <span class="stem-dot"></span>
          <span>${cfg.label}</span>
        </label>
      `;
      head.querySelector('input').onchange = e => { cfg.enabled = e.target.checked; };

      const btnWrap = document.createElement('div');
      btnWrap.style.display = 'flex';
      btnWrap.style.gap = '4px';

      const starBtn = document.createElement('button');
      const isTop = (cfg.priority ?? 1) >= 2.0;
      starBtn.className = 'btn btn-xs' + (isTop ? ' btn-star-active' : '');
      starBtn.textContent = '★';
      starBtn.title = 'Dar máxima prioridad a este stem';
      starBtn.onclick = () => {
        for (const c of stemConfigs) {
          c.priority = c.id === cfg.id ? 2.2 : Math.min(c.priority ?? 1.0, 1.0);
        }
        renderStems();
        showToast(`"${cfg.label}" establecido como stem principal (2.2×)`);
      };
      btnWrap.appendChild(starBtn);

      const loadLabel = document.createElement('label');
      loadLabel.className = 'btn btn-xs';
      loadLabel.textContent = info ? 'Cambiar' : 'Cargar';
      const fi = document.createElement('input');
      fi.type = 'file';
      fi.accept = 'audio/*,.mp3,.ogg,.wav,.flac';
      fi.hidden = true;
      fi.onchange = e => { if (e.target.files[0]) handleStemFile(cfg.id, e.target.files[0]); };
      loadLabel.appendChild(fi);
      btnWrap.appendChild(loadLabel);

      if (info) {
        const delBtn = document.createElement('button');
        delBtn.className = 'btn btn-xs btn-danger';
        delBtn.textContent = '×';
        delBtn.title = 'Quitar stem';
        delBtn.onclick = () => {
          window.AudioEngine.removeStem(cfg.id);
          renderStems();
          showToast(`Stem "${cfg.label}" eliminado`);
        };
        btnWrap.appendChild(delBtn);
      }
      head.appendChild(btnWrap);

      const fileLabel = document.createElement('div');
      fileLabel.className = 'stem-file' + (info ? ' ok' : '');
      fileLabel.textContent = info ? `✓ ${info.fileName}` : 'Sin archivo (arrastra o pulsa Cargar)';

      const patSel = document.createElement('select');
      patSel.className = 'stem-full-select';
      for (const opt of STEM_PATTERN_OPTIONS) {
        const o = document.createElement('option');
        o.value = opt.value;
        o.textContent = opt.label;
        if (opt.value === cfg.pattern) o.selected = true;
        patSel.appendChild(o);
      }
      patSel.onchange = e => { cfg.pattern = e.target.value; };

      const subRow = document.createElement('div');
      subRow.className = 'stem-sub-row';

      const diffSel = document.createElement('select');
      diffSel.title = 'Dificultad individual para este stem';
      for (const opt of STEM_DIFF_OPTIONS) {
        const o = document.createElement('option');
        o.value = opt.value;
        o.textContent = opt.label;
        if (opt.value === (cfg.difficulty || 'auto')) o.selected = true;
        diffSel.appendChild(o);
      }
      diffSel.onchange = e => { cfg.difficulty = e.target.value; };

      const snapSel = document.createElement('select');
      snapSel.title = 'Snap individual para este stem';
      for (const opt of STEM_SNAP_OPTIONS) {
        const o = document.createElement('option');
        o.value = opt.value;
        o.textContent = opt.label;
        if (String(opt.value) === String(cfg.snap ?? 'auto')) o.selected = true;
        snapSel.appendChild(o);
      }
      snapSel.onchange = e => { cfg.snap = e.target.value; };

      subRow.appendChild(diffSel);
      subRow.appendChild(snapSel);

      const sensRow = document.createElement('div');
      sensRow.className = 'stem-sens-row';
      sensRow.innerHTML = `<span>Sensibilidad</span><input type="range" min="0.4" max="2.0" step="0.1" value="${cfg.sensitivity}" /><strong>${cfg.sensitivity.toFixed(1)}×</strong>`;
      const sInput = sensRow.querySelector('input');
      const sVal = sensRow.querySelector('strong');
      sInput.oninput = e => {
        cfg.sensitivity = parseFloat(e.target.value);
        sVal.textContent = cfg.sensitivity.toFixed(1) + '×';
      };

      const prio = cfg.priority ?? 1.0;
      const prioRow = document.createElement('div');
      prioRow.className = 'stem-sens-row';
      prioRow.innerHTML = `<span>Prioridad</span><input type="range" min="0.2" max="3.0" step="0.1" value="${prio}" /><strong>${prio.toFixed(1)}×</strong>`;
      const pInput = prioRow.querySelector('input');
      const pVal = prioRow.querySelector('strong');
      pInput.oninput = e => {
        cfg.priority = parseFloat(e.target.value);
        pVal.textContent = cfg.priority.toFixed(1) + '×';
      };

      card.appendChild(head);
      card.appendChild(fileLabel);
      card.appendChild(patSel);
      card.appendChild(subRow);
      card.appendChild(sensRow);
      card.appendChild(prioRow);
      list.appendChild(card);
    }
  }

  function applySingleSection(sec) {
    if (!window.AudioEngine.hasAnyStem()) {
      showToast('Carga al menos un stem primero.');
      return;
    }
    const lnRaw = parseInt(el('stemLnRateSlider').value, 10);
    pushUndo();
    notes = notes.filter(n => n.time < sec.startMs || n.time >= sec.endMs);
    notes.push(...window.MapGenerator.generateFromStems({
      bpm,
      offset,
      startMs: sec.startMs,
      endMs: sec.endMs,
      snap,
      difficulty: el('stemGenDiff').value,
      stemConfigs,
      prioritySections,
      lnRateOverride: lnRaw < 0 ? null : lnRaw / 100,
      antiJack: el('stemChkAntiJack').checked
    }));
    dedupeNotes();
    updateStats();
    window.AudioEngine.seek(sec.startMs);
    showToast(`Sección actualizada: ${formatTime(sec.startMs).slice(0, 5)}–${formatTime(sec.endMs).slice(0, 5)}`);
  }

  function renderPrioritySections() {
    const list = el('prioritySectionList');
    if (!list) return;
    list.innerHTML = '';
    if (prioritySections.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'panel-note';
      empty.textContent = 'Sin secciones definidas (se usa la prioridad global).';
      list.appendChild(empty);
      return;
    }

    prioritySections.sort((a, b) => a.startMs - b.startMs);
    for (const sec of prioritySections) {
      const cfg = stemConfigs.find(c => c.id === sec.stemId) || { label: sec.stemId, color: '#38bdf8' };
      const item = document.createElement('div');
      item.className = 'prio-sec-item';
      item.style.setProperty('--stem-color', cfg.color);

      const top = document.createElement('div');
      top.className = 'prio-sec-top';

      const info = document.createElement('div');
      info.className = 'prio-sec-info';
      info.title = 'Clic para saltar a esta sección';
      info.innerHTML = `
        <span class="prio-sec-time">${formatTime(sec.startMs).slice(0, 5)}–${formatTime(sec.endMs).slice(0, 5)}</span>
        <span class="prio-sec-name">${cfg.label}</span>
        <span class="prio-sec-time">${sec.boost >= 3 ? 'FORZ' : sec.boost + '×'}</span>
      `;
      info.onclick = () => {
        window.AudioEngine.seek(sec.startMs);
        showToast(`Saltando a ${formatTime(sec.startMs).slice(0, 5)} (${cfg.label})`);
      };

      const actions = document.createElement('div');
      actions.style.cssText = 'display:flex;gap:3px;';

      const applyBtn = document.createElement('button');
      applyBtn.className = 'btn btn-xs';
      applyBtn.textContent = '⟳';
      applyBtn.title = 'Regenerar solo este tramo con estos ajustes';
      applyBtn.onclick = () => applySingleSection(sec);

      const del = document.createElement('button');
      del.className = 'btn btn-xs btn-danger';
      del.textContent = '×';
      del.title = 'Eliminar sección';
      del.onclick = () => {
        prioritySections = prioritySections.filter(s => s.id !== sec.id);
        renderPrioritySections();
      };

      actions.appendChild(applyBtn);
      actions.appendChild(del);
      top.appendChild(info);
      top.appendChild(actions);

      // Fila editable inline: Patrón, Dificultad, Snap
      const controls = document.createElement('div');
      controls.className = 'prio-sec-controls';

      const patSel = document.createElement('select');
      patSel.title = 'Patrón de esta sección';
      const autoPat = document.createElement('option');
      autoPat.value = 'auto';
      autoPat.textContent = 'Pat: Stem';
      patSel.appendChild(autoPat);
      for (const opt of STEM_PATTERN_OPTIONS) {
        const o = document.createElement('option');
        o.value = opt.value;
        o.textContent = opt.label.split(' (')[0];
        patSel.appendChild(o);
      }
      patSel.value = sec.pattern || 'auto';
      patSel.onchange = e => { sec.pattern = e.target.value === 'auto' ? null : e.target.value; };

      const diffSel = document.createElement('select');
      diffSel.title = 'Dificultad de esta sección';
      for (const opt of STEM_DIFF_OPTIONS) {
        const o = document.createElement('option');
        o.value = opt.value;
        o.textContent = opt.value === 'auto' ? 'Dif: Stem' : opt.label;
        diffSel.appendChild(o);
      }
      diffSel.value = sec.difficulty || 'auto';
      diffSel.onchange = e => { sec.difficulty = e.target.value === 'auto' ? null : e.target.value; };

      const snapSel = document.createElement('select');
      snapSel.title = 'Snap de esta sección';
      for (const opt of STEM_SNAP_OPTIONS) {
        const o = document.createElement('option');
        o.value = opt.value;
        o.textContent = opt.value === 'auto' ? 'Snap: Stem' : opt.label;
        snapSel.appendChild(o);
      }
      snapSel.value = sec.snap ? String(sec.snap) : 'auto';
      snapSel.onchange = e => { sec.snap = e.target.value === 'auto' ? null : e.target.value; };

      controls.appendChild(patSel);
      controls.appendChild(diffSel);
      controls.appendChild(snapSel);

      item.appendChild(top);
      item.appendChild(controls);
      list.appendChild(item);
    }
  }

  function applySingleRefSection(sec) {
    const activeRef = references.find(r => r.id === activeRefId) || null;
    const pat = sec.pattern || 'stream';
    const diff = sec.difficulty || 'hard';
    const secSnap = parseInt(sec.snap, 10) || snap;
    let styleForGen = 'balanced';
    if (pat === 'chordjack') styleForGen = 'chordjack';
    else if (pat === 'jumpstream') styleForGen = 'jumpstream';
    else if (pat === 'devastation') styleForGen = 'devastation';
    else if (pat === 'stream' || pat === 'stairs') styleForGen = 'stream';
    else if (pat === 'ln') styleForGen = 'ln_hybrid';
    else if (pat === 'handstream' || pat === 'jacks') styleForGen = 'tech';

    pushUndo();
    notes = notes.filter(n => n.time < sec.startMs || n.time >= sec.endMs);
    notes.push(...window.MapGenerator.generate({
      bpm,
      offset,
      startMs: sec.startMs,
      endMs: sec.endMs,
      snap: secSnap,
      difficulty: diff,
      style: styleForGen,
      lnRateOverride: pat === 'ln' ? 0.35 : (pat === 'chordjack' || pat === 'jumpstream' ? 0.02 : null),
      antiJack: pat === 'chordjack' || pat === 'jacks' ? false : el('chkAntiJack').checked,
      audioSensitivity: sec.sensitivity ?? 1.0,
      refProfile: activeRef
    }));
    dedupeNotes();
    updateStats();
    window.AudioEngine.seek(sec.startMs);
    showToast(`Sección actualizada: ${formatTime(sec.startMs).slice(0, 5)}–${formatTime(sec.endMs).slice(0, 5)} (${pat})`);
  }

  function renderRefSections() {
    const card = el('refSectionsCard');
    const list = el('refSectionList');
    if (!card || !list) return;

    if (refSections.length === 0) {
      card.style.display = 'none';
      return;
    }
    card.style.display = 'block';
    list.innerHTML = '';

    const PAT_COLORS = {
      chordjack: '#fbbf24',
      jacks: '#f87171',
      jumpstream: '#38bdf8',
      devastation: '#ec4899',
      handstream: '#f97316',
      stream: '#a78bfa',
      stairs: '#2dd4bf',
      ln: '#34d399',
      single: '#94a3b8'
    };

    refSections.sort((a, b) => a.startMs - b.startMs);
    for (const sec of refSections) {
      const color = PAT_COLORS[sec.pattern] || '#38bdf8';
      const item = document.createElement('div');
      item.className = 'prio-sec-item';
      item.style.setProperty('--stem-color', color);

      const top = document.createElement('div');
      top.className = 'prio-sec-top';

      const info = document.createElement('div');
      info.className = 'prio-sec-info';
      info.title = 'Clic para saltar a esta sección';
      info.innerHTML = `
        <span class="prio-sec-time">${formatTime(sec.startMs).slice(0, 5)}–${formatTime(sec.endMs).slice(0, 5)}</span>
        <span class="prio-sec-name">${sec.pattern || 'single'}</span>
      `;
      info.onclick = () => window.AudioEngine.seek(sec.startMs);

      const actions = document.createElement('div');
      actions.style.cssText = 'display:flex;gap:3px;';
      const applyBtn = document.createElement('button');
      applyBtn.className = 'btn btn-xs';
      applyBtn.textContent = '⟳';
      applyBtn.title = 'Regenerar solo este tramo';
      applyBtn.onclick = () => applySingleRefSection(sec);

      const delBtn = document.createElement('button');
      delBtn.className = 'btn btn-xs btn-danger';
      delBtn.textContent = '×';
      delBtn.title = 'Eliminar sección';
      delBtn.onclick = () => {
        refSections = refSections.filter(s => s.id !== sec.id);
        renderRefSections();
      };
      actions.appendChild(applyBtn);
      actions.appendChild(delBtn);
      top.appendChild(info);
      top.appendChild(actions);

      // Fila editable: Patrón, Dificultad, Snap
      const controls = document.createElement('div');
      controls.className = 'prio-sec-controls';

      const patSel = document.createElement('select');
      patSel.title = 'Patrón';
      for (const opt of STEM_PATTERN_OPTIONS) {
        const o = document.createElement('option');
        o.value = opt.value;
        o.textContent = opt.label.split(' (')[0];
        patSel.appendChild(o);
      }
      patSel.value = sec.pattern || 'stream';
      patSel.onchange = e => {
        sec.pattern = e.target.value;
        info.querySelector('.prio-sec-name').textContent = sec.pattern;
        item.style.setProperty('--stem-color', PAT_COLORS[sec.pattern] || '#38bdf8');
      };

      const diffSel = document.createElement('select');
      diffSel.title = 'Dificultad';
      for (const opt of STEM_DIFF_OPTIONS) {
        if (opt.value === 'auto') continue;
        const o = document.createElement('option');
        o.value = opt.value;
        o.textContent = opt.label;
        diffSel.appendChild(o);
      }
      diffSel.value = sec.difficulty || 'hard';
      diffSel.onchange = e => { sec.difficulty = e.target.value; };

      const snapSel = document.createElement('select');
      snapSel.title = 'Snap';
      for (const opt of STEM_SNAP_OPTIONS) {
        if (opt.value === 'auto') continue;
        const o = document.createElement('option');
        o.value = opt.value;
        o.textContent = opt.label;
        snapSel.appendChild(o);
      }
      snapSel.value = String(sec.snap || snap);
      snapSel.onchange = e => { sec.snap = e.target.value; };

      controls.appendChild(patSel);
      controls.appendChild(diffSel);
      controls.appendChild(snapSel);

      // Sensibilidad con el audio
      const sensValNum = sec.sensitivity ?? 1.0;
      const sensRow = document.createElement('div');
      sensRow.className = 'stem-sens-row';
      sensRow.innerHTML = `<span>Sens. audio</span><input type="range" min="0.4" max="2.0" step="0.1" value="${sensValNum}" /><strong>${sensValNum.toFixed(1)}×</strong>`;
      const sIn = sensRow.querySelector('input');
      const sLbl = sensRow.querySelector('strong');
      sIn.oninput = e => {
        sec.sensitivity = parseFloat(e.target.value);
        sLbl.textContent = sec.sensitivity.toFixed(1) + '×';
      };

      item.appendChild(top);
      item.appendChild(controls);
      item.appendChild(sensRow);
      list.appendChild(item);
    }
  }

  // === RENDER DE DANS (4 SLOTS .OSZ) ===
  function renderDanSlots() {
    const list = el('danSlotList');
    if (!list || !window.DanBuilder) return;
    list.innerHTML = '';

    const sfxInfo = window.DanBuilder.getSfxInfo();
    const sfxBadge = el('danSfxBadge');
    if (sfxBadge) sfxBadge.textContent = sfxInfo.name;

    const slots = window.DanBuilder.getSlots();
    for (let i = 0; i < slots.length; i++) {
      const s = slots[i];
      const card = document.createElement('div');
      card.className = 'dan-slot-card' + (s ? '' : ' empty');

      const head = document.createElement('div');
      head.className = 'dan-slot-head';

      const left = document.createElement('div');
      left.style.cssText = 'display:flex;align-items:center;gap:5px;';
      left.innerHTML = `<span class="dan-pos-badge">#${i + 1}</span>`;

      const posSel = document.createElement('select');
      posSel.title = 'Cambiar posición en el Dan';
      posSel.style.cssText = 'background:var(--bg);color:var(--text);border:1px solid var(--border);border-radius:4px;padding:1px 3px;font-size:10px;';
      for (let p = 0; p < slots.length; p++) {
        const opt = document.createElement('option');
        opt.value = p;
        opt.textContent = `Pos ${p + 1}`;
        if (p === i) opt.selected = true;
        posSel.appendChild(opt);
      }
      posSel.onchange = e => {
        const target = parseInt(e.target.value, 10);
        window.DanBuilder.moveSlot(i, target);
        renderDanSlots();
      };
      left.appendChild(posSel);

      const right = document.createElement('div');
      right.style.cssText = 'display:flex;gap:3px;';

      const loadLbl = document.createElement('label');
      loadLbl.className = 'btn btn-xs';
      loadLbl.textContent = s ? 'Cambiar' : 'Cargar .osz';
      const fi = document.createElement('input');
      fi.type = 'file';
      fi.accept = '.osz';
      fi.hidden = true;
      fi.onchange = async e => {
        const file = e.target.files[0];
        if (!file) return;
        try {
          showToast(`Cargando ${file.name} en posición #${i + 1}...`);
          await window.DanBuilder.loadOszIntoSlot(i, file);
          renderDanSlots();
          showToast(`Cargado en #${i + 1}: ${file.name}`);
        } catch (err) {
          console.error(err);
          showToast(err.message || `Error cargando ${file.name}`, 4000);
        }
        e.target.value = '';
      };
      loadLbl.appendChild(fi);
      right.appendChild(loadLbl);

      if (s) {
        const delBtn = document.createElement('button');
        delBtn.className = 'btn btn-xs btn-danger';
        delBtn.textContent = '×';
        delBtn.title = 'Quitar mapa de esta posición';
        delBtn.onclick = () => {
          window.DanBuilder.clearSlot(i);
          renderDanSlots();
        };
        right.appendChild(delBtn);
      }

      head.appendChild(left);
      head.appendChild(right);
      card.appendChild(head);

      if (s) {
        const cur = s.maps[s.selectedIdx] || s.maps[0];
        const metaLine = document.createElement('div');
        metaLine.className = 'dan-slot-meta ok';
        metaLine.textContent = `${cur.meta.artist} - ${cur.meta.title} (${cur.meta.bpm} BPM · ${cur.notes.length} notas)`;
        card.appendChild(metaLine);

        const diffSel = document.createElement('select');
        diffSel.className = 'stem-full-select';
        diffSel.title = 'Elegir dificultad de este .osz';
        s.maps.forEach((m, idx) => {
          const o = document.createElement('option');
          o.value = idx;
          o.textContent = `${m.meta.version} (${m.meta.keys}K · ${m.notes.length} notas)`;
          if (idx === s.selectedIdx) o.selected = true;
          diffSel.appendChild(o);
        });
        diffSel.onchange = e => {
          window.DanBuilder.setSlotDiff(i, parseInt(e.target.value, 10));
          renderDanSlots();
        };
        card.appendChild(diffSel);
      } else {
        const emptyLine = document.createElement('div');
        emptyLine.className = 'dan-slot-meta';
        emptyLine.textContent = 'Vacío — carga un .osz para esta posición';
        card.appendChild(emptyLine);
      }

      list.appendChild(card);
    }
  }

  function renderRefs() {
    const list = el('refList');
    list.innerHTML = '';
    const activeObj = references.find(r => r.id === activeRefId);
    el('activeRefBox').innerHTML = activeObj
      ? `Referencia activa: <strong>${activeObj.name}</strong> (${activeObj.styleTag})`
      : 'Referencia activa: <strong>Ninguna</strong>';

    for (const ref of references) {
      const card = document.createElement('div');
      card.className = 'ref-card' + (ref.id === activeRefId ? ' selected' : '');
      const cd = ref.chordDist || { 1: 1, 2: 0, 3: 0, 4: 0 };
      const p1 = Math.round((cd[1] || 0) * 100);
      const p2 = Math.round((cd[2] || 0) * 100);
      const p3 = Math.round((cd[3] || 0) * 100);
      const p4 = Math.round((cd[4] || 0) * 100);

      card.innerHTML = `
        <div class="ref-title">${ref.name}</div>
        <div class="ref-sub">${ref.bpm} BPM · ${ref.totalNotes} notas · ${ref.styleTag}</div>
        <div class="bar-row" title="Distribución de acordes">
          <div class="bar-1" style="width:${p1}%"></div>
          <div class="bar-2" style="width:${p2}%"></div>
          <div class="bar-3" style="width:${p3}%"></div>
          <div class="bar-4" style="width:${p4}%"></div>
        </div>
        <div class="ref-legend">
          <span>1:${p1}% 2:${p2}% 3:${p3}%</span>
          <span>LN: ${Math.round((ref.lnRatio || 0) * 100)}%</span>
        </div>
        <div class="ref-sub">${ref.notesPreview || ''}</div>
      `;

      const row = document.createElement('div');
      row.className = 'btn-row';
      row.style.marginTop = '4px';
      row.style.marginBottom = '0';

      const useBtn = document.createElement('button');
      useBtn.className = 'btn btn-xs btn-primary';
      useBtn.textContent = ref.id === activeRefId ? '✓ Estilo activo' : 'Usar estilo';
      useBtn.onclick = () => {
        activeRefId = ref.id;
        el('genStyle').value = 'reference';
        renderRefs();
        showToast(`Estilo de "${ref.version}" seleccionado`);
      };
      row.appendChild(useBtn);

      if (refRawNotesById[ref.id]) {
        const loadBtn = document.createElement('button');
        loadBtn.className = 'btn btn-xs';
        loadBtn.textContent = 'Cargar notas';
        loadBtn.onclick = () => {
          pushUndo();
          const parsed = refRawNotesById[ref.id];
          notes = parsed.notes.map(n => ({ ...n }));
          bpm = parsed.meta.bpm;
          offset = parsed.meta.offset;
          syncTimingInputs();
          el('metaTitle').value = parsed.meta.title;
          el('metaArtist').value = parsed.meta.artist;
          el('metaVersion').value = parsed.meta.version;
          updateStats();
          showToast(`Notas de "${parsed.meta.version}" cargadas en el editor`);
        };
        row.appendChild(loadBtn);

        const remixBtn = document.createElement('button');
        remixBtn.className = 'btn btn-xs btn-accent';
        remixBtn.textContent = '✨ Crear nuevo';
        remixBtn.title = 'Extrae audio/fondo/BPM/offset y genera un mapa completamente nuevo respetando las secciones de esta dificultad';
        remixBtn.onclick = () => remixFromParsedOszMap(refRawNotesById[ref.id]);
        row.appendChild(remixBtn);

        if (Array.isArray(ref.sections) && ref.sections.length > 0) {
          const secBtn = document.createElement('button');
          secBtn.className = 'btn btn-xs';
          secBtn.textContent = `🗂 Secciones (${ref.sections.length})`;
          secBtn.title = 'Cargar las secciones detectadas de este .osz aquí mismo en Refs (no requiere stems)';
          secBtn.onclick = () => {
            activeRefId = ref.id;
            refSections = ref.sections.map(s => ({ ...s, sensitivity: s.sensitivity ?? 1.0 }));
            renderRefSections();
            showToast(`${refSections.length} secciones cargadas de "${ref.version}"`);
          };
          row.appendChild(secBtn);
        }
      }

      card.appendChild(row);
      list.appendChild(card);
    }
  }

  function dedupeNotes() {
    const map = new Map();
    for (const n of notes) {
      const key = `${n.col}_${Math.round(n.time)}`;
      if (!map.has(key) || (n.endTime && !map.get(key).endTime)) {
        map.set(key, n);
      }
    }
    notes = Array.from(map.values()).sort((a, b) => a.time - b.time || a.col - b.col);
  }

  // === LAYOUT DEL CANVAS ===
  function getPlayfieldGeom() {
    const w = editorCanvas.clientWidth;
    const h = editorCanvas.clientHeight;
    const pfW = Math.min(340, Math.max(220, w * 0.48));
    const laneW = pfW / 4;
    const pfX = Math.floor((w - pfW) / 2);
    const judgeY = downscroll ? Math.floor(h * 0.80) : Math.floor(h * 0.20);
    return { w, h, pfX, pfW, laneW, judgeY };
  }

  function timeToY(tMs, nowMs, judgeY) {
    const dtSec = (tMs - nowMs) / 1000;
    return downscroll ? (judgeY - dtSec * pxPerSec) : (judgeY + dtSec * pxPerSec);
  }

  function yToTime(y, nowMs, judgeY) {
    const dy = downscroll ? (judgeY - y) : (y - judgeY);
    return nowMs + (dy / pxPerSec) * 1000;
  }

  function resizeCanvases() {
    const dpr = window.devicePixelRatio || 1;
    for (const cv of [editorCanvas, seekCanvas]) {
      const rect = cv.parentElement.getBoundingClientRect();
      const cw = Math.max(10, Math.floor(rect.width - (cv === seekCanvas ? 20 : 0)));
      const ch = Math.max(10, Math.floor(rect.height - (cv === seekCanvas ? 8 : 0)));
      if (cv.width !== cw * dpr || cv.height !== ch * dpr) {
        cv.width = cw * dpr;
        cv.height = ch * dpr;
        cv.style.width = cw + 'px';
        cv.style.height = ch + 'px';
      }
      cv.getContext('2d').setTransform(dpr, 0, 0, dpr, 0, 0);
    }
  }

  // === LOOP PRINCIPAL DE RENDER + HITSOUNDS ===
  function renderLoop() {
    resizeCanvases();
    const nowMs = window.AudioEngine.getCurrentTimeMs();
    const isPlaying = window.AudioEngine.getIsPlaying();
    const durMs = window.AudioEngine.getDurationMs();

    el('timeDisplay').textContent = `${formatTime(nowMs)} / ${formatTime(durMs)}`;

    // Disparar metrónomo y hitsounds al reproducir
    if (isPlaying && nowMs > lastPlayheadMs) {
      if (el('chkMetronome').checked) {
        const beatMs = getBeatMs();
        const currBeat = Math.floor((nowMs - offset) / beatMs);
        if (currBeat !== lastBeatIndex && nowMs >= offset) {
          lastBeatIndex = currBeat;
          window.AudioEngine.playTick(currBeat % 4 === 0 ? 'downbeat' : 'beat');
        }
      }
      if (el('chkHitsound').checked) {
        for (const n of notes) {
          if (n.time > lastPlayheadMs && n.time <= nowMs) {
            window.AudioEngine.playTick('hit');
            break;
          }
        }
      }
    } else if (!isPlaying) {
      lastBeatIndex = Math.floor((nowMs - offset) / getBeatMs());
    }
    lastPlayheadMs = nowMs;

    drawEditor(nowMs);
    drawSeekbar(nowMs, durMs);
    requestAnimationFrame(renderLoop);
  }

  function drawEditor(nowMs) {
    const g = getPlayfieldGeom();
    ectx.clearRect(0, 0, g.w, g.h);

    // 1. Fondo del playfield
    ectx.fillStyle = '#080a0f';
    ectx.fillRect(g.pfX, 0, g.pfW, g.h);

    // 2. Waveform a los lados del playfield
    const peaks = window.AudioEngine.getPeaks();
    if (peaks) {
      const hopMs = window.AudioEngine.getHopSec() * 1000;
      const minVis = Math.max(0, yToTime(downscroll ? g.h : 0, nowMs, g.judgeY) - 100);
      const maxVis = yToTime(downscroll ? 0 : g.h, nowMs, g.judgeY) + 100;
      const i0 = Math.max(0, Math.floor(minVis / hopMs));
      const i1 = Math.min(peaks.length - 1, Math.ceil(maxVis / hopMs));
      const waveW = Math.min(72, Math.max(24, (g.pfX - 18)));

      ectx.fillStyle = 'rgba(56, 189, 248, 0.22)';
      for (let i = i0; i <= i1; i++) {
        const y = timeToY(i * hopMs, nowMs, g.judgeY);
        const amp = peaks[i] * waveW;
        // Izquierda
        ectx.fillRect(g.pfX - 8 - amp, y, amp, 2);
        // Derecha
        ectx.fillRect(g.pfX + g.pfW + 8, y, amp, 2);
      }
    }

    // 3. Rejilla musical (snap)
    const beatMs = getBeatMs();
    const stepMs = beatMs / snap;
    const tTop = yToTime(0, nowMs, g.judgeY);
    const tBot = yToTime(g.h, nowMs, g.judgeY);
    const minT = Math.min(tTop, tBot) - stepMs;
    const maxT = Math.max(tTop, tBot) + stepMs;

    const firstStep = Math.floor((minT - offset) / stepMs);
    const lastStep = Math.ceil((maxT - offset) / stepMs);
    for (let s = firstStep; s <= lastStep; s++) {
      const t = offset + s * stepMs;
      if (t < 0) continue;
      const y = timeToY(t, nowMs, g.judgeY);
      const mod = ((s % snap) + snap) % snap;
      const isMeasure = s % (snap * 4) === 0;

      if (isMeasure) {
        ectx.strokeStyle = 'rgba(255, 255, 255, 0.65)';
        ectx.lineWidth = 2;
      } else if (mod === 0) {
        ectx.strokeStyle = 'rgba(255, 255, 255, 0.30)';
        ectx.lineWidth = 1.2;
      } else if (snap % 2 === 0 && mod === snap / 2) {
        ectx.strokeStyle = 'rgba(248, 113, 113, 0.35)';
        ectx.lineWidth = 1;
      } else if (snap % 3 === 0) {
        ectx.strokeStyle = 'rgba(167, 139, 250, 0.28)';
        ectx.lineWidth = 1;
      } else {
        ectx.strokeStyle = 'rgba(56, 189, 248, 0.22)';
        ectx.lineWidth = 1;
      }

      ectx.beginPath();
      ectx.moveTo(g.pfX, y);
      ectx.lineTo(g.pfX + g.pfW, y);
      ectx.stroke();

      if (mod === 0) {
        ectx.fillStyle = 'rgba(139,147,173,0.65)';
        ectx.font = '10px ui-monospace, monospace';
        ectx.fillText(`B${Math.floor(s / snap)}`, g.pfX + g.pfW + 6, y + 3);
      }
    }

    // 4. Líneas divisorias de carriles y highlight de teclas
    for (let c = 0; c < 4; c++) {
      if (activeKeys.has(c)) {
        const grad = ectx.createLinearGradient(0, g.judgeY, 0, downscroll ? g.judgeY - 120 : g.judgeY + 120);
        grad.addColorStop(0, c === 0 || c === 3 ? 'rgba(255,255,255,0.22)' : 'rgba(56,189,248,0.26)');
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        ectx.fillStyle = grad;
        const y0 = downscroll ? g.judgeY - 120 : g.judgeY;
        ectx.fillRect(g.pfX + c * g.laneW, y0, g.laneW, 120);
      }
      if (c > 0) {
        ectx.strokeStyle = '#1f2536';
        ectx.lineWidth = 1;
        ectx.beginPath();
        ectx.moveTo(g.pfX + c * g.laneW, 0);
        ectx.lineTo(g.pfX + c * g.laneW, g.h);
        ectx.stroke();
      }
    }

    // Bordes exteriores
    ectx.strokeStyle = '#38415c';
    ectx.lineWidth = 2;
    ectx.strokeRect(g.pfX, 0, g.pfW, g.h);

    // 5. Línea de juicio (receptor)
    ectx.fillStyle = 'rgba(56, 189, 248, 0.16)';
    ectx.fillRect(g.pfX, g.judgeY - 8, g.pfW, 16);
    ectx.strokeStyle = '#38bdf8';
    ectx.lineWidth = 2;
    ectx.beginPath();
    ectx.moveTo(g.pfX, g.judgeY);
    ectx.lineTo(g.pfX + g.pfW, g.judgeY);
    ectx.stroke();

    const keyLabels = ['D', 'F', 'J', 'K'];
    ectx.font = 'bold 11px sans-serif';
    ectx.textAlign = 'center';
    for (let c = 0; c < 4; c++) {
      ectx.fillStyle = activeKeys.has(c) ? '#fff' : '#8b93ad';
      ectx.fillText(keyLabels[c], g.pfX + (c + 0.5) * g.laneW, downscroll ? g.judgeY + 22 : g.judgeY - 14);
    }
    ectx.textAlign = 'left';

    // 6. Dibujar notas (rice + LN)
    const noteH = 14;
    for (const n of notes) {
      const tEnd = n.endTime || n.time;
      if (tEnd < minT || n.time > maxT) continue;
      const x = g.pfX + n.col * g.laneW + 4;
      const nw = g.laneW - 8;
      const yHead = timeToY(n.time, nowMs, g.judgeY);
      const isOuter = n.col === 0 || n.col === 3;
      const mainColor = isOuter ? '#f8fafc' : '#38bdf8';
      const bodyColor = isOuter ? 'rgba(248, 250, 252, 0.45)' : 'rgba(56, 189, 248, 0.45)';

      if (n.endTime && n.endTime > n.time + 20) {
        const yTail = timeToY(n.endTime, nowMs, g.judgeY);
        const top = Math.min(yHead, yTail);
        const bh = Math.abs(yTail - yHead);
        ectx.fillStyle = bodyColor;
        ectx.fillRect(x + 5, top, nw - 10, bh);
        ectx.fillStyle = mainColor;
        ectx.fillRect(x + 5, yTail - 3, nw - 10, 6);
      }

      ectx.fillStyle = mainColor;
      roundRect(ectx, x, yHead - noteH / 2, nw, noteH, 4);
      ectx.fill();
      ectx.fillStyle = 'rgba(0,0,0,0.2)';
      ectx.fillRect(x + 6, yHead - 1, nw - 12, 2);
    }

    // 7. Previsualización de LN mientras se arrastra
    if (draggingNote) {
      const x = g.pfX + draggingNote.col * g.laneW + 4;
      const nw = g.laneW - 8;
      const y1 = timeToY(draggingNote.startMs, nowMs, g.judgeY);
      const y2 = timeToY(draggingNote.currentMs, nowMs, g.judgeY);
      ectx.fillStyle = 'rgba(167, 139, 250, 0.45)';
      ectx.fillRect(x + 5, Math.min(y1, y2), nw - 10, Math.abs(y2 - y1));
      ectx.fillStyle = '#a78bfa';
      roundRect(ectx, x, y1 - 7, nw, 14, 4);
      ectx.fill();
    }
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  function drawSeekbar(nowMs, durMs) {
    const w = seekCanvas.clientWidth;
    const h = seekCanvas.clientHeight;
    sctx.clearRect(0, 0, w, h);
    sctx.fillStyle = '#0a0c12';
    sctx.fillRect(0, 0, w, h);

    const peaks = window.AudioEngine.getPeaks();
    if (peaks && durMs > 0) {
      sctx.fillStyle = 'rgba(56, 189, 248, 0.35)';
      for (let x = 0; x < w; x += 2) {
        const idx = Math.floor((x / w) * peaks.length);
        const amp = (peaks[idx] || 0) * (h * 0.85);
        sctx.fillRect(x, (h - amp) / 2, 1.5, amp);
      }
    }

    // Marcar densidad de notas
    const total = Math.max(durMs, notes.length ? notes[notes.length - 1].time + 2000 : 10000);
    sctx.fillStyle = 'rgba(167, 139, 250, 0.7)';
    for (let i = 0; i < notes.length; i += Math.max(1, Math.floor(notes.length / 400))) {
      const x = (notes[i].time / total) * w;
      sctx.fillRect(x, h - 6, 2, 6);
    }

    // Franja superior de secciones de prioridad definidas
    if (prioritySections.length > 0 && total > 0) {
      for (const sec of prioritySections) {
        const cfg = stemConfigs.find(c => c.id === sec.stemId);
        const x0 = Math.max(0, (sec.startMs / total) * w);
        const x1 = Math.min(w, (sec.endMs / total) * w);
        sctx.fillStyle = cfg ? cfg.color : '#38bdf8';
        sctx.globalAlpha = 0.6;
        sctx.fillRect(x0, 0, Math.max(2, x1 - x0), 4);
      }
      sctx.globalAlpha = 1.0;
    }

    // Franja inferior de stem dominante (si hay stems cargados)
    if (window.AudioEngine.hasAnyStem() && total > 0) {
      const colorMap = {};
      for (const c of stemConfigs) colorMap[c.id] = c.color;
      for (let x = 0; x < w; x += 4) {
        const t = (x / w) * total;
        const dom = window.AudioEngine.getDominantStemAt(t, stemConfigs, prioritySections);
        if (dom && colorMap[dom.id]) {
          sctx.fillStyle = colorMap[dom.id];
          sctx.fillRect(x, h - 4, 4, 4);
        }
      }
    }

    // Playhead
    const px = Math.max(0, Math.min(w, (nowMs / total) * w));
    sctx.fillStyle = '#ffffff';
    sctx.fillRect(px - 1, 0, 2, h);
  }

  // === INTERACCIÓN CON EL EDITOR ===
  editorCanvas.addEventListener('mousedown', e => {
    const rect = editorCanvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const g = getPlayfieldGeom();
    if (x < g.pfX || x > g.pfX + g.pfW) return;

    const col = Math.max(0, Math.min(3, Math.floor((x - g.pfX) / g.laneW)));
    const clickedMs = yToTime(y, window.AudioEngine.getCurrentTimeMs(), g.judgeY);
    if (clickedMs < 0) return;
    const snapped = snapTime(clickedMs);

    // Si ya hay una nota cerca en esa columna, borrarla
    const hitIdx = notes.findIndex(n => n.col === col && Math.abs(n.time - snapped) <= Math.max(25, getBeatMs() / (snap * 2)));
    if (hitIdx !== -1) {
      pushUndo();
      notes.splice(hitIdx, 1);
      updateStats();
      return;
    }

    draggingNote = { col, startMs: snapped, currentMs: snapped };
  });

  window.addEventListener('mousemove', e => {
    if (!draggingNote) return;
    const rect = editorCanvas.getBoundingClientRect();
    const y = e.clientY - rect.top;
    const g = getPlayfieldGeom();
    draggingNote.currentMs = snapTime(yToTime(y, window.AudioEngine.getCurrentTimeMs(), g.judgeY));
  });

  window.addEventListener('mouseup', () => {
    if (!draggingNote) return;
    pushUndo();
    const t0 = Math.min(draggingNote.startMs, draggingNote.currentMs);
    const t1 = Math.max(draggingNote.startMs, draggingNote.currentMs);
    const endTime = (t1 - t0 >= getBeatMs() / snap - 5 && t1 - t0 >= 80) ? t1 : null;
    notes.push({ time: t0, col: draggingNote.col, endTime });
    dedupeNotes();
    updateStats();
    draggingNote = null;
  });

  editorCanvas.addEventListener('wheel', e => {
    e.preventDefault();
    const dir = e.deltaY > 0 ? -1 : 1;
    const stepMs = (getBeatMs() / snap) * (e.shiftKey ? 4 : 1);
    const cur = window.AudioEngine.getCurrentTimeMs();
    window.AudioEngine.seek(Math.max(0, cur + dir * stepMs));
  }, { passive: false });

  seekCanvas.addEventListener('mousedown', e => {
    const rect = seekCanvas.getBoundingClientRect();
    const frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const total = Math.max(window.AudioEngine.getDurationMs(), notes.length ? notes[notes.length - 1].time + 2000 : 10000);
    window.AudioEngine.seek(frac * total);
  });

  // === ATAJOS Y GRABACIÓN D/F/J/K ===
  const keyToCol = { KeyD: 0, KeyF: 1, KeyJ: 2, KeyK: 3 };
  window.addEventListener('keydown', e => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
    if (e.code === 'Space') {
      e.preventDefault();
      togglePlay();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ') {
      e.preventDefault();
      undo();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.code === 'KeyY') {
      e.preventDefault();
      redo();
      return;
    }
    if (e.code in keyToCol && !e.repeat) {
      const col = keyToCol[e.code];
      activeKeys.add(col);
      if (el('chkRecMode').checked) {
        pushUndo();
        const t = snapTime(window.AudioEngine.getCurrentTimeMs());
        notes.push({ time: t, col, endTime: null });
        dedupeNotes();
        updateStats();
        window.AudioEngine.playTick('hit');
      }
    }
  });
  window.addEventListener('keyup', e => {
    if (e.code in keyToCol) activeKeys.delete(keyToCol[e.code]);
  });

  function togglePlay() {
    if (!window.AudioEngine.hasAudio()) {
      showToast('Carga un archivo de audio primero (.mp3/.ogg/.wav)');
      return;
    }
    if (window.AudioEngine.getIsPlaying()) {
      window.AudioEngine.pause();
      el('btnPlay').textContent = '▶ Play';
    } else {
      window.AudioEngine.play();
      el('btnPlay').textContent = '⏸ Pause';
    }
  }

  // === DRAG & DROP GLOBAL ===
  const dropOverlay = el('dropOverlay');
  window.addEventListener('dragover', e => {
    e.preventDefault();
    dropOverlay.classList.remove('hidden');
  });
  window.addEventListener('dragleave', e => {
    if (e.relatedTarget === null) dropOverlay.classList.add('hidden');
  });
  window.addEventListener('drop', async e => {
    e.preventDefault();
    dropOverlay.classList.add('hidden');
    const files = Array.from(e.dataTransfer.files || []);
    const refFiles = files.filter(f => /\.(osu|osz)$/i.test(f.name));
    const audioFiles = files.filter(f => /\.(mp3|ogg|wav|flac|m4a)$/i.test(f.name));
    if (audioFiles.length) {
      let loadedAsStem = false;
      for (const af of audioFiles) {
        const sid = guessStemId(af.name);
        if (sid && audioFiles.length > 1) {
          await handleStemFile(sid, af);
          loadedAsStem = true;
        }
      }
      if (loadedAsStem) {
        document.querySelector('.tab[data-tab="stems"]').click();
      } else {
        await handleAudioFile(audioFiles[0]);
      }
    }
    if (refFiles.length) await handleRefFiles(refFiles);
  });

  // === CONEXIÓN DE CONTROLES ===
  el('btnPlay').onclick = togglePlay;
  el('btnStop').onclick = () => {
    window.AudioEngine.stop();
    el('btnPlay').textContent = '▶ Play';
  };
  el('volSlider').oninput = e => window.AudioEngine.setVolume(parseFloat(e.target.value));
  el('zoomSlider').oninput = e => { pxPerSec = parseInt(e.target.value, 10); };
  el('btnDirection').onclick = () => {
    downscroll = !downscroll;
    el('btnDirection').textContent = downscroll ? '↓ Downscroll' : '↑ Upscroll';
  };

  el('btnUndo').onclick = undo;
  el('btnRedo').onclick = redo;

  el('audioInput').onchange = e => { if (e.target.files[0]) handleAudioFile(e.target.files[0]); };
  el('refInput').onchange = e => { if (e.target.files.length) handleRefFiles(e.target.files); };
  if (el('remixOszInput')) {
    el('remixOszInput').onchange = e => {
      if (e.target.files[0]) handleRemixOszFile(e.target.files[0]);
      e.target.value = '';
    };
  }

  el('bpmInput').onchange = e => { bpm = Math.max(20, Math.min(400, parseFloat(e.target.value) || 120)); syncTimingInputs(); };
  el('offsetInput').onchange = e => { offset = Math.round(parseFloat(e.target.value) || 0); syncTimingInputs(); };
  el('btnBpmHalf').onclick = () => { bpm = Math.round((bpm / 2) * 100) / 100; syncTimingInputs(); };
  el('btnBpmDouble').onclick = () => { bpm = Math.round((bpm * 2) * 100) / 100; syncTimingInputs(); };
  el('btnOffMinus').onclick = () => { offset -= 5; syncTimingInputs(); };
  el('btnOffPlus').onclick = () => { offset += 5; syncTimingInputs(); };
  if (el('btnAutoTiming')) {
    el('btnAutoTiming').onclick = () => {
      if (!window.AudioEngine.hasAudio() && !window.AudioEngine.hasAnyStem()) {
        showToast('Carga un audio o stem primero.');
        return;
      }
      const res = window.AudioEngine.redetectTiming(true);
      bpm = res.bpm;
      offset = res.offset;
      syncTimingInputs();
      const srcLabel = res.source === 'drums' ? ' (desde Drums)' : ' (desde canción)';
      showToast(`Sync recalculado${srcLabel}: ${bpm} BPM, Offset ${offset} ms`);
    };
  }

  el('btnTapBpm').onclick = () => {
    const now = performance.now();
    if (tapTimes.length && now - tapTimes[tapTimes.length - 1] > 2000) tapTimes = [];
    tapTimes.push(now);
    if (tapTimes.length >= 3) {
      const diffs = [];
      for (let i = 1; i < tapTimes.length; i++) diffs.push(tapTimes[i] - tapTimes[i - 1]);
      const avg = diffs.reduce((a, b) => a + b, 0) / diffs.length;
      bpm = Math.round((60000 / avg) * 10) / 10;
      syncTimingInputs();
    }
  };

  function getGenOptions(startMs, endMs) {
    const lnRaw = parseInt(el('lnRateSlider').value, 10);
    return {
      bpm,
      offset,
      startMs,
      endMs,
      snap,
      difficulty: el('genDiff').value,
      style: el('genStyle').value,
      lnRateOverride: lnRaw < 0 ? null : lnRaw / 100,
      antiJack: el('chkAntiJack').checked,
      refProfile: references.find(r => r.id === activeRefId) || null
    };
  }

  el('btnGenFull').onclick = () => {
    const dur = window.AudioEngine.getDurationMs();
    const endMs = dur > 1000 ? dur - 500 : 30000;
    pushUndo();
    notes = window.MapGenerator.generate(getGenOptions(Math.max(0, offset), endMs));
    updateStats();
    showToast(`Mapa generado: ${notes.length} notas (${el('genDiff').value})`);
  };

  el('btnGenSection').onclick = () => {
    const startMs = snapTime(window.AudioEngine.getCurrentTimeMs());
    const endMs = startMs + getBeatMs() * 16; // 4 compases
    pushUndo();
    notes = notes.filter(n => n.time < startMs || n.time >= endMs);
    notes.push(...window.MapGenerator.generate(getGenOptions(startMs, endMs)));
    dedupeNotes();
    updateStats();
    showToast('4 compases generados desde el cursor');
  };

  el('btnMirror').onclick = () => {
    pushUndo();
    notes = notes.map(n => ({ ...n, col: 3 - n.col }));
    showToast('Mapa espejado horizontalmente');
  };

  el('btnClear').onclick = () => {
    if (!notes.length) return;
    pushUndo();
    notes = [];
    updateStats();
    showToast('Notas limpiadas');
  };

  // === EXPORTAR .osu / .osz ===
  function triggerDownload(blob, fileName) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  el('btnExportOsu').onclick = () => {
    if (!notes.length) { showToast('No hay notas para exportar.'); return; }
    const meta = readMeta();
    const content = window.OsuIO.exportOsu(notes, meta);
    const safeName = `${meta.artist} - ${meta.title} (${meta.creator}) [${meta.version}].osu`.replace(/[\\/:*?"<>|]/g, '_');
    triggerDownload(new Blob([content], { type: 'text/plain;charset=utf-8' }), safeName);
    showToast(`Exportado: ${safeName}`);
  };

  el('btnExportOsz').onclick = () => {
    if (!notes.length) { showToast('No hay notas para exportar.'); return; }
    const exportAudio = window.AudioEngine.getExportAudio();
    if (!exportAudio) {
      showToast('Carga la canción completa (.mp3/.ogg/.wav) antes de exportar el .osz.', 4000);
      return;
    }

    const extMatch = (exportAudio.fileName || '').match(/\.(mp3|ogg|wav|flac|m4a)$/i);
    const ext = extMatch ? extMatch[1].toLowerCase() : 'mp3';
    // Usar nombre limpio ASCII dentro del .osz para máxima compatibilidad con osu!
    const cleanAudioName = `audio.${ext}`;

    const meta = {
      ...readMeta(),
      audioFilename: cleanAudioName,
      bgFilename: extractedBg ? extractedBg.name : null
    };
    const osuText = window.OsuIO.exportOsu(notes, meta);
    const safeOsuName = `${meta.artist} - ${meta.title} (${meta.creator}) [${meta.version}].osu`.replace(/[\\/:*?"<>|]/g, '_');

    const files = [
      { name: safeOsuName, data: new TextEncoder().encode(osuText) },
      { name: cleanAudioName, data: exportAudio.bytes }
    ];
    if (extractedBg && extractedBg.bytes) {
      files.push({ name: extractedBg.name, data: extractedBg.bytes });
    }
    const zipBlob = window.OsuIO.buildZipBlob(files);
    const safeOszName = `${meta.artist} - ${meta.title}.osz`.replace(/[\\/:*?"<>|]/g, '_');
    triggerDownload(zipBlob, safeOszName);

    const mb = (exportAudio.bytes.length / (1024 * 1024)).toFixed(2);
    const bgInfo = extractedBg ? ' + fondo' : '';
    if (exportAudio.isMaster) {
      showToast(`Exportado .osz con audio${bgInfo} (${cleanAudioName}, ${mb} MB): ${safeOszName}`, 3500);
    } else {
      showToast(`⚠ Exportado .osz usando stem "${exportAudio.fileName}"${bgInfo} (${mb} MB).`, 4500);
    }
  };

  // === CONTROLES SINCRONIZADOS DE STEMS ===
  el('stemMasterInput').onchange = e => { if (e.target.files[0]) handleAudioFile(e.target.files[0]); };

  el('stemBpmInput').onchange = e => {
    bpm = Math.max(20, Math.min(400, parseFloat(e.target.value) || 120));
    syncTimingInputs();
  };
  el('stemOffsetInput').onchange = e => {
    offset = Math.round(parseFloat(e.target.value) || 0);
    syncTimingInputs();
  };

  el('genDiff').onchange = e => { el('stemGenDiff').value = e.target.value; };
  el('stemGenDiff').onchange = e => { el('genDiff').value = e.target.value; };

  const syncSnap = val => {
    snap = parseInt(val, 10) || 4;
    el('genSnap').value = snap;
    el('stemGenSnap').value = snap;
  };
  el('genSnap').onchange = e => syncSnap(e.target.value);
  el('stemGenSnap').onchange = e => syncSnap(e.target.value);

  const syncLnRate = val => {
    const v = parseInt(val, 10);
    const label = v < 0 ? 'Auto' : `${v}%`;
    el('lnRateSlider').value = v;
    el('stemLnRateSlider').value = v;
    el('lnRateLabel').textContent = label;
    el('stemLnRateLabel').textContent = label;
  };
  el('lnRateSlider').oninput = e => syncLnRate(e.target.value);
  el('stemLnRateSlider').oninput = e => syncLnRate(e.target.value);

  el('chkAntiJack').onchange = e => { el('stemChkAntiJack').checked = e.target.checked; };
  el('stemChkAntiJack').onchange = e => { el('chkAntiJack').checked = e.target.checked; };

  // === TABS & FILTROS ===
  document.querySelectorAll('.tab').forEach(tab => {
    tab.onclick = () => {
      document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
      document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
      tab.classList.add('active');
      el('tab-' + tab.dataset.tab).classList.add('active');
    };
  });
  el('patCatFilter').onchange = renderPatterns;
  el('chkPatMirror').onchange = renderPatterns;

  // Controles de prioridad por secciones
  if (el('btnAutoSections')) {
    el('btnAutoSections').onclick = () => {
      if (!window.AudioEngine.hasAnyStem()) {
        showToast('Carga al menos un stem (Drums, Vocals, Bass o Melodía) primero.');
        return;
      }
      const dur = Math.max(window.AudioEngine.getDurationMs(), window.AudioEngine.getMaxStemDurationMs());
      const detected = window.AudioEngine.autoDetectSections(stemConfigs, bpm, offset, dur);
      if (detected.length === 0) {
        showToast('No se pudieron detectar secciones en los stems.');
        return;
      }
      prioritySections = detected;
      renderPrioritySections();
      showToast(`✨ ${detected.length} sección(es) detectada(s) automáticamente según la canción`, 3500);
    };
  }

  el('btnSecMarkStart').onclick = () => {
    el('secStartInput').value = (window.AudioEngine.getCurrentTimeMs() / 1000).toFixed(1);
  };
  el('btnSecMarkEnd').onclick = () => {
    el('secEndInput').value = (window.AudioEngine.getCurrentTimeMs() / 1000).toFixed(1);
  };
  el('btnAddPrioritySec').onclick = () => {
    const startSec = parseFloat(el('secStartInput').value);
    const endSec = parseFloat(el('secEndInput').value);
    if (Number.isNaN(startSec) || Number.isNaN(endSec) || endSec <= startSec) {
      showToast('El tiempo de fin debe ser mayor que el de inicio.');
      return;
    }
    const stemId = el('secStemSelect').value;
    const boost = parseFloat(el('secBoostSelect').value) || 2.5;
    const patOverride = el('secPatternSelect') ? el('secPatternSelect').value : 'auto';
    const sec = {
      id: 'sec_' + Date.now() + '_' + Math.floor(Math.random() * 1000),
      startMs: Math.round(startSec * 1000),
      endMs: Math.round(endSec * 1000),
      stemId,
      boost,
      pattern: patOverride === 'auto' ? null : patOverride
    };
    prioritySections.push(sec);
    // Preparar el siguiente tramo automáticamente desde el fin actual
    el('secStartInput').value = endSec.toFixed(1);
    el('secEndInput').value = (endSec + 30).toFixed(1);
    renderPrioritySections();

    // Si ya hay stems cargados y notas en el mapa, aplicar el cambio inmediatamente en ese tramo
    if (window.AudioEngine.hasAnyStem() && notes.length > 0) {
      const lnRaw = parseInt(el('stemLnRateSlider').value, 10);
      pushUndo();
      notes = notes.filter(n => n.time < sec.startMs || n.time >= sec.endMs);
      notes.push(...window.MapGenerator.generateFromStems({
        bpm,
        offset,
        startMs: sec.startMs,
        endMs: sec.endMs,
        snap,
        difficulty: el('stemGenDiff').value,
        stemConfigs,
        prioritySections,
        lnRateOverride: lnRaw < 0 ? null : lnRaw / 100,
        antiJack: el('stemChkAntiJack').checked
      }));
      dedupeNotes();
      updateStats();
      window.AudioEngine.seek(sec.startMs);
      showToast(`Sección aplicada en ${startSec.toFixed(1)}s–${endSec.toFixed(1)}s (${stemId}${sec.pattern ? ' · ' + sec.pattern : ''})`);
    } else {
      showToast(`Sección añadida: ${startSec.toFixed(1)}s–${endSec.toFixed(1)}s (${stemId} ${boost >= 3 ? 'FORZADO' : boost + '×'})`);
    }
  };

  el('btnGenStemsFull').onclick = () => {
    if (!window.AudioEngine.hasAnyStem()) {
      showToast('Carga al menos un stem (Drums, Vocals, Bass o Melodía) primero.');
      return;
    }
    const dur = Math.max(window.AudioEngine.getDurationMs(), window.AudioEngine.getMaxStemDurationMs());
    const endMs = dur > 1000 ? dur - 500 : 30000;
    const lnRaw = parseInt(el('stemLnRateSlider').value, 10);
    pushUndo();
    notes = window.MapGenerator.generateFromStems({
      bpm,
      offset,
      startMs: Math.max(0, offset),
      endMs,
      snap,
      difficulty: el('stemGenDiff').value,
      stemConfigs,
      prioritySections,
      lnRateOverride: lnRaw < 0 ? null : lnRaw / 100,
      antiJack: el('stemChkAntiJack').checked
    });
    updateStats();
    showToast(`Mapa generado desde Stems: ${notes.length} notas (${el('stemGenDiff').value})`);
  };

  el('btnGenStemsSection').onclick = () => {
    if (!window.AudioEngine.hasAnyStem()) {
      showToast('Carga al menos un stem primero.');
      return;
    }
    const startMs = snapTime(window.AudioEngine.getCurrentTimeMs());
    const endMs = startMs + getBeatMs() * 16;
    const lnRaw = parseInt(el('stemLnRateSlider').value, 10);
    pushUndo();
    notes = notes.filter(n => n.time < startMs || n.time >= endMs);
    notes.push(...window.MapGenerator.generateFromStems({
      bpm,
      offset,
      startMs,
      endMs,
      snap,
      difficulty: el('stemGenDiff').value,
      stemConfigs,
      prioritySections,
      lnRateOverride: lnRaw < 0 ? null : lnRaw / 100,
      antiJack: el('stemChkAntiJack').checked
    }));
    dedupeNotes();
    updateStats();
    showToast(`4 compases generados desde Stems (${el('stemGenDiff').value})`);
  };

  if (el('btnRegenFromRefSecs')) {
    el('btnRegenFromRefSecs').onclick = () => {
      if (refSections.length === 0) return;
      const activeRef = references.find(r => r.id === activeRefId) || {};
      const dur = window.AudioEngine.getDurationMs();
      const lastSecEnd = refSections[refSections.length - 1].endMs;
      const endMs = dur > 1000 ? dur - 500 : Math.max(30000, lastSecEnd);
      pushUndo();
      notes = window.MapGenerator.generateFromReference({
        refProfile: { ...activeRef, sections: refSections },
        bpm,
        offset,
        startMs: Math.max(0, offset),
        endMs,
        snap,
        snapOverride: false,
        antiJack: el('chkAntiJack').checked
      });
      updateStats();
      showToast(`Mapa regenerado con ${refSections.length} secciones (${notes.length} notas)`);
    };
  }

  // === CONTROLES DEL CREADOR DE DANS ===
  if (el('btnDanPreviewSfx')) {
    el('btnDanPreviewSfx').onclick = () => {
      window.DanBuilder.previewSfx(msg => showToast(msg, 4500));
    };
  }
  if (el('danCustomSfxInput')) {
    el('danCustomSfxInput').onchange = async e => {
      const file = e.target.files[0];
      if (!file) return;
      try {
        const res = await window.DanBuilder.loadCustomSfx(file);
        renderDanSlots();
        showToast(`Sonido de transición cargado: ${res.name}`);
      } catch (err) {
        showToast(err.message || 'No se pudo cargar ese sonido.', 4500);
      }
      e.target.value = '';
    };
  }
  if (el('btnDanResetSfx')) {
    el('btnDanResetSfx').onclick = () => {
      window.DanBuilder.resetSfxToDefault();
      renderDanSlots();
      showToast('Sonido restaurado al efecto por defecto.');
    };
  }

  function readDanOptions() {
    return {
      danTitle: (el('danTitleInput').value || '').trim() || 'My Dan Course',
      danArtist: 'Various Artists',
      danVersion: (el('danVersionInput').value || '').trim() || 'Dan 4K',
      danCreator: el('metaCreator').value.trim() || 'ManiaForge',
      sampleRate: parseInt(el('danSampleRate').value, 10) || 32000,
      hp: parseFloat(el('danHpInput').value) || 8,
      od: parseFloat(el('danOdInput').value) || 8
    };
  }

  if (el('btnExportDanOsz')) {
    el('btnExportDanOsz').onclick = async () => {
      const btn = el('btnExportDanOsz');
      btn.disabled = true;
      try {
        const res = await window.DanBuilder.buildDanCourse(
          readDanOptions(),
          msg => showToast(msg, 6000)
        );
        triggerDownload(res.oszBlob, res.safeOszName);
        showToast(`🏆 Dan exportado: ${res.safeOszName} (${res.notes.length} notas · ${res.audioSizeMb} MB)`, 5000);
      } catch (err) {
        console.error(err);
        showToast(err.message || 'No se pudo exportar el Dan.', 4500);
      } finally {
        btn.disabled = false;
      }
    };
  }

  if (el('btnPreviewDanEditor')) {
    el('btnPreviewDanEditor').onclick = async () => {
      const btn = el('btnPreviewDanEditor');
      btn.disabled = true;
      try {
        const res = await window.DanBuilder.buildDanCourse(
          readDanOptions(),
          msg => showToast(msg, 6000)
        );
        await window.AudioEngine.loadBytes(res.wavBytes, 'audio.wav');
        pushUndo();
        notes = res.notes;
        bpm = res.meta.bpm;
        offset = res.meta.offset;
        syncTimingInputs();
        updateMasterBadges();
        el('metaTitle').value = res.meta.title;
        el('metaArtist').value = res.meta.artist;
        el('metaVersion').value = res.meta.version;
        updateStats();
        window.AudioEngine.seek(0);
        showToast(`🏆 Dan cargado en el editor (${notes.length} notas · ${formatTime(res.totalDurationMs).slice(0, 5)})`, 4500);
      } catch (err) {
        console.error(err);
        showToast(err.message || 'No se pudo cargar el Dan en el editor.', 4500);
      } finally {
        btn.disabled = false;
      }
    };
  }

  // === INICIALIZACIÓN ===
  renderPatterns();
  renderStems();
  renderPrioritySections();
  renderRefSections();
  renderDanSlots();
  renderRefs();
  updateMasterBadges();
  updateStats();
  requestAnimationFrame(renderLoop);
})();
