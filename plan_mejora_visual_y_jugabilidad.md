# Plan de Evolución v3: Salto Gráfico, Mapa Dust 2 Detallado, Apuntado y Esqueleto de Bots

**Objetivo:** Pasar del *blockout* funcional actual a un nivel visual y jugable sólido (en la línea de calidad de `C:\Proyectos\juego`, optimizado para **WebXR en Meta Quest 3 a 72 Hz** y **Desktop**), corrigiendo los fallos detectados en la prueba real.

---

## Fase A — Correcciones Críticas de Jugabilidad (Prioridad 1)

### 1. Sellar al 100% los agujeros del suelo (`dust2Layout.ts`)
* **Causa detectada:** En `src/world/map/dust2Layout.ts`, los bloques de suelo actuales dejan sin cobertura la zona intermedia (`x: 2.5..11.25, z: -17..8.5`) y una franja en `z: -13..-17` al oeste, provocando que el jugador caiga al vacío.
* **Solución:**
  * Colocar un **suelo continuo base** bajo todo el perímetro jugable (`x: -14..34, z: -38..30`), recortando y sellando limpiamente las paredes del foso de **Pit**.
  * Añadir una **red de seguridad (*safety floor*)** en `PlayerRig.tsx` (`if (y < -4)` reubica al jugador en el último punto válido sobre el suelo).
  * Añadir un **test unitario automático de integridad de suelo** en `zones.test.ts` que muestree una grilla cada `0.5 m` por toda el área transitable y valide que ningún punto quede sin colisionador debajo.

### 2. Apuntado claro (Auto-ADS a la cara + Crosshair táctico opcional)
* **Mejora de ADS estilo *Bodycam*:**
  * Afinar la posición del arma en modo Desktop al apuntar (clic derecho) y añadir opción de **Auto-ADS al disparar** (al pulsar clic izquierdo el arma se eleva suavemente directo al eje del ojo para ver con claridad a través de las miras metálicas *iron sights*, con un zoom sutil de FOV `72° → 58°`).
  * Abrir y definir mejor la ranura del alza trasera (*rear sight notch*) y el guion delantero emisivo para que alinear el blanco no tape la visibilidad.
* **Crosshair táctico opcional (Desktop):**
  * Añadir una cruz minimalista dinámica (se abre al correr, se cierra al agacharse/detenerse) activable/desactivable desde **Ajustes VR** (`Crosshair Desktop: ON/OFF`), para que puedas elegir entre modo clásico CS2 o *Bodycam* puro.

### 3. Esqueleto articulado de Bots con Rodillas y Codos (`BotVisual.tsx`)
* **Problema actual:** Las piernas son rígidas (un solo segmento desde la cadera hasta el pie), sin flexión de rodilla.
* **Solución:**
  * Jerarquía articulada completa:
    * Piernas: `hips → thighL/R → kneeL/R → shinL/R → bootL/R` (con rodilleras).
    * Brazos: `chest → upperArmL/R → elbowL/R → forearmL/R → handL/R`.
    * Torso y cabeza mejorados: chaleco táctico con bolsillos, hombreras, cuello, casco con gafas/visera (CT) o pañuelo/pasamontañas (T).
  * **Animaciones procedurales realistas:**
    * Ciclo de carrera/caminata con **flexión real de rodillas** (la pierna que avanza dobla la rodilla al despegar y la extiende al apoyar).
    * Postura agachada (al plantar/desactivar) doblando caderas y rodillas.
    * Brazos sosteniendo el rifle con codos flexionados apuntando hacia el objetivo.
  * Hitboxes (`head`, `torso`, `legs`) acoplados a los nuevos huesos sin asignaciones en `useFrame`.

---

## Fase B — Salto Gráfico de Materiales, Texturas PBR e Iluminación

Para eliminar el aspecto de "bloques planos de color" sin perder los 72 Hz en Quest 3:

1. **Generador de Texturas PBR Procedurales (`src/world/materials/pbrTextures.ts`):**
   * Texturas `512×512` generadas una sola vez en memoria (`CanvasTexture` con `repeat` en *tiling* mundial) con **`map` + `bumpMap` + `roughnessMap`**:
     * **Arena Dust 2:** grano cálido, ondulaciones suaves de viento y pequeñas piedras.
     * **Muros de arenisca / estuco marroquí:** revoque desgastado, bloques de piedra, suciedad/humedad en la base (simula Ambient Occlusion de contacto gratis).
     * **Cajas militares de madera:** tablones, crucetas diagonales, clavos y esténciles.
     * **Puertas metálicas de Long Doors:** chapa corrugada con óxido y remaches.
     * **Concreto de Bombsite A / CT:** losas con juntas, desgaste y pintura roja **"A"** / flechas de sitio.
2. **Iluminación Realista + Sombras + Reflejos:**
   * **Environment Map (`PMREMGenerator` procedural de cielo desértico):** da reflejos metálicos reales en rifles, puertas, cascos y miras (elimina el look "plástico mate").
   * **Sombras del sol direccional:** activar `castShadow` / `receiveShadow` en el mapa y bots (`1024×1024` en Quest 3, `2048×2048` en Desktop) con frustum ajustado a la zona de combate para sombras nítidas y baratas.
   * **Tone Mapping ACES Filmic** con temperatura cálida de mediodía desértico estilo CS2 Dust 2.

