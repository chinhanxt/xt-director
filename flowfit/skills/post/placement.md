---
id: placement
name: Đặt vị trí, cỡ, xoay trên khung
area: hau-ky
description: Đặt vị trí / cỡ / độ xoay của hiệu ứng, chữ, lớp chồng bằng box trong vùng an toàn 9:16; khoanh hoặc chỉ mũi tên vào vật theo bbox model xem ảnh. Dùng khi người dùng nói dời, to nhỏ, góc, khoanh vào, chỉ vào một vật.
triggers: dời chữ, góc trên phải, góc dưới trái, to hơn, nhỏ lại, khoanh vào, khoanh tròn, mũi tên chỉ vào, làm nổi, đặt vị trí, move text, circle the product
inputs: edit.json (fx, texts, overlays), mốc đầu phát, khung hình ở mốc đó khi cần tìm vật
outputs: fx.add / fx.update / text.update / overlay.update có box {x, y, w, h, rot}
examples: dời chữ lên trên | khoanh tròn vào sản phẩm | mũi tên chỉ vào cái túi | tem sang góc trên phải | vong khoanh to hon chut
---
# ĐẶT VỊ TRÍ TRÊN KHUNG 9:16 (#154)

## 1. Khung đặt `box`

- `box = {"x", "y", "w", "h", "rot"}`: tâm (x, y) và cỡ (w, h) theo tỉ lệ khung 0–1 (0,0 = góc trên trái), `rot` độ xoay (−180..180).
- Gửi bằng `fx.update` / `text.update` / `overlay.update` với `"box": {...}`, hoặc kèm `box` ngay trong `fx.add` / `text.add`.
- Không ghi `box` = chỗ cũ (khối tự vẽ ở chỗ mặc định, chữ theo `pos`). Lớp chồng: `box` đổi `x`, `y`, `w`, `rot` (cao theo tỉ lệ ảnh).
- Hiệu ứng toàn khung (`fullframe` trong `library.json`: grain, viền tối, vệt sáng lướt, flash, light leak, khung viền, thanh tiến trình, chia đôi, pháo giấy) không đặt `box`.
- Hiệu ứng đặt được và chỗ mặc định (`box` trong `library.json`): vòng khoanh, mũi tên, tem giảm giá, đếm ngược, làm nổi chi tiết, lấp lánh.

## 2. Vùng an toàn 9:16 (TikTok / Reels / Shorts)

| Vùng | Giới hạn | Vì sao |
|---|---|---|
| Trên | y ≥ 0,08 | thanh trạng thái, tab Following / For You |
| Dưới | y ≤ 0,80 | tên kênh, mô tả, thanh nhạc |
| Phải (nửa dưới, y > 0,42) | x ≤ 0,86 | cột nút tim, bình luận, chia sẻ |
| Trái | x ≥ 0,04 | mép |

- Chữ hook: dải 20–34 % chiều cao (tâm y ≈ 0,27), rộng ≤ 0,86, giữa ngang. "Dời chữ lên trên" giảm `y` nhưng không vượt vùng trên.
- CTA: trên dải phụ đề (tâm y ≈ 0,57–0,65), không chạm vùng dưới.
- Nhãn / tem: góc trên phải (y ≈ 0,15–0,35) an toàn hơn góc dưới phải (cột nút).

## 3. Khoanh / chỉ vào vật

1. Lấy khung hình ở mốc đó (giữa hiệu ứng đã có, hoặc mốc đầu phát lúc người dùng nhắn).
2. Hỏi model xem ảnh (model nhẹ, phiên mở sẵn) trả `box_2d` [ymin, xmin, ymax, xmax] 0–1000 trên toàn ảnh. Không thấy: báo, không đoán.
3. Đặt `box` theo bbox:
   - vòng khoanh / làm nổi: tâm bbox, rộng / cao lớn hơn vật 20 % (motion.md mục 2: elip lớn hơn vật 15–25 %);
   - mũi tên: đầu mũi (góc trên phải của khối) chạm sát góc dưới trái của vật, thân từ vùng trống, giữ cỡ mặc định.
4. Đã có hiệu ứng cùng loại đang hiện: `fx.update` box; chưa có: `fx.add` 3 s từ mốc đó kèm `box`.
5. Đầu phát ở 0 / khung đó không thấy vật: dò cả video bằng một lưới khung (một lượt model nhẹ, `box_2d` trên toàn lưới).
   Vật đổi chỗ giữa các cảnh: `fx.add` kèm `keys: [{t, box, cut}]` (một key mỗi cảnh, `cut` = nhảy ở mốc cắt cảnh);
   giữa hai key cùng cảnh vòng trượt đều, qua chỗ nối clip thì nhảy. Box luôn nằm trong khung (kẹp mép).
   Ô có box gần cả khung (rộng / cao > 0,85) hoặc vật quá nhỏ: bỏ. Mỗi đoạn ô liền nhau có vật là một `fx.add` riêng
   (đoạn không có vật thì không có vòng); vòng khoanh co giãn dọc / ngang tối đa 2,5 lần so với hình gốc (nới cạnh ngắn).

## 4. Câu chỉ vị trí (không cần xem ảnh)

| Câu | Đổi |
|---|---|
| "góc trên phải / trái", "góc dưới phải / trái" | dời sát góc đó trong vùng an toàn |
| "lên trên", "xuống dưới", "sang trái / phải" | dời 0,15 khung theo hướng đó |
| "giữa" | x = y = 0,5 |
| "to hơn" / "nhỏ lại" | w, h × 1,25 / ÷ 1,25 |

Mục được nói tới: "chữ / hook / CTA" → chữ đang hiện (hook: chữ hook); "vòng / mũi tên / tem / hiệu ứng" → hiệu ứng đặt được đang hiện; "ảnh / lớp chồng" → lớp chồng. Không nói rõ → hiệu ứng đặt được đang hiện, rồi chữ.

## 5. Trên khung xem trước (người và agent cùng thao tác)

Bấm vào hiệu ứng / chữ / lớp chồng đang hiện → khung chọn có tay cầm (kéo = dời, góc = đổi cỡ giữ tỉ lệ, Shift = tự do, tay cầm tròn trên = xoay); thả tay gửi đúng một `*.update` với `box` (vòng có `keys`: gửi `keys` đã sửa key ở mốc đầu phát). Delete xoá, mũi tên dịch 1 %, hoàn tác như mọi thao tác.
