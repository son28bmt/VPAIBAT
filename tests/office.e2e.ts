import { expect, test } from '@playwright/test';
import { io } from 'socket.io-client';

async function enter(page: import('@playwright/test').Page, name: string): Promise<void> {
  await page.getByLabel('Tên hiển thị').fill(name);
  await page.getByRole('button', { name: 'Vào văn phòng' }).click();
  await expect(page.getByRole('button', { name: /Chat/ })).toBeVisible();
  await expect(page.getByText(/người trong văn phòng/)).toBeVisible();
}

test('guests enter with only a name and exchange persisted chat messages', async ({
  browser,
}, testInfo) => {
  const alice = await browser.newPage();
  const bob = await browser.newPage();
  const errors: string[] = [];
  alice.on('pageerror', (error) => errors.push(error.message));
  bob.on('pageerror', (error) => errors.push(error.message));
  await Promise.all([alice.goto('/'), bob.goto('/')]);
  await enter(alice, 'Alice khách');
  await enter(bob, 'Bob khách');

  await alice.getByRole('button', { name: /Chat/ }).click();
  await alice.getByLabel('Tin nhắn').fill('Chào Bob, không cần tài khoản!');
  await alice.getByRole('button', { name: 'Gửi' }).click();
  await expect(bob.getByRole('button', { name: /Chat \(1\)/ })).toBeVisible();
  await bob.getByRole('button', { name: /Chat/ }).click();
  await expect(bob.getByText('Chào Bob, không cần tài khoản!')).toBeVisible();
  await alice.screenshot({ path: testInfo.outputPath('office-chat.png') });

  await bob.reload();
  await enter(bob, 'Bob khách');
  await bob.getByRole('button', { name: /Chat/ }).click();
  await expect(bob.getByText('Chào Bob, không cần tài khoản!')).toBeVisible();
  await alice.getByLabel('Tin nhắn').fill('Bong bóng trên avatar');
  await alice.getByRole('button', { name: 'Gửi' }).click();
  await expect(bob.getByText('Bong bóng trên avatar')).toBeVisible();
  await bob.getByRole('button', { name: 'Đóng Chat' }).click();
  await bob.screenshot({ path: testInfo.outputPath('avatar-chat-bubble.png') });
  expect(errors).toEqual([]);
  await Promise.all([alice.close(), bob.close()]);
});

test('server enforces admin authorization for publishing layout', async ({ page }) => {
  await page.goto('/');
  await enter(page, 'Người dùng thường');
  await expect(page.getByRole('button', { name: /Thiết kế/ })).toBeHidden();

  await page.getByRole('button', { name: /Người dùng thường/ }).click();
  await page.getByLabel('Tài khoản').fill('admin');
  await page.getByLabel('Mật khẩu').fill('wrong');
  await page.getByRole('button', { name: 'Đăng nhập' }).click();
  await expect(page.getByText('Sai tài khoản hoặc mật khẩu.')).toBeVisible();

  await page.getByLabel('Mật khẩu').fill('e2e-private-pass');
  await page.getByRole('button', { name: 'Đăng nhập' }).click();
  await expect(page.getByRole('button', { name: /Thiết kế/ })).toBeVisible();
  await page.getByRole('button', { name: /Thiết kế/ }).click();
  await page.getByRole('button', { name: '+ Vườn ươm' }).click();
  await expect(page.getByRole('button', { name: /Backdrop Year End Party/ })).toBeVisible();
  await page.getByRole('button', { name: /Backdrop Year End Party/ }).click();
  await page.getByRole('button', { name: 'Xuất bản' }).click();
  await expect(page.getByText('Đã xuất bản bố cục cho cả văn phòng.')).toBeVisible();
  await page.screenshot({ path: 'test-results/party-backdrop.png' });
});

test('a forged admin token cannot publish layout over the socket', async () => {
  const socket = io('http://127.0.0.1:3001', { transports: ['websocket'] });
  await new Promise<void>((resolve, reject) => {
    socket.once('connect', resolve);
    socket.once('connect_error', reject);
  });
  await socket.emitWithAck('join', { name: 'Kẻ giả mạo', uid: 'guest-forged-test' });
  const reply = await socket.timeout(5000).emitWithAck('layout:save', {
    token: 'forged.token',
    layout: { version: 0, room: [14, 14], items: [] },
  });
  expect(reply.ok).toBe(false);
  socket.close();
});

test('mobile guest can open chat without overflowing the viewport', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await enter(page, 'Khách điện thoại');
  await page.getByRole('button', { name: /Chat/ }).click();
  await expect(page.getByLabel('Tin nhắn')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await page.screenshot({ path: testInfo.outputPath('office-mobile.png') });
});

