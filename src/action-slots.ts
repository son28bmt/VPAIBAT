export interface ActionSpot {
  x: number;
  z: number;
  r: number;
}

export interface ActionSlot {
  x: number;
  z: number;
  ry: number;
}

interface OccupiedPosition {
  x: number;
  z: number;
}

const LOCAL_SLOTS: ReadonlyArray<readonly [number, number]> = [
  [0, 0],
  [-1.6, 0.45],
  [1.6, 0.45],
  [-0.8, -1.45],
  [0.8, -1.45],
  [-1.6, 1.75],
  [1.6, 1.75],
  [0, -2.6],
  [0, 2.6],
];

function hash(value: string): number {
  let result = 0;
  for (let index = 0; index < value.length; index++)
    result = (result * 31 + value.charCodeAt(index)) >>> 0;
  return result;
}

export function actionSlotCandidates(spot: ActionSpot): ActionSlot[] {
  const angle = spot.r * (Math.PI / 2);
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return LOCAL_SLOTS.map(([localX, localZ]) => {
    const x = spot.x + localX * cos + localZ * sin;
    const z = spot.z - localX * sin + localZ * cos;
    const ry = localX === 0 && localZ === 0 ? angle : Math.atan2(spot.x - x, spot.z - z);
    return { x, z, ry };
  });
}

export function chooseActionSlot(
  spot: ActionSpot,
  occupied: OccupiedPosition[],
  seed = '',
  accept: (slot: ActionSlot) => boolean = () => true,
): ActionSlot | null {
  const candidates = actionSlotCandidates(spot);
  const start = hash(seed) % candidates.length;
  const ordered = candidates.slice(start).concat(candidates.slice(0, start));
  return (
    ordered.find(
      (slot) =>
        accept(slot) &&
        occupied.every((position) => Math.hypot(slot.x - position.x, slot.z - position.z) >= 1),
    ) || null
  );
}
