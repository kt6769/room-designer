// Draws two "photos" of a made-up room (400 × 300 cm, 250 cm ceiling) so the photo screen can be
// tried before taking real pictures. A 100 cm tape lies in the middle of the floor.
import { lookAt, mulMV, sub, type Camera, type V3 } from './camera.ts';

const W = 1500, H = 2000, F = 0.6 * Math.hypot(W, H);
export const SAMPLE = { w: 400, d: 300, h: 250, tape: 100, door: 80, window: 120, sofa: [170, 85, 80] };
const VIEWS: [V3, V3][] = [
  [[30, 30, 150], [400, 160, 70]], // from two opposite corners: between them they show every wall
  [[370, 270, 150], [0, 140, 70]],
];

function poly(g: CanvasRenderingContext2D, cam: Camera, pts: V3[], fill: string, stroke = 'rgba(60,50,40,.55)') {
  // Clip against a plane just in front of the lens so shapes that pass behind the camera still draw.
  let c = pts.map(p => mulMV(cam.R, sub(p, cam.C)));
  const out: V3[] = [];
  c.forEach((a, i) => {
    const b = c[(i + 1) % c.length];
    if (a[2] > 5) out.push(a);
    if ((a[2] > 5) !== (b[2] > 5)) { const t = (5 - a[2]) / (b[2] - a[2]); out.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]), 5]); }
  });
  c = out;
  if (c.length < 3) return;
  g.beginPath();
  c.forEach((p, i) => { const x = F * p[0] / p[2] + W / 2, y = F * p[1] / p[2] + H / 2; if (i) g.lineTo(x, y); else g.moveTo(x, y); });
  g.closePath();
  g.fillStyle = fill; g.fill();
  g.strokeStyle = stroke; g.lineWidth = 2; g.stroke();
}

const box = (x0: number, y0: number, x1: number, y1: number, z0: number, z1: number): V3[][] => [
  [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], [[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]],
  [[x0, y0, z0], [x0, y1, z0], [x0, y1, z1], [x0, y0, z1]], [[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]],
  [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]],
];

export function samplePhotos(): { name: string; url: string; f35: number }[] {
  const { w, d, h } = SAMPLE;
  return VIEWS.map(([C, T], i) => {
    const cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    const g = cv.getContext('2d')!, cam = lookAt(C, T, F, W, H);
    g.fillStyle = '#ddd'; g.fillRect(0, 0, W, H);
    poly(g, cam, [[0, 0, 0], [w, 0, 0], [w, d, 0], [0, d, 0]], '#c9a877');
    poly(g, cam, [[0, 0, h], [w, 0, h], [w, d, h], [0, d, h]], '#f7f5f0');
    poly(g, cam, [[0, 0, 0], [w, 0, 0], [w, 0, h], [0, 0, h]], '#e9e3d8');
    poly(g, cam, [[w, 0, 0], [w, d, 0], [w, d, h], [w, 0, h]], '#e2dbce');
    poly(g, cam, [[w, d, 0], [0, d, 0], [0, d, h], [w, d, h]], '#ece6db');
    poly(g, cam, [[0, d, 0], [0, 0, 0], [0, 0, h], [0, d, h]], '#dfd8ca');
    poly(g, cam, [[0, 100, 0], [0, 180, 0], [0, 180, 205], [0, 100, 205]], '#8a6a4a');                 // door, 80 cm
    poly(g, cam, [[w, 100, 90], [w, 220, 90], [w, 220, 210], [w, 100, 210]], '#bfe0f5');                // window, 120 cm
    poly(g, cam, [[150, 148, 0.5], [250, 148, 0.5], [250, 152, 0.5], [150, 152, 0.5]], '#ffd400', '#222'); // tape, 100 cm
    poly(g, cam, [[250, 144, 0.6], [262, 144, 0.6], [262, 156, 0.6], [250, 156, 0.6]], '#222');         // its case
    const faces = [...box(210, 215, 380, 300, 0, 45), ...box(210, 280, 380, 300, 45, 80)];             // sofa, 170 × 85 cm
    const far = (f: V3[]) => Math.hypot(...sub(f.reduce((s, p) => [s[0] + p[0] / 4, s[1] + p[1] / 4, s[2] + p[2] / 4] as V3, [0, 0, 0] as V3), C));
    faces.sort((a, b) => far(b) - far(a)).forEach(f => poly(g, cam, f, '#6f8fa8'));
    return { name: `Sample ${i + 1}`, url: cv.toDataURL('image/jpeg', 0.9), f35: 26 };
  });
}
