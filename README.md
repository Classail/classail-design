# Classail Design

Bản xem **chỉ đọc** các màn design Web và Mobile của [Classail](https://github.com/Classail/Classail), xuất từ canvas Claude Design và đăng lên GitHub Pages.

Xem tại: https://design.classail.live/

## Dùng trang xem

- Chọn trang ở cột trái (Web · Chung, Mobile · Phòng Live…). Danh sách màn bên dưới có ô tìm theo mã hoặc tên.
- Kéo hoặc cuộn để di chuyển; Ctrl/⌘ + cuộn hoặc chụm hai ngón để thu phóng. `Shift+1` vừa màn, `Shift+0` về 100%.
- Từ 70% trở lên, các màn đang thấy hiện bằng HTML thật thay cho ảnh thu nhỏ.
- Bấm vào một màn để xem lớn; `←` `→` chuyển màn, `Esc` đóng. Địa chỉ `#/<trang>/<màn>` dùng để gửi link thẳng tới một màn.

## Nguồn và cách cập nhật

- Canvas Claude Design là nơi vẽ duy nhất. **Không sửa design trong repo này**; sửa trên canvas rồi xuất lại, nếu không hai bên sẽ lệch nhau.
- `src/project/` là bản chép các màn của 19 trang Web và Mobile (`*.dc.html`), năm thành phần dùng chung `MobileHeader`, `Sidebar`, `TopNav`, `NavDrawer`, `NotifPanel`, `aquora.css`, `aquora-stage.css` và `canvas.json` (vị trí bảng, tên trang, ghi chú). Các trang Thương hiệu và Thử nghiệm không đưa lên.
- `src/meta.json` ghi phiên bản canvas đã xuất và ngày xuất; trang xem hiện thông tin này ở thanh trên.
- `src/assets/` chứa ảnh mà CSS của canvas trỏ tới (`/_blob/<id>` được đổi sang tệp ở đây theo `meta.json`).

Mỗi lần chốt design, phiên design của Classail:

1. tải các tệp vừa đổi trên canvas về `src/project/` (giữ nguyên tên tệp);
2. cập nhật `canvasVersion` và `exportedAt` trong `src/meta.json`;
3. chạy `npm run build` để kiểm ở máy (`npm run serve` rồi mở http://localhost:4173);
4. commit và push lên `main`. Workflow `Pages` dựng lại và đăng.

## Bước dựng (`scripts/build.mjs`)

1. Ghép `MobileHeader`, `Sidebar`, `TopNav`, `NavDrawer`, `NotifPanel` vào từng màn theo thuộc tính của `<dc-import>`, xử lý `{{ … }}` và `<sc-if>`, bỏ bộ chạy của canvas. Kết quả là HTML tĩnh ở `dist/frames/<mã>.html`, chỉ cần `aquora.css` và font Google.
2. Chụp ảnh thu nhỏ từng màn bằng Playwright (`dist/thumbs/<mã>.jpg`, rộng tối đa 720px).
3. Ghi `dist/data.json` và chép trang xem trong `viewer/` sang `dist/`.

Dựng thử vài màn: `node scripts/build.mjs G01 S14-mobile`.

## Animation

GitHub Pages chỉ phục vụ tệp tĩnh, nên mọi animation chạy trong trình duyệt đều dùng được: CSS transition, keyframes, Web Animations API, thư viện JS, Lottie, SVG động. Mỗi màn mở bằng HTML thật (khi phóng to hoặc khi bấm xem), nên animation trong màn sẽ chạy. Tôn trọng `prefers-reduced-motion` như web chính. Giới hạn của Pages: site tối đa 1 GB, tệp tối đa 100 MB; video nặng nên để nơi khác rồi nhúng.
