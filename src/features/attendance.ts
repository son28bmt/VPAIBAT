import type { AttendanceState } from '../types';
import type { OfficeConnection } from '../services/realtime';
import type { OfficeWorld } from '../office/OfficeWorld';
import { el, toast } from '../ui/dom';

export class AttendanceController {
  private state: AttendanceState | null = null;
  private dismissedId = '';
  private busy = false;

  constructor(
    private readonly connection: OfficeConnection,
    private readonly world: OfficeWorld,
    private readonly sessionId: () => string,
  ) {
    el('xAttendance').onclick = () => {
      if (this.state) this.dismissedId = this.state.id;
      el('attendance').hidden = true;
    };
    el('bCheckin').onclick = () => void this.checkIn();
  }

  update(state: AttendanceState | null): void {
    if (state?.phase === 'finished' && Date.now() - state.updatedAt > 10 * 60_000) state = null;
    if (state?.id !== this.state?.id) this.dismissedId = '';
    this.state = state;
    this.world.setAttendance(state, this.sessionId());
    this.render();
  }

  private async checkIn(): Promise<void> {
    if (this.busy || !this.state) return;
    this.busy = true;
    this.render();
    try {
      const reply = await this.connection.checkIn();
      if (!reply.ok) throw new Error(reply.error || 'Không thể chấm công.');
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Không thể chấm công.');
    } finally {
      this.busy = false;
      this.render();
    }
  }

  private render(): void {
    const state = this.state;
    const panel = el('attendance');
    if (!state || state.id === this.dismissedId) {
      panel.hidden = true;
      return;
    }
    panel.hidden = false;
    const index = state.currentIndex;
    const current = index === null ? null : state.participants[index];
    const local = state.participants.findIndex(
      (participant) => participant.sessionId === this.sessionId(),
    );
    const localParticipant = local >= 0 ? state.participants[local] : null;
    const isCurrent = local >= 0 && local === index;
    const checked = !!localParticipant?.checkedAt;
    el('attendanceStatus').textContent =
      state.phase === 'finished'
        ? `Đã hoàn tất chấm công · ${state.participants.length} người`
        : checked && isCurrent
          ? 'Đã ghi nhận. Chờ người tiếp theo…'
          : current
            ? `Lượt ${index! + 1}/${state.participants.length}: ${current.name}`
            : 'Đang xếp hàng chấm công…';
    const list = el('attendanceQueue');
    list.replaceChildren();
    state.participants.forEach((participant, participantIndex) => {
      const row = document.createElement('li');
      row.textContent = `${participantIndex + 1}. ${participant.name} — ${
        participant.checkedAt
          ? '✅ Đã chấm công'
          : participantIndex === index
            ? '👉 Đang tới lượt'
            : 'Đang chờ'
      }`;
      list.append(row);
    });
    const button = el<HTMLButtonElement>('bCheckin');
    button.disabled = this.busy || state.phase !== 'checking' || !isCurrent || checked;
    button.textContent = checked
      ? '✅ Đã chấm công'
      : isCurrent
        ? '🪪 Bấm công'
        : '⏳ Chờ đến lượt';
  }
}