test('guest appearance is persisted and broadcast to other users', async ({
  browser,
}, testInfo) => {
  const alice = await browser.newPage();
  const bob = await browser.newPage();
  await Promise.all([alice.goto('/'), bob.goto('/')]);
  await enter(alice, 'Alice phong cách');
  await enter(bob, 'Bob quan sát');

  const observer = io('http://127.0.0.1:3001', { transports: ['websocket'] });
  await new Promise<void>((resolve, reject) => {
    observer.once('connect', resolve);
    observer.once('connect_error', reject);
  });
  await observer.emitWithAck('join', { name: 'Người xem', uid: 'guest-style-observer' });

  const appearanceUpdate = new Promise<{ appearance: { shirt: string; accessory: string } }>(
    (resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Không nhận được appearance:update')), 5000);
      observer.on(
        'peer:update',
        (peer: { name: string; appearance: { shirt: string; accessory: string } }) => {
          if (
            peer.name !== 'Alice phong cách' ||
            peer.appearance.shirt !== '#e34f62' ||
            peer.appearance.accessory !== 'crown'
          )
            return;
          clearTimeout(timer);
          resolve(peer);
        },
      );
    },
  );

  await alice.getByRole('button', { name: 'Trang trí nhân vật' }).click();
  await alice.locator('#styleShirt').fill('#e34f62');
  await alice.locator('#styleAccessory').selectOption('crown');
  const peer = await appearanceUpdate;
  expect(peer.appearance.shirt).toBe('#e34f62');
  expect(peer.appearance.accessory).toBe('crown');
  observer.close();
  await bob.close();
  await alice.waitForTimeout(300);
  await alice.getByRole('button', { name: 'Đóng trang trí nhân vật' }).click();
  await alice.screenshot({ path: testInfo.outputPath('customized-avatar.png') });

  await alice.reload();
  await enter(alice, 'Alice phong cách');
  await alice.getByRole('button', { name: 'Trang trí nhân vật' }).click();
  await expect(alice.locator('#styleShirt')).toHaveValue('#e34f62');
  await expect(alice.locator('#styleAccessory')).toHaveValue('crown');
  await alice.close();
});

test('garden planting and playful fight are validated and broadcast', async () => {
  const alice = io('http://127.0.0.1:3001', { transports: ['websocket'] });
  const bob = io('http://127.0.0.1:3001', { transports: ['websocket'] });
  const connect = (socket: typeof alice) =>
    new Promise<void>((resolve, reject) => {
      socket.once('connect', resolve);
      socket.once('connect_error', reject);
    });
  await Promise.all([connect(alice), connect(bob)]);
  const aliceJoin = await alice.emitWithAck('join', {
    name: 'Alice vườn',
    uid: 'guest-garden-alice',
  });
  const bobJoin = await bob.emitWithAck('join', { name: 'Bob vườn', uid: 'guest-garden-bob' });

  const gardenUpdate = new Promise<{ plantedBy: string }>((resolve) =>
    bob.once('garden:updated', resolve),
  );
  const planted = await alice.emitWithAck('garden:plant', {});
  expect(planted.ok).toBe(true);
  expect((await gardenUpdate).plantedBy).toBe('Alice vườn');

  const invalid = await alice.emitWithAck('fight:start', { targetSessionId: 'not-online' });
  expect(invalid.ok).toBe(false);
  alice.emit('presence', { x: 0, z: 0, ry: 0, seat: null, action: null });
  bob.emit('presence', { x: 1, z: 0, ry: 0, seat: null, action: null });
  await new Promise((resolve) => setTimeout(resolve, 100));
  const fightStarted = new Promise<{ attackerSessionId: string; targetSessionId: string }>(
    (resolve) => bob.once('fight:started', resolve),
  );
  const fight = await alice.emitWithAck('fight:start', { targetSessionId: bobJoin.self.sessionId });
  expect(fight.ok).toBe(true);
  const event = await fightStarted;
  expect(event.attackerSessionId).toBe(aliceJoin.self.sessionId);
  expect(event.targetSessionId).toBe(bobJoin.self.sessionId);
  alice.close();
  bob.close();
});

test('fight action offers online guests as selectable targets', async ({ browser }) => {
  const alice = await browser.newPage();
  const bob = await browser.newPage();
  const observer = io('http://127.0.0.1:3001', { transports: ['websocket'] });
  const connect = () =>
    new Promise<void>((resolve, reject) => {
      observer.once('connect', resolve);
      observer.once('connect_error', reject);
    });
  await connect();
  const started = new Promise<{ attackerSessionId: string; targetSessionId: string }>((resolve) =>
    observer.once('fight:started', resolve),
  );
  await Promise.all([alice.goto('/'), bob.goto('/')]);
  await enter(alice, 'Alice thách đấu');
  await enter(bob, 'Bob mục tiêu');
  await expect(alice.getByText(/2 người trong văn phòng/)).toBeVisible();

  await alice.locator('#bAct').click();
  await alice.getByRole('button', { name: /Đánh vui/ }).click();
  await expect(alice.locator('#fightTargets')).toBeVisible();
  const targetButton = alice
    .locator('#fightTargetList')
    .getByRole('button', { name: /Bob mục tiêu/ });
  await expect(targetButton).toBeVisible();
  await targetButton.click();
  const event = await started;
  expect(event.attackerSessionId).toBeTruthy();
  expect(event.targetSessionId).not.toBe(event.attackerSessionId);

  observer.close();
  await Promise.all([alice.close(), bob.close()]);
});

