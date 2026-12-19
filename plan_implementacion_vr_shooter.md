# Plan de Implementación v2: Tactical Shooter VR (Estilo Dust 2) para Meta Quest 3

**Entorno de Desarrollo:** Google Antigravity  
**Stack Principal:** WebXR, React, TypeScript, Vite, Three.js, React Three Fiber (R3F), `@react-three/xr`, `@react-three/rapier`, Vitest  
**Enfoque:** Arquitectura desacoplada orientada a 6DoF reales, validación Desktop-First, cero *stuttering* por Garbage Collector y despliegue fluido en Meta Quest 3 (72–90 Hz estables).

---

## 1. Principios de Arquitectura, Rendimiento y Confort VR

Para evitar reescrituras y mareos en las gafas, todo el código debe respetar estas reglas estrictas:

1. **Desacoplamiento Total (Core vs. Render):**
   * Toda la lógica de juego (estados de ronda, temporizador C4, daño, vida, armas, IA/FSM de bots, sistema de ruido) reside en módulos **TypeScript puros** (`src/core/`), sin dependencias de Three.js, React ni WebXR.
   * `src/core/` se ejecuta mediante un **timestep fijo** (ej. 60 Hz) invocado desde un único punto central, y se valida con pruebas unitarias en Vitest sin levantar WebGL.
2. **Cero Re-renders y Cero Asignaciones en el Render Loop (`useFrame`):**
   * Prohibido llamar a `setState` de React o suscribirse reactivamente a estado de alta frecuencia dentro de `useFrame`.
   * Las posiciones/rotaciones 3D se actualizan mutando `Object3D` vía `refs` y suscripciones transitorias (ej. Zustand `.subscribe()` o bus de eventos).
   * Reutilizar siempre instancias pre-alojadas (`Vector3`, `Quaternion`, `Matrix4`, `Ray`) en el loop para evitar pausas del *Garbage Collector* (GC spikes) que rompen los 72 Hz en Quest 3.
3. **Abstracción de Input Basada en Poses 6DoF (`InputPoseState`):**
   * En lugar de abstraer VR como si fuera teclado/ratón, el `InputAdapter` entrega siempre un estado espacial unificado: **pose 6DoF de cabeza, mano izquierda y mano derecha** (`position`, `quaternion`, `linearVelocity`) + **ejes analógicos y botones** (`moveAxis`, `turnAxis`, `trigger`, `grip`, `primaryBtn`, `secondaryBtn`, `crouch`, `jump`).
   * `WebXRAdapter` lee directamente el tracking real de Quest 3.
   * `DesktopAdapter` genera poses sintéticas para cabeza y ambas manos (controlables con ratón + teclas) para que el holster, apuntado a dos manos y teclado del C4 usen **exactamente la misma matemática 3D** en escritorio y en VR.
4. **Presupuesto de Rendimiento Quest 3 (Mobile GPU + CPU):**
   * **FPS Objetivo:** 72 Hz constantes (frame budget `13.8 ms`).
   * **Sincronización Física / WebXR:** Configurar Rapier con `<Physics interpolate={true}>` (y `local-floor` como *reference space* WebXR) para evitar *judder* entre la física (60 Hz) y el refresco del visor (72/90 Hz).
   * **Cámara VR sin recortes:** Configurar `near = 0.025` m y `far = 180` m para que las miras metálicas (*iron sights*) y el C4 no sufran *near clipping* al acercarlos a la cara, evitando a la vez *z-fighting* a distancia.
   * **GPU / Draw Calls:** `< 100–120 draw calls` por ojo. Sin sombras dinámicas globales; usar *baked lightmaps* en Blender + luz ambiental/hemisférica + *atlas* de texturas e `InstancedMesh` (cajas, casquillos, impactos).
   * **CPU / Raycasts IA:** Los chequeos de línea de vista de bots se ejecutan de forma escalonada (*time-sliced*) a **5–10 Hz**, nunca los 9 bots a 72 Hz en el mismo frame, usando colisionadores simplificados o `three-mesh-bvh`.
   * **SkinnedMesh (Bots):** Máximo 30–35 huesos por personaje, 1 solo material/atlas por bot y pausa de animaciones fuera del frustum.
