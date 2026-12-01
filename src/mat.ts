import type { OfficeItem, OfficeLayout } from './types';

export const MAT_SEAT_OFFSETS: ReadonlyArray<readonly [number, number]> = [
  [-1.35, -2.05],
  [0, -2.05],
  [1.35, -2.05],
  [-1.35, 2.05],
  [0, 2.05],
  [1.35, 2.05],
];

export const DEFAULT_MAT: Omit<OfficeItem, 'id'> & { id: string } = {
  id: 'default-mat',
  t: 'mat',
  x: -2.6,
  z: -2.4,
  r: 0,
};

export interface MatSeat {
  id: string;
  mat: string;
  x: number;
  z: number;
  ry: number;
}

export interface MatSeatReply {
  ok: boolean;
  seat?: MatSeat;
  error?: string;
}

export function getMats(layout: OfficeLayout | null): OfficeItem[] {
  const mats = layout?.items.filter((item) => item.t === 'mat') || [];
  if ((!layout || layout.schemaVersion < 4) && !mats.length) return [{ ...DEFAULT_MAT }];
  return mats;
}

export function matSeatIsFree(
  seatId: string,
  sessions: Iterable<{ socketId: string; matSeat: string | null; seat: string | null }>,
  localSocketId: string,
): boolean {
  for (const session of sessions) {
    if (session.socketId === localSocketId) continue;
    if (session.matSeat === seatId || session.seat === seatId) return false;
  }
  return true;
}

export function matSeats(item: OfficeItem): MatSeat[] {
  const angle = item.r * (Math.PI / 2);
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return MAT_SEAT_OFFSETS.map(([localX, localZ], index) => {
    const x = item.x + localX * cos + localZ * sin;
    const z = item.z - localX * sin + localZ * cos;
    return {
      id: `${item.id}:mat:${index}`,
      mat: item.id,
      x,
      z,
      ry: Math.atan2(item.x - x, item.z - z),
    };
  });
}
