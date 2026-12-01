# AIBAT Office

Văn phòng 3D đa người dùng: khách chỉ nhập tên, Chat realtime có lịch sử, còn admin đăng nhập để thiết kế và xuất bản bố cục.

## Chạy local

```powershell
cd D:\VPAIBAT\aibat-office
Copy-Item .env.example .env
# Sửa ADMIN_PASSWORD và AUTH_SECRET trong .env trước khi chia sẻ app.
npm install
npm run dev
```

Mở `http://localhost:5173`. Lệnh này chạy Vite và Socket.IO server cùng lúc.
Tài khoản admin mặc định khi chưa cấu hình `.env` là `admin` / `AIBAT@2026`; hãy đổi mật khẩu trước khi dùng thật.

## Production

```powershell
npm run build
$env:NODE_ENV='production'
$env:CLIENT_ORIGIN='https://office.example.com'
npm run start
```

Mở `http://localhost:3001`. Bố cục, thẻ và tối đa 200 tin Chat gần nhất được lưu tại `data/state.json` (tệp này bị gitignore). Nếu server khởi động lại, admin cần đăng nhập lại vì token thu hồi được giữ trong bộ nhớ.

## Vai trò

- **Khách:** nhập tên, đi lại, hoạt động, ngồi ghế, Chat và tự đổi màu áo/quần/da/tóc cùng phụ kiện avatar. Ngoại hình được lưu ở trình duyệt và đồng bộ với người đang online; không cần đăng ký hay mật khẩu.
- **Khu vườn cộng đồng:** gieo hạt, quan sát cây chuyển qua hạt (0–6 giờ), mầm (6–24 giờ), trưởng thành (24–60 giờ), héo (60–72 giờ) rồi chết sau 3 ngày. Trạng thái và thời điểm trồng được lưu trên server, đồng bộ cho mọi người; cây chết có thể gieo lứa mới. Admin có thể kéo, xoay, nhân đôi hoặc xoá luống như các vật thể bố cục khác.
- **Bình nước:** khách có thể chọn “Rót nước uống” để avatar tự đi đến máy và uống; admin có thể thêm hoặc di chuyển bình nước trong trình thiết kế.
- **Điểm hút thuốc:** khách có thể chọn “Hút thuốc” để avatar tự đi đến điểm hút thuốc và phát action hút thuốc; admin có thể thêm, kéo, xoay hoặc xoá điểm trong trình thiết kế.
- **Điểm gọi khách:** khách có thể chọn “Gọi khách chốt đơn” để avatar tự đi đến điểm gọi khách và phát action gọi khách; action được đồng bộ realtime cho mọi người trong phòng.
- **Chia chỗ tại điểm hoạt động:** mỗi điểm có nhiều slot quanh tâm. Người đến sau tự chọn slot trống, bỏ qua slot đang có người hoặc bị vật thể chặn; vì vậy 2–3 người hút thuốc/gọi khách cùng lúc không đứng trùng tọa độ.
- **Chiếu nhậu:** admin có thể thêm, di chuyển hoặc xoay chiếu có mồi, thùng bia Larue, chai/lon Larue và đồ uống. Khách chọn “Ngồi chiếu & cụng ly” để nhận một trong sáu chỗ trống, ngồi xuống và lặp action cụng ly; đứng dậy hoặc di chuyển sẽ giải phóng chỗ.
- **Đồng hồ realtime và chấm công:** đồng hồ hiển thị giờ Việt Nam (`Asia/Ho_Chi_Minh`). Layout cũ tự có máy chấm công; mỗi ngày lúc **17:30**, server lấy danh sách người đang online, xếp theo thứ tự vào phòng và lần lượt cho avatar đứng hàng bấm máy. Đến lượt có thể bấm nút chấm công; nếu không thao tác, lượt tự chuyển sau vài giây.
- **Ném phi tiêu:** khách chọn “Ném phi tiêu” để đi đến bia. Server gom những người cùng chọn trong cửa sổ ngắn, lần lượt cho từng người ném với điểm ngẫu nhiên 0–100, đồng bộ bảng điểm và thông báo người thắng/hoà.
- **Backdrop Year End Party:** vật thể trang trí trong kho admin (không có sẵn trong bố cục mặc định), snap vào tường và có banner AIBAT, bóng bay, bục đỏ, bàn quà cùng đèn/sao nhấp nháy. Admin thêm từ **🛠 Thiết kế** khi cần.
- **Đánh vui:** chọn một người đang online từ danh sách mục tiêu; hai avatar phát hoạt ảnh đối kháng ngắn và đồng bộ qua server. Đây chỉ là hoạt ảnh vui, không có sát thương hay điểm số.
- **Admin:** đăng nhập bằng `ADMIN_USERNAME` / `ADMIN_PASSWORD`, có thể thiết kế, lưu nháp, xuất bản bố cục và đặt thẻ cho người đang online.
- Server xác thực token HMAC khi xuất bản bố cục hoặc cập nhật thẻ; nút frontend không đủ để tự nâng quyền.

