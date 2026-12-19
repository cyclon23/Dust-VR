# Dust VR — Tactical Shooter para Meta Quest 3 & Desktop

Prototipo táctico en primera persona inspirado en **Dust 2 (Counter-Strike)** con apuntado físico estilo **Bodycam** (sin *crosshair* 2D flotante) diseñado para **Meta Quest 3 (WebXR)** y validación rápida en **Desktop**.

---

## Arquitectura

* **Lógica pura desacoplada (`src/core/`):** TypeScript puro sin dependencias de React ni Three.js (rondas, bomba C4, combate con armadura, catálogo/estado de armas, torso virtual de holster, *virtual stock*, balística anti-*barrel clipping*, locomoción *roomscale*, grafo A* y FSM de bots). 100% cubierto por tests unitarios en **Vitest**.
* **Input 6DoF unificado (`src/input/`):** `DesktopAdapter` (PointerLock + poses sintéticas de manos + ADS físico con clic derecho) y `WebXRAdapter` (tracking real HMD + Oculus Touch Plus + háptica).
* **Optimizado para Quest 3 (72–90 Hz):** Mapa Dust 2 modular en ≤ 8 *draw calls* (`InstancedMesh`), cero asignaciones `THREE.*` y cero `setState` dentro de `useFrame`, `<Physics interpolate={true}>`, raycasts de visión de bots escalonados a 6 Hz (máx. 1 raycast/frame), pool de 14 voces Web Audio con HRTF selectivo y cámara con `near = 0.025` m para miras *iron sights* sin *clipping*.

---

## Instalación y Comandos

```bash
npm install
npm run dev        # Servidor Vite en http://localhost:5173 (expuesto en LAN)
npm test           # Suite completa de pruebas unitarias (Vitest)
npm run typecheck  # Verificación TypeScript strict (tsc --noEmit)
npm run build      # Compilación de producción
```

---

## Cómo probar en Meta Quest 3 (Recomendado: `adb reverse`)

Usar `adb reverse` hace que `http://localhost:5173` en el navegador de Meta Quest 3 sea tratado como **Secure Context** (WebXR + WebAudio + Hot Reload sin pelearse con certificados HTTPS autofirmados):

1. Inicia el servidor en tu PC:
   ```bash
   npm run dev
   ```
2. Conecta tu Meta Quest 3 por USB (o ADB Wi-Fi) con Depuración USB activa y ejecuta:
   ```bash
   adb reverse tcp:5173 tcp:5173
   ```
3. Abre el navegador de Meta Quest 3 y entra a:
   ```text
   http://localhost:5173
   ```
4. Pulsa **Enter Quest 3 VR**.

### Controles en Meta Quest 3
* **Joystick izquierdo:** Moverse (orientado a la cabeza por defecto; inclinar <50% = caminar en sigilo sin ruido).
* **Cuerpo libre (espacio restringido):** Girar 360° físicamente, asomarse por esquinas (*peeking*), **agacharse físicamente** y **saltar físicamente** (calibrar altura con botón **Y** estando de pie).
* **Joystick derecho:** Giro asistido (*Snap Turn* 45° por defecto, configurable a giro suave en Ajustes VR).
* **Gatillo (mano dominante):** Disparar / Plantar C4 en Bombsite A.
* **Grip (mano dominante cerca del hombro/cadera/espalda):** Sacar/guardar armas del holster corporal (torso virtual inteligente).
* **Grip (mano secundaria cerca del guardamanos):** Agarre a dos manos con **culata virtual (*virtual stock*)**.
* **Botón B (mano derecha):** Recargar.
* **Botón A (mano derecha):** Salto de respaldo / Interactuar (desactivar C4 en CT).
* **Click joystick derecho:** Agacharse de respaldo (modo sentado).
* **Botón X (mano izquierda):** Encender/apagar láser táctico.
* **Botón Y (mano izquierda):** Calibrar altura de pie (`standingHeight`).
* **Click joystick izquierdo:** Saltar a la siguiente ronda.
* **Muñeca no dominante:** Reloj 3D diegético con FPS, `ms`, *draw calls*, HP, munición, temporizador y estado del C4.

---

## Controles en Desktop

| Tecla / Ratón | Acción |
| :--- | :--- |
| **Click en pantalla** | Activar Pointer Lock |
| **WASD** | Moverse |
| **Shift** | Caminar en sigilo (sin ruido de pasos) |
| **Ctrl / C** | Agacharse |
| **Space** | Saltar |
| **Click Izquierdo** | Disparar |
| **Click Derecho** | Apuntado físico *Bodycam* (alinear *iron sights* 3D con la cámara) |
| **1 / 2 / 3 / 4** | Cambiar arma del holster (Rifle / Pistola / Cuchillo / C4) |
| **R** | Recargar |
| **L** | Láser táctico ON/OFF |
| **E** | Plantar C4 (en Bombsite A como T) / Desactivar C4 (como CT) |
| **H** | Calibrar altura |
| **N** | Saltar a la siguiente ronda |

---

## Cómo cargar un mapa `.glb` exportado desde Blender

`Dust2Map` acepta el prop opcional `glbUrl`:
```tsx
<Dust2Map glbUrl="/models/dust2_optimized.glb" />
```
Si no se indica o falla la carga, usa automáticamente el mapa modular a escala real de Long A + Bombsite A + Spawns.

---

## Qué probar mañana en Meta Quest 3 (Checklist)
1. **Reloj de muñeca:** Verificar que marca **72+ FPS** (`< 13.8 ms`) y bajos *draw calls* dentro del visor.
2. **Calibración + Postura física:** Pulsa **Y** de pie, luego agáchate físicamente detrás de Car / cajas de Site A y prueba un salto físico.
3. **Anti-wallhack:** Acércate a un muro e intenta meter la cabeza; debe oscurecerse suavemente y evitar ver a través.
4. **Apuntado *Bodycam*:** Agarra el AK-47/M4 con dos manos cerca del hombro, alinea las miras de tritio contra las 5 dianas de Long A (escucha el *ding* en headshot y el aviso metálico en las últimas 5 balas) y prueba el láser con **X**.
5. **Ronda completa 3v3 + C4:** Avanza con tus bots a Bombsite A, saca el C4 de la espalda, plántalo tocando el teclado con la otra mano (o gatillo) y escucha el *beep* espacial 3D HRTF mientras los CT rotan a desactivar.
