import { useEffect, useMemo } from 'react';
import * as THREE from 'three';

/**
 * 1-draw-call procedural CS2 Dust 2 desert sky dome (zero external textures, Quest 3 friendly):
 * - Deep sunlit desert azure zenith -> warm golden-sand horizon haze
 * - Mie scattering solar halo + crisp sun disc aligned with directional sun (38, 52, 26)
 * - Soft high-altitude desert cirrus/altocumulus clouds (2D FBM projected onto dome) with warm solar shading
 */
export function DesertAtmosphere() {
  const skyMaterial = useMemo(() => {
    return new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        zenithColor: { value: new THREE.Color('#3f7fc4') },
        midSkyColor: { value: new THREE.Color('#80b5df') },
        horizonColor: { value: new THREE.Color('#e3cba4') },
        bottomColor: { value: new THREE.Color('#b09062') },
        sunDir: { value: new THREE.Vector3(38.0, 52.0, 26.0).normalize() },
      },
      vertexShader: `
        varying vec3 vWorldPosition;
        void main() {
          vec4 worldPosition = modelMatrix * vec4(position, 1.0);
          vWorldPosition = worldPosition.xyz;
          gl_Position = projectionMatrix * viewMatrix * worldPosition;
        }
      `,
      fragmentShader: `
        uniform vec3 zenithColor;
        uniform vec3 midSkyColor;
        uniform vec3 horizonColor;
        uniform vec3 bottomColor;
        uniform vec3 sunDir;
        varying vec3 vWorldPosition;

        float hash21(vec2 p) {
          p = fract(p * vec2(127.1, 311.7));
          p += dot(p, p + 34.5);
          return fract(p.x * p.y);
        }

        float valueNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          float a = hash21(i);
          float b = hash21(i + vec2(1.0, 0.0));
          float c = hash21(i + vec2(0.0, 1.0));
          float d = hash21(i + vec2(1.0, 1.0));
          return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
        }

        // 4-octave rotated FBM for organic high desert clouds (lightweight for Quest 3)
        float fbm(vec2 p) {
          float val = 0.0;
          float amp = 0.52;
          mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
          for (int i = 0; i < 4; i++) {
            val += amp * valueNoise(p);
            p = rot * p * 2.04 + vec2(17.3, 9.2);
            amp *= 0.5;
          }
          return val;
        }

        void main() {
          vec3 dir = normalize(vWorldPosition);
          float h = dir.y;
          float sunDot = max(dot(dir, sunDir), 0.0);

          // 1. Multi-stop Dust 2 sky gradient (horizon golden sand -> pale cerulean -> midday zenith)
          vec3 col;
          if (h >= 0.0) {
            float midT = smoothstep(0.0, 0.34, h);
            float topT = pow(clamp(h, 0.0, 1.0), 0.68);
            col = mix(horizonColor, midSkyColor, midT);
            col = mix(col, zenithColor, topT * 0.88);
          } else {
            col = mix(horizonColor, bottomColor, pow(clamp(-h, 0.0, 1.0), 0.55));
          }

          // 2. Golden desert atmospheric horizon haze (stronger toward sun azimuth)
          float horizonBand = exp(-abs(h) * 8.5);
          vec3 warmHaze = mix(horizonColor, vec3(0.97, 0.86, 0.66), 0.35 + 0.45 * pow(sunDot, 2.0));
          col = mix(col, warmHaze, horizonBand * 0.58);

          // 3. Mie scattering solar halo + crisp warm midday sun disc
          float mieWide = pow(sunDot, 6.0) * 0.24;
          float mieTight = pow(sunDot, 36.0) * 0.38;
          float sunCorona = pow(sunDot, 240.0) * 0.72;
          float sunDisc = smoothstep(0.9983, 0.99935, sunDot);

          col += vec3(1.0, 0.88, 0.68) * mieWide;
          col += vec3(1.0, 0.93, 0.78) * mieTight;
          col += vec3(1.0, 0.97, 0.89) * sunCorona;
          col = mix(col, vec3(1.35, 1.28, 1.12), sunDisc);

          // 4. Soft high-altitude desert clouds projected onto sky dome (early-out below horizon)
          if (h > 0.015) {
            vec2 skyUv = dir.xz / (h + 0.18) * 0.52;
            // Subtle wind stretch & domain warp
            vec2 warp = vec2(
              fbm(skyUv * 0.85 + vec2(3.1, 1.4)),
              fbm(skyUv * 0.85 + vec2(8.7, 5.2))
            );
            vec2 cloudUv = skyUv * vec2(1.15, 0.82) + (warp - 0.5) * 0.65;
            float density = fbm(cloudUv + vec2(2.4, -1.7));

            // Sculpt soft wispy desert clouds (leaving open blue sky overhead)
            float cloudMask = smoothstep(0.49, 0.82, density);
            float horizonFade = smoothstep(0.015, 0.22, h);
            float alpha = cloudMask * horizonFade * 0.72;

            if (alpha > 0.002) {
              // Directional self-shading toward sun for warm sunlit volume
              vec2 sunStep = normalize(sunDir.xz + vec2(0.0001)) * 0.14;
              float sunSample = fbm(cloudUv + vec2(2.4, -1.7) + sunStep);
              float lit = clamp(0.55 + (density - sunSample) * 2.4, 0.0, 1.0);

              vec3 cloudShadow = mix(vec3(0.76, 0.72, 0.68), horizonColor * 0.92, 0.35);
              vec3 cloudLit = vec3(1.0, 0.96, 0.88);
              vec3 cloudCol = mix(cloudShadow, cloudLit, lit);

              // Warm golden silver-lining glow near sun direction
              float silverLining = pow(sunDot, 5.0) * (1.0 - cloudMask * 0.55) * 0.34;
              cloudCol += vec3(1.0, 0.91, 0.73) * silverLining;

              // Gently tint lower clouds toward golden horizon haze
              cloudCol = mix(horizonColor * 1.03, cloudCol, smoothstep(0.02, 0.32, h));

              // Let the bright solar disc shine cleanly through thin wisps
              col = mix(col, cloudCol, alpha * (1.0 - sunDisc * 0.75));
            }
          }

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
  }, []);

  useEffect(() => {
    return () => {
      skyMaterial.dispose();
    };
  }, [skyMaterial]);

  return (
    <group name="desert-atmosphere">
      <mesh material={skyMaterial} scale={[195, 195, 195]}>
        <sphereGeometry args={[1, 24, 16]} />
      </mesh>
    </group>
  );
}
