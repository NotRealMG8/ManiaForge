# ManiaForge 4K

Editor y generador asistido de beatmaps **4K** para **osu!mania**, 100% en el navegador (sin servidor ni instalaciones).

## Características
- **Analizador de audio:** carga `.mp3`, `.ogg`, `.wav` y `.flac` con detección automática de BPM/offset (filtro pasa-bajos + micro-ajuste de 1 ms + botón `🔄 Sync`).
- **Biblioteca de 40 patrones 4K:** basada en *VSRG Pattern Glossary Rev. 4*, *Osu!mania Pattern Repository*, *Camellia - Tornado [Devastation]* y *Helblinde - Holding out for a Hero [H]*, con **auto-sincronización** al ritmo.
- **Modo Stems:** carga pistas separadas (`Drums`, `Vocals`, `Bass`, `Melodía / Otros`) y configura patrón, dificultad (`Easy` → `God / Dan`), snap (`1/1` → `1/12`), sensibilidad, prioridad global y prioridad por secciones (con **auto-detección de secciones**).
- **Crear mapa nuevo desde `.osz`:** extrae audio, fondo, BPM, offset, transiciones y **secciones reales** del mapa original; edita patrón, dificultad, snap y sensibilidad con el audio directamente en la pestaña **Refs**.
- **Anti-minijack y flujo mano-a-mano:** limpiador post-paso para evitar mini jacks accidentales y transiciones ergonómicas (`2↔12`, `4↔3`, `3↔12`).
- **Exportación directa:** descarga `.osu` o paquete `.osz` completo (con audio y fondo incluidos).

## Uso
1. Abre `index.html` en Chrome, Edge o Firefox (o publica esta carpeta directamente en Netlify Drop / GitHub Pages).
2. Arrastra tu canción (o un `.osz`) dentro de la ventana.
3. Ajusta o genera tu mapa y expórtalo como `.osz` listo para osu!.

## Publicar gratis
- **Netlify Drop:** arrastra esta carpeta a `https://app.netlify.com/drop`.
- **GitHub Pages:** sube estos archivos a la raíz de un repositorio y activa **Settings → Pages → Branch: `main`**.
