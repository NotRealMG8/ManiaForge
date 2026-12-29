// Biblioteca de patrones 4K basada en "VSRG Pattern Glossary - Rev. 4"
// Cada fila es un paso rítmico (división de tiempo relativa al snap elegido):
// - array de columnas (0..3) para notas normales (rice)
// - objeto { col, len } para Long Notes (LN), donde len está en pasos
//   o un objeto { cols: [...], lns: [{col, len}], offset?: 0.5 } para casos especiales (flam/inverse)

window.VSRG_PATTERNS = [
  // === STREAMS ===
  {
    id: 'single_stream',
    name: 'Single Stream',
    category: 'Streams',
    desc: 'Flujo continuo de notas individuales sin acordes.',
    defaultSnap: 4,
    rows: [
      [0], [1], [2], [3],
      [2], [1], [0], [2],
      [3], [1], [2], [0],
      [1], [3], [2], [1]
    ]
  },
  {
    id: 'light_jumpstream',
    name: 'Light Jumpstream',
    category: 'Streams',
    desc: 'Stream con jumps (dobles) en los tiempos fuertes (cada 4 pasos).',
    defaultSnap: 4,
    rows: [
      [0, 2], [1], [3], [1],
      [0, 3], [2], [1], [3],
      [1, 3], [0], [2], [0],
      [0, 2], [3], [1], [2]
    ]
  },
  {
    id: 'dense_jumpstream',
    name: 'Dense Jumpstream',
    category: 'Streams',
    desc: 'Stream con jumps frecuentes (cada 2 pasos).',
    defaultSnap: 4,
    rows: [
      [0, 2], [1], [1, 3], [0],
      [0, 3], [2], [1, 2], [3],
      [0, 2], [3], [1, 3], [2],
      [0, 1], [3], [2, 3], [0]
    ]
  },
  {
    id: 'light_handstream',
    name: 'Light Handstream',
    category: 'Streams',
    desc: 'Stream que alterna triples (hands) con jumps y notas sueltas.',
    defaultSnap: 4,
    rows: [
      [0, 1, 3], [2], [0, 3], [1],
      [0, 2, 3], [1], [2, 3], [0],
      [1, 2, 3], [0], [0, 2], [3],
      [0, 1, 2], [3], [1, 3], [0]
    ]
  },
  {
    id: 'dense_handstream',
    name: 'Dense Handstream',
    category: 'Streams',
    desc: 'Alta densidad de hands y jumps en cada compás.',
    defaultSnap: 4,
    rows: [
      [0, 1, 3], [2], [0, 2, 3], [1],
      [0, 1, 2], [3], [1, 2, 3], [0],
      [0, 2, 3], [1], [0, 1, 3], [2],
      [1, 2, 3], [0], [0, 1, 2], [3]
    ]
  },
  {
    id: 'quad_stream',
    name: 'Quad Stream',
    category: 'Streams',
    desc: 'Stream intenso que incluye quads (4 teclas) en acentos.',
    defaultSnap: 4,
    rows: [
      [0, 1, 2, 3], [1], [0, 2], [3],
      [0, 1, 2, 3], [2], [1, 3], [0],
      [0, 1, 2, 3], [0], [2, 3], [1],
      [0, 1, 2, 3], [3], [0, 1], [2]
    ]
  },
  {
    id: 'broken_stream',
    name: 'Broken Stream',
    category: 'Streams',
    desc: 'Stream con pequeños huecos rítmicos (síncopas/bursts).',
    defaultSnap: 4,
    rows: [
      [0], [2], [1], [],
      [3], [1], [2], [0],
      [], [3], [2], [1],
      [0, 2], [], [1], [3]
    ]
  },

  // === PATTERNS ===
  {
    id: 'staircase',
    name: 'Staircase',
    category: 'Patterns',
    desc: 'Escalera limpia ida y vuelta de columna 1 a 4.',
    defaultSnap: 4,
    rows: [
      [0], [1], [2], [3],
      [2], [1], [0], [1],
      [2], [3], [2], [1]
    ]
  },
  {
    id: 'roll',
    name: 'Roll',
    category: 'Patterns',
    desc: 'Secuencia circular repetitiva en una misma dirección.',
    defaultSnap: 4,
    rows: [
      [0], [1], [2], [3],
      [0], [1], [2], [3],
      [0], [1], [2], [3]
    ]
  },
  {
    id: 'split_roll',
    name: 'Split Roll',
    category: 'Patterns',
    desc: 'Roll alternando entre mano izquierda y derecha.',
    defaultSnap: 4,
    rows: [
      [0], [2], [1], [3],
      [0], [2], [1], [3],
      [0], [2], [1], [3]
    ]
  },
  {
    id: 'two_hand_trill',
    name: 'Two Hand Trill',
    category: 'Patterns',
    desc: 'Alternancia rápida entre una tecla de cada mano.',
    defaultSnap: 4,
    rows: [
      [1], [2], [1], [2],
      [1], [2], [1], [2],
      [0], [3], [0], [3]
    ]
  },
  {
    id: 'one_hand_trill',
    name: 'One Hand Trill',
    category: 'Patterns',
    desc: 'Trill rápido dentro de una sola mano.',
    defaultSnap: 4,
    rows: [
      [0], [1], [0], [1],
      [0], [1], [0], [1],
      [2], [3], [2], [3]
    ]
  },
  {
    id: 'jumptrill',
    name: 'Jumptrill',
    category: 'Patterns',
    desc: 'Alternancia entre pares de jumps (izquierda vs derecha / opuestos).',
    defaultSnap: 4,
    rows: [
      [0, 1], [2, 3], [0, 1], [2, 3],
      [0, 1], [2, 3], [0, 1], [2, 3]
    ]
  },
  {
    id: 'split_trill',
    name: 'Split Trill',
    category: 'Patterns',
    desc: 'Alternancia entre jumps interiores y exteriores.',
    defaultSnap: 4,
    rows: [
      [0, 2], [1, 3], [0, 2], [1, 3],
      [0, 2], [1, 3], [0, 2], [1, 3]
    ]
  },
  {
    id: 'running_man',
    name: 'Running Man',
    category: 'Patterns',
    desc: 'Ancla en una columna mientras la otra mano camina.',
    defaultSnap: 4,
    rows: [
      [0], [2], [0], [3],
      [0], [1], [0], [3],
      [0], [2], [0], [3],
      [0], [1], [0], [2]
    ]
  },
  {
    id: 'gallop',
    name: 'Gallop',
    category: 'Patterns',
    desc: 'Ritmo de galope (par de notas juntas seguidas de espacio).',
    defaultSnap: 4,
    rows: [
      [0], [2], [], [1],
      [3], [], [0], [2],
      [], [1], [3], []
    ]
  },
  {
    id: 'ladder',
    name: 'Ladder',
    category: 'Patterns',
    desc: 'Combinación de escaleras y minijacks suaves tipo "escalón".',
    defaultSnap: 4,
    rows: [
      [0], [1], [1], [2],
      [2], [3], [3], [2],
      [2], [1], [1], [0]
    ]
  },
  {
    id: 'flam_grace',
    name: 'Flam / Grace',
    category: 'Patterns',
    desc: 'Nota de adorno muy pegada antes de un acorde o acento.',
    defaultSnap: 4,
    rows: [
      { cols: [0], lns: [] },
      { cols: [1, 2], lns: [], offset: -0.5 },
      [],
      { cols: [3], lns: [] },
      { cols: [1, 2], lns: [], offset: -0.5 },
      [],
      { cols: [0], lns: [] },
      { cols: [2, 3], lns: [], offset: -0.5 }
    ]
  },
  {
    id: 'anchor',
    name: 'Anchor',
    category: 'Patterns',
    desc: 'Una columna se repite constantemente a ritmo fijo.',
    defaultSnap: 4,
    rows: [
      [0, 3], [1], [0], [2],
      [0, 1], [3], [0], [2],
      [0, 3], [1], [0], [2],
      [0, 2], [3], [0], [1]
    ]
  },

  // === JACKS ===
  {
    id: 'minijack',
    name: 'Minijack',
    category: 'Jacks',
    desc: 'Dos notas seguidas en la misma columna.',
    defaultSnap: 4,
    rows: [
      [1], [1], [3], [2],
      [2], [0], [1], [3]
    ]
  },
  {
    id: 'longjack',
    name: 'Longjack',
    category: 'Jacks',
    desc: 'Repetición sostenida en la misma columna (3+ golpes).',
    defaultSnap: 4,
    rows: [
      [2], [2], [2], [2],
      [1], [1], [1], [1]
    ]
  },
  {
    id: 'jumpjack',
    name: 'Jumpjack',
    category: 'Jacks',
    desc: 'Jacks combinados con jumps alternados.',
    defaultSnap: 4,
    rows: [
      [0, 2], [0, 3], [1, 3], [1, 2],
      [0, 2], [1, 2], [1, 3], [0, 3]
    ]
  },
  {
    id: 'chordjack',
    name: 'Chordjack',
    category: 'Jacks',
    desc: 'Acordes (jumps/hands) repetidos tipo jack a ritmo constante.',
    defaultSnap: 4,
    rows: [
      [0, 1, 3], [0, 2, 3], [1, 2], [0, 1, 3],
      [1, 2, 3], [0, 1, 2], [0, 3], [1, 2, 3]
    ]
  },

  // === LONG NOTES (LN) ===
  {
    id: 'shield',
    name: 'Shield',
    category: 'Long Notes',
    desc: 'LN que protege/antecede a una nota pegada en la misma columna.',
    defaultSnap: 4,
    rows: [
      { cols: [], lns: [{ col: 2, len: 3 }] },
      [],
      [],
      [],
      [2]
    ]
  },
  {
    id: 'reverse_shield',
    name: 'Reverse Shield',
    category: 'Long Notes',
    desc: 'Nota normal seguida inmediatamente de un LN en la misma columna.',
    defaultSnap: 4,
    rows: [
      [2],
      { cols: [], lns: [{ col: 2, len: 3 }] },
      [],
      [],
      []
    ]
  },
  {
    id: 'inverse',
    name: 'Inverse',
    category: 'Long Notes',
    desc: 'LNs largos con pequeños cortes (releases) alternados.',
    defaultSnap: 4,
    rows: [
      { cols: [], lns: [{ col: 0, len: 3 }, { col: 1, len: 7 }, { col: 2, len: 3 }, { col: 3, len: 7 }] },
      [], [], [],
      { cols: [], lns: [{ col: 0, len: 3 }, { col: 2, len: 3 }] },
      [], [], []
    ]
  },

  // === NUEVOS DE OSU!MANIA PATTERN REPOSITORY ===
  {
    id: 'pedalling',
    name: 'Pedalling',
    category: 'Patterns',
    desc: 'Nota repetida como "pedal" mientras las otras columnas se mueven a destiempo.',
    defaultSnap: 4,
    rows: [
      [0], [2], [0], [3],
      [0], [1], [0], [2],
      [0], [3], [0], [1],
      [0], [2, 3], [0], [1]
    ]
  },
  {
    id: 'double_stair_4k',
    name: 'Double Stair (4K)',
    category: 'Patterns',
    desc: 'Escalera de jumps (dobles) subiendo y bajando por los carriles.',
    defaultSnap: 4,
    rows: [
      [0, 1], [1, 2], [2, 3], [1, 2],
      [0, 1], [1, 2], [2, 3], [1, 2]
    ]
  },
  {
    id: 'symmetrical_stair_4k',
    name: 'Symmetrical Stair (4K)',
    category: 'Patterns',
    desc: 'Patrón simétrico que abre y cierra (exteriores ↔ interiores).',
    defaultSnap: 4,
    rows: [
      [0, 3], [1, 2], [0, 3], [1, 2],
      [0], [3], [1], [2],
      [0, 3], [1, 2], [0, 3], [1, 2]
    ]
  },
  {
    id: 'reverse_staircase',
    name: 'Reverse Staircase',
    category: 'Patterns',
    desc: 'Escalera descendente desde la columna 4 hacia la 1.',
    defaultSnap: 4,
    rows: [
      [3], [2], [1], [0],
      [3], [2], [1], [0],
      [3], [2], [1], [0]
    ]
  },
  {
    id: 'dense_anchor',
    name: 'Dense Anchor',
    category: 'Patterns',
    desc: 'Ancla densa con jumps sobre la columna fija (estilo tech/hardcore).',
    defaultSnap: 4,
    rows: [
      [1, 3], [0], [1, 2], [3],
      [1, 3], [2], [0, 1], [3],
      [1, 2], [0], [1, 3], [2]
    ]
  },
  {
    id: 'jump_burst',
    name: 'Jump Burst',
    category: 'Density',
    desc: 'Secuencia rápida de jumps (dobles) alternando manos y pares.',
    defaultSnap: 4,
    rows: [
      [0, 2], [1, 3], [0, 3], [1, 2],
      [0, 2], [1, 3], [0, 1], [2, 3]
    ]
  },
  {
    id: 'hand_burst',
    name: 'Hand Burst',
    category: 'Density',
    desc: 'Acentos con triples (hands) intercalados con notas sueltas.',
    defaultSnap: 4,
    rows: [
      [0, 1, 2], [3], [1, 2, 3], [0],
      [0, 2, 3], [1], [0, 1, 3], [2]
    ]
  },
  {
    id: 'quad_burst',
    name: 'Quad Burst',
    category: 'Density',
    desc: 'Golpes cuádruples (quads) para drops o impactos fuertes.',
    defaultSnap: 4,
    rows: [
      [0, 1, 2, 3], [], [1, 2], [0, 3],
      [0, 1, 2, 3], [], [0, 2], [1, 3]
    ]
  },
  {
    id: 'ln_noodles',
    name: 'Noodles (LN Flow)',
    category: 'Long Notes',
    desc: 'Flujo continuo de Long Notes alternados (estilo Noodles/Hybrid).',
    defaultSnap: 4,
    rows: [
      { cols: [], lns: [{ col: 0, len: 3 }] },
      { cols: [], lns: [{ col: 2, len: 3 }] },
      { cols: [], lns: [{ col: 1, len: 3 }] },
      { cols: [], lns: [{ col: 3, len: 3 }] },
      { cols: [], lns: [{ col: 0, len: 3 }] },
      { cols: [], lns: [{ col: 3, len: 3 }] },
      { cols: [], lns: [{ col: 1, len: 3 }] },
      { cols: [], lns: [{ col: 2, len: 3 }] }
    ]
  },
  {
    id: 'ln_release_stack',
    name: 'LN Release Stack',
    category: 'Long Notes',
    desc: 'Acordes con LNs escalonados que se sueltan en secuencia.',
    defaultSnap: 4,
    rows: [
      { cols: [], lns: [{ col: 0, len: 2 }, { col: 1, len: 4 }, { col: 2, len: 6 }, { col: 3, len: 8 }] },
      [], [], [], [], [], [], []
    ]
  },

  // === NUEVOS DE CAMELLIA - TORNADO [DEVASTATION] (6.05★) ===
  {
    id: 'cross_hand_js',
    name: 'Cross-Hand JS (Devastation)',
    category: 'Streams',
    desc: 'Alterna nota simple en una mano con jump en la mano opuesta (4→3 / 2→12). Flow muy cómodo sin jacks.',
    defaultSnap: 4,
    rows: [
      [2], [0, 1], [3], [1],
      [1], [2, 3], [0], [2],
      [2], [0, 1], [2], [1, 3],
      [1], [2, 3], [1], [0, 2]
    ]
  },
  {
    id: 'devastation_hs',
    name: 'Tech Handstream (Devastation)',
    category: 'Streams',
    desc: 'Handstream rápido estilo Camellia (~60% 1K / 29% 2K / 10% 3K) con transiciones limpias mano a mano.',
    defaultSnap: 4,
    rows: [
      [0, 1, 3], [2], [1], [2, 3],
      [0], [1, 2], [3], [0, 1],
      [2], [0, 1, 3], [2], [0],
      [1, 3], [2], [0, 2, 3], [1]
    ]
  },
  {
    id: 'center_roll_burst',
    name: 'Center Roll Burst',
    category: 'Patterns',
    desc: 'Alternancia rápida por el centro (2→4→8 / 4→2→1) típica de streams 175+ BPM.',
    defaultSnap: 4,
    rows: [
      [1], [2], [3], [2],
      [1], [0], [1], [2],
      [3], [2], [1], [2],
      [0], [1], [2], [3]
    ]
  },
  {
    id: 'hero_jumpstream',
    name: 'Hero Jumpstream (2↔12)',
    category: 'Streams',
    desc: 'Jumpstream limpio estilo Helblinde [H]: ~51% 1K / 44% 2K / 5% 3K con transiciones 2↔12, 4↔3 y 3↔12 (cero jacks).',
    defaultSnap: 4,
    rows: [
      [1], [2, 3], [1], [0, 3],
      [2], [0, 1], [3], [0, 1],
      [2, 3], [0, 1], [2], [0, 1],
      [2, 3], [1], [0, 3], [2]
    ]
  }
];