5. **Estilo de Juego ("Libre en Espacio Restringido") y Confort VR:**
   * **Escala real:** `1 unidad = 1 metro`.
   * **Espacio restringido, cuerpo libre:** El desplazamiento largo se hace con el joystick izquierdo, pero el jugador es libre de **girar físicamente 360°**, **asomarse por esquinas (*peeking*)**, **agacharse físicamente** y **saltar físicamente** (detectando impulso/altura del HMD sobre la altura calibrada), manteniendo giro por joystick y botones de agachado/salto solo como opción secundaria.
   * **Apuntado tipo *Bodycam* (Cero crosshair flotante):** No existe mira/retícula 2D en pantalla estilo CS2 de escritorio. Se apunta únicamente alineando físicamente el arma 3D y sus miras metálicas (*iron sights*) con el ojo (y con clic derecho / ADS físico en modo Desktop).
   * **Cero sacudida de cámara:** El retroceso (*recoil*) y el impacto de balas **jamás** mueven o rotan la cámara del jugador; el retroceso ocurre únicamente en el arma/manos y el daño se indica con viñeta periférica sutil + audio + háptica.
   * **Opciones persistentes (`localStorage`):** Calibración de altura de pie (referencia para agachado y salto físico), giro por pasos (*snap turn* 30°/45°) o suave en joystick derecho, viñeta de confort (*tunneling*) opcional y mano dominante (diestro/zurdo).

---

## 2. Alcance del MVP vs. Post-MVP

Para llegar rápido a un prototipo realmente jugable y divertido sin dispersarse:

| Incluido en el MVP (Etapas 0–5) | Diferido a Post-MVP (Fase 6+) |
| :--- | :--- |
| Slice inicial **Long A + Bombsite A** (luego mapa completo) | Economía completa y Buy Menu |
| Armas: AK-47, M4, Glock/USP, Cuchillo, C4 | Granadas (Humo, Flashbang, HE) |
| Recarga simplificada en Etapa 2 (botón o soltar cargador + acercar a cadera) | Recarga física completa (cargador + cerrojo manual) |
| Agacharse (físico + botón), sigilo analógico y salto/autostep | Wallbang / penetración de materiales |
| Fuego amigo desactivado (`friendlyFire: false`) | Modo multijugador (WebRTC / WebSockets) |
| Bots T vs CT con FSM, visión/audición y hitboxes por hueso | Modos de juego extra (Deathmatch, Retake) |

---

## 3. Estructura de Directorios Escalable

```text
src/
├── core/                    # Lógica pura (TS) - 100% testeable con Vitest
│   ├── match/               # Estados de ronda (Warmup, Freeze, Live, BombPlanted, RoundEnd)
│   ├── bomb/                # FSM de C4 (Idle, Planting, Armed, Defused, Exploded)
│   ├── weapons/             # Catálogo de armas (daño, cadencia, dispersión, recoil, munición)
│   ├── combat/              # Salud, armadura, multiplicadores por hitbox, muerte/espectador
│   ├── ai/                  # FSM de bots (T / CT), grafo de waypoints, percepción (vista/oído)
│   ├── settings/            # Preferencias de confort VR y persistencia en localStorage
│   └── types/               # Contratos, eventos e interfaces globales
├── input/                   # Capa de entrada 6DoF unificada
│   ├── InputAdapter.ts      # Interfaz InputPoseState (cabeza + 2 manos + botones/ejes)
│   ├── DesktopAdapter.ts    # PointerLock + teclado + poses sintéticas de manos
│   └── WebXRAdapter.ts      # Lectura de HMD y mandos Oculus Touch + háptica
├── world/                   # Geometría, colisiones y zonas
│   ├── map/                 # Cargador de Dust 2 (.glb Draco/Meshopt) y Lightmaps
│   ├── collisions/          # Primitivas de colisión Rapier + capa simplificada para raycasts
│   └── zones/               # Trigger zones (BombsiteA, BombsiteB, Spawns, Callouts)
├── entities/                # Componentes 3D (R3F) desacoplados del estado React
│   ├── player/              # Rig VR, Character Controller (roomscale + crouch + jump), holster
│   ├── weapons/             # Modelos 3D, miras de alto contraste, muzzle flash, pool casquillos
│   ├── bots/                # SkinnedMesh optimizado, hitboxes acoplados a huesos (Bones)
│   └── bomb/                # C4 3D interactivo, teclado numérico, LED y progreso diegético
├── audio/                   # Web Audio API con pool de voces y HRTF selectivo
├── ui/                      # HUD 3D diegético (reloj muñeca: HP/munición/FPS) + overlay Desktop
└── App.tsx                  # Loop central, gestión de ciclo de vida WebXR y pausa automática
```

