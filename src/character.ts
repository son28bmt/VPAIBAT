export type CharacterAccessory = 'none' | 'cap' | 'glasses' | 'crown';
export type CharacterColor = { value: string; label: string };

export interface CharacterAppearance {
  shirt: string;
  pants: string;
  skin: string;
  hair: string;
  accessory: CharacterAccessory;
}

export const CHARACTER_COLORS = {
  shirt: [
    { value: '#4f7cff', label: 'Xanh dương' },
    { value: '#e34f62', label: 'Đỏ' },
    { value: '#36a978', label: 'Xanh lá' },
    { value: '#f28c45', label: 'Cam' },
    { value: '#8b68d9', label: 'Tím' },
    { value: '#26a6a1', label: 'Ngọc lam' },
    { value: '#df69a4', label: 'Hồng' },
    { value: '#313947', label: 'Than chì' },
  ],
  pants: [
    { value: '#2a3350', label: 'Xanh đậm' },
    { value: '#445267', label: 'Xám xanh' },
    { value: '#76513c', label: 'Nâu' },
    { value: '#556b46', label: 'Rêu' },
    { value: '#713f50', label: 'Đỏ mận' },
    { value: '#252525', label: 'Đen' },
  ],
  skin: [
    { value: '#f2c9a5', label: 'Sáng' },
    { value: '#e3b18b', label: 'Mật ong' },
    { value: '#bd805e', label: 'Ấm' },
    { value: '#8f5e46', label: 'Nâu' },
  ],
  hair: [
    { value: '#27222b', label: 'Đen' },
    { value: '#68452f', label: 'Nâu' },
    { value: '#c0783d', label: 'Nâu sáng' },
    { value: '#d8b26b', label: 'Vàng' },
    { value: '#a83242', label: 'Đỏ' },
    { value: '#dfe5ed', label: 'Bạc' },
  ],
} as const satisfies Record<
  keyof Omit<CharacterAppearance, 'accessory'>,
  readonly CharacterColor[]
>;

export const CHARACTER_ACCESSORIES: readonly { value: CharacterAccessory; label: string }[] = [
  { value: 'none', label: 'Không' },
  { value: 'cap', label: 'Nón' },
  { value: 'glasses', label: 'Kính' },
  { value: 'crown', label: 'Vương miện' },
];

export const DEFAULT_CHARACTER_APPEARANCE: CharacterAppearance = {
  shirt: '#4f7cff',
  pants: '#2a3350',
  skin: '#f2c9a5',
  hair: '#27222b',
  accessory: 'none',
};

export function normalizeCharacterAppearance(value: unknown): CharacterAppearance {
  const input = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  const color = (key: keyof typeof CHARACTER_COLORS): string => {
    const requested = String(input[key] ?? '').toLowerCase();
    return /^#[0-9a-f]{6}$/.test(requested) ? requested : DEFAULT_CHARACTER_APPEARANCE[key];
  };
  const accessory = CHARACTER_ACCESSORIES.some((option) => option.value === input.accessory)
    ? (input.accessory as CharacterAccessory)
    : DEFAULT_CHARACTER_APPEARANCE.accessory;

  return {
    shirt: color('shirt'),
    pants: color('pants'),
    skin: color('skin'),
    hair: color('hair'),
    accessory,
  };
}
