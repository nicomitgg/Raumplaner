import { OrbitControls } from '@react-three/drei';
import { Canvas } from '@react-three/fiber';
import { useState } from 'react';
import { modelSize, parseGltf } from '../import/model';
import { FURNITURE_TYPES, TYPE_INFO, type FurnitureItem, type FurnitureType } from '../model/types';
import { FurnitureBody } from '../scene/Furniture';
import { getBlob } from '../store/db';
import { ColorPicker, Dialog, NumberField } from './controls';

export function FurnitureDialog({ initial, isNew, onSave, onClose, onDelete }: {
  initial: FurnitureItem; isNew: boolean; onSave: (f: FurnitureItem) => void; onClose: () => void; onDelete?: () => void;
}) {
  const [f, setF] = useState(initial);
  const upd = (p: Partial<FurnitureItem>) => setF((o) => ({ ...o, ...p }));
  const turn = () => upd({ modelTurn: (f.modelTurn + 1) % 4, width: f.depth, depth: f.width });
  const tilt = async () => {
    const modelTilt = (f.modelTilt + 1) % 4, b = await getBlob(f.modelId!);
    upd({ modelTilt, ...(b ? modelSize(await parseGltf(b.data), f.modelTurn, modelTilt) : {}) });
  };
  const r = Math.max(f.width, f.depth, f.height);
  return (
    <Dialog title={isNew ? 'Neues Möbel' : 'Möbel bearbeiten'} onClose={onClose}>
      <div className="preview3d">
        <Canvas key={initial.id} frameloop="demand" shadows camera={{ position: [r * 1.1, r * 1.1, r * 1.7], fov: 40 }}>
          <hemisphereLight args={['#ffffff', '#cbbfae', 1.8]} />
          <directionalLight position={[3, 6, 4]} intensity={2} />
          <FurnitureBody item={f} />
          <mesh position={[0, 0.005, f.depth / 2 + r * 0.16]} rotation={[-Math.PI / 2, 0, Math.PI]}>
            <circleGeometry args={[r * 0.1, 3, Math.PI / 2]} /><meshBasicMaterial color="#d1432f" />
          </mesh>
          <OrbitControls makeDefault target={[0, f.height / 2, 0]} />
        </Canvas>
        <span>Der rote Pfeil zeigt nach vorne</span>
      </div>
      {f.modelId && (
        <div className="row">
          <button onClick={turn}>Vorderseite drehen</button>
          <button onClick={() => void tilt()}>Aufrichten</button>
        </div>
      )}
      <div className="row">
        <label className="field wide"><span>Name</span><input value={f.name} maxLength={80} onChange={(e) => upd({ name: e.target.value })} /></label>
        <label className="field wide"><span>Art</span>
          <select value={f.type} onChange={(e) => {
            const type = e.target.value as FurnitureType, old = TYPE_INFO[f.type], [width, depth, height] = TYPE_INFO[type].size;
            upd({ type, ...(f.name === old.label ? { name: TYPE_INFO[type].label } : {}), ...(isNew && !f.modelId ? { width, depth, height } : {}) });
          }}>
            {FURNITURE_TYPES.map((t) => <option key={t} value={t}>{TYPE_INFO[t].label}</option>)}
          </select>
        </label>
        <NumberField label="Breite (cm)" value={f.width} max={10} live onChange={(width) => upd({ width })} />
        <NumberField label="Tiefe (cm)" value={f.depth} max={10} live onChange={(depth) => upd({ depth })} />
        <NumberField label="Höhe (cm)" value={f.height} max={10} live onChange={(height) => upd({ height })} />
      </div>
      {!f.modelId && <ColorPicker value={f.color} onChange={(color) => upd({ color })} />}
      <p className="note">{f.modelId ? 'Bitte echte Maße nachmessen: Das Modell wird genau darauf skaliert.' : 'Platzhalter in den angegebenen Maßen.'}</p>
      <div className="row end">
        {onDelete && <button className="danger" onClick={onDelete}>Aus Bibliothek löschen</button>}
        <button className="primary" onClick={() => onSave({ ...f, name: f.name.trim() || TYPE_INFO[f.type].label })}>{isNew ? 'In den Raum stellen' : 'Speichern'}</button>
      </div>
    </Dialog>
  );
}
