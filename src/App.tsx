import { Trash2, FlipHorizontal2, RotateCw } from 'lucide-react';
import { EditorStage } from './ui/EditorStage';
import { Toolbar } from './ui/Toolbar';
import { FurniturePanel } from './ui/FurniturePanel';
import { PrintView } from './ui/PrintView';
import { useStore } from './store';
import { INCH } from './units';
import { armOf } from './measure/shape';
import './App.css';

function SelectionPanel() {
  const selectedId   = useStore(s => s.selectedId);
  const floors       = useStore(s => s.floors);
  const fi           = useStore(s => s.fi);
  const stageX       = useStore(s => s.stageX);
  const stageY       = useStore(s => s.stageY);
  const stageScale   = useStore(s => s.stageScale);
  const updateFurniture = useStore(s => s.updateFurniture);
  const deleteFurniture = useStore(s => s.deleteFurniture);
  const select       = useStore(s => s.select);

  if (!selectedId) return null;
  const item = floors[fi].furniture.find(f => f.id === selectedId);
  if (!item) return null;

  // Screen coordinates: center-bottom of item (accounting for rotation)
  const rad = item.rot * Math.PI / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const corners = [
    { x: item.x, y: item.y },
    { x: item.x + item.w * cos, y: item.y + item.w * sin },
    { x: item.x - item.h * sin, y: item.y + item.h * cos },
    { x: item.x + item.w * cos - item.h * sin, y: item.y + item.w * sin + item.h * cos },
  ];
  const centerX = corners.reduce((s, c) => s + c.x, 0) / 4;
  const maxY = Math.max(...corners.map(c => c.y));
  const sx = stageX + centerX * stageScale;
  const sy = stageY + maxY * stageScale + 12;

  const unit = INCH ? 2.54 : 1, un = INCH ? 'in' : 'cm'; // world units are cm
  const wCm = Math.round(item.w / unit * 10) / 10;
  const hCm = Math.round(item.h / unit * 10) / 10;
  const rot  = Math.round(item.rot);

  return (
    <div className="selection-panel" style={{ left: Math.max(8, Math.min(sx - 240, window.innerWidth - 500)), top: Math.min(window.innerHeight - (window.innerWidth < 768 ? 110 : 50), Math.max(8, sy)) }}>
      {item.name !== undefined && <input className="sel-name" value={item.name} placeholder="Name"
        onChange={e => updateFurniture(selectedId, { name: e.target.value })} />}
      <label>W <input type="number" value={wCm} min={1}
        onChange={e => +e.target.value > 0 && updateFurniture(selectedId, { w: +e.target.value * unit })} /> {un}</label>
      <label>D <input type="number" value={hCm} min={1}
        onChange={e => +e.target.value > 0 && updateFurniture(selectedId, { h: +e.target.value * unit })} /> {un}</label>
      {item.shape === 'L' && <label>Arm <input type="number" value={Math.round(armOf(item) / unit * 10) / 10} min={1}
        onChange={e => +e.target.value > 0 && updateFurniture(selectedId, { arm: +e.target.value * unit })} /> {un}</label>}
      {item.name !== undefined && <select aria-label="Shape" value={item.shape ?? 'rect'} onChange={e => updateFurniture(selectedId, { shape: e.target.value as 'rect' | 'round' | 'L' })}>
        <option value="rect">Rectangle</option><option value="round">Round</option><option value="L">L-shape</option>
      </select>}
      <label>R <input type="number" value={rot}
        onChange={e => updateFurniture(selectedId, { rot: +e.target.value })} /> °</label>
      <button className="sel-flip" title="Turn a quarter" aria-label="Turn a quarter" onClick={() => {
        // about its middle, so it turns on the spot
        const cx = corners.reduce((s, c) => s + c.x, 0) / 4, cy = corners.reduce((s, c) => s + c.y, 0) / 4;
        const r = ((item.rot + 90 + 180) % 360 + 360) % 360 - 180, a = r * Math.PI / 180;
        updateFurniture(selectedId, { rot: r, x: cx - (item.w / 2) * Math.cos(a) + (item.h / 2) * Math.sin(a), y: cy - (item.w / 2) * Math.sin(a) - (item.h / 2) * Math.cos(a) });
      }}><RotateCw size={14} /></button>
      {(item.name === undefined || item.shape === 'L') && <button className="sel-flip" aria-label="Flip" title="Mirror (e.g. move a door's hinge to the other side)"
        onClick={() => updateFurniture(selectedId, { flip: !item.flip })}><FlipHorizontal2 size={14} /></button>}
      <button className="sel-delete" title="Delete" onClick={() => { deleteFurniture(selectedId); select(null); }}>
        <Trash2 size={14} />
      </button>
    </div>
  );
}

export default function App() {
  return (
    <div className="app">
      <EditorStage />
      <Toolbar />
      <FurniturePanel />
      <SelectionPanel />
      <PrintView />
    </div>
  );
}
