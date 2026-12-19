import { useEffect } from 'react';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';

export interface DesertEnvironmentProps {
  /** Environment reflection intensity assigned to `scene.environmentIntensity`. Default: `0.65`. */
  intensity?: number;
}

/**
 * Lightweight procedural PMREM Desert Environment Map (generated once on mount, zero external HDRIs).
 * Provides realistic sunlit desert sky + warm sand ground-bounce reflections on weapons,
 * metal doors, helmets, goggles, and vehicles at virtually zero runtime cost on Quest 3.
 */
export function DesertEnvironment({ intensity = 0.65 }: DesertEnvironmentProps) {
  const { gl, scene } = useThree();

  useEffect(() => {
    const pmremGenerator = new THREE.PMREMGenerator(gl);
    const envScene = new THREE.Scene();

    // 1. Miniature warm desert sky dome (clear zenith -> dusty sand horizon -> warm ground bounce)
    const skyGeo = new THREE.SphereGeometry(20, 24, 16);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        zenithColor: { value: new THREE.Color('#5a98d4') },
        horizonColor: { value: new THREE.Color('#eed4a8') },
        groundColor: { value: new THREE.Color('#b69260') },
      },
      vertexShader: `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 zenithColor;
        uniform vec3 horizonColor;
        uniform vec3 groundColor;
        varying vec3 vDir;
        void main() {
          float h = vDir.y;
          vec3 col = h >= 0.0
            ? mix(horizonColor, zenithColor, pow(h, 0.52))
            : mix(horizonColor, groundColor, pow(-h, 0.45));
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    const skyMesh = new THREE.Mesh(skyGeo, skyMat);
    envScene.add(skyMesh);

    // 2. High-energy solar disc aligned with the main directional light [35, 55, 25]
    const sunDir = new THREE.Vector3(35, 55, 25).normalize();
    const sunGeo = new THREE.SphereGeometry(2.1, 16, 12);
    const sunMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(5.2, 4.4, 3.1),
      toneMapped: false,
    });
    const sunMesh = new THREE.Mesh(sunGeo, sunMat);
    sunMesh.position.copy(sunDir).multiplyScalar(15);
    envScene.add(sunMesh);

    // 3. Soft warm atmospheric sun halo
    const haloGeo = new THREE.SphereGeometry(4.6, 16, 12);
    const haloMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(1.9, 1.62, 1.2),
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      toneMapped: false,
    });
    const haloMesh = new THREE.Mesh(haloGeo, haloMat);
    haloMesh.position.copy(sunDir).multiplyScalar(15.2);
    envScene.add(haloMesh);

    // 4. Warm sunlit sandstone bounce cards around horizon for richer metallic reflections
    const bounceGeo = new THREE.PlaneGeometry(14, 6);
    const warmBounceMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(1.35, 1.12, 0.8),
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    const coolShadowBounceMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0.75, 0.84, 0.96),
      side: THREE.DoubleSide,
      toneMapped: false,
    });

    const warmCard = new THREE.Mesh(bounceGeo, warmBounceMat);
    warmCard.position.set(-12, 1.5, -10);
    warmCard.lookAt(0, 0, 0);
    envScene.add(warmCard);

    const coolCard = new THREE.Mesh(bounceGeo, coolShadowBounceMat);
    coolCard.position.set(12, 2.5, -11);
    coolCard.lookAt(0, 0, 0);
    envScene.add(coolCard);

    const renderTarget = pmremGenerator.fromScene(envScene, 0.04);

    // Dispose temporary miniature scene & generator immediately after baking PMREM
    skyGeo.dispose();
    skyMat.dispose();
    sunGeo.dispose();
    sunMat.dispose();
    haloGeo.dispose();
    haloMat.dispose();
    bounceGeo.dispose();
    warmBounceMat.dispose();
    coolShadowBounceMat.dispose();
    pmremGenerator.dispose();

    const prevEnvironment = scene.environment;
    const prevIntensity = scene.environmentIntensity;

    scene.environment = renderTarget.texture;
    scene.environmentIntensity = intensity;

    // Upgrade IBL to real 2K photographic Poly Haven desert sky once loaded
    let cancelled = false;
    let photoEnvRT: THREE.WebGLRenderTarget | null = null;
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
        const pmrem = new THREE.PMREMGenerator(gl);
        pmrem.compileEquirectangularShader();
        photoEnvRT = pmrem.fromEquirectangular(tex);
        pmrem.dispose();
        tex.dispose();

        scene.environment = photoEnvRT.texture;
      },
      undefined,
      () => {
        // Keep procedural PMREM fallback if sky image unavailable
      }
    );

    return () => {
      cancelled = true;
      if (
        scene.environment === renderTarget.texture ||
        (photoEnvRT && scene.environment === photoEnvRT.texture)
      ) {
        scene.environment = prevEnvironment;
        scene.environmentIntensity = prevIntensity;
      }
      photoEnvRT?.dispose();
      renderTarget.dispose();
    };
  }, [gl, scene, intensity]);

  return null;
}