---

## Fase C — Mapa Dust 2 Completo, Fiel al Auténtico + Arquitectura y Props

Expandir el mapa desde el slice de Long A hasta **Dust 2 completo**, respetando el flujo real, desniveles, líneas de tiro y *callouts* de CS2 (manteniendo *instancing* y presupuesto de *draw calls* para Quest 3):

### 1. Todas las zonas reales conectadas (1 unidad = 1 metro)
* **T Spawn (elevado):** Repisa con vista directa a Mid (*Suicide*), bajada derecha hacia *Outside Long* y bajada izquierda hacia *Outside B / Upper Tunnels*.
* **Long A completo:** *Outside Long* → *Long Doors* (con *Blue* y puertas dobles) → *Pit* (foso con rampa) → *Long A + Car* → *A-Ramp* → **Bombsite A** (*Goose*, cajas *Default* y cobertura).
* **Mid completo:** *Suicide* → *Top Mid* → **Xbox** (caja saltable para subir a Catwalk) → *Mid Doors* (puertas dobles con la rendija clásica de francotirador) → *CT Mid*.
* **Short A / Catwalk:** Escalera desde *Top Mid* / *Xbox* → pasarela *Catwalk* → *Short Stairs* → entrada oeste de **Bombsite A** (con vista hacia *CT Spawn*).
* **CT Spawn:** Bajo el arco de *Short A*, conectando *CT-to-A Ramp*, *CT Mid* y ruta hacia **Bombsite B**.
* **Tunnels (Upper & Lower):** *Outside B* → *Upper Tunnels* (pasillo techado con iluminación interior cálida) → salida directa a **Bombsite B**, conectado por escaleras a *Lower Tunnels* → *Mid*.
* **Bombsite B completo:** Patio cerrado con entrada desde *B Tunnels*, *Car (B)*, *Back Plat / Platform*, cajas *Double Stack / Big Box*, **B Doors** y **B Window** (agujero saltable hacia *CT Mid*).
* **Doble Bombsite activo + IA completa:** Activar `BombsiteA` y `BombsiteB` en `zones.ts`, y expandir `navGraph.ts` y `botFSM.ts` para que los **T** elijan atacar **A (Long/Short)** o **B (Tunnels)** y los **CT** cubran A, Mid y B rotando al sitio donde se plante el C4.

### 2. Arquitectura marroquí y props icónicos (en `InstancedMesh`)
* **Arquitectura en los muros:** arcos en Long Doors, CT Spawn, Mid y Tunnels; cornisas superiores, pilares de refuerzo, ventanas oscuras con celosías y balcones decorativos en las fachadas altas.
* **Coches detallados (Long A Car y B Car):** reemplazar cubos simples por vehículos quemados reconocibles (chasis inclinado, 4 ruedas, parabrisas, capó y parachoques).
* **Props repetitivos en `InstancedMesh`:** barriles metálicos, sacos de arena, neumáticos, postes/cables aéreos, grafitis de señalización (`A →`, `← B`, `SITE A`, `SITE B`).
* **Horizonte / Skyline lejano:** siluetas de edificios bajos, torres/minaretes y dunas fuera del perímetro jugable para dar profundidad real.

---

## Fase D — Detalle de Armas en Primera Persona

* Mejorar los modelos 3D en `WeaponModels.tsx` usando los nuevos materiales PBR (madera veteada con brillo cálido en AK-47, polímero/metal satinado en M4A4 y pistolas, cargador curvo realista, rail superior y miras de hierro limpias con apertura clara).
* Añadir **inercia de arma (*weapon sway*)** sutil al girar/caminar y **animación visual de recarga** (el cargador se extrae y se inserta).

---

## Fase E — Pipeline Opcional de Assets `.glb` Reales (Estilo `C:\Proyectos\juego`)

* El proyecto de referencia `C:\Proyectos\juego` (Godot 4 + OpenXR) logra su acabado combinando iluminación con sombras/entorno + **modelos `.glb` y texturas 1K reales** (ej. rocas/props de PolyHaven y personajes `.glb`).
* En Dust VR dejaremos carpetas `public/models/` y `public/textures/` listas para enchufar texturas 1K reales o modelos `.glb` (armas, personajes Mixamo o mapa Dust 2 de Blender) sin reescribir lógica.

---

## Orden de Ejecución Sugerido

1. **Bloque 1 (Fase A):** Sellar agujeros del suelo + test automático de grilla + Auto-ADS / Crosshair opcional + Bots con rodillas y codos. *(Impacto inmediato en jugabilidad)*.
2. **Bloque 2 (Fase B):** Texturas PBR procedurales con *bump/roughness*, Environment Map desértico, sombras reales y ACES Filmic. *(Salto gráfico de materiales e iluminación)*.
3. **Bloque 3 (Fase C):** Construir **Dust 2 completo** (T Spawn elevado, Long A/Pit, Mid/Suicide/Xbox/Mid Doors, Short/Catwalk, CT Spawn, Upper/Lower Tunnels y Bombsite B con B Doors/Window) + arquitectura marroquí, coches detallados, props, horizonte, ambos Bombsites activos y grafo A* completo para bots.
4. **Bloque 4 (Fase D):** Detalle PBR en armas, *weapon sway* y animación visual de recarga.
