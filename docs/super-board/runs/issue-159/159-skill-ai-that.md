---
id: mau-f8d04d41a3af
name: Promo nhịp nhanh 119 BPM rực rỡ
area: video-mau
description: Dựng clip theo phong cách video mẫu Promo nhịp nhanh 119 BPM rực rỡ: 6 shot, Cắt thẳng, màu vừa · rực · ấm. Dùng khi muốn dựng giống video mẫu Promo nhịp nhanh 119 BPM rực rỡ.
triggers: dựng theo mẫu Promo nhịp nhanh 119 BPM rực rỡ, theo mẫu Promo nhịp nhanh 119 BPM rực rỡ, mẫu Promo nhịp nhanh 119 BPM rực rỡ, phong cách Promo nhịp nhanh 119 BPM rực rỡ, Promo nhịp nhanh 119 BPM rực rỡ, style Promo nhịp nhanh 119 BPM rực rỡ
inputs: bản dựng Hậu kỳ có clip (in / out), lời Whisper nếu có phụ đề
outputs: clip.trim, clip.grade, join.set, caption.style, text.add, fx.add, audio.set (qua style_skill.plan)
examples: dựng theo mẫu Promo nhịp nhanh 119 BPM rực rỡ | dung theo mau Promo nhịp nhanh 119 BPM rực rỡ cho video nay | áp phong cách Promo nhịp nhanh 119 BPM rực rỡ
---

# Phong cách: Promo nhịp nhanh 119 BPM rực rỡ

Học từ video mẫu f8d04d41a3af (tab Video mẫu). Agent dùng đúng các mục thư viện dưới đây, không tự chế.

## Khi dùng
chinhan muốn dựng clip giống video mẫu Promo nhịp nhanh 119 BPM rực rỡ: kéo mục ở tab Phong cách hoặc nói "dựng theo mẫu Promo nhịp nhanh 119 BPM rực rỡ".

## Mô tả
Công thức dựng video ngắn phong cách đồ họa nhịp nhanh (rapid-fire) khớp 100% phách nhạc 119 BPM. Kết hợp hook chữ vàng nổi bật ở 2s đầu gối qua shot cắt, chuyển cảnh cắt thẳng dứt khoát, chèn lóe sáng trắng (white flash overlay) tạo điểm nhấn, nhãn tính năng sản phẩm dạng hộp tối và chốt hạ bằng CTA theo dõi ở cuối.

## Các bước
1. **Hook 0–3 s:** 0–3s đầu dùng tiêu đề chữ lớn in hoa màu vàng viền đen dày đặt sát mép trên khung hình; thực hiện cú cắt thẳng đầu tiên lúc 1.5s đúng phách nhạc sang cảnh mới nhưng vẫn giữ nguyên chữ hook đến 2s để neo giữ sự chú ý của người xem. Mục: `chu-hook-h01` (Hook nhấn màu), chữ gợi ý "Coi nè mọi người".
2. **Giữa:** Thân video (3–8.5s) gồm các shot ngắn từ 1.0s đến 2.5s cắt hoàn toàn khớp phách nhạc 119 BPM; chèn 1 hiệu ứng flash lóe sáng trắng ngắn 3–4 khung hình (0.12s) ở giữa cảnh; bố trí nhãn tính năng sản phẩm trong hộp chữ nhật nền tối viền gọn ở cạnh dưới. Nhịp: 6 shot / 10.5 s (trung bình 1.75 s), cắt theo phách (119.0 BPM). Nhãn: `chu-chu-thich` (Chú thích).
3. **CTA cuối:** 2s cuối (8.5–10.5s) cắt sang cảnh chốt hạ với yếu tố đồ họa đếm số tăng nhịp hối thúc, hiển thị nút CTA ngắn gọn "Theo dõi nha" chữ trắng trên hộp nền tối ở cạnh dưới để dẫn dắt hành động của khán giả. Mục: `chu-cta-follow` (CTA theo dõi), chữ "Theo dõi nha".

