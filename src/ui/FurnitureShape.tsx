import { Group, Rect, Line, Ellipse, Text, Image as KImage } from 'react-konva';
import type { FurnitureItem } from '../types';
import { outline } from '../measure/shape';
import { size } from '../units';

/** One piece of furniture: a catalog sprite, or a labelled outline for measured / imported pieces. */
export function FurnitureShape({ item, img }: { item: FurnitureItem; img?: HTMLImageElement | null }) {
  const { w, h } = item;
  if (item.name !== undefined) {
    const style = { fill: '#f3ead9', stroke: '#6b5b45', strokeWidth: 1.5 };
    return (
      <Group x={item.x} y={item.y} rotation={item.rot}>
        {item.shape === 'round' ? <Ellipse x={w / 2} y={h / 2} radiusX={w / 2} radiusY={h / 2} {...style} />
          : item.shape === 'L' ? <Line closed points={outline(item)} {...style} />
          : <Rect width={w} height={h} {...style} />}
        <Text text={`${item.name}\n${size(w)} × ${size(h)}${item.tall ? `\n${size(item.tall)} high` : ''}`} width={w} height={item.shape === 'L' ? outline({ ...item, flip: false })[5] : h} align="center" verticalAlign="middle"
          fontSize={Math.max(6, Math.min(13, w / 8, h / 3))} fill="#333" />
      </Group>
    );
  }
  return (
    <Group x={item.x} y={item.y} rotation={item.rot}>
      {img ? <KImage image={img} width={w} height={h} x={item.flip ? w : 0} scaleX={item.flip ? -1 : 1} />
        : <Rect width={w} height={h} fill="#f0f0f0" stroke="#ccc" strokeWidth={1} dash={[4, 2]} />}
      {item.note && <Text text={item.note} x={w / 2} y={h + 9} width={200} offsetX={100} offsetY={5} align="center" fontSize={9} fill="#2a6f9e"
        rotation={Math.abs(item.rot) > 90 ? 180 : 0} />}
    </Group>
  );
}
