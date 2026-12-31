import { useState } from 'react';
import {
  MousePointer2, Eraser, Minus, Grid3X3,
  Tag, ChevronUp, ChevronDown, Trash2, Printer,
  Save, FolderOpen, HelpCircle, Scissors, Camera, Sofa, Pencil, MoreHorizontal,
} from 'lucide-react';
import { CutoutsSheet } from './CutoutsSheet';
import { PhotoMeasure } from './PhotoMeasure';
import { Sketch } from './Sketch';
import { useStore } from '../store';
import { Tool } from '../constants';
import Konva from 'konva';
import { toDxf } from '../measure/dxf';
import { saveFile } from './saveFile';
import { showAll } from './fit';

/** The floor plan as a picture on white, for apps that only take an image to trace. */
async function picture(): Promise<Blob | null> {
  showAll();
  await new Promise(r => setTimeout(r, 120)); // let the zoomed-out plan draw
  const from = Konva.stages[0]?.toCanvas({ pixelRatio: 2 });
  if (!from) return null;
  const c = document.createElement('canvas'), g = c.getContext('2d')!;
  c.width = from.width; c.height = from.height;
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(from, 0, 0);
  return new Promise(r => c.toBlob(r, 'image/png'));
}

function loadFromFile(onLoad: (json: string) => void) {
  const input = document.createElement('input');
  input.type = 'file'; input.accept = '.json,.arcada';
  input.onchange = async (e) => {
    const file = (e.target as HTMLInputElement).files?.item(0);
    if (file) onLoad(await file.text());
  };
  input.click();
}

