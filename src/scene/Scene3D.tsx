import { Edges, OrbitControls } from '@react-three/drei';
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { OrbitControls as Controls } from 'three-stdlib';
import { checkRoom } from '../arrange/rules';
import { bounds, cross, openingSpan, snapToWalls, wallGeos, wallPanels, type WallGeo } from '../model/geometry';
import type { FurnitureItem, Opening, Placed, Room } from '../model/types';
import { useRoom, useStore } from '../store/useStore';
import { FurnitureBody } from './Furniture';
import { floorTexture } from './textures';

const T = 0.12;
const OUTER = '#d5d6d0';
const ACCENT = '#1f7a63';
const WARN = '#d1432f';

function Leaf({ o, g, height }: { o: Opening; g: WallGeo; height: number }) {
  const s = openingSpan(o, g.length, height), w = s.x1 - s.x0, h = s.y1 - s.y0;
  if (o.kind === 'passage' || w <= 0 || h <= 0) return null;
  const f = 0.05;
  return (
    <group position={[s.x0, s.y0, -T / 2]}>
      {o.kind === 'door' ? (
        <>
          <mesh position={[w / 2, h / 2, 0]} castShadow><boxGeometry args={[w - 0.02, h - 0.01, 0.04]} /><meshStandardMaterial color="#e9e4d8" /></mesh>
          <mesh position={[o.hinge === 'start' ? w - 0.09 : 0.09, 1, 0.05]}><boxGeometry args={[0.12, 0.02, 0.03]} /><meshStandardMaterial color="#8c8f8d" metalness={0.6} roughness={0.4} /></mesh>
        </>
      ) : (
        <>
          <mesh position={[w / 2, h / 2, 0]}><boxGeometry args={[w, h, 0.01]} /><meshStandardMaterial color="#bfe0ee" transparent opacity={0.35} roughness={0.1} /></mesh>
          {([[w / 2, f / 2, w, f], [w / 2, h - f / 2, w, f], [f / 2, h / 2, f, h], [w - f / 2, h / 2, f, h], [w / 2, h / 2, f, h]] as const).map(([x, y, a, b], i) => (
            <mesh key={i} position={[x, y, 0]}><boxGeometry args={[a, b, 0.06]} /><meshStandardMaterial color="#fbfbf8" /></mesh>
          ))}
        </>
      )}
    </group>
  );
}

function WallMesh({ room, g, geos }: { room: Room; g: WallGeo; geos: WallGeo[] }) {
  const ref = useRef<THREE.Group>(null);
  const selected = useStore((s) => s.selection?.kind === 'wall' && s.selection.id === g.wall.id);
  const openings = useMemo(() => room.openings.filter((o) => o.wallId === g.wall.id), [room.openings, g.wall.id]);
  // Wände zwischen Kamera und Raum ausblenden.
  useFrame(({ camera }) => {
    const p = camera.position;
    if (ref.current) ref.current.visible = (p.x - g.a.x) * g.normal.x + (p.z - g.a.y) * g.normal.y > 0;
  });
  const n = geos.length;
  // An Außenecken verlängern, damit außen keine Lücke bleibt.
  const start = cross(geos[(g.index + n - 1) % n].dir, g.dir) > 0.01 ? T : 0;
  const end = cross(g.dir, geos[(g.index + 1) % n].dir) > 0.01 ? T : 0;
  const pick = (e: ThreeEvent<MouseEvent>) => {
    if (!ref.current?.visible || e.delta > 6) return;
    e.stopPropagation();
    useStore.getState().set({ selection: { kind: 'wall', id: g.wall.id } });
  };
  return (
    <group ref={ref} position={[g.a.x, 0, g.a.y]} rotation-y={-g.angle}>
      <group onClick={pick}>
        {wallPanels(g.length, room.height, openings).map((p, i) => {
          const x0 = p.x0 < 1e-6 ? -start : p.x0, x1 = p.x1 > g.length - 1e-6 ? g.length + end : p.x1;
          return (
            <mesh key={i} position={[(x0 + x1) / 2, (p.y0 + p.y1) / 2, -T / 2]} castShadow receiveShadow>
              <boxGeometry args={[x1 - x0, p.y1 - p.y0, T]} />
              {[0, 1, 2, 3, 4, 5].map((k) => (
                <meshStandardMaterial key={k} attach={`material-${k}`} color={k === 4 || k < 2 ? g.wall.color : OUTER} roughness={0.95} />
              ))}
            </mesh>
          );
        })}
      </group>
      {openings.map((o) => <Leaf key={o.id} o={o} g={g} height={room.height} />)}
      {selected && (
        <mesh position={[g.length / 2, 0.02, 0.02]}><boxGeometry args={[g.length, 0.04, 0.04]} /><meshBasicMaterial color={ACCENT} /></mesh>
      )}
    </group>
  );
}

function Floor({ room }: { room: Room }) {
  const shape = useMemo(() => new THREE.Shape(room.walls.map((w) => new THREE.Vector2(w.x, w.y))), [room.walls]);
  return (
    <mesh rotation-x={Math.PI / 2} receiveShadow>
      <shapeGeometry args={[shape]} />
      <meshStandardMaterial key={room.floor} map={floorTexture(room.floor)} side={THREE.DoubleSide} roughness={0.8} />
    </mesh>
  );
}

const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

