export const GARDEN_LIFETIME_MS = 3 * 24 * 60 * 60 * 1000;
export const GARDEN_STAGE_LABELS = [
  'Hạt mới gieo',
  'Mầm non',
  'Cây trưởng thành',
  'Đang héo',
  'Cây đã chết · Có thể gieo hạt mới',
] as const;

export type GardenStage = -1 | 0 | 1 | 2 | 3 | 4;

export function gardenStageAt(plantedAt: number | null, now = Date.now()): GardenStage {
  if (!plantedAt || !Number.isFinite(plantedAt)) return -1;
  const age = Math.max(0, now - plantedAt);
  if (age < 6 * 60 * 60 * 1000) return 0;
  if (age < 24 * 60 * 60 * 1000) return 1;
  if (age < 60 * 60 * 60 * 1000) return 2;
  if (age < GARDEN_LIFETIME_MS) return 3;
  return 4;
}

export function canPlantGarden(plantedAt: number | null, now = Date.now()): boolean {
  const stage = gardenStageAt(plantedAt, now);
  return stage === -1 || stage === 4;
}
