import { type Point, type Tile, type TileMap, tileAt } from './world';

/** Sidewalks and roads are quick; cutting across lots and parks costs more. */
const COST: Partial<Record<Tile, number>> = {
  sidewalk: 1,
  road: 1.2,
  park: 1.5,
  empty: 2.5,
};

const cache = new WeakMap<TileMap, Map<string, Point[] | null>>();

/** A* over walkable tiles (4-way). Returns the tile path including both ends, or null. */
export function findPath(map: TileMap, from: Point, to: Point): Point[] | null {
  let memo = cache.get(map);
  if (!memo) cache.set(map, (memo = new Map()));
  const key = `${from.x},${from.y}>${to.x},${to.y}`;
  if (memo.has(key)) return memo.get(key)!;
  const path = astar(map, from, to);
  memo.set(key, path);
  return path;
}

function astar(map: TileMap, from: Point, to: Point): Point[] | null {
  const w = map.width;
  const idx = (x: number, y: number) => y * w + x;
  if (COST[tileAt(map, from.x, from.y)!] === undefined) return null;
  if (COST[tileAt(map, to.x, to.y)!] === undefined) return null;

  const g = new Float64Array(w * map.height).fill(Infinity);
  const came = new Int32Array(w * map.height).fill(-1);
  const closed = new Uint8Array(w * map.height);
  const heap = new MinHeap();
  const start = idx(from.x, from.y);
  const goal = idx(to.x, to.y);
  g[start] = 0;
  heap.push(start, h(from.x, from.y));

  function h(x: number, y: number): number {
    return Math.abs(x - to.x) + Math.abs(y - to.y);
  }

  while (heap.size > 0) {
    const cur = heap.pop();
    if (cur === goal) break;
    if (closed[cur]) continue;
    closed[cur] = 1;
    const cx = cur % w;
    const cy = (cur - cx) / w;
    for (const [dx, dy] of DIRS) {
      const nx = cx + dx;
      const ny = cy + dy;
      const cost = COST[tileAt(map, nx, ny) as Tile];
      if (cost === undefined) continue;
      const n = idx(nx, ny);
      const ng = g[cur] + cost;
      if (ng < g[n]) {
        g[n] = ng;
        came[n] = cur;
        heap.push(n, ng + h(nx, ny));
      }
    }
  }

  if (start !== goal && came[goal] === -1) return null;
  const out: Point[] = [];
  for (let c = goal; c !== -1; c = c === start ? -1 : came[c]) {
    out.push({ x: c % w, y: Math.floor(c / w) });
  }
  return out.reverse();
}

const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;

class MinHeap {
  private items: number[] = [];
  private keys: number[] = [];

  get size(): number {
    return this.items.length;
  }

  push(item: number, key: number): void {
    const { items, keys } = this;
    let i = items.length;
    items.push(item);
    keys.push(key);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (keys[p] <= keys[i]) break;
      [items[p], items[i]] = [items[i], items[p]];
      [keys[p], keys[i]] = [keys[i], keys[p]];
      i = p;
    }
  }

  pop(): number {
    const { items, keys } = this;
    const top = items[0];
    const lastItem = items.pop()!;
    const lastKey = keys.pop()!;
    if (items.length > 0) {
      items[0] = lastItem;
      keys[0] = lastKey;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let m = i;
        if (l < items.length && keys[l] < keys[m]) m = l;
        if (r < items.length && keys[r] < keys[m]) m = r;
        if (m === i) break;
        [items[m], items[i]] = [items[i], items[m]];
        [keys[m], keys[i]] = [keys[i], keys[m]];
        i = m;
      }
    }
    return top;
  }
}

/** Length of a tile path in steps. */
export function pathLength(path: Point[]): number {
  return path.length - 1;
}

/** Position at a distance along the path (in tiles), clamped to its ends. */
export function pointAlong(path: Point[], progress: number): Point {
  if (progress <= 0) return path[0];
  const last = path.length - 1;
  if (progress >= last) return path[last];
  const i = Math.floor(progress);
  const f = progress - i;
  return {
    x: path[i].x + (path[i + 1].x - path[i].x) * f,
    y: path[i].y + (path[i + 1].y - path[i].y) * f,
  };
}
