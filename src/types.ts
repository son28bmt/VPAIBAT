import type { CharacterAppearance } from './character';

export const ITEM_TYPES = [
  'desk',
  'chair',
  'table',
  'plant',
  'garden',
  'water',
  'attendance',
  'mat',
  'cabinet',
  'shelf',
  'fan',
  'sofa',
  'altar',
  'wall',
  'glass',
  'door',
  'logo',
  'poster',
  'wcsign',
  'win',
  'ac',
  'dart',
  'partyBackdrop',
  'pillar',
  'potty',
  'spot',
] as const;
export type ItemType = (typeof ITEM_TYPES)[number];
export type Action =
  'dance' | 'pray' | 'poo' | 'drink' | 'smoke' | 'call' | 'cheers' | 'fight' | 'attend' | 'darts';
export interface OfficeItem {
  id: string;
  t: ItemType;
  x: number;
  z: number;
  r: number;
  l?: number;
  h?: number;
  k?: number | Action;
}
export interface OfficeLayout {
  version: number;
  schemaVersion: number;
  room: [number, number];
  items: OfficeItem[];
  updatedAt?: number;
}
export interface Position {
  x: number;
  z: number;
  ry: number;
  seat: string | null;
  action: Action | null;
}
export interface Peer extends Position {
  sessionId: string;
  uid: string;
  name: string;
  appearance: CharacterAppearance;
}
export interface ChatMessage {
  id: string;
  clientId: string;
  uid: string;
  name: string;
  text: string;
  ts: number;
}
export interface Snapshot {
  self: Peer;
  peers: Peer[];
  chat: ChatMessage[];
  layout: OfficeLayout | null;
  tags: Record<string, string>;
  garden: GardenState;
  attendance: AttendanceState | null;
  darts: DartsState | null;
}
export interface GardenState {
  plantedAt: number | null;
  plantedBy: string | null;
}
export interface FightEvent {
  attackerSessionId: string;
  targetSessionId: string;
  at: number;
  duration: number;
}
export interface AttendanceParticipant {
  sessionId: string;
  uid: string;
  name: string;
  checkedAt: number | null;
}
export interface AttendanceState {
  id: string;
  day: string;
  machineId: string;
  phase: 'checking' | 'finished';
  participants: AttendanceParticipant[];
  currentIndex: number | null;
  startedAt: number;
  turnEndsAt: number;
  updatedAt: number;
}
export interface DartsParticipant {
  sessionId: string;
  uid: string;
  name: string;
  score: number | null;
  thrownAt: number | null;
}
export interface DartsState {
  id: string;
  boardId: string;
  phase: 'joining' | 'throwing' | 'finished';
  participants: DartsParticipant[];
  currentSessionId: string | null;
  joinEndsAt: number;
  startedAt: number;
  updatedAt: number;
  lastThrow: { sessionId: string; score: number; at: number } | null;
  winnerSessionIds: string[];
}
export type Result<T = undefined> =
  { ok: true; data: T } | { ok: false; error: string; code?: string };