export function Toolbar() {
  const { tool, setTool, snapSize, setSnapSize, labelsVisible, fi, toggleLabels, changeFloor, removeFloor, save, load } = useStore();
  const [showHelp, setShowHelp] = useState(false);
  const [showCutouts, setShowCutouts] = useState(false);
  const [showPhotos, setShowPhotos] = useState(false);
  const [showSketch, setShowSketch] = useState(false);
  const [showSave, setShowSave] = useState(false);
  const [saveNote, setSaveNote] = useState('');
  const give = async (name: string, data: string | Blob | null) => setSaveNote(data ? await saveFile(name, data) : 'There is nothing to save yet.');
  const [more, setMore] = useState(false); // phone only: the sheet with the less-used buttons
  const flip = (t: Tool) => { setMore(false); setTool(tool === t ? Tool.Select : t); };

  const toolBtn = (icon: React.ReactNode, label: string, t: Tool) => (
    <button
      key={label}
      title={label}
      className={'tool-btn' + (tool === t ? ' active' : '')}
      onClick={() => setTool(t)}
    >
      {icon}
      <span>{label}</span>
    </button>
  );

  const toggleBtn = (icon: React.ReactNode, label: string, active: boolean, onClick: () => void) => (
    <button
      key={label}
      title={label}
      className={'tool-btn' + (active ? ' active' : '')}
      onClick={onClick}
    >
      {icon}
      <span>{label}</span>
    </button>
  );

  const actionBtn = (icon: React.ReactNode, label: string, onClick: () => void) => (
    <button key={label} title={label} className="tool-btn" onClick={onClick}>
      {icon}
      <span>{label}</span>
    </button>
  );

  return (
    <>
      {/* Phone: five named buttons. Everything else sits in the More sheet (the desktop toolbar, restyled). */}
      <nav className="mbar">
        <button onClick={() => { setMore(false); setShowSketch(true); }}><Pencil size={22} /><span>Sketch</span></button>
        <button onClick={() => { setMore(false); setShowPhotos(true); }}><Camera size={22} /><span>Photos</span></button>
        <button onClick={() => { setMore(false); window.dispatchEvent(new Event('rd-furniture')); }}><Sofa size={22} /><span>Furniture</span></button>
        <button className={tool === Tool.Remove ? 'active' : ''} onClick={() => flip(Tool.Remove)}><Eraser size={22} /><span>Erase</span></button>
        <button className={more ? 'active' : ''} aria-expanded={more} onClick={() => setMore(!more)}><MoreHorizontal size={22} /><span>More</span></button>
      </nav>
      {!more && tool === Tool.WallAdd && <div className="mbar-tip">Tap the floor to place wall corners. To stop, tap More, then Wall.</div>}
      {!more && tool === Tool.Remove && <div className="mbar-tip">Tap a wall or a piece of furniture to remove it. Tap Erase again to stop.</div>}
      {more && <div className="mbar-back" onClick={() => setMore(false)} />}

      <nav className={'toolbar' + (more ? ' open' : '')} onClick={e => { if ((e.target as HTMLElement).closest('.tool-btn')) setMore(false); }}>
        <div className="toolbar-logo">A</div>

        <div className="tool-group tool-main">
          {toolBtn(<MousePointer2 size={20} />, 'Select', Tool.Select)}
          {toolBtn(<Minus size={20} />,         'Wall',   Tool.WallAdd)}
          {toolBtn(<Eraser size={20} />,        'Erase',  Tool.Remove)}
          {actionBtn(<Pencil size={20} />,      'Sketch', () => setShowSketch(true))}
          {actionBtn(<Camera size={20} />,      'Photos', () => setShowPhotos(true))}
        </div>
        <div className="tool-group phone-only">{toggleBtn(<Minus size={20} />, 'Wall', tool === Tool.WallAdd, () => flip(Tool.WallAdd))}</div>

        <div className="tool-group">
          <div className="floor-controls">
            <span className="floor-label">Floor</span>
            <button className="floor-arrow" title="Floor up"   onClick={() => changeFloor(1)}><ChevronUp size={14} /></button>
            <span className="floor-num">{fi}</span>
            <button className="floor-arrow" title="Floor down" onClick={() => changeFloor(-1)}><ChevronDown size={14} /></button>
            <button className="floor-arrow floor-del" title="Delete floor" onClick={() => { if (!removeFloor()) alert('Cannot delete the only floor.'); }}>
              <Trash2 size={12} />
            </button>
          </div>
        </div>

        <div className="tool-group">
          <div className={'snap-btn-wrap' + (snapSize > 0 ? ' active' : '')}>
            <Grid3X3 size={20} />
            <span className="snap-label">Snap</span>
            <select
              className="snap-select"
              value={snapSize}
              onChange={e => setSnapSize(+e.target.value)}
            >
              <option value={0}>Off</option>
              <option value={5}>5 cm</option>
              <option value={10}>10 cm</option>
              <option value={25}>25 cm</option>
              <option value={50}>50 cm</option>
            </select>
          </div>
          {toggleBtn(<Tag size={20} />, 'Labels', labelsVisible, toggleLabels)}
        </div>

        <div className="tool-group toolbar-bottom">
          {actionBtn(<Save size={20} />,       'Save',  () => { setSaveNote(''); setShowSave(true); })}
          {actionBtn(<FolderOpen size={20} />, 'Load',  () => loadFromFile(load))}
          {actionBtn(<Scissors size={20} />,   'Cutouts', () => setShowCutouts(true))}
          {actionBtn(<Printer size={20} />,    'Print', () => window.print())}
          {actionBtn(<HelpCircle size={20} />, 'Help',  () => setShowHelp(true))}
        </div>
      </nav>

      <PhotoMeasure open={showPhotos} onClose={() => setShowPhotos(false)} />
      <Sketch open={showSketch} onClose={() => setShowSketch(false)} />
      {showCutouts && <CutoutsSheet onClose={() => setShowCutouts(false)} />}

      {showSave && (
        <div className="help-overlay" onClick={() => setShowSave(false)}>
          <div className="help-box save-box" onClick={e => e.stopPropagation()}>
            <h3>Save a file</h3>
            <p>Your floor plan is already kept on this phone as you go. A file is for other apps, or as a spare copy.</p>
            <button onClick={() => give('floor-plan.dxf', toDxf(useStore.getState().floors[fi]))}><b>For other apps</b><span>A DXF drawing, true to size</span></button>
            <button onClick={async () => give('floor-plan.png', await picture())}><b>Picture</b><span>For apps that trace over an image</span></button>
            <button onClick={() => give('floor-plan-backup.json', save())}><b>Backup</b><span>Open it here again with Load</span></button>
            {saveNote && <div className="pm-note">{saveNote}</div>}
            <button onClick={() => setShowSave(false)}>Close</button>
          </div>
        </div>
      )}

      {showHelp && (
        <div className="help-overlay" onClick={() => setShowHelp(false)}>
          <div className="help-box" onClick={e => e.stopPropagation()}>
            <h3>Quick help</h3>
            <ul>
              <li><b>Sketch:</b> Draw the rooms roughly, tap in doors and windows, then type the few lengths the app asks for</li>
              <li><b>Photos:</b> Measure the room, doors, windows and furniture from photos with a tape measure lying on the floor</li>
              <li><b>Add from link:</b> Paste a product link or its size text at the top of the right panel</li>
              <li><b>Select tool:</b> Click furniture to select, drag to move, drag handles to resize/rotate. Drag wall nodes to reshape.</li>
              <li><b>Draw wall:</b> Wall tool → click to place nodes → click a node again to end</li>
              <li><b>Split wall:</b> Wall tool → click on an existing wall</li>
              <li><b>Toggle exterior:</b> Right-click on wall</li>
              <li><b>Pan:</b> Right-click drag</li>
              <li><b>Zoom:</b> Scroll wheel</li>
              <li><b>Snap:</b> Configurable grid snap (Off / 5 / 10 / 25 / 50 cm)</li>
              <li><b>Escape:</b> Return to Select tool</li>
              <li><b>Ctrl+S:</b> Quick save</li>
              <li><b>Ctrl+Z / Ctrl+Shift+Z:</b> Undo / Redo</li>
              <li><b>Ctrl+C / Ctrl+V / Ctrl+X:</b> Copy / Paste / Cut</li>
              <li><b>Delete:</b> Remove selected furniture</li>
            </ul>
            <button onClick={() => setShowHelp(false)}>Close</button>
          </div>
        </div>
      )}
    </>
  );
}