test('guest can walk to a water dispenser and drink', async ({ page }, testInfo) => {
  const observer = io('http://127.0.0.1:3001', { transports: ['websocket'] });
  await new Promise<void>((resolve, reject) => {
    observer.once('connect', resolve);
    observer.once('connect_error', reject);
  });
  await observer.emitWithAck('join', { name: 'Người xem nước', uid: 'guest-water-observer' });
  const drinking = new Promise<{ action: string }>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Không thấy hành động uống nước')), 12_000);
    observer.on('peer:update', (peer: { name: string; action: string }) => {
      if (peer.name !== 'Khách uống nước' || peer.action !== 'drink') return;
      clearTimeout(timer);
      resolve(peer);
    });
  });

  await page.goto('/');
  await enter(page, 'Khách uống nước');
  await page.locator('#bAct').click();
  await page.getByRole('button', { name: /Rót nước uống/ }).click();
  const peer = await drinking;
  expect(peer.action).toBe('drink');
  await page.screenshot({ path: testInfo.outputPath('water-drinking.png') });
  observer.close();
  await page.close();
});

test('guest can smoke and call a customer to close an order', async ({ page }) => {
  const observer = io('http://127.0.0.1:3001', { transports: ['websocket'] });
  await new Promise<void>((resolve, reject) => {
    observer.once('connect', resolve);
    observer.once('connect_error', reject);
  });
  await observer.emitWithAck('join', { name: 'Người xem hành động', uid: 'guest-action-observer' });

  const action = (expected: 'smoke' | 'call') =>
    new Promise<{ action: string }>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`Không thấy action ${expected}`)), 12_000);
      const handler = (peer: { name: string; action: string }) => {
        if (peer.name !== 'Khách hút thuốc' || peer.action !== expected) return;
        clearTimeout(timer);
        observer.off('peer:update', handler);
        resolve(peer);
      };
      observer.on('peer:update', handler);
    });

  await page.goto('/');
  await enter(page, 'Khách hút thuốc');
  const smoking = action('smoke');
  await page.locator('#bAct').click();
  await page.getByRole('button', { name: /Hút thuốc/ }).click();
  expect((await smoking).action).toBe('smoke');

  const calling = action('call');
  await page.locator('#bAct').click();
  await page.getByRole('button', { name: /Gọi khách chốt đơn/ }).click();
  expect((await calling).action).toBe('call');

  observer.close();
  await page.close();
});

test('multiple guests use separate slots at one action spot', async ({ browser }) => {
  const observer = io('http://127.0.0.1:3001', { transports: ['websocket'] });
  await new Promise<void>((resolve, reject) => {
    observer.once('connect', resolve);
    observer.once('connect_error', reject);
  });
  await observer.emitWithAck('join', { name: 'Người xem slot', uid: 'guest-slot-observer' });

  const positions = new Map<string, { x: number; z: number }>();
  const smokers = ['Khách hút một', 'Khách hút hai', 'Khách hút ba'];
  const received = new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Không nhận đủ vị trí hút thuốc')), 20_000);
    observer.on('peer:update', (peer: { name: string; x: number; z: number; action: string }) => {
      if (!smokers.includes(peer.name) || peer.action !== 'smoke') return;
      positions.set(peer.name, { x: peer.x, z: peer.z });
      if (positions.size === smokers.length) {
        clearTimeout(timer);
        resolve();
      }
    });
  });

  const pages = await Promise.all(smokers.map(() => browser.newPage()));
  await Promise.all(pages.map((page) => page.goto('/')));
  for (const [index, page] of pages.entries()) {
    await enter(page, smokers[index]);
    await page.locator('#bAct').click();
    await page.getByRole('button', { name: /Hút thuốc/ }).click();
    await page.waitForTimeout(300);
  }
  await received;

  const slots = [...positions.values()];
  for (let index = 0; index < slots.length; index++)
    for (let other = index + 1; other < slots.length; other++)
      expect(
        Math.hypot(slots[index].x - slots[other].x, slots[index].z - slots[other].z),
      ).toBeGreaterThanOrEqual(1);

  observer.close();
  await Promise.all(pages.map((page) => page.close()));
});

