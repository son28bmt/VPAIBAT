import type { AuthController } from '../features/auth';
import type { OfficeWorld } from '../office/OfficeWorld';
import type { OfficeConnection } from '../services/realtime';
import { readLocal, writeLocal } from '../services/storage';
import type { OfficeLayout } from '../types';
import { el, toast } from './dom';

const DRAFT_KEY = 'aibat.project.layoutDraft';

export class EditorController {
  private draftTimer?: ReturnType<typeof setTimeout>;
  private dirty = false;

  constructor(
    private readonly world: OfficeWorld,
    private readonly connection: OfficeConnection,
    private readonly auth: AuthController,
  ) {
    el('bEdit').onclick = () => {
      if (world.isEditing()) this.exit();
      else if (world.startEditing()) {
        this.dirty = false;
        el<HTMLButtonElement>('eUseRemote').hidden = true;
        el('layoutStatus').textContent = 'Đang sửa · chưa xuất bản';
      }
    };
    el('eX').onclick = () => this.exit();
    el('eUseRemote').onclick = () => {
      world.loadPublished();
      this.dirty = false;
      el<HTMLButtonElement>('eUseRemote').hidden = true;
      el('layoutStatus').textContent = 'Đang sửa bản mới nhất';
      toast('Đã nạp bố cục mới nhất từ server.');
    };
    el('eDraft').onclick = () => this.saveDraft();
    el('eLoadDraft').onclick = () => {
      const draft = readLocal<OfficeLayout | null>(DRAFT_KEY, null);
      if (!draft || !Array.isArray(draft.items) || !Array.isArray(draft.room)) {
        toast('Chưa có bản nháp trên trình duyệt này.');
        return;
      }
      world.loadDraft(draft);
      toast('Đã mở bản nháp. Xuất bản để mọi người cùng thấy.');
    };
    el('eSave').onclick = () => {
      void this.publish();
    };
    window.addEventListener('beforeunload', (event) => {
      if (this.dirty && world.isEditing()) {
        event.preventDefault();
        event.returnValue = '';
      }
    });
  }

  changed(layout: OfficeLayout): void {
    this.dirty = true;
    el('layoutStatus').textContent = 'Có thay đổi · tự lưu nháp';
    clearTimeout(this.draftTimer);
    this.draftTimer = setTimeout(() => {
      writeLocal(DRAFT_KEY, layout);
    }, 600);
  }

  received(layout: OfficeLayout): void {
    this.world.receiveLayout(layout);
    if (this.world.isEditing()) {
      el('layoutStatus').textContent = 'Server có bản mới · bản nháp hiện tại được giữ nguyên';
      el<HTMLButtonElement>('eUseRemote').hidden = false;
    }
  }

  lock(): void {
    if (this.dirty && this.world.isEditing()) {
      clearTimeout(this.draftTimer);
      writeLocal(DRAFT_KEY, this.world.getLayout());
    }
    if (this.world.isEditing()) this.world.stopEditing();
    el<HTMLButtonElement>('eUseRemote').hidden = true;
    this.dirty = false;
  }

  private saveDraft(): void {
    if (!this.auth.isAdmin || !this.world.isEditing()) return;
    clearTimeout(this.draftTimer);
    const saved = writeLocal(DRAFT_KEY, this.world.getLayout());
    toast(
      saved
        ? 'Đã lưu nháp trên trình duyệt này.'
        : 'Không thể lưu nháp, bộ nhớ trình duyệt có thể đã đầy.',
    );
  }

  private exit(): void {
    if (
      this.dirty &&
      !confirm(
        'Thoát thiết kế? Bản nháp được giữ trên trình duyệt, bố cục chưa xuất bản sẽ không áp dụng cho mọi người.',
      )
    )
      return;
    if (this.dirty) this.saveDraft();
    this.world.stopEditing();
    this.dirty = false;
  }

  private async publish(): Promise<void> {
    if (!this.auth.isAdmin || !this.world.isEditing()) {
      toast('Bạn cần đăng nhập quản trị.');
      return;
    }
    const button = el<HTMLButtonElement>('eSave');
    button.disabled = true;
    try {
      const reply = await this.connection.publish(this.world.getLayout(), this.auth.token);
      if (!reply.ok || !reply.layout) {
        if (reply.conflict && reply.layout) this.received(reply.layout);
        throw new Error(reply.error || 'Không thể xuất bản.');
      }
      this.world.commit(reply.layout);
      this.dirty = false;
      clearTimeout(this.draftTimer);
      writeLocal(DRAFT_KEY, reply.layout);
      el('layoutStatus').textContent = 'Đã xuất bản cho mọi người';
      el<HTMLButtonElement>('eUseRemote').hidden = true;
      toast('Đã xuất bản bố cục cho cả văn phòng.');
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Mất kết nối server.');
    } finally {
      button.disabled = false;
    }
  }
}
