import { Component, useMemo, useRef, useState, type ReactNode } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { OrbitControls, RoundedBox } from "@react-three/drei";
import { useReducedMotion } from "framer-motion";
import * as THREE from "three";
import { RotateCcw, Route, Truck as TruckIcon } from "lucide-react";

/* ------------------------------------------------------------------ */
/* Optional WebGL fallback                                             */
/* ------------------------------------------------------------------ */

export function SceneFallback() {
  return (
    <div className="flex h-full w-full items-center justify-center p-8" aria-hidden="true">
      <div className="relative flex flex-col items-center text-center">
        <div className="absolute -inset-10 rounded-full bg-brand-400/10 blur-3xl" />
        <div className="relative flex h-24 w-24 items-center justify-center rounded-[28px] border border-brand-300/30 bg-white/[0.06] text-brand-300 shadow-glow backdrop-blur">
          <TruckIcon size={44} strokeWidth={1.6} />
        </div>
        <div className="relative mt-5 inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.05] px-3 py-1.5 text-[11px] font-semibold text-brand-100/80">
          <Route size={13} aria-hidden="true" />
          Smart collection loop · demo diorama
        </div>
        <p className="relative mt-3 max-w-xs text-xs leading-5 text-slate-300/80">
          Interactive 3D preview is unavailable in this browser. Every workflow works without it.
        </p>
      </div>
    </div>
  );
}

interface BoundaryProps {
  children: ReactNode;
  fallback: ReactNode;
}

export class SceneErrorBoundary extends Component<BoundaryProps, { hasError: boolean }> {
  constructor(props: BoundaryProps) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) return this.props.fallback;
    return this.props.children;
  }
}

function webglAvailable(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const canvas = document.createElement("canvas");
    return Boolean(
      window.WebGLRenderingContext &&
        (canvas.getContext("webgl2") || canvas.getContext("webgl") || canvas.getContext("experimental-webgl")),
    );
  } catch {
    return false;
  }
}

/* ------------------------------------------------------------------ */
/* Scene parts                                                         */
/* ------------------------------------------------------------------ */

const BUILDINGS: Array<{
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  color: string;
  accent?: boolean;
}> = [
  { x: -4.65, z: -2.85, w: 0.95, d: 0.95, h: 2.35, color: "#16405A" },
  { x: -3.45, z: -3.0, w: 0.8, d: 0.8, h: 1.5, color: "#235B70" },
  { x: -2.3, z: -2.75, w: 1.0, d: 0.9, h: 1.95, color: "#12354B" },
  { x: -0.65, z: -2.9, w: 1.55, d: 0.95, h: 1.1, color: "#DCE9E7", accent: true },
  { x: 0.9, z: -2.95, w: 0.85, d: 0.85, h: 2.65, color: "#0F5B57" },
  { x: 2.05, z: -2.75, w: 0.9, d: 0.9, h: 1.7, color: "#1B4A60" },
  { x: 3.35, z: -3.0, w: 1.1, d: 0.9, h: 2.05, color: "#163B52" },
  { x: 4.75, z: -2.55, w: 0.9, d: 0.9, h: 1.3, color: "#2A6075" },
];

const TREES: Array<[number, number, number]> = [
  [-5.35, -1.05, 0.9],
  [-1.55, -1.25, 1.05],
  [1.45, -1.2, 0.95],
  [4.15, -1.3, 1.0],
  [5.35, -1.0, 0.8],
];

function Buildings() {
  return (
    <group>
      {BUILDINGS.map((b, i) => {
        const bandCount = Math.max(1, Math.floor(b.h / 0.62));
        return (
          <group key={i}>
            <RoundedBox
              args={[b.w, b.h, b.d]}
              radius={0.09}
              smoothness={3}
              position={[b.x, b.h / 2, b.z]}
              castShadow
              receiveShadow
            >
              <meshStandardMaterial color={b.color} roughness={0.62} metalness={0.08} />
            </RoundedBox>
            {Array.from({ length: bandCount }).map((_, band) => {
              const y = 0.42 + band * 0.58;
              if (y > b.h - 0.18) return null;
              return (
                <mesh key={band} position={[b.x, y, b.z + b.d / 2 + 0.012]}>
                  <boxGeometry args={[b.w * 0.66, 0.055, 0.02]} />
                  <meshStandardMaterial
                    color={b.accent ? "#0F766E" : "#A7F3DF"}
                    emissive={b.accent ? "#0D9488" : "#2DD4BF"}
                    emissiveIntensity={b.accent ? 0.4 : 0.95}
                    roughness={0.4}
                  />
                </mesh>
              );
            })}
            <RoundedBox
              args={[b.w * 0.66, 0.07, b.d * 0.66]}
              radius={0.03}
              smoothness={2}
              position={[b.x, b.h + 0.035, b.z]}
              castShadow
            >
              <meshStandardMaterial color="#0B2A3C" roughness={0.7} />
            </RoundedBox>
            {b.h > 2.2 ? (
              <mesh position={[b.x, b.h + 0.42, b.z]} castShadow>
                <cylinderGeometry args={[0.025, 0.025, 0.72, 8]} />
                <meshStandardMaterial color="#8FD8CD" metalness={0.4} roughness={0.4} />
              </mesh>
            ) : null}
          </group>
        );
      })}
    </group>
  );
}

