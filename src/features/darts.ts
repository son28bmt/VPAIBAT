import type { DartsState } from '../types';
import type { OfficeWorld } from '../office/OfficeWorld';
import { el } from '../ui/dom';

export class DartsController {
  private state: DartsState | null = null;
  private dismissedId = '';

  constructor(
    private readonly world: OfficeWorld,
    private readonly sessionId: () => string,
  ) {
    el('xDarts').onclick = () => {
      if (this.state) this.dismissedId = this.state.id;
      el('dartsGame').hidden = true;
    };
  }

  update(state: DartsState | null): void {
    if (state?.phase === 'finished' && Date.now() - state.updatedAt > 10 * 60_000) state = null;
    if (state?.id !== this.state?.id) this.dismissedId = '';
    this.state = state;
    this.world.setDarts(state, this.sessionId());
    this.render();
  }

  private render(): void {
    const state = this.state;
    const panel = el('dartsGame');
    if (!state || state.id === this.dismissedId) {
      panel.hidden = true;
      return;
    }
    panel.hidden = false;
    const current = state.participants.find(
      (participant) => participant.sessionId === state.currentSessionId,
    );
    const status =
      state.phase === 'joining'
        ? 'Đang chờ người chơi cùng lượt…'
        : state.phase === 'throwing'
          ? `🎯 Đang ném: ${current?.name || '…'}`
          : 'Đã kết thúc ván phi tiêu';
    el('dartsStatus').textContent = status;
    const list = el('dartsScores');
    list.replaceChildren();
    state.participants.forEach((participant, index) => {
      const row = document.createElement('li');
      const lastThrow = state.lastThrow?.sessionId === participant.sessionId;
      row.textContent = `${index + 1}. ${participant.name}: ${
        participant.score === null ? '…' : `${participant.score} điểm${lastThrow ? ' 🎯' : ''}`
      }`;
      list.append(row);
    });
    if (state.phase !== 'finished') {
      el('dartsResult').textContent = '';
      return;
    }
    if (state.winnerSessionIds.length > 1) {
      el('dartsResult').textContent = '🤝 Hoà điểm!';
      return;
    }
    const winner = state.participants.find(
      (participant) => participant.sessionId === state.winnerSessionIds[0],
    );
    const winnerName = winner?.sessionId === this.sessionId() ? 'Bạn' : winner?.name;
    el('dartsResult').textContent = winner
      ? `🏆 ${winnerName} thắng với ${winner.score} điểm!`
      : 'Chưa có kết quả.';
  }
}
