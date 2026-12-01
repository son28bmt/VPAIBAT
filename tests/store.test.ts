import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { JsonStore } from '../server/store';

test('concurrent writes preserve all messages and survive a store reload', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'aibat-store-'));
  const file = path.join(directory, 'state.json');
  try {
    const store = new JsonStore(file);
    await store.init();
    await Promise.all(
      Array.from({ length: 12 }, (_, index) =>
        store.update((state) => {
          state.chat.push({
            id: `msg-${index}`,
            clientId: `client-${index}`,
            uid: 'guest-test-store',
            name: 'Khách',
            text: `Tin ${index}`,
            ts: index,
          });
        }),
      ),
    );
    await store.update((state) => {
      state.garden = { plantedAt: 123456, plantedBy: 'Người trồng cây' };
    });
    const restored = new JsonStore(file);
    await restored.init();
    assert.equal(restored.get().chat.length, 12);
    assert.equal(new Set(restored.get().chat.map((message) => message.id)).size, 12);
    assert.deepEqual(restored.get().garden, { plantedAt: 123456, plantedBy: 'Người trồng cây' });
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});
