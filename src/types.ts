export interface WallNode {
  id: number;
  x: number;
  y: number;
  room?: number;            // which measured room it belongs to, so the room can be moved as one
}

export interface Wall {
  id: number;
  a: number;
  b: number;
  exterior: boolean;
}

export interface FurnitureItem {
  id: number;
  path: string;
  x: number;
  y: number;
  w: number;
  h: number;
  rot: number;
  zi: number;
  name?: string;            // set on measured / imported pieces: drawn as a labelled outline
  shape?: 'rect' | 'round' | 'L';
  note?: string;            // shown beside the item, e.g. how high a window sits
  room?: number;            // the measured room it came with
  arm?: number;             // L-shaped pieces: how deep each arm is, cm
  tall?: number;            // how high the piece stands, cm; only shown, a plan is flat
  flip?: boolean;           // mirror the sprite, e.g. to move a door's hinge to the other side
}

export interface FloorState {
  nodes: WallNode[];
  walls: Wall[];
  furniture: FurnitureItem[];
}

export interface CatalogItem {
  name: string;
  imagePath: string;
  width: number;
  height: number;
  zIndex: number;
}
