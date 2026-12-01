import fs from 'node:fs/promises';
import path from 'node:path';
import type { ChatMessage, GardenState, OfficeLayout } from '../src/types';
import { validateChat, validateLayout } from './validation';

export interface StoreState {
  layout: OfficeLayout | null;
  chat: ChatMessage[];
  tags: Record<string, string>;
  garden: GardenState;
}

const EMPTY: StoreState = {
  layout: null,
  chat: [],
  tags: {},
  garden: { plantedAt: null, plantedBy: null },
};

export class JsonStore {
  private state: StoreState = structuredClone(EMPTY);
  private writeQueue: Promise<void> = Promise.resolve();

  constructor(private readonly file: string) {}

  async init(): Promise<void> {
    await fs.mkdir(path.dirname(this.file), { recursive: true });
    try {
      const raw = JSON.parse(await fs.readFile(this.file, 'utf8')) as Partial<StoreState>;
      this.state = {
        layout: validateLayout(raw.layout),
        chat: Array.isArray(raw.chat)
          ? raw.chat
              .map(validateChat)
              .filter((m): m is ChatMessage => !!m)
              .slice(-200)
          : [],
        tags:
          raw.tags && typeof raw.tags === 'object'
            ? Object.fromEntries(
                Object.entries(raw.tags)
                  .slice(0, 1000)
                  .map(([k, v]) => [k.slice(0, 80), String(v).slice(0, 24)]),
              )
            : {},
        garden: {
          plantedAt:
            typeof raw.garden?.plantedAt === 'number' && Number.isFinite(raw.garden.plantedAt)
              ? raw.garden.plantedAt
              : null,
          plantedBy:
            typeof raw.garden?.plantedBy === 'string' ? raw.garden.plantedBy.slice(0, 24) : null,
        },
      };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT')
        console.error('[store] Could not read state:', error);
    }
  }

  get(): StoreState {
    return this.state;
  }

  async update<T>(mutator: (state: StoreState) => T): Promise<T> {
    const operation = this.writeQueue.then(async () => {
      const candidate = structuredClone(this.state);
      const result = mutator(candidate);
      const temp = `${this.file}.tmp`;
      await fs.writeFile(temp, JSON.stringify(candidate, null, 2), 'utf8');
      await fs.rename(temp, this.file);
      this.state = candidate;
      return result;
    });
    this.writeQueue = operation.then(
      () => undefined,
      () => undefined,
    );
    return operation;
  }
}
