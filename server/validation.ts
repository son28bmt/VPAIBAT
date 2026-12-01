import crypto from 'node:crypto';
import type { Action, ChatMessage, OfficeItem, OfficeLayout } from '../src/types';

const TYPES = new Set([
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
]);
const ACTIONS = new Set<Action>([
  'dance',
  'pray',
  'poo',
  'drink',
  'smoke',
  'call',
  'cheers',
  'fight',
  'attend',
  'darts',
]);

export function cleanName(value: unknown): string {
  return (
    String(value ?? '')
      .replace(/[\u0000-\u001f\u007f]/g, '')
      .trim()
      .slice(0, 24) || 'Khách'
  );
}

export function cleanText(value: unknown): string {
  return String(value ?? '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .trim()
    .slice(0, 300);
}

export function cleanUid(value: unknown): string {
  const id = String(value ?? '');
  return /^[a-zA-Z0-9_-]{8,80}$/.test(id) ? id : `guest-${crypto.randomUUID()}`;
}

export function cleanTag(value: unknown): string {
  return String(value ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, 24);
}

function finite(value: unknown, fallback: number, min: number, max: number): number {
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
}

export function validateLayout(input: unknown): OfficeLayout | null {
  if (!input || typeof input !== 'object') return null;
  const raw = input as {
    version?: unknown;
    schemaVersion?: unknown;
    room?: unknown;
    items?: unknown;
    updatedAt?: unknown;
  };
  if (!Array.isArray(raw.room) || raw.room.length !== 2 || !Array.isArray(raw.items)) return null;
  if (raw.items.length > 800) return null;

  const room: [number, number] = [finite(raw.room[0], 14, 8, 40), finite(raw.room[1], 14, 8, 40)];
  const ids = new Set<string>();
  const items: OfficeItem[] = [];

  for (const entry of raw.items) {
    if (!entry || typeof entry !== 'object') return null;
    const item = entry as Record<string, unknown>;
    const id = String(item.id ?? '').slice(0, 60);
    const t = String(item.t ?? '');
    if (!id || ids.has(id) || !TYPES.has(t)) return null;
    ids.add(id);

    const normalized: OfficeItem = {
      id,
      t: t as OfficeItem['t'],
      x: finite(item.x, 0, -100, 100),
      z: finite(item.z, 0, -100, 100),
      r: Math.round(finite(item.r, 0, 0, 3)),
    };
    if (item.l !== undefined) normalized.l = finite(item.l, 2, 0.2, 40);
    if (item.h !== undefined) normalized.h = finite(item.h, 3, 0.2, 20);
    if (typeof item.k === 'string' && ACTIONS.has(item.k as Action))
      normalized.k = item.k as Action;
    else if (typeof item.k === 'number' && Number.isFinite(item.k))
      normalized.k = Math.round(finite(item.k, 1, 1, 2));
    items.push(normalized);
  }

  return {
    version: finite(raw.version, Date.now(), 0, Number.MAX_SAFE_INTEGER),
    schemaVersion: finite(raw.schemaVersion, 1, 1, 6),
    room,
    items,
    updatedAt: finite(raw.updatedAt, Date.now(), 0, Number.MAX_SAFE_INTEGER),
  };
}

export function validateChat(value: unknown): ChatMessage | null {
  if (!value || typeof value !== 'object') return null;
  const msg = value as Partial<ChatMessage>;
  if (typeof msg.id !== 'string' || typeof msg.uid !== 'string' || typeof msg.text !== 'string')
    return null;
  return {
    id: msg.id.slice(0, 100),
    clientId: String(msg.clientId ?? msg.id).slice(0, 100),
    uid: cleanUid(msg.uid),
    name: cleanName(msg.name),
    text: cleanText(msg.text),
    ts: finite(msg.ts, Date.now(), 0, Number.MAX_SAFE_INTEGER),
  };
}
