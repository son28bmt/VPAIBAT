import './styles.css';
import { AuthController } from './features/auth';
import { AttendanceController } from './features/attendance';
import { AppearanceController } from './features/appearance';
import { ChatController } from './features/chat';
import { DartsController } from './features/darts';
import { createOffice } from './office/OfficeWorld';
import { OfficeConnection } from './services/realtime';
import { guestId } from './services/storage';
import type { GardenState, OfficeLayout, Peer, Snapshot } from './types';
import { formatVietnamTime } from './attendance';
import { el, toast } from './ui/dom';
import { EditorController } from './ui/editor';

const connection = new OfficeConnection();
const uid = guestId();
let editor: EditorController | undefined;
const world = createOffice({
  toast,
  onPresence: (position) => connection.presence(position),
  onChange: (layout) => editor?.changed(layout),
  onPlantGarden: () => {
    if (!auth.entered) return;
    void connection
      .plantGarden()
      .then((reply) =>
        toast(
          reply.ok
            ? 'Đã gieo hạt. Hãy quay lại chăm cây mỗi ngày!'
            : reply.error || 'Không thể gieo hạt.',
        ),
      )
      .catch((error) => toast(error instanceof Error ? error.message : 'Mất kết nối server.'));
  },
  onFight: (targetSessionId) => {
    void connection
      .startFight(targetSessionId)
      .then((reply) => {
        if (!reply.ok) toast(reply.error || 'Không thể bắt đầu đánh vui.');
      })
      .catch((error) => toast(error instanceof Error ? error.message : 'Mất kết nối server.'));
  },
  onReserveMatSeat: (matId, seatIds) => connection.reserveMatSeat(matId, seatIds),
  onReleaseMatSeat: (seatId) => connection.releaseMatSeat(seatId),
  onStartDarts: async (boardId) => {
    try {
      return await connection.startDarts(boardId);
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : 'Mất kết nối server.',
      };
    }
  },
});
const peers = new Map<string, Peer>();
let self: Peer | null = null;
let tags: Record<string, string> = {};
let count = 0;
let online = false;
let appearanceController: AppearanceController | undefined;

const auth = new AuthController({
  onEnter(name) {
    const appearance = appearanceController?.value;
    if (appearance) {
      world.enter(name, uid, appearance);
      connection.join(name, uid, appearance);
    }
    appearanceController?.onEnter();
    updateStatus();
  },
  onRole(admin) {
    if (!admin) editor?.lock();
    world.setAdmin(admin);
    if (!admin) {
      el('adm').hidden = true;
      if (el('chat').hidden && el('stylePanel').hidden && el('ed').hidden)
        document.body.classList.remove('panel-open');
    }
    updateStatus();
  },
});
editor = new EditorController(world, connection, auth);
const attendanceController = new AttendanceController(
  connection,
  world,
  () => connection.socket.id || '',
);
const dartsController = new DartsController(world, () => connection.socket.id || '');
appearanceController = new AppearanceController((appearance) => {
  world.setAppearance(appearance);
  connection.setAppearance(appearance);
});
new ChatController(
  connection,
  () => {
    if (!auth.entered) {
      toast('Hãy nhập tên để vào văn phòng.');
      return false;
    }
    if (world.isEditing()) {
      toast('Thoát thiết kế để mở Chat.');
      return false;
    }
    return true;
  },
  (message) => world.showChatBubble(message),
);

function updateStatus(): void {
  el('st').textContent = auth?.entered
    ? `${online ? '🟢' : '🟠'} ${online ? `${count} người trong văn phòng` : 'Đang kết nối lại…'}${auth.isAdmin ? ' · Admin' : ''}`
    : 'Nhập tên để vào văn phòng';
}

function syncPeers(rosterChanged = false): void {
  world.setPeers([...peers.values()]);
  if (rosterChanged && !el('adm').hidden) renderTags();
}