function Trees() {
  return (
    <group>
      {TREES.map(([x, z, scale], i) => (
        <group key={i} position={[x, 0, z]} scale={scale}>
          <mesh position={[0, 0.16, 0]} castShadow>
            <cylinderGeometry args={[0.055, 0.075, 0.32, 8]} />
            <meshStandardMaterial color="#6B4F3A" roughness={0.9} />
          </mesh>
          <mesh position={[0, 0.48, 0]} castShadow>
            <icosahedronGeometry args={[0.28, 1]} />
            <meshStandardMaterial color={i % 2 === 0 ? "#1F9D7A" : "#2CB38B"} roughness={0.8} />
          </mesh>
          <mesh position={[0.12, 0.68, 0.02]} castShadow>
            <icosahedronGeometry args={[0.18, 1]} />
            <meshStandardMaterial color="#34C59A" roughness={0.8} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

function Bin({
  position,
  rotation = 0,
  color = "#0F9F7E",
}: {
  position: [number, number, number];
  rotation?: number;
  color?: string;
}) {
  return (
    <group position={position} rotation={[0, rotation, 0]}>
      <RoundedBox args={[0.36, 0.4, 0.34]} radius={0.05} smoothness={2} position={[0, 0.2, 0]} castShadow>
        <meshStandardMaterial color={color} roughness={0.55} />
      </RoundedBox>
      <RoundedBox args={[0.4, 0.08, 0.38]} radius={0.035} smoothness={2} position={[0, 0.43, 0]} castShadow>
        <meshStandardMaterial color="#0B3B35" roughness={0.6} />
      </RoundedBox>
      <mesh position={[0, 0.2, 0.172]}>
        <boxGeometry args={[0.2, 0.05, 0.012]} />
        <meshStandardMaterial color="#A7F3DF" emissive="#34D3AE" emissiveIntensity={0.35} />
      </mesh>
      {/* A small pile of bags on one bin hints at overflow. */}
      <mesh position={[0.12, 0.51, 0.02]} castShadow>
        <sphereGeometry args={[0.09, 12, 10]} />
        <meshStandardMaterial color="#E2E8F0" roughness={0.85} />
      </mesh>
    </group>
  );
}

function GarbageTruck({ reducedMotion }: { reducedMotion: boolean }) {
  const group = useRef<THREE.Group | null>(null);
  const wheels = [1.0, -0.32, -0.98];

  useFrame(({ clock }) => {
    if (!group.current || reducedMotion) return;
    const t = clock.getElapsedTime();
    group.current.position.y = 0.02 + Math.sin(t * 1.3) * 0.018;
    group.current.rotation.z = Math.sin(t * 1.1) * 0.006;
  });

  return (
    <group ref={group} position={[0.55, 0.02, 1.55]} rotation={[0, -0.48, 0]} scale={0.82}>
      {/* chassis */}
      <RoundedBox args={[2.72, 0.28, 1.06]} radius={0.08} smoothness={2} position={[0, 0.56, 0]} castShadow>
        <meshStandardMaterial color="#0B1B2B" roughness={0.75} />
      </RoundedBox>
      {/* cab */}
      <RoundedBox args={[0.86, 0.96, 1.06]} radius={0.15} smoothness={3} position={[1.03, 1.04, 0]} castShadow>
        <meshStandardMaterial color="#12B8A0" roughness={0.35} metalness={0.12} />
      </RoundedBox>
      <mesh position={[1.485, 1.2, 0]}>
        <boxGeometry args={[0.035, 0.42, 0.8]} />
        <meshStandardMaterial color="#071521" roughness={0.15} metalness={0.4} />
      </mesh>
      {[-1, 1].map((side) => (
        <mesh key={side} position={[1.08, 1.22, side * 0.535]}>
          <boxGeometry args={[0.46, 0.34, 0.025]} />
          <meshStandardMaterial color="#071521" roughness={0.15} metalness={0.4} />
        </mesh>
      ))}
      <mesh position={[1.04, 1.56, 0]}>
        <boxGeometry args={[0.26, 0.09, 0.54]} />
        <meshStandardMaterial color="#FBBF24" emissive="#F59E0B" emissiveIntensity={0.65} />
      </mesh>
      {/* compactor body */}
      <RoundedBox args={[1.74, 1.16, 1.12]} radius={0.14} smoothness={3} position={[-0.42, 1.15, 0]} castShadow>
        <meshStandardMaterial color="#E4EFEC" roughness={0.42} metalness={0.05} />
      </RoundedBox>
      <mesh position={[-0.42, 0.86, 0]} castShadow>
        <boxGeometry args={[1.72, 0.2, 1.14]} />
        <meshStandardMaterial color="#0D9488" roughness={0.45} />
      </mesh>
      <mesh position={[-0.42, 1.2, 0.568]}>
        <boxGeometry args={[1.36, 0.07, 0.018]} />
        <meshStandardMaterial color="#0F766E" roughness={0.5} />
      </mesh>
      <mesh position={[-0.42, 1.08, -0.568]}>
        <boxGeometry args={[1.36, 0.07, 0.018]} />
        <meshStandardMaterial color="#0F766E" roughness={0.5} />
      </mesh>
      {/* rear hopper */}
      <RoundedBox
        args={[0.56, 0.96, 1.06]}
        radius={0.11}
        smoothness={3}
        position={[-1.46, 1.0, 0]}
        rotation={[0, 0, 0.2]}
        castShadow
      >
        <meshStandardMaterial color="#0F766E" roughness={0.5} />
      </RoundedBox>
      {[-1, 1].map((side) => (
        <mesh key={side} position={[-1.35, 0.78, side * 0.58]} rotation={[0, 0, 0.3]} castShadow>
          <boxGeometry args={[0.52, 0.11, 0.07]} />
          <meshStandardMaterial color="#0B3B3A" roughness={0.6} />
        </mesh>
      ))}
      {/* headlights */}
      {[-1, 1].map((side) => (
        <mesh key={side} position={[1.49, 0.8, side * 0.35]}>
          <boxGeometry args={[0.03, 0.12, 0.2]} />
          <meshStandardMaterial color="#FEF3C7" emissive="#FDE68A" emissiveIntensity={1.2} />
        </mesh>
      ))}
      {/* wheels */}
      {wheels.map((x) =>
        [-1, 1].map((side) => (
          <group key={`${x}-${side}`} position={[x, 0.32, side * 0.56]}>
            <mesh rotation={[Math.PI / 2, 0, 0]} castShadow>
              <cylinderGeometry args={[0.32, 0.32, 0.22, 22]} />
              <meshStandardMaterial color="#0A1220" roughness={0.92} />
            </mesh>
            <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, 0, side * 0.115]}>
              <cylinderGeometry args={[0.13, 0.13, 0.015, 18]} />
              <meshStandardMaterial color="#7C8DA1" roughness={0.5} metalness={0.35} />
            </mesh>
          </group>
        )),
      )}
    </group>
  );
}

function RoutePath({ reducedMotion }: { reducedMotion: boolean }) {
  const curve = useMemo(
    () =>
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(-5.1, 0.075, 1.5),
        new THREE.Vector3(-3.1, 0.075, 1.5),
        new THREE.Vector3(-1.65, 0.075, 1.5),
        new THREE.Vector3(0.1, 0.075, 1.55),
        new THREE.Vector3(1.9, 0.075, 1.55),
        new THREE.Vector3(3.35, 0.075, 1.85),
        new THREE.Vector3(4.3, 0.075, 2.45),
        new THREE.Vector3(4.95, 0.075, 2.95),
      ]),
    [],
  );
  const pulses = useRef<Array<THREE.Mesh | null>>([]);

  useFrame(({ clock }) => {
    if (reducedMotion) return;
    const t = clock.getElapsedTime();
    pulses.current.forEach((mesh, i) => {
      if (!mesh) return;
      const u = (t * 0.055 + i * 0.34) % 1;
      const point = curve.getPointAt(u);
      mesh.position.set(point.x, point.y + 0.06, point.z);
    });
  });

  return (
    <group>
      <mesh>
        <tubeGeometry args={[curve, 140, 0.048, 8, false]} />
        <meshStandardMaterial color="#34D3AE" emissive="#0D9488" emissiveIntensity={1.5} roughness={0.3} />
      </mesh>
      {[0, 1, 2].map((i) => {
        const p = curve.getPointAt(i * 0.34);
        return (
          <mesh
            key={i}
            ref={(el) => {
              pulses.current[i] = el;
            }}
            position={[p.x, p.y + 0.06, p.z]}
          >
            <sphereGeometry args={[0.085, 14, 12]} />
            <meshStandardMaterial color="#D1FAF0" emissive="#5EEAD4" emissiveIntensity={1.8} />
          </mesh>
        );
      })}
    </group>
  );
}

function Diorama({ reducedMotion }: { reducedMotion: boolean }) {
  return (
    <group position={[0, -0.55, 0]}>
      {/* platform */}
      <RoundedBox args={[12.8, 0.62, 9.2]} radius={0.24} smoothness={4} position={[0, -0.31, 0]} receiveShadow>
        <meshStandardMaterial color="#0A2233" roughness={0.9} />
      </RoundedBox>
      <RoundedBox args={[12.3, 0.1, 8.7]} radius={0.12} smoothness={3} position={[0, 0.03, 0]} receiveShadow>
        <meshStandardMaterial color="#103449" roughness={0.94} />
      </RoundedBox>

      {/* roads and paving */}
      <mesh position={[0, 0.087, 1.5]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[11.5, 2.2]} />
        <meshStandardMaterial color="#1C374B" roughness={0.96} />
      </mesh>
      <mesh position={[4.45, 0.088, 2.0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[2.4, 4.0]} />
        <meshStandardMaterial color="#1C374B" roughness={0.96} />
      </mesh>
      <RoundedBox args={[11.4, 0.08, 0.78]} radius={0.04} smoothness={2} position={[0, 0.06, 0.02]} receiveShadow>
        <meshStandardMaterial color="#274D63" roughness={0.9} />
      </RoundedBox>
      {/* lane markings */}
      {Array.from({ length: 10 }).map((_, i) => (
        <mesh key={i} position={[-4.8 + i * 1.02, 0.093, 1.5]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[0.46, 0.06]} />
          <meshStandardMaterial color="#C7D8E2" roughness={0.8} />
        </mesh>
      ))}
      {[0.6, 1.5, 2.4, 3.3].map((z, i) => (
        <mesh key={i} position={[4.45, 0.094, z]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[0.06, 0.4]} />
          <meshStandardMaterial color="#C7D8E2" roughness={0.8} />
        </mesh>
      ))}

      {/* green pockets */}
      {[
        [-4.7, -1.05, 2.3, 1.35],
        [-1.95, -1.3, 1.9, 0.95],
        [1.45, -1.25, 2.0, 1.05],
        [4.2, -1.3, 1.6, 1.1],
      ].map(([x, z, w, d], i) => (
        <RoundedBox key={i} args={[w, 0.07, d]} radius={0.04} smoothness={2} position={[x, 0.1, z]} receiveShadow>
          <meshStandardMaterial color="#0E3D37" roughness={0.9} />
        </RoundedBox>
      ))}

      <Buildings />
      <Trees />

      {/* small depot canopy near the route start */}
      <group position={[-5.25, 0.1, 0.05]}>
        <RoundedBox args={[0.95, 0.38, 0.56]} radius={0.06} smoothness={2} position={[0, 0.19, 0]} castShadow>
          <meshStandardMaterial color="#0F766E" roughness={0.55} />
        </RoundedBox>
        <RoundedBox args={[1.08, 0.08, 0.68]} radius={0.04} smoothness={2} position={[0, 0.42, 0]} castShadow>
          <meshStandardMaterial color="#DCE9E7" roughness={0.55} />
        </RoundedBox>
        <mesh position={[0, 0.2, 0.285]}>
          <boxGeometry args={[0.5, 0.08, 0.012]} />
          <meshStandardMaterial color="#FDE68A" emissive="#FBBF24" emissiveIntensity={0.7} />
        </mesh>
      </group>

      <Bin position={[-3.15, 0.12, 0.14]} rotation={0.08} />
      <Bin position={[2.15, 0.12, 0.1]} rotation={-0.06} color="#12977A" />
      <Bin position={[5.5, 0.12, 1.8]} rotation={0.5} color="#0F9F7E" />

      <RoutePath reducedMotion={reducedMotion} />
      <GarbageTruck reducedMotion={reducedMotion} />

      {/* landfill destination mound and flag */}
      <group position={[5.05, 0.08, 3.1]}>
        <mesh position={[0, 0.1, 0]} scale={[0.8, 0.42, 0.55]} castShadow receiveShadow>
          <sphereGeometry args={[0.48, 24, 16]} />
          <meshStandardMaterial color="#7C6748" roughness={1} />
        </mesh>
        <mesh position={[0.28, 0.25, -0.05]} scale={[0.55, 0.3, 0.42]} castShadow>
          <sphereGeometry args={[0.42, 20, 14]} />
          <meshStandardMaterial color="#9A7E55" roughness={1} />
        </mesh>
        <mesh position={[-0.22, 0.5, 0]} castShadow>
          <cylinderGeometry args={[0.025, 0.025, 0.72, 8]} />
          <meshStandardMaterial color="#E2E8F0" metalness={0.2} roughness={0.5} />
        </mesh>
        <mesh position={[-0.06, 0.79, 0]} castShadow>
          <boxGeometry args={[0.34, 0.2, 0.03]} />
          <meshStandardMaterial color="#F59E0B" emissive="#D97706" emissiveIntensity={0.55} roughness={0.4} />
        </mesh>
      </group>
    </group>
  );
}

function Scene({ reducedMotion }: { reducedMotion: boolean }) {
  return (
    <>
      <hemisphereLight args={["#C7F9EE", "#071521", 0.72]} />
      <ambientLight intensity={0.42} color="#D9ECFF" />
      <directionalLight
        position={[6.5, 10, 6]}
        intensity={2.35}
        color="#FFF6E5"
        castShadow
        shadow-mapSize-width={1024}
        shadow-mapSize-height={1024}
        shadow-camera-left={-9}
        shadow-camera-right={9}
        shadow-camera-top={9}
        shadow-camera-bottom={-9}
        shadow-bias={-0.0004}
      />
      <directionalLight position={[-7, 5, -5]} intensity={0.85} color="#5EEAD4" />
      <Diorama reducedMotion={reducedMotion} />
      <OrbitControls
        makeDefault
        target={[0, 0.75, 0]}
        enablePan={false}
        enableZoom={false}
        autoRotate={!reducedMotion}
        autoRotateSpeed={0.55}
        rotateSpeed={0.48}
        minPolarAngle={Math.PI / 5}
        maxPolarAngle={Math.PI / 2.25}
        dampingFactor={0.08}
        enableDamping
      />
    </>
  );
}

/**
 * Lazy-loaded 3D hero diorama. Drag to orbit. Auto-rotation stops when the
 * visitor prefers reduced motion. Falls back to a static panel without WebGL.
 */
export default function AuthScene() {
  const prefersReduced = useReducedMotion();
  const reducedMotion = Boolean(prefersReduced);
  const canUseWebGL = useMemo(() => webglAvailable(), []);
  const [resetKey, setResetKey] = useState(0);
  if (!canUseWebGL) return <SceneFallback />;

  return (
    <div className="relative h-full w-full">
      <div className="h-full w-full" aria-hidden="true">
        <SceneErrorBoundary fallback={<SceneFallback />}>
          <Canvas
            key={resetKey}
            shadows
            dpr={[1, 1.6]}
            camera={{ position: [9.8, 7.5, 11.6], fov: 31, near: 0.1, far: 80 }}
            gl={{ antialias: true, alpha: true, powerPreference: "high-performance" }}
            fallback={<SceneFallback />}
          >
            <Scene reducedMotion={reducedMotion} />
          </Canvas>
        </SceneErrorBoundary>
      </div>
      <button
        type="button"
        onClick={() => setResetKey((k) => k + 1)}
        className="absolute bottom-8 right-4 z-20 inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-ink-950/55 px-3 py-1.5 text-[10px] font-semibold text-slate-200 backdrop-blur-md transition hover:border-brand-300/40 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300"
      >
        <RotateCcw size={11} aria-hidden="true" />
        Reset view
      </button>
    </div>
  );
}
