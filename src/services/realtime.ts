import { io, type Socket } from 'socket.io-client';
import type {
  AttendanceState,
  ChatMessage,
  DartsState,
  FightEvent,
  GardenState,
  OfficeLayout,
  Position,
} from '../types';
import type { CharacterAppearance } from '../character';
import type { MatSeatReply } from '../mat';

export interface ChatReply {
  ok: boolean;
  message?: ChatMessage;
  error?: string;
}
export interface LayoutReply {
  ok: boolean;
  layout?: OfficeLayout;
  error?: string;
  conflict?: boolean;
}

export class OfficeConnection {
  readonly socket: Socket = io({
    autoConnect: false,
    reconnection: true,
    reconnectionDelayMax: 5000,
  });
  ready = false;
  private name = '';
  private uid = '';
  private appearance: CharacterAppearance | null = null;
  private appearanceTimer?: ReturnType<typeof setTimeout>;
  private lastPosition: Position | null = null;

  constructor() {
    this.socket.on('connect', () => {
      this.ready = false;
      this.socket.emit('join', { name: this.name, uid: this.uid, appearance: this.appearance });
    });
    this.socket.on('init', () => {
      this.ready = true;
      if (this.lastPosition) this.socket.emit('presence', this.lastPosition);
      if (this.appearance) this.socket.emit('appearance:update', this.appearance);
    });
    this.socket.on('disconnect', () => {
      this.ready = false;
    });
  }

  join(name: string, uid: string, appearance: CharacterAppearance): void {
    this.name = name;
    this.uid = uid;
    this.appearance = appearance;
    if (this.socket.connected) this.socket.emit('join', { name, uid, appearance });
    else this.socket.connect();
  }

  presence(position: Position): void {
    this.lastPosition = position;
    if (this.ready) this.socket.volatile.emit('presence', position);
  }

  setAppearance(appearance: CharacterAppearance): void {
    this.appearance = appearance;
    clearTimeout(this.appearanceTimer);
    this.appearanceTimer = setTimeout(() => {
      if (this.ready) this.socket.volatile.emit('appearance:update', this.appearance);
    }, 80);
  }

  async sendChat(clientId: string, text: string): Promise<ChatReply> {
    if (!this.ready) throw new Error('Chưa kết nối server.');
    return this.socket
      .timeout(8000)
      .emitWithAck('chat:send', { clientId, text }) as Promise<ChatReply>;
  }

  async publish(layout: OfficeLayout, token: string): Promise<LayoutReply> {
    if (!this.ready) throw new Error('Chưa kết nối server.');
    return this.socket
      .timeout(10000)
      .emitWithAck('layout:save', { layout, token }) as Promise<LayoutReply>;
  }

  async setTag(
    uid: string,
    label: string,
    token: string,
  ): Promise<{ ok: boolean; error?: string }> {
    if (!this.ready) throw new Error('Chưa kết nối server.');
    return this.socket.timeout(8000).emitWithAck('tag:set', { uid, label, token });
  }

  async plantGarden(): Promise<{ ok: boolean; garden?: GardenState; error?: string }> {
    if (!this.ready) throw new Error('Chưa kết nối server.');
    return this.socket.timeout(8000).emitWithAck('garden:plant', {});
  }

  async reserveMatSeat(matId: string, seatIds: string[]): Promise<MatSeatReply> {
    if (!this.ready) throw new Error('Chưa kết nối server.');
    return this.socket.timeout(8000).emitWithAck('mat:reserve', { matId, seatIds });
  }

  releaseMatSeat(seatId: string): void {
    if (this.ready) this.socket.emit('mat:release', { seatId });
  }

  async startFight(
    targetSessionId: string,
  ): Promise<{ ok: boolean; event?: FightEvent; error?: string }> {
    if (!this.ready) throw new Error('Chưa kết nối server.');
    return this.socket.timeout(8000).emitWithAck('fight:start', { targetSessionId });
  }

  async checkIn(): Promise<{ ok: boolean; state?: AttendanceState; error?: string }> {
    if (!this.ready) throw new Error('Chưa kết nối server.');
    return this.socket.timeout(8000).emitWithAck('attendance:checkin', {});
  }

  async startDarts(boardId: string): Promise<{ ok: boolean; state?: DartsState; error?: string }> {
    if (!this.ready) throw new Error('Chưa kết nối server.');
    return this.socket.timeout(8000).emitWithAck('darts:start', { boardId });
  }
}
