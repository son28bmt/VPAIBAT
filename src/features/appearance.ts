import {
  CHARACTER_ACCESSORIES,
  CHARACTER_COLORS,
  DEFAULT_CHARACTER_APPEARANCE,
  normalizeCharacterAppearance,
  type CharacterAccessory,
  type CharacterAppearance,
} from '../character';
import { readLocal, writeLocal } from '../services/storage';
import { el, toast } from '../ui/dom';

const STORAGE_KEY = 'aibat.project.appearance';

export class AppearanceController {
  private current: CharacterAppearance;
  private readonly inputs = {
    shirt: el<HTMLInputElement>('styleShirt'),
    pants: el<HTMLInputElement>('stylePants'),
    skin: el<HTMLInputElement>('styleSkin'),
    hair: el<HTMLInputElement>('styleHair'),
  };

  constructor(private readonly onChange: (appearance: CharacterAppearance) => void) {
    this.current = normalizeCharacterAppearance(
      readLocal(STORAGE_KEY, DEFAULT_CHARACTER_APPEARANCE),
    );
    this.fillAccessories();
    this.syncInputs();
    for (const input of Object.values(this.inputs)) {
      input.addEventListener('input', () => this.readInputs());
    }
    el<HTMLSelectElement>('styleAccessory').addEventListener('change', () => this.readInputs());
    el('bStyle').onclick = () => {
      if (el('stylePanel').hidden) this.open();
      else this.close();
    };
    el('xStyle').onclick = () => this.close();
    el('styleReset').onclick = () => this.apply({ ...DEFAULT_CHARACTER_APPEARANCE });
    el('styleRandom').onclick = () => this.apply(this.randomAppearance());
  }

  get value(): CharacterAppearance {
    return { ...this.current };
  }

  onEnter(): void {
    el('bStyle').hidden = false;
    this.syncInputs();
  }

  close(): void {
    el('stylePanel').hidden = true;
    if (el('chat').hidden && el('adm').hidden && el('ed').hidden) {
      document.body.classList.remove('panel-open');
    }
  }

  private open(): void {
    if (!el('ed').hidden) {
      toast('Thoát thiết kế để đổi ngoại hình.');
      return;
    }
    el('chat').hidden = true;
    el('adm').hidden = true;
    el('fightTargets').hidden = true;
    el('act').hidden = true;
    el('stylePanel').hidden = false;
    document.body.classList.add('panel-open');
    this.syncInputs();
  }

  private readInputs(): void {
    this.apply({
      shirt: this.inputs.shirt.value,
      pants: this.inputs.pants.value,
      skin: this.inputs.skin.value,
      hair: this.inputs.hair.value,
      accessory: el<HTMLSelectElement>('styleAccessory').value as CharacterAccessory,
    });
  }

  private apply(value: CharacterAppearance): void {
    this.current = normalizeCharacterAppearance(value);
    writeLocal(STORAGE_KEY, this.current);
    this.syncInputs();
    this.onChange({ ...this.current });
  }

  private syncInputs(): void {
    for (const [key, input] of Object.entries(this.inputs)) {
      input.value = this.current[key as keyof typeof this.inputs];
    }
    el<HTMLSelectElement>('styleAccessory').value = this.current.accessory;
  }

  private fillAccessories(): void {
    const select = el<HTMLSelectElement>('styleAccessory');
    select.replaceChildren(
      ...CHARACTER_ACCESSORIES.map(({ value, label }) => {
        const option = document.createElement('option');
        option.value = value;
        option.textContent = label;
        return option;
      }),
    );
  }

  private randomAppearance(): CharacterAppearance {
    const pick = <T>(values: readonly T[]): T => values[Math.floor(Math.random() * values.length)];
    return {
      shirt: pick(CHARACTER_COLORS.shirt).value,
      pants: pick(CHARACTER_COLORS.pants).value,
      skin: pick(CHARACTER_COLORS.skin).value,
      hair: pick(CHARACTER_COLORS.hair).value,
      accessory: pick(CHARACTER_ACCESSORIES).value,
    };
  }
}
