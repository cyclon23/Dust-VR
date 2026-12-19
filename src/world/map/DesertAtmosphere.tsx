import { useEffect, useMemo } from 'react';
import * as THREE from 'three';

/**
 * Silky-smooth 1-draw-call Dust 2 desert sky dome (48x32 sphere, zero low-poly facets):
 * - Rich Mediterranean/desert midday zenith -> dusty warm horizon haze
 * - Smooth sunlit high-altitude cirrus/cumulus clouds via soft 4-octave FBM
 * - Natural solar Mie scattering halo + crisp sun disc aligned with directional sun light
 */
export function DesertAtmosphere() {
  const skyMaterial = useMemo(() => {
    return new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        zenithColor: { value: new THREE.Color('#2c6bb3') },
        midSkyColor: { value: new THREE.Color('#6ca8de') },
        horizonColor: { value: new THREE.Color('#e6cfa8') },
        groundBounceColor: { value: new THREE.Color('#b6976c') },
        sunDir: { value: new THREE.Vector3(38, 52, 26).normalize() },
      },
      vertexShader: `
        varying vec3 vDir;
        void main() {
          vec4 worldPos = modelMatrix * vec4(position, 1.0);
          vDir = normalize(worldPos.xyz);
          gl_Position = projectionMatrix * viewMatrix * worldPos;
        }
      `,
      fragmentShader: `
        uniform vec3 zenithColor;
        uniform vec3 midSkyColor;
        uniform vec3 horizonColor;
        uniform vec3 groundBounceColor;
        uniform vec3 sunDir;
        varying vec3 vDir;

        float hash21(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }

        float valueNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          // Quintic smoothstep eliminates grid/facet artifacts completely
          vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
          float a = hash21(i);
          float b = hash21(i + vec2(1.0, 0.0));
          float c = hash21(i + vec2(0.0, 1.0));
          float d = hash21(i + vec2(1.0, 1.0));
          return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
        }

        float fbm(vec2 p) {
          mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
          float v = 0.0;
          float amp = 0.5;
          for (int i = 0; i < 4; i++) {
            v += amp * valueNoise(p);
            p = rot * p * 2.04 + vec2(17.1, 31.7);
            amp *= 0.5;
          }
          return v;
        }

        void main() {
          vec3 dir = normalize(vDir);
          float h = dir.y;

          vec3 sky;
          if (h >= 0.0) {
            float t1 = smoothstep(0.0, 0.28, h);
            float t2 = smoothstep(0.22, 0.88, h);
            sky = mix(horizonColor, midSkyColor, t1);
            sky = mix(sky, zenithColor, t2);
          } else {
            sky = mix(horizonColor, groundBounceColor, smoothstep(0.0, 0.35, -h));
          }

          // Solar Mie scattering halo + crisp sun disc
          float sunDot = max(dot(dir, sunDir), 0.0);
          float mieHalo = pow(sunDot, 7.0) * 0.26 + pow(sunDot, 42.0) * 0.42;
          float sunDisc = smoothstep(0.9985, 0.9996, sunDot);
          sky += vec3(1.0, 0.90, 0.72) * mieHalo;
          sky += vec3(1.0, 0.97, 0.88) * sunDisc * 1.3;

          // Silky high-altitude desert clouds (fade out cleanly near horizon)
          if (h > 0.03) {
            vec2 cloudUv = dir.xz / (h + 0.22) * 1.15 + vec2(1.4, -0.7);
            float n = fbm(cloudUv);
            float detail = fbm(cloudUv * 2.3 + vec2(4.2, 2.8));
            float cloudDensity = smoothstep(0.50, 0.82, n * 0.75 + detail * 0.25);
            float horizonFade = smoothstep(0.03, 0.22, h);
            cloudDensity *= horizonFade * 0.72;

            vec3 cloudLit = mix(vec3(0.95, 0.94, 0.91), vec3(1.0, 0.95, 0.84), pow(sunDot, 3.0));
            vec3 cloudShade = vec3(0.76, 0.80, 0.86);
            vec3 cloudCol = mix(cloudShade, cloudLit, smoothstep(0.45, 0.78, n));
            sky = mix(sky, cloudCol, cloudDensity);
          }

          // Subtle warm desert haze band right at the horizon
          float haze = exp(-abs(h) * 11.0) * 0.35;
          sky = mix(sky, horizonColor, haze);

          gl_FragColor = vec4(sky, 1.0);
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
      <mesh material={skyMaterial} scale={[195, 195, 195]} frustumCulled={false}>
        <sphereGeometry args={[1, 48, 32]} />
      </mesh>
    </group>
  );
}
