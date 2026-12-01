import type { ActionSlot } from './action-slots';
import type { OfficeItem, OfficeLayout } from './types';

export const ATTENDANCE_TIMEZONE = 'Asia/Ho_Chi_Minh';
export const ATTENDANCE_HOUR = 17;
export const ATTENDANCE_MINUTE = 30;
export const DEFAULT_ATTENDANCE: OfficeItem = {
  id: 'default-attendance',
  t: 'attendance',
  x: 6.6,
  z: 4.3,
  r: 3,
};

interface VietnamParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

function partsAt(date: Date): VietnamParts {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: ATTENDANCE_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const value = (type: string): number =>
    Number(parts.find((part) => part.type === type)?.value || 0);
  return {
    year: value('year'),
    month: value('month'),
    day: value('day'),
    hour: value('hour'),
    minute: value('minute'),
    second: value('second'),
  };
}

const pad = (value: number): string => String(value).padStart(2, '0');

export function attendanceDayKey(date = new Date()): string {
  const value = partsAt(date);
  return `${value.year}-${pad(value.month)}-${pad(value.day)}`;
}

export function isAttendanceTime(date = new Date()): boolean {
  const value = partsAt(date);
  return value.hour === ATTENDANCE_HOUR && value.minute === ATTENDANCE_MINUTE;
}

export function formatVietnamTime(date = new Date()): string {
  const value = partsAt(date);
  return `${pad(value.hour)}:${pad(value.minute)}:${pad(value.second)}`;
}

export function getAttendanceMachines(layout: OfficeLayout | null): OfficeItem[] {
  const machines = layout?.items.filter((item) => item.t === 'attendance') || [];
  if ((!layout || layout.schemaVersion < 5) && !machines.length) return [{ ...DEFAULT_ATTENDANCE }];
  return machines;
}

export function attendanceLineSlots(machine: OfficeItem, count: number): ActionSlot[] {
  const angle = machine.r * (Math.PI / 2);
  const frontX = Math.sin(angle);
  const frontZ = Math.cos(angle);
  let sideX = Math.cos(angle);
  let sideZ = -Math.sin(angle);
  if (sideX * -machine.x + sideZ * -machine.z < 0) {
    sideX = -sideX;
    sideZ = -sideZ;
  }
  return Array.from({ length: Math.max(0, count) }, (_, index) => {
    const x = machine.x + frontX * 0.85 + sideX * index * 0.85;
    const z = machine.z + frontZ * 0.85 + sideZ * index * 0.85;
    return {
      x,
      z,
      ry: Math.atan2(machine.x - x, machine.z - z),
    };
  });
}

export function attendanceExitSlot(machine: OfficeItem, order = 0): ActionSlot {
  const angle = machine.r * (Math.PI / 2);
  const frontX = Math.sin(angle);
  const frontZ = Math.cos(angle);
  let sideX = Math.cos(angle);
  let sideZ = -Math.sin(angle);
  if (sideX * -machine.x + sideZ * -machine.z < 0) {
    sideX = -sideX;
    sideZ = -sideZ;
  }
  const depth = 0.85 + Math.max(0, order) * 0.7;
  const x = machine.x + frontX * depth - sideX * 0.85;
  const z = machine.z + frontZ * depth - sideZ * 0.85;
  return { x, z, ry: Math.atan2(machine.x - x, machine.z - z) };
}