---

## 4. Pipeline de Assets y Mapa (Dust 2 Optimizado)

1. **Placeholders Primero (Etapas 0–3):** No bloquear el desarrollo esperando arte final. Usar *blockout* limpio de geometría, armas low-poly/primitivas con miras claras, maniquíes articulados y SFX gratuitos CC0 hasta validar el ciclo de juego.
2. **Mapa en Blender (Dust 2):**
   * Validar escala contra un maniquí de `1.75 m` (puertas, cajas de cobertura en agachado a `~1.05 m`, altura de salto).
   * Separar en **Malla Visual** (fusionada por material, texturas `512px`/`1024px`, *baked lightmaps* + AO) y **Malla de Colisión** (primitivas simples para Rapier).
   * Exportar `.glb` comprimido con **Draco / Meshopt**.
3. **Miras Físicas Realistas (Estilo *Bodycam*):** Sin retículas flotantes ni *crosshair* en pantalla. Las miras de hierro (*iron sights*) del arma deben estar modeladas con geometría limpia y puntos de contraste realistas (ej. puntos de tritio/blancos en el alza y guion) para que alinear el arma a la altura del ojo en Quest 3 sea nítido y natural.

---

## 5. Plan de Implementación por Etapas

### Etapa 0: Infraestructura, Conexión Quest 3, Input 6DoF y Métricas 3D
**Objetivo:** Desarrollar y depurar en monitor al 90%, pero pudiendo probar en Quest 3 en segundos con telemetría visible *dentro* de las gafas.
* [ ] Inicializar proyecto Vite + React + TypeScript + R3F + `@react-three/xr` + `@react-three/rapier` + Vitest.
* [ ] Configurar flujo de pruebas en Quest 3 vía **`adb reverse tcp:5173 tcp:5173`** (`http://localhost:5173` como Secure Context nativo sin certificados autofirmados) y documentar fallback HTTPS LAN (`mkcert`).
* [ ] Implementar `InputAdapter` basado en **poses 6DoF** (`DesktopAdapter` con PointerLock + manos sintéticas; `WebXRAdapter` con mandos Quest 3 + háptica).
* [ ] Implementar **panel de métricas 3D diegético** (visible dentro de VR en la muñeca izquierda + versión 2D en Desktop): FPS, frame time (`ms`), *draw calls*, triángulos y estado de sesión.
* [ ] Manejar ciclo de vida WebXR: pausa automática al quitarse las gafas (`visibilitychange` / `sessionend`) y desbloqueo limpio de `AudioContext`.
* **Checkpoint Quest 3:** Abrir la escena de prueba en `localhost:5173`, ver manos 6DoF y reloj de métricas marcando 72+ Hz estables.

---

### Etapa 1: Escenario Dust 2 (Long A + Site A), Física Roomscale y Movimiento Táctico
**Objetivo:** Desplazamiento cómodo, sin atravesar paredes y con postura táctica (de pie, agachado, sigilo, salto).
* [ ] Cargar el *blockout* inicial de **Long A + Bombsite A** con colisionadores estáticos en Rapier y zonas lógicas (`BombsiteA`, `TSpawn`, `CTSpawn`).
* [ ] Implementar **Character Controller VR** en Rapier pensado para **juego libre en espacio restringido**:
  * **Locomoción con joystick izquierdo** (orientada a la cabeza en plano horizontal XZ por defecto para no desviarse al sostener rifles a dos manos, con opción *hand-oriented* en ajustes; velocidad analógica < 50% = **caminar en sigilo sin ruido**, > 50% = correr con ruido).
  * **Giro y *Peeking* físico 360° (Roomscale):** La cápsula sigue la posición y orientación real del jugador para asomarse por esquinas y girar con su propio cuerpo; si la cabeza intenta atravesar un muro, aplicar *head-pushback* / fundido a negro para impedir *wall-hacking*.
  * **Agacharse (*Crouch*) físico + opcional:** Detección continua por altura real del HMD respecto a la altura calibrada (encoge la cápsula y baja hitbox tras cajas) + botón opcional de respaldo (Desktop / modo sentado).
  * **Salto físico + botón + *Autostep*:** Detectar salto real del jugador (pico de velocidad vertical y altura del HMD sobre la calibración, con umbral anti-falsos positivos) + botón opcional de salto + *autostep* suave para rampas/escalones.
  * **Giro asistido (joystick derecho):** *Snap turn* (30°/45°) o giro suave opcional para reorientarse cuando el jugador no quiera girar físicamente.