## Chữ trên hình
- hook: top, cỡ lớn (~7% khung hình, size 0.069), màu chữ vàng viền đen dày (#FFD700 / black outline), font gần Sans-serif in hoa đậm nét (Montserrat Black / Be Vietnam Pro), hiện hiện tĩnh nổi bật từ đầu, gối liên tục qua cú cắt 1
- label: bottom, cỡ vừa-nhỏ (~2% khung hình, size 0.019), màu chữ trắng trong hộp nền đen (#FFFFFF trên nền tối), font gần Sans-serif hiện đại đều nét (Inter / Roboto), hiện hiện dạng hộp nhãn tĩnh cố định ở cạnh dưới
- cta: bottom, cỡ vừa (~2.5% khung hình, size 0.025), màu chữ trắng trong hộp nền đen bo góc, font gần Sans-serif đậm vừa (Montserrat SemiBold), hiện xuất hiện đồng bộ cùng nhịp cảnh kết CTA

## Ánh xạ sang thư viện Hậu kỳ (id có thật)
- Phụ đề: `phu-de-k08` (Hộp nền) (cần chép lời)
- Chuyển cảnh (quay vòng ở mọi chỗ nối): `noi-cut` (Cắt thẳng), `noi-flash` (Lóe sáng)
- Hiệu ứng: `fx-editorial-flash-overlay` (Đèn flash nhẹ) — flash ở 53% độ dài video
- Nhạc: `nhac-funky-house` (Funky house)
- SFX: `am-whoosh` (Whoosh mối nối), `sfx-pop` (Pop nhãn), `am-chime` (Chime CTA)
- Màu (clip.grade mỗi clip): {"wb": 0.08, "saturation": 0.15, "contrast": 0.1} · tông mẫu vừa · rực · ấm (#796363)

## Mô tả thêm của AI
- subtitle: Không dùng phụ đề chạy dài dòng; ưu tiên các nhãn thông tin ngắn gọn 3-4 từ đặt trong hộp nền tối ở cạnh dưới để người xem nắm bắt ngay lập tức.
- transitions: Cắt thẳng cứng (hard cut) 100% khớp phách nhạc 119 BPM; kết hợp 1 cú chuyển cảnh lóe sáng trắng (white flash overlay) tại điểm cao trào giữa video.
- effects: Hiệu ứng flash lóe sáng trắng (editorial flash overlay) kéo dài 3–4 khung hình (0.12s); phối hợp đồ họa chuyển màu rực rỡ và đếm nhịp đồ họa tạo điểm nhấn thị giác.
- color: Tông màu rực rỡ, độ bão hòa cao (saturation 0.82), cân bằng ấm nhẹ (vừa · rực · ấm), độ tương phản rõ nét giúp tách bạch chủ thể và chữ.
- music: Nhạc nền điện tử vui tươi hoặc funky house nhịp 119 BPM, phách trống kick và snare sắc nét, tiết tấu dồn dập thôi thúc người xem.
- sfx: SFX tiếng impact hoặc whoosh nhẹ ở các điểm chuyển cảnh và tiếng pop/ding khi nhãn tính năng và nút CTA xuất hiện.

## Ops (style_skill.plan sinh, theo thứ tự ops.md)
1. `clip.trim` mỗi clip: chia độ dài video mẫu theo tỉ lệ độ dài clip (chỉ cắt ngắn, không kéo dài), làm tròn theo phách nếu mẫu cắt theo phách.
2. `clip.grade` mỗi clip theo tông mẫu.
3. `join.set` mọi chỗ nối theo danh sách chuyển cảnh.
4. Phụ đề → hook (0 s) → nhãn (mốc tương đối của mẫu) → CTA (3 s cuối).
5. `fx.add` ở mốc tương đối của mẫu.
6. `audio.set` nhạc + SFX.
