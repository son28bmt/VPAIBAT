import type { ChatMessage, Snapshot } from '../types';
import type { OfficeConnection } from '../services/realtime';
import { el, toast } from '../ui/dom';
import { randomId } from '../services/storage';

interface Pending {
  clientId: string;
  text: string;
  ts: number;
  status: 'queued' | 'sending' | 'error';
  error?: string;
}

export class ChatController {
  private messages = new Map<string, ChatMessage>();
  private pending = new Map<string, Pending>();
  private flushing = false;
  private unread = 0;
  private uid = '';

  constructor(
    private readonly connection: OfficeConnection,
    private readonly mayOpen: () => boolean,
    private readonly onNewMessage: (message: ChatMessage) => void,
  ) {
    el<HTMLFormElement>('chatForm').onsubmit = (event) => {
      event.preventDefault();
      this.send();
    };
    el('bChat').onclick = () => {
      if (!this.mayOpen()) return;
      el('adm').hidden = true;
      el('stylePanel').hidden = true;
      el('fightTargets').hidden = true;
      el('act').hidden = true;
      this.toggle(Boolean(el('chat').hidden));
    };
    el('x1').onclick = () => this.toggle(false);
    connection.socket.on('init', (snapshot: Snapshot) => {
      this.uid = snapshot.self.uid;
      snapshot.chat.forEach((message) => this.receive(message, false));
      this.status(true);
      this.render();
      void this.flush();
    });
    connection.socket.on('chat:new', (message: ChatMessage) => this.receive(message, true));
    connection.socket.on('disconnect', () => this.status(false));
    connection.socket.on('connect_error', () => this.status(false));
  }

  private send(): void {
    const input = el<HTMLInputElement>('inp');
    const text = input.value.trim().slice(0, 300);
    if (!text) return;
    if (this.pending.size >= 20) {
      toast('Có quá nhiều tin chờ gửi. Hãy kiểm tra kết nối.');
      return;
    }
    const clientId = randomId();
    this.pending.set(clientId, { clientId, text, ts: Date.now(), status: 'queued' });
    input.value = '';
    this.render();
    void this.flush();
  }

  private async flush(): Promise<void> {
    if (this.flushing || !this.connection.ready) return;
    this.flushing = true;
    try {
      for (const item of this.pending.values()) {
        if (!this.connection.ready) break;
        if (item.status === 'error') continue;
        item.status = 'sending';
        this.render();
        try {
          const reply = await this.connection.sendChat(item.clientId, item.text);
          if (!reply.ok || !reply.message)
            throw new Error(reply.error || 'Không gửi được tin nhắn.');
          // The server event normally arrives first, but the ack can win the race.
          // Treat the acknowledged message as new so the sender also gets a bubble.
          this.receive(reply.message, true);
        } catch (error) {
          if (this.pending.has(item.clientId)) {
            item.status = this.connection.ready ? 'error' : 'queued';
            item.error = error instanceof Error ? error.message : 'Mất kết nối.';
          }
        }
        this.render();
      }
    } finally {
      this.flushing = false;
    }
  }

  private receive(message: ChatMessage, notify: boolean): void {
    const fresh = !this.messages.has(message.id);
    this.messages.set(message.id, message);
    this.pending.delete(message.clientId);
    if (this.messages.size > 200) this.messages.delete(this.messages.keys().next().value!);
    if (fresh && notify && message.uid !== this.uid && el('chat').hidden) {
      this.unread += 1;
      el('bChat').textContent = `💬 Chat (${this.unread})`;
    }
    if (fresh && notify) this.onNewMessage(message);
    this.render();
  }

  private toggle(open: boolean): void {
    el('chat').hidden = !open;
    document.body.classList.toggle('panel-open', open);
    if (open) {
      this.unread = 0;
      el('bChat').textContent = '💬 Chat';
      this.render();
      el<HTMLInputElement>('inp').focus();
    }
  }

  private status(online: boolean): void {
    el('chatStatus').textContent = online
      ? 'Đã kết nối · có lịch sử'
      : 'Mất kết nối · tin mới sẽ chờ gửi';
  }

  private render(): void {
    const box = el('msgs');
    const atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 60;
    box.replaceChildren();
    const messages = [...this.messages.values()].sort((a, b) => a.ts - b.ts);
    for (const message of messages)
      this.row(box, message.uid === this.uid ? 'Bạn' : message.name, message.text, message.ts);
    for (const item of this.pending.values()) {
      const row = this.row(box, 'Bạn', item.text, item.ts);
      const status = document.createElement('small');
      status.textContent =
        item.status === 'error'
          ? item.error || 'Gửi lỗi'
          : item.status === 'sending'
            ? 'Đang gửi…'
            : 'Chờ kết nối…';
      row.append(status);
      if (item.status === 'error') {
        row.classList.add('error');
        const retry = document.createElement('button');
        retry.textContent = 'Thử lại';
        retry.onclick = () => {
          item.status = 'queued';
          void this.flush();
        };
        row.append(retry);
      }
    }
    if (!messages.length && !this.pending.size)
      box.textContent = 'Chưa có tin nhắn. Hãy chào mọi người!';
    if (atBottom || this.pending.size) box.scrollTop = box.scrollHeight;
  }

  private row(box: HTMLElement, name: string, text: string, ts: number): HTMLElement {
    const row = document.createElement('div');
    row.className = 'm';
    const author = document.createElement('b');
    author.textContent = name;
    const time = document.createElement('time');
    time.textContent = new Date(ts).toLocaleTimeString('vi-VN', {
      hour: '2-digit',
      minute: '2-digit',
    });
    row.append(author, time, document.createTextNode(`: ${text}`));
    box.append(row);
    return row;
  }
}
