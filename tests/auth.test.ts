import assert from 'node:assert/strict';
import test from 'node:test';
import { createAuth } from '../server/auth';
import { validateLayout } from '../server/validation';
import { DEFAULT_CHARACTER_APPEARANCE, normalizeCharacterAppearance } from '../src/character';
import { chooseActionSlot } from '../src/action-slots';
import { GARDEN_LIFETIME_MS, canPlantGarden, gardenStageAt } from '../src/garden';
import { DEFAULT_MAT, getMats, matSeats } from '../src/mat';
import {
  DEFAULT_ATTENDANCE,
  attendanceDayKey,
  attendanceExitSlot,
  attendanceLineSlots,
  getAttendanceMachines,
  isAttendanceTime,
} from '../src/attendance';
import { dartsWinnerIds, randomDartScore } from '../src/darts';

test('admin token is signed, expires and can be revoked', () => {
  const auth = createAuth({
    username: 'admin',
    password: 'private-password',
    secret: 'test-secret',
    ttlMs: 60_000,
  });
  assert.equal(auth.login('admin', 'wrong'), null);
  const session = auth.login('admin', 'private-password');
  assert.ok(session);
  assert.ok(auth.verify(session.token));
  assert.equal(auth.verify(`${session.token}invalid`), null);
  auth.revoke(session.token);
  assert.equal(auth.verify(session.token), null);
});

test('layout validation rejects invalid object type and clamps valid room dimensions', () => {
  assert.equal(
    validateLayout({ room: [14, 14], items: [{ id: 'one', t: 'malicious', x: 0, z: 0, r: 0 }] }),
    null,
  );
  const layout = validateLayout({
    room: [2, 900],
    items: [{ id: 'one', t: 'desk', x: 0, z: 0, r: 1, l: 3 }],
  });
  assert.ok(layout);
  assert.deepEqual(layout.room, [8, 40]);
  assert.equal(
    validateLayout({ room: [14, 14], items: [{ id: 'water', t: 'water', x: 0, z: 0, r: 0 }] })
      ?.items[0].t,
    'water',
  );
  assert.equal(
    validateLayout({
      schemaVersion: 2,
      room: [14, 14],
      items: [{ id: 'garden', t: 'garden', x: 1, z: 2, r: 3 }],
    })?.items[0].t,
    'garden',
  );
  const actionPoints = validateLayout({
    schemaVersion: 3,
    room: [14, 14],
    items: [
      { id: 'smoke', t: 'spot', k: 'smoke', x: 1, z: 2, r: 0 },
      { id: 'call', t: 'spot', k: 'call', x: 2, z: 3, r: 1 },
    ],
  });
  assert.equal(actionPoints?.schemaVersion, 3);
  assert.deepEqual(
    actionPoints?.items.map((item) => item.k),
    ['smoke', 'call'],
  );
  const drinkingMat = validateLayout({
    schemaVersion: 4,
    room: [14, 14],
    items: [{ id: 'mat', t: 'mat', x: 1, z: 2, r: 0 }],
  });
  assert.equal(drinkingMat?.schemaVersion, 4);
  assert.equal(drinkingMat?.items[0].t, 'mat');
  const officeClock = validateLayout({
    schemaVersion: 5,
    room: [14, 14],
    items: [{ id: 'clock', t: 'attendance', x: 6.6, z: 4.3, r: 3 }],
  });
  assert.equal(officeClock?.schemaVersion, 5);
  assert.equal(officeClock?.items[0].t, 'attendance');
  const partyBackdrop = validateLayout({
    schemaVersion: 6,
    room: [14, 14],
    items: [{ id: 'party', t: 'partyBackdrop', x: 0, z: -7, r: 0 }],
  });
  assert.equal(partyBackdrop?.schemaVersion, 6);
  assert.equal(partyBackdrop?.items[0].t, 'partyBackdrop');
  const legacyLayout = validateLayout({ room: [14, 14], items: [] });
  assert.equal(legacyLayout?.schemaVersion, 1);
  const currentLayoutWithoutGarden = validateLayout({
    schemaVersion: 2,
    room: [14, 14],
    items: [],
  });
  assert.equal(
    currentLayoutWithoutGarden?.items.some((item) => item.t === 'garden'),
    false,
  );
});