// Perfiles de referencia reales extraídos de Billx - Equinox, Camellia - Tornado y Helblinde - Holding out for a Hero
window.BUILTIN_REFERENCES = [
  {
    id: 'hero_h_jumpstream',
    name: 'Helblinde - Holding out for a Hero [H]',
    artist: 'Helblinde',
    title: 'Holding out for a Hero',
    creator: 'NikoSek',
    version: 'H',
    keys: 4,
    bpm: 200,
    offset: 15824,
    totalNotes: 3143,
    totalRows: 2031,
    lnCount: 11,
    lnRatio: 0.003,
    chordDist: { 1: 0.507, 2: 0.439, 3: 0.054, 4: 0 },
    jackRatio: 0.087,
    preferredSnap: 4,
    styleTag: 'Pure Jumpstream (2↔12 / 3↔12)',
    notesPreview: '51% simples, 44% jumps, 5% hands, 0% quads, 0.3% LN. Transiciones 100% sin solapamiento.'
  },
  {
    id: 'tornado_devastation',
    name: 'Camellia - Tornado [Devastation]',
    artist: 'Camellia',
    title: 'Tornado',
    creator: 'inteliser',
    version: 'Devastation',
    keys: 4,
    bpm: 175,
    offset: 110,
    totalNotes: 5427,
    totalRows: 3551,
    lnCount: 56,
    lnRatio: 0.01,
    chordDist: { 1: 0.598, 2: 0.288, 3: 0.102, 4: 0.012 },
    jackRatio: 0.12,
    preferredSnap: 4,
    styleTag: '6★ Tech JS/HS (Cross-Hand)',
    notesPreview: '60% simples, 29% jumps, 10% hands, 1% quads, 1% LN. Flujo 4→3 / 2→12 y bursts 1/6.'
  },
  {
    id: 'tornado_demolition',
    name: 'Camellia - Tornado [demolition]',
    artist: 'Camellia',
    title: 'Tornado',
    creator: 'inteliser',
    version: 'demolition',
    keys: 4,
    bpm: 175,
    offset: 110,
    totalNotes: 5406,
    totalRows: 3525,
    lnCount: 56,
    lnRatio: 0.01,
    chordDist: { 1: 0.594, 2: 0.29, 3: 0.104, 4: 0.012 },
    jackRatio: 0.123,
    preferredSnap: 4,
    styleTag: '6★ Tech JS/HS (Demolition)',
    notesPreview: '59% simples, 29% jumps, 10% hands, 1% quads, 1% LN. Transiciones rápidas mano a mano.'
  },
  {
    id: 'equinox_easy',
    name: "Billx - Equinox [Moskas' Easy]",
    artist: 'Billx',
    title: 'Equinox',
    creator: 'Janko / Moskas',
    version: "Moskas' Easy",
    keys: 4,
    bpm: 190,
    offset: 26,
    totalNotes: 842,
    totalRows: 806,
    lnCount: 226,
    lnRatio: 0.268,
    chordDist: { 1: 0.955, 2: 0.045, 3: 0, 4: 0 },
    jackRatio: 0.0,
    preferredSnap: 2,
    styleTag: 'LN Hybrid / Principiante',
    notesPreview: 'Alta proporción de LNs (27%), 95.5% notas simples, sin jacks.'
  },
  {
    id: 'equinox_normal',
    name: 'Billx - Equinox [Normal]',
    artist: 'Billx',
    title: 'Equinox',
    creator: 'Janko',
    version: 'Normal',
    keys: 4,
    bpm: 190,
    offset: 26,
    totalNotes: 1614,
    totalRows: 1245,
    lnCount: 102,
    lnRatio: 0.063,
    chordDist: { 1: 0.704, 2: 0.296, 3: 0, 4: 0 },
    jackRatio: 0.002,
    preferredSnap: 2,
    styleTag: 'Jumps rítmicos / Normal',
    notesPreview: '70% simples, 30% jumps limpios, 6% LNs, casi sin jacks.'
  },
  {
    id: 'equinox_hard',
    name: 'Billx - Equinox [Hard]',
    artist: 'Billx',
    title: 'Equinox',
    creator: 'Janko',
    version: 'Hard',
    keys: 4,
    bpm: 190,
    offset: 26,
    totalNotes: 2687,
    totalRows: 2266,
    lnCount: 218,
    lnRatio: 0.081,
    chordDist: { 1: 0.814, 2: 0.186, 3: 0, 4: 0 },
    jackRatio: 0.015,
    preferredSnap: 4,
    styleTag: 'Light Jumpstream',
    notesPreview: 'Flujo ágil con 18.6% jumps en tiempos fuertes, 8% LNs, muy pocos jacks.'
  },
  {
    id: 'equinox_insane',
    name: 'Billx - Equinox [Insane]',
    artist: 'Billx',
    title: 'Equinox',
    creator: 'Janko',
    version: 'Insane',
    keys: 4,
    bpm: 190,
    offset: 26,
    totalNotes: 3424,
    totalRows: 2518,
    lnCount: 280,
    lnRatio: 0.082,
    chordDist: { 1: 0.689, 2: 0.261, 3: 0.049, 4: 0 },
    jackRatio: 0.087,
    preferredSnap: 4,
    styleTag: 'Dense JS / Light HS / Minijacks',
    notesPreview: '69% simples, 26% jumps, 5% hands, minijacks en secciones intensas.'
  }
];