* **Checkpoint Quest 3:** Recorrer Long A y Site A, cubrirse físicamente agachado tras las cajas, intentar meter la cabeza en una pared y validar 72+ Hz constantes.

---

### Etapa 2: Sistema de Armas, Holster Corporal, Recarga e Impactos
**Objetivo:** Disparo satisfactorio, estable a dos manos y sin *frame drops*.
* [ ] Definir catálogo base en `src/core/weapons/`: AK-47, M4, Glock/USP, Cuchillo y C4 (daño, cadencia, dispersión en movimiento vs. agachado, patrón de retroceso visual).
* [ ] Implementar **Holster corporal con torso virtual inteligente** (con calibración de altura y soporte zurdo/diestro):
  * El torso virtual sigue el `yaw` de la cabeza solo fuera de una zona muerta (~45°) o al caminar, y **congela su rotación al bajar la mirada (`pitch < -35°`)** para que el holster no se escape al mirar la cintura.
  * Hombro dominante → Rifle.
  * Cadera dominante → Pistola.
  * Cadera secundaria → Cuchillo.
  * Espalda → C4.
* [ ] Implementar **apuntado físico estilo *Bodycam*** (sin *crosshair* 2D en pantalla):
  * En VR: **agarre a dos manos con culata virtual (*virtual stock*) y suavizado** para anclar la parte trasera del rifle a un pivote virtual en el hombro, evitando temblor por oclusión de los mandos de Quest 3 al acercar la mira al ojo.
  * En Desktop: apuntado con clic derecho (ADS) acercando el arma 3D y sus *iron sights* a la cámara, manteniendo el mismo feeling realista sin mira flotante.
* [ ] Implementar **recarga MVP** (botón de recarga o gesto rápido "soltar cargador + tocar cadera" con cooldown y audio), dejando la arquitectura preparada para recarga física completa en Fase 6.
* [ ] Balística por *raycast* con:
  * **Protección anti-*barrel clipping*:** chequeo previo desde la recámara hasta la punta del cañón para impedir disparar a través de paredes cuando el cañón atraviesa un muro.
  * **Feedback realista sin *crosshair*:** trazadoras sutiles cada 3 balas (`InstancedMesh`), láser táctico opcional (toggle en el arma), matiz metálico en las últimas 5 balas + *click* seco/háptica al quedar vacío.
  * Retroceso **solo en el arma/manos** (nunca en la cámara), *object pooling* para impactos/chispas/casquillos (`InstancedMesh`) y háptica diferenciada por arma.
* [ ] **Dianas reactivas de calibración en Long A:** 4–5 siluetas con zonas cabeza/torso y *ding* metálico en *headshot* para validar miras, *virtual stock* y agachado antes de meter bots.
* **Checkpoint Quest 3:** Sacar/guardar armas del holster, apuntar a dos manos agachado y de pie contra las dianas, probar láser/trazadoras y confirmar ergonomía y estabilidad de FPS.

---

### Etapa 3: Ciclo de Ronda, Combate, Muerte en VR y Bomba C4
**Objetivo:** Completar el bucle competitivo de Counter-Strike (jugable de inicio a fin).
* [ ] Implementar `MatchStateMachine` en `src/core/match/` (`FreezeTime` → `Live` → `BombPlanted` → `RoundEnd`) con tests unitarios completos.
* [ ] Implementar sistema de **salud, armadura y daño** (`src/core/combat/`):
  * Reloj/HUD diegético en la muñeca con HP, munición, temporizador y marcador de rondas.
  * Indicador direccional de daño (viñeta roja periférica) y **flujo de muerte cómodo en VR**: fundido breve a vista fija elevada/espectador (sin sacudir la cámara) + botón de "Reiniciar / Saltar ronda" para no quedar atrapado esperando.