test('character appearance allows safe hex colors and only known accessories', () => {
  assert.deepEqual(
    normalizeCharacterAppearance({ shirt: '#e34f62', hair: 'red', accessory: 'unknown' }),
    { ...DEFAULT_CHARACTER_APPEARANCE, shirt: '#e34f62' },
  );
  assert.equal(normalizeCharacterAppearance({ accessory: 'crown' }).accessory, 'crown');
});

test('garden progresses from seed to death across three days before allowing replanting', () => {
  const plantedAt = 1_000_000;
  assert.equal(gardenStageAt(null, plantedAt), -1);
  assert.equal(gardenStageAt(plantedAt, plantedAt), 0);
  assert.equal(gardenStageAt(plantedAt, plantedAt + 6 * 60 * 60 * 1000), 1);
  assert.equal(gardenStageAt(plantedAt, plantedAt + 24 * 60 * 60 * 1000), 2);
  assert.equal(gardenStageAt(plantedAt, plantedAt + 60 * 60 * 60 * 1000), 3);
  assert.equal(gardenStageAt(plantedAt, plantedAt + GARDEN_LIFETIME_MS), 4);
  assert.equal(canPlantGarden(plantedAt, plantedAt + 2 * 24 * 60 * 60 * 1000), false);
  assert.equal(canPlantGarden(plantedAt, plantedAt + GARDEN_LIFETIME_MS), true);
});

test('action spots assign separate positions to multiple guests', () => {
  const spot = { x: -1.2, z: 5.7, r: 0 };
  const first = chooseActionSlot(spot, [], 'guest-one');
  assert.ok(first);
  const second = chooseActionSlot(spot, [first], 'guest-two');
  assert.ok(second);
  const third = chooseActionSlot(spot, [first, second], 'guest-three');
  assert.ok(third);

  for (const [a, b] of [
    [first, second],
    [first, third],
    [second, third],
  ]) {
    assert.ok(Math.hypot(a.x - b.x, a.z - b.z) >= 1);
  }
});

test('mat seats are distinct and available to three guests', () => {
  const seats = matSeats({ ...DEFAULT_MAT });
  assert.equal(seats.length, 6);
  for (let index = 0; index < seats.length; index++)
    for (let other = index + 1; other < seats.length; other++)
      assert.ok(
        Math.hypot(seats[index].x - seats[other].x, seats[index].z - seats[other].z) >= 1.3,
      );
  assert.equal(getMats(null).length, 1);
});

test('attendance uses 17:30 Vietnam time and creates an ordered, separate line', () => {
  const before = new Date('2026-01-01T10:29:59.000Z');
  const checkIn = new Date('2026-01-01T10:30:00.000Z');
  assert.equal(attendanceDayKey(checkIn), '2026-01-01');
  assert.equal(isAttendanceTime(before), false);
  assert.equal(isAttendanceTime(checkIn), true);
  assert.equal(getAttendanceMachines(null)[0].t, 'attendance');
  const slots = attendanceLineSlots(DEFAULT_ATTENDANCE, 3);
  assert.equal(slots.length, 3);
  for (let index = 0; index < slots.length; index++)
    for (let other = index + 1; other < slots.length; other++)
      assert.ok(
        Math.hypot(slots[index].x - slots[other].x, slots[index].z - slots[other].z) >= 0.8,
      );
  const exit = attendanceExitSlot(DEFAULT_ATTENDANCE, 1);
  assert.ok(Math.hypot(exit.x - slots[0].x, exit.z - slots[0].z) >= 0.6);
});

test('darts score stays in range and reports every tied winner', () => {
  assert.equal(
    randomDartScore(() => 0),
    0,
  );
  assert.equal(
    randomDartScore(() => 0.999999),
    100,
  );
  const winners = dartsWinnerIds([
    { sessionId: 'one', uid: 'one', name: 'Một', score: 87, thrownAt: 1 },
    { sessionId: 'two', uid: 'two', name: 'Hai', score: 100, thrownAt: 2 },
    { sessionId: 'three', uid: 'three', name: 'Ba', score: 100, thrownAt: 3 },
  ]);
  assert.deepEqual(winners, ['two', 'three']);
});