connection.socket.on('init', (snapshot: Snapshot) => {
  online = true;
  self = snapshot.self;
  peers.clear();
  snapshot.peers.forEach((peer) => peers.set(peer.sessionId, peer));
  tags = snapshot.tags;
  world.setTags(tags);
  world.setGarden(snapshot.garden);
  attendanceController.update(snapshot.attendance);
  dartsController.update(snapshot.darts);
  if (snapshot.layout) editor?.received(snapshot.layout);
  syncPeers(true);
  updateStatus();
});
connection.socket.on('peer:join', (peer: Peer) => {
  peers.set(peer.sessionId, peer);
  syncPeers(true);
});
connection.socket.on('peer:update', (peer: Peer) => {
  peers.set(peer.sessionId, peer);
  syncPeers();
});
connection.socket.on('peer:leave', ({ sessionId }: { sessionId: string }) => {
  peers.delete(sessionId);
  syncPeers(true);
});
connection.socket.on('presence:count', (value: number) => {
  count = value;
  updateStatus();
});
connection.socket.on('layout:updated', (layout: OfficeLayout) => {
  editor?.received(layout);
});
connection.socket.on('tags:updated', (value: Record<string, string>) => {
  tags = value;
  world.setTags(tags);
  if (!el('adm').hidden) renderTags();
});
connection.socket.on('garden:updated', (garden: GardenState) => world.setGarden(garden));
connection.socket.on('attendance:updated', (state) => attendanceController.update(state));
connection.socket.on('darts:updated', (state) => dartsController.update(state));
connection.socket.on('fight:started', (event) => {
  if (connection.socket.id) world.startFight(event, connection.socket.id);
});
connection.socket.on('mat:unavailable', () => {
  world.leaveMat();
  toast('Chỗ ngồi trên chiếu đã thay đổi. Hãy chọn lại chỗ trống.');
});
connection.socket.on('disconnect', () => {
  online = false;
  peers.clear();
  attendanceController.update(null);
  dartsController.update(null);
  syncPeers();
  updateStatus();
});
connection.socket.on('connect_error', () => {
  online = false;
  updateStatus();
});

el('bAdmin').onclick = () => {
  if (!auth.isAdmin || !auth.entered) return;
  if (world.isEditing()) {
    toast('Thoát thiết kế để quản lý thẻ.');
    return;
  }
  el('chat').hidden = true;
  el('stylePanel').hidden = true;
  el('act').hidden = true;
  el('fightTargets').hidden = true;
  el('adm').hidden = false;
  document.body.classList.add('panel-open');
  renderTags();
};
el('x2').onclick = () => {
  el('adm').hidden = true;
  document.body.classList.remove('panel-open');
};

function renderTags(): void {
  const box = el('admL');
  box.replaceChildren();
  const members = new Map<string, string>();
  if (self) members.set(self.uid, auth.name);
  peers.forEach((peer) => members.set(peer.uid, peer.name));
  for (const [id, name] of members) {
    const row = document.createElement('div');
    row.className = 'r wrap tag-row';
    const label = document.createElement('span');
    label.textContent = name;
    const input = document.createElement('input');
    input.value = tags[id] || '';
    input.maxLength = 24;
    input.placeholder = 'VD: Kế toán';
    input.setAttribute('aria-label', `Thẻ của ${name}`);
    const button = document.createElement('button');
    button.textContent = 'Lưu';
    button.onclick = async () => {
      button.disabled = true;
      try {
        const reply = await connection.setTag(id, input.value.trim(), auth.token);
        if (!reply.ok) throw new Error(reply.error);
        toast('Đã cập nhật thẻ.');
      } catch (error) {
        toast(error instanceof Error ? error.message : 'Không cập nhật được thẻ.');
      } finally {
        button.disabled = false;
      }
    };
    row.append(label, input, button);
    box.append(row);
  }
  if (!members.size) box.textContent = 'Chưa kết nối server.';
}

updateStatus();
const updateClock = () => {
  el('clock').textContent = `🕒 ${formatVietnamTime()}`;
};
updateClock();
const clockInterval = window.setInterval(updateClock, 1000);
window.addEventListener('pagehide', () => connection.socket.disconnect());
window.addEventListener('pageshow', (event) => {
  if (event.persisted && auth.entered && appearanceController)
    connection.join(auth.name, uid, appearanceController.value);
});
if (import.meta.hot)
  import.meta.hot.dispose(() => {
    window.clearInterval(clockInterval);
    world.destroy();
    connection.socket.disconnect();
  });
