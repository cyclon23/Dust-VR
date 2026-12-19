import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';

/**
 * Photorealistic 2K Equirectangular Desert Sky Dome (Poly Haven CC0 `kloofendal_48d_partly_cloudy_puresky`)
 * with an instant 0ms smooth desert gradient fallback while the 146 KB sky texture loads.
 * Single draw call, zero low-poly facets, crisp Quest 3 performance.
 */
export function DesertAtmosphere() {
  const meshRef = useRef<THREE.Mesh>(null);

  const fallbackMaterial = useMemo(() => {
    return new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        zenithColor: { value: new THREE.Color('#2c6bb3') },
        midSkyColor: { value: new THREE.Color('#6ca8de') },
        horizonColor: { value: new THREE.Color('#e6cfa8') },
        groundBounceColor: { value: new THREE.Color('#b6976c') },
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
        varying vec3 vDir;
        void main() {
          float h = normalize(vDir).y;
          vec3 sky = h >= 0.0
            ? mix(mix(horizonColor, midSkyColor, smoothstep(0.0, 0.28, h)), zenithColor, smoothstep(0.22, 0.88, h))
            : mix(horizonColor, groundBounceColor, smoothstep(0.0, 0.35, -h));
          gl_FragColor = vec4(sky, 1.0);
        }
      `,
    });
  }, []);

  useEffect(() => {
    let cancelled = false;
    let photoMat: THREE.MeshBasicMaterial | null = null;
    let skyTex: THREE.Texture | null = null;

    const loader = new THREE.TextureLoader();
    loader.load(
      '/textures/sky/desert_sky_2k.jpg',
      (tex) => {
        if (cancelled) {
          tex.dispose();
          return;
        }
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.mapping = THREE.EquirectangularReflectionMapping;
        tex.minFilter = THREE.LinearFilter;
        tex.magFilter = THREE.LinearFilter;
        tex.needsUpdate = true;
        skyTex = tex;

        photoMat = new THREE.MeshBasicMaterial({
          map: tex,
          side: THREE.BackSide,
          depthWrite: false,
          fog: false,
          toneMapped: true,
        });

        if (meshRef.current) {
          meshRef.current.material = photoMat;
        }
      },
      undefined,
      () => {
        // Keep smooth fallback shader if texture fails
      }
    );

    return () => {
      cancelled = true;
      if (meshRef.current) {
        meshRef.current.material = fallbackMaterial;
      }
      photoMat?.dispose();
      skyTex?.dispose();
      fallbackMaterial.dispose();
    };
  }, [fallbackMaterial]);

  return (
    <group name="desert-atmosphere">
      <mesh
        ref={meshRef}
        material={fallbackMaterial}
        scale={[195, 195, 195]}
        rotation={[0, 1.15, 0]}
        frustumCulled={false}
      >
        <sphereGeometry args={[1, 48, 32]} />
      </mesh>
    </group>
  );
}
