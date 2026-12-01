import { createScene } from './scene.js';
import type { ChatMessage, FightEvent, GardenState, OfficeLayout, Peer, Position } from '../types';
import type { CharacterAppearance } from '../character';

export interface OfficeWorld {
  enter(name: string, uid: string, appearance: CharacterAppearance): void;
  setAppearance(appearance: CharacterAppearance): void;
  setAdmin(admin: boolean): void;
  setPeers(peers: Peer[]): void;
  setTags(tags: Record<string, string>): void;
  setGarden(garden: GardenState): void;
  startFight(event: FightEvent, localSessionId: string): void;
  showChatBubble(message: ChatMessage): void;
  receiveLayout(layout: OfficeLayout): void;
  loadPublished(): void;
  commit(layout: OfficeLayout): void;
  getLayout(): OfficeLayout;
  isEditing(): boolean;
  startEditing(): boolean;
  stopEditing(): void;
  loadDraft(layout: OfficeLayout): void;
  destroy(): void;
}

export function createOffice(options: {
  toast: (message: string) => void;
  onPresence: (position: Position) => void;
  onChange: (layout: OfficeLayout) => void;
  onPlantGarden: () => void;
  onFight: (targetSessionId: string) => void;
}): OfficeWorld {
  return createScene(options) as OfficeWorld;
}
