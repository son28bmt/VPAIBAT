import { el, toast } from '../ui/dom';
import { readLocal, writeLocal } from '../services/storage';

export class AuthController {
  entered = false;
  isAdmin = false;
  name = readLocal<string>('aibat.project.name', '');
  token = '';
  private expiryTimer?: ReturnType<typeof setTimeout>;

  constructor(
    private readonly options: {
      onEnter: (name: string) => void;
      onRole: (admin: boolean) => void;
    },
  ) {
    el<HTMLInputElement>('displayName').value = this.name;
    el<HTMLFormElement>('entryForm').onsubmit = (event) => {
      event.preventDefault();
      this.enter();
    };
    el('openAdmin').onclick = () => this.open();
    el('bUser').onclick = () => this.open();
    el('closeAdmin').onclick = el('closeAdmin2').onclick = () => this.close();
    el('adminLogout').onclick = () => {
      this.clear();
      this.close();
      toast('Đã đăng xuất quản trị.');
    };
    el<HTMLFormElement>('adminForm').onsubmit = (event) => {
      event.preventDefault();
      void this.login();
    };
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !el('adminModal').hidden) this.close();
    });
    this.render();
    void this.restore();
  }

  private enter(): void {
    const name = el<HTMLInputElement>('displayName')
      .value.replace(/[\u0000-\u001f\u007f]/g, '')
      .trim()
      .slice(0, 24);
    if (!name) {
      toast('Vui lòng nhập tên.');
      return;
    }
    this.name = name;
    this.entered = true;
    writeLocal('aibat.project.name', name);
    el('gate').hidden = true;
    document.body.classList.remove('not-entered');
    this.render();
    this.options.onEnter(name);
    this.options.onRole(this.isAdmin);
  }

  private async login(): Promise<void> {
    const button = el<HTMLButtonElement>('adminLogin');
    button.disabled = true;
    el('adminState').textContent = 'Đang xác thực với server…';
    try {
      const response = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: el<HTMLInputElement>('adminName').value.trim(),
          password: el<HTMLInputElement>('adminPass').value,
        }),
      });
      const result = (await response.json()) as {
        token?: string;
        expiresAt?: number;
        error?: string;
      };
      if (!response.ok || !result.token || !result.expiresAt)
        throw new Error(result.error || 'Không thể đăng nhập.');
      this.accept(result.token, result.expiresAt);
      el<HTMLInputElement>('adminPass').value = '';
      if (!this.entered) {
        if (!el<HTMLInputElement>('displayName').value.trim())
          el<HTMLInputElement>('displayName').value = 'Quản trị viên';
        this.enter();
      }
      this.close();
      toast('Đã đăng nhập quản trị.');
    } catch (error) {
      el('adminState').textContent =
        error instanceof Error ? error.message : 'Server chưa sẵn sàng.';
    } finally {
      button.disabled = false;
    }
  }

  private accept(token: string, expiresAt: number): void {
    this.token = token;
    this.isAdmin = true;
    try {
      sessionStorage.setItem('aibat.project.admin', JSON.stringify({ token, expiresAt }));
    } catch {
      /* Session remains in memory. */
    }
    clearTimeout(this.expiryTimer);
    this.expiryTimer = setTimeout(
      () => {
        this.clear();
        toast('Phiên quản trị đã hết hạn.');
      },
      Math.max(0, expiresAt - Date.now()),
    );
    this.render();
    this.options.onRole(true);
  }

  clear(): void {
    const token = this.token;
    this.token = '';
    this.isAdmin = false;
    clearTimeout(this.expiryTimer);
    try {
      sessionStorage.removeItem('aibat.project.admin');
    } catch {
      /* No storage permission. */
    }
    this.render();
    this.options.onRole(false);
    if (token)
      void fetch('/api/admin/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => undefined);
  }

  private async restore(): Promise<void> {
    try {
      const raw = JSON.parse(sessionStorage.getItem('aibat.project.admin') || 'null') as {
        token?: string;
        expiresAt?: number;
      } | null;
      if (!raw?.token || !raw.expiresAt || raw.expiresAt <= Date.now()) return;
      const response = await fetch('/api/admin/session', {
        headers: { Authorization: `Bearer ${raw.token}` },
      });
      if (!response.ok) {
        this.clear();
        return;
      }
      this.accept(raw.token, raw.expiresAt);
    } catch {
      /* The admin can log in again when the server is available. */
    }
  }

  private render(): void {
    el('bUser').textContent = `${this.isAdmin ? '🛡' : '👤'} ${this.name || 'Khách'}`;
    el('bEdit').hidden = el('bAdmin').hidden = !(this.entered && this.isAdmin);
    el('bStyle').hidden = !this.entered;
    el('adminForm').hidden = this.isAdmin;
    el('adminSession').hidden = !this.isAdmin;
    el('adminState').textContent = this.isAdmin
      ? 'Đang đăng nhập quản trị. Quyền lưu được server kiểm tra.'
      : 'Đăng nhập bằng tài khoản được cấp để thiết kế văn phòng.';
  }

  private open(): void {
    this.render();
    el('adminModal').hidden = false;
    if (!this.isAdmin) el<HTMLInputElement>('adminPass').focus();
  }
  private close(): void {
    el('adminModal').hidden = true;
    if (!this.entered) el<HTMLInputElement>('displayName').focus();
  }
}