test('guests sit at different mat places and repeatedly toast', async ({ browser }) => {
  const observer = io('http://127.0.0.1:3001', { transports: ['websocket'] });
  await new Promise<void>((resolve, reject) => {
    observer.once('connect', resolve);
    observer.once('connect_error', reject);
  });
  await observer.emitWithAck('join', { name: 'Người xem chiếu', uid: 'guest-mat-observer' });

  const guests = ['Khách cụng ly một', 'Khách cụng ly hai'];
  const seated = new Map<string, { seat: string; action: string }>();
  const received = new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Không nhận đủ người ngồi chiếu')), 20_000);
    observer.on('peer:update', (peer: { name: string; seat: string; action: string }) => {
      if (!guests.includes(peer.name) || peer.action !== 'cheers' || !peer.seat?.includes(':mat:'))
        return;
      seated.set(peer.name, { seat: peer.seat, action: peer.action });
      if (seated.size === guests.length) {
        clearTimeout(timer);
        resolve();
      }
    });
  });

  const pages = await Promise.all(guests.map(() => browser.newPage()));
  await Promise.all(pages.map((page) => page.goto('/')));
  for (const [index, page] of pages.entries()) {
    await enter(page, guests[index]);
    await page.locator('#bAct').click();
    await page.getByRole('button', { name: /Ngồi chiếu.*cụng ly/ }).click();
    await page.waitForTimeout(400);
  }
  await received;
  expect([...seated.values()].every((value) => value.action === 'cheers')).toBe(true);
  expect(new Set([...seated.values()].map((value) => value.seat)).size).toBe(guests.length);

  observer.close();
  await Promise.all(pages.map((page) => page.close()));
});

test('two guests who start darts together throw in server order and receive a winner', async () => {
  const alice = io('http://127.0.0.1:3001', { transports: ['websocket'] });
  const bob = io('http://127.0.0.1:3001', { transports: ['websocket'] });
  const connect = (socket: typeof alice) =>
    new Promise<void>((resolve, reject) => {
      socket.once('connect', resolve);
      socket.once('connect_error', reject);
    });
  await Promise.all([connect(alice), connect(bob)]);
  const aliceJoin = await alice.emitWithAck('join', {
    name: 'Alice phi tiêu',
    uid: 'guest-darts-alice',
  });
  const bobJoin = await bob.emitWithAck('join', { name: 'Bob phi tiêu', uid: 'guest-darts-bob' });
  const throwOrder: string[] = [];
  let lastThrowAt = 0;
  const finished = new Promise<{
    phase: string;
    participants: Array<{ name: string; score: number | null }>;
    winnerSessionIds: string[];
    lastThrow: { sessionId: string; at: number } | null;
  }>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Ván phi tiêu không kết thúc')), 12_000);
    const receive = (state: {
      phase: string;
      participants: Array<{ name: string; score: number | null }>;
      winnerSessionIds: string[];
      lastThrow: { sessionId: string; at: number } | null;
    }) => {
      if (state.lastThrow && state.lastThrow.at !== lastThrowAt) {
        lastThrowAt = state.lastThrow.at;
        throwOrder.push(state.lastThrow.sessionId);
      }
      if (state.phase !== 'finished') return;
      clearTimeout(timer);
      alice.off('darts:updated', receive);
      resolve(state);
    };
    alice.on('darts:updated', receive);
  });
  const [first, second] = await Promise.all([
    alice.emitWithAck('darts:start', { boardId: 's4' }),
    bob.emitWithAck('darts:start', { boardId: 's4' }),
  ]);
  expect(first.ok).toBe(true);
  expect(second.ok).toBe(true);
  const game = await finished;
  expect(game.participants.map((participant) => participant.name).sort()).toEqual([
    'Alice phi tiêu',
    'Bob phi tiêu',
  ]);
  expect(game.participants.every((participant) => typeof participant.score === 'number')).toBe(
    true,
  );
  expect(game.winnerSessionIds.length).toBeGreaterThanOrEqual(1);
  expect(throwOrder).toEqual([aliceJoin.self.sessionId, bobJoin.self.sessionId]);
  alice.close();
  bob.close();
});

test('office shows Vietnam realtime clock and can play darts from the action menu', async ({
  page,
}) => {
  await page.goto('/');
  await enter(page, 'Khách ném phi tiêu');
  await expect(page.locator('#clock')).toHaveText(/^🕒 \d{2}:\d{2}:\d{2}$/);
  await page.locator('#bAct').click();
  await page.getByRole('button', { name: /Ném phi tiêu/ }).click();
  await expect(page.locator('#dartsGame')).toBeVisible();
  await expect(page.locator('#dartsResult')).toContainText(/thắng|Hoà/, { timeout: 10_000 });
  await expect(page.locator('#dartsScores')).toContainText(/\d+ điểm/);
});