* [ ] Implementar **bomba C4 interactiva en 3D**:
  * Solo plantable dentro de `BombsiteA` / `BombsiteB`.
  * Teclado numérico 3D operable con la mano contraria (o raycast en Desktop).
  * Temporizador de **40 segundos** con LED y *beep* espacial acelerado.
  * Desactivado CT manteniendo botón/proximidad con barra de progreso diegética en el propio C4.
* **Checkpoint Quest 3:** Jugar rondas completas plantando y desactivando el C4 con las manos, verificando legibilidad del reloj en la muñeca y del LED del C4.

---

### Etapa 4: IA de Bots T vs CT y Hitboxes Articulados
**Objetivo:** Partidas 3v3 / 5v5 creíbles sin saturar la CPU de Quest 3.
* [ ] Construir grafo de navegación (*waypoints* + puntos de cobertura/ángulos) en `src/core/ai/`.
* [ ] Implementar FSM de bots:
  * **Terroristas (T):** Avanzar al sitio → cubrir portador → plantar C4 → defender ángulos post-plant.
  * **Anti-Terroristas (CT):** Sostener posiciones → reaccionar a disparos/pasos → rotar si el C4 es plantado → despejar y desactivar.
* [ ] Percepción optimizada: cono de visión + raycasts escalonados (**5–10 Hz por bot**, nunca todos en el mismo frame) + detección auditiva vinculada al ruido de disparos y pasos (respetando sigilo/agachado).
* [ ] Ajustar tiempo de reacción y dispersión de bots para que el combate sea justo **sin depender aún de granadas**.
* [ ] Integrar modelos humanoides `.glb` optimizados (<35 huesos, 1 material) con animaciones básicas e **hitboxes (cabeza, torso, piernas) acoplados a los huesos (`Bone`)** para que coincidan al correr o agacharse.
* **Checkpoint Quest 3:** Jugar una ronda completa con bots activos y verificar que el *frame time* se mantiene por debajo de `13.8 ms`.

---

### Etapa 5: Audio Espacial 3D (Pooling HRTF) y Pulido Visual
**Objetivo:** Inmersión táctica y acabado visual sólido en todo el mapa.
* [ ] Implementar motor sobre **Web Audio API** con **pool de voces limitado** (ej. máx. 12–16 fuentes simultáneas): usar `PannerNode` con `HRTF` para sonidos tácticos críticos (C4, disparos y pasos cercanos) y `equalpower` para sonidos lejanos/ambientales.
* [ ] Diferenciar superficies de pasos (arena, concreto, metal), atenuación por distancia y **voces cortas de radio táctico** (*"Bomb has been planted"*, *"Counter-Terrorists win"*, callouts de zona).
* [ ] Expandir el mapa desde el slice de Long A + Site A al resto de **Dust 2 optimizado** con *baked lightmaps* cálidos, texturas PBR ligeras y *skybox*/niebla sutil.
* [ ] Perfilado final de memoria (sin fugas al reiniciar rondas) y verificación de estabilidad prolongada en Quest 3.

---

### Etapa 6 (Post-MVP / Expansión Opcional)
* Granadas físicas en VR (Humo, Flashbang, HE) con lanzamiento basado en `linearVelocity` de la mano.
* Recarga física táctica completa (extraer cargador, agarrar nuevo del cinturón, accionar cerrojo).
* Economía por ronda y Buy Menu 3D diegético en *FreezeTime*.
* Penetración de balas (*wallbang*) por tipo de material.

---

## 6. Estrategia de Pruebas y Criterios de Aceptación

| Tipo de Prueba | Entorno | Frecuencia | Qué valida |
| :--- | :--- | :--- | :--- |
| **Lógica pura (Unit Tests)** | Node / Vitest | Cada cambio en `src/core/` | Rondas, C4, daño/hitboxes, sigilo/ruido, FSM de bots. |
| **Simulación Desktop** | Navegador PC (`DesktopAdapter`) | Continuo (90% del tiempo) | Escala, colisiones, agachado, rutas de bots, flujo de muerte. |
| **Validación Quest 3** | Meta Quest 3 (`adb reverse`) | Al cerrar cada Etapa | 72+ Hz reales en reloj 3D, cero GC spikes, *roomscale* sin atravesar paredes, confort y ergonomía. |