function Piece({ p, item, room, bad, live }: { p: Placed; item: FurnitureItem; room: Room; bad: boolean; live: boolean }) {
  const selected = useStore((s) => s.selection?.kind === 'placed' && s.selection.id === p.id);
  const controls = useThree((s) => s.controls) as Controls | null;
  const grab = useRef<{ dx: number; dz: number } | null>(null);
  const hit = (e: ThreeEvent<PointerEvent>) => e.ray.intersectPlane(plane, new THREE.Vector3());
  const release = () => {
    if (!grab.current) return;
    grab.current = null;
    if (controls) controls.enabled = true;
    useStore.getState().endDrag();
  };
  // Erst antippen, dann ziehen: So dreht ein Wisch über ein Möbel weiterhin die Kamera.
  const down = (e: ThreeEvent<PointerEvent>) => {
    if (!live || !selected || p.locked) return;
    const h = hit(e);
    if (!h) return;
    e.stopPropagation();
    (e.target as Element).setPointerCapture(e.pointerId);
    grab.current = { dx: p.x - h.x, dz: p.y - h.z };
    if (controls) controls.enabled = false;
  };
  const move = (e: ThreeEvent<PointerEvent>) => {
    const h = grab.current && hit(e);
    if (!h) return;
    e.stopPropagation();
    const pos = snapToWalls(room, item, { x: h.x + grab.current!.dx, y: h.z + grab.current!.dz }, p.rot);
    useStore.getState().editRoom((r) => { Object.assign(r.placed.find((q) => q.id === p.id)!, pos); }, true);
  };
  const { width: w, depth: d, height: h } = item;
  return (
    <group
      position={[p.x, 0, p.y]} rotation-y={-p.rot}
      onClick={(e) => { if (e.delta > 6 || !live) return; e.stopPropagation(); useStore.getState().set({ selection: { kind: 'placed', id: p.id } }); }}
      onPointerDown={down} onPointerMove={move} onPointerUp={release} onPointerCancel={release}
    >
      <FurnitureBody item={item} />
      {(selected || bad) && (
        <>
          <mesh rotation-x={-Math.PI / 2} position-y={0.012} raycast={() => null}>
            <planeGeometry args={[w + 0.1, d + 0.1]} />
            <meshBasicMaterial color={bad ? WARN : ACCENT} transparent opacity={0.55} depthWrite={false} />
          </mesh>
          <mesh position-y={h / 2} raycast={() => null}>
            <boxGeometry args={[w, h, d]} /><meshBasicMaterial visible={false} />
            <Edges color={bad ? WARN : ACCENT} lineWidth={2} />
          </mesh>
        </>
      )}
    </group>
  );
}

function CameraFit({ room }: { room: Room }) {
  const { camera, controls, size } = useThree();
  const latest = useRef(room);
  latest.current = room;
  // Nur beim Raumwechsel neu ausrichten, nicht bei jeder Änderung.
  useEffect(() => {
    if (!controls) return;
    const b = bounds(latest.current.walls), cx = (b.minX + b.maxX) / 2, cz = (b.minY + b.maxY) / 2;
    const r = Math.hypot(b.maxX - b.minX, b.maxY - b.minY) * Math.max(1.12, 1.35 / (size.width / size.height));
    camera.position.set(cx + r * 0.32, r * 0.95 + 1, cz + r * 0.72);
    (controls as Controls).target.set(cx, 0.5, cz);
    (controls as Controls).update();
  }, [room.id, controls, camera]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

export default function Scene3D() {
  const room = useRoom();
  const furniture = useStore((s) => s.project!.furniture);
  const preview = useStore((s) => s.preview);
  const items = useMemo(() => new Map(furniture.map((f) => [f.id, f])), [furniture]);
  const placed = preview ?? room.placed;
  const issues = useMemo(() => checkRoom({ ...room, placed }, items), [room, placed, items]);
  const geos = useMemo(() => wallGeos(room.walls), [room.walls]);
  const b = bounds(room.walls), cx = (b.minX + b.maxX) / 2, cz = (b.minY + b.maxY) / 2;
  const r = Math.hypot(b.maxX - b.minX, b.maxY - b.minY) / 2 + 1;
  const target = useMemo(() => { const o = new THREE.Object3D(); o.position.set(cx, 0, cz); return o; }, [cx, cz]);
  return (
    <Canvas
      shadows="soft" frameloop="demand" dpr={[1, 2]} camera={{ fov: 42, near: 0.05, far: 300 }}
      onPointerMissed={() => useStore.getState().set({ selection: null })}
    >
      <color attach="background" args={['#e4e8e2']} />
      <hemisphereLight args={['#ffffff', '#cbbfae', 1.7]} />
      <primitive object={target} />
      <directionalLight
        key={room.id} position={[cx + r * 0.7, r * 2.2, cz + r * 0.5]} target={target} intensity={2} castShadow shadow-mapSize={[2048, 2048]} shadow-bias={-0.0004} shadow-normalBias={0.02}
        shadow-camera-left={-r * 1.3} shadow-camera-right={r * 1.3} shadow-camera-top={r * 1.3} shadow-camera-bottom={-r * 1.3} shadow-camera-far={r * 6}
      />
      <Floor room={room} />
      {geos.map((g) => <WallMesh key={g.wall.id} room={room} g={g} geos={geos} />)}
      {placed.map((p) => {
        const it = items.get(p.itemId);
        return it && <Piece key={p.id} p={p} item={it} room={room} bad={issues.has(p.id)} live={!preview} />;
      })}
      <OrbitControls makeDefault maxPolarAngle={Math.PI / 2 - 0.03} minDistance={0.8} maxDistance={r * 8} />
      <CameraFit room={room} />
    </Canvas>
  );
}