## Kiểm tra

```powershell
npm test
npm run build
npm run test:e2e
```

`test:e2e` hiện dùng Edge đã cài trên Windows. Có thể đổi `launchOptions.channel` trong `playwright.config.ts` sang browser khác. Test tự xoá `data/e2e-state.json` trước khi chạy và không ghi vào `data/state.json`.

## Cấu trúc

```text
src/
  main.ts                 Kết nối các tính năng
  features/auth.ts        Nhập tên và đăng nhập admin
  features/appearance.ts  Tùy chỉnh màu và phụ kiện nhân vật
  features/chat.ts        Hàng đợi Chat, xác nhận gửi, thử lại
  character.ts            Kiểu dữ liệu và xác thực ngoại hình
  services/realtime.ts    Socket.IO client và kết nối lại
  services/storage.ts     Tên khách và bản nháp cục bộ
  office/OfficeWorld.ts   Interface TypeScript của cảnh 3D
  office/scene.js          Renderer chuyển từ HTML, giữ nội thất/avatar gốc
  ui/editor.ts            Lưu nháp, xuất bản, xử lý xung đột phiên bản
server/
  index.ts                HTTP API và sự kiện realtime
  auth.ts                 Token quản trị, thời hạn và thu hồi
  store.ts                Hàng đợi ghi JSON bằng tệp tạm rồi rename
  validation.ts           Kiểm tra dữ liệu nhận từ client
```

Phần renderer cũ được giữ dưới dạng JavaScript có interface TypeScript để chuyển đổi dần, thay vì bật kiểm tra kiểu giả tạo hoặc viết lại toàn bộ cảnh một lần. Các module ứng dụng và server được type-check ở chế độ strict.

## Vận hành và giới hạn

- Bản này phục vụ một văn phòng trên một server Node. Không phụ thuộc SDK nền tảng hay tài khoản dịch vụ ngoài.
- Khách có ID ngẫu nhiên lưu trong trình duyệt, không có mật khẩu; tên hiển thị không phải danh tính đã xác minh.
- Chat có xác nhận từ server, thử lại bằng cùng mã tin để hạn chế trùng, giới hạn 5 tin/5 giây mỗi phiên và giữ 200 tin gần nhất. Hàng đợi tin chưa gửi nằm trong bộ nhớ tab; tải lại trang sẽ bỏ hàng đợi đó.
- Bản nháp ở trình duyệt; bản xuất bản ở server và được đẩy đến mọi người. Phiên bản cũ bị từ chối khi xuất bản để tránh hai admin ghi đè nhau.
- Phiên admin hết hạn sau 8 giờ, được thu hồi khi đăng xuất và mất hiệu lực khi server khởi động lại.
- Server JSON dành cho quy mô nhỏ/một tiến trình. Khi cần nhiều server hoặc lượng người lớn, chuyển sang database và bộ điều phối realtime dùng chung.
- Khi chia sẻ qua Internet, đặt `ADMIN_PASSWORD`, `AUTH_SECRET`, `CLIENT_ORIGIN` và chạy sau HTTPS/reverse proxy hỗ trợ WebSocket. Không dùng mật khẩu phát triển mặc định.
- Sao lưu `data/state.json`; đây là nơi chứa lịch sử Chat, thẻ và bố cục đã xuất bản. Không xoá cùng thư mục này khi deploy bản mới.

Để kiểm tra định dạng mã: `npm run format:check`. Để định dạng lại: `npm run format`.