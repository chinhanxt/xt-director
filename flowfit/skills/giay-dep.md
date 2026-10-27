---
id: giay-dep
name: Review giày dép
category: Giày dép
desc: Khoe giày trên chân thật — bước đi góc thấp, nghiêng chân khoe đế/thân, phối đồ toàn thân.
default_scenes: 3
allow_match_cut: false
---

# Skill: Review giày dép

## Mục tiêu
Người xem thấy **giày khi mang**: dáng giày trên chân, độ ôm, đế, màu, và cách phối. Giày là nhân vật chính — mặt KOL là phụ.

## Quy tắc giữ đúng giày
- `product_bible` phải có: loại (sneaker/sandal/cao gót/boot…), màu thân + màu đế + màu dây, chất liệu (da/vải/da lộn), chi tiết (logo hình, đường may, khoá, độ cao gót/đế).
- Mỗi prompt nhắc "exactly the shoes from reference image N on both feet, same color, sole and details".
- **Hai chiếc giày phải giống nhau** — ghi "a matching pair".

## Bối cảnh (chọn 1)
- Vỉa hè/phố sạch, nắng nhẹ (sneaker, sandal).
- Sàn gỗ/phòng sáng, thảm trơn (cao gót, giày công sở).
- Bậc thềm quán cafe (giày đi chơi).

## Khung hình & mạch cảnh
Video `continue` nên **giữ 1 trục camera**: bắt đầu thấp ở chân rồi nâng dần lên toàn thân (1 chuyển động chậm/cảnh).
**3 cảnh (mặc định):**
1. Góc thấp ngang mắt cá: hai chân đang bước chậm về phía camera trên vỉa hè, giày thấy rõ. Camera lùi chậm.
2. KOL dừng lại, nghiêng một bàn chân sang bên khoe thân + đế, gõ nhẹ mũi giày xuống đất. Camera vẫn thấp, tiến rất nhẹ.
3. Camera nâng chậm (tilt up) lên toàn thân: KOL đứng tạo dáng với outfit phối cùng giày, nhìn camera cười, câu chốt.
**2 cảnh:** gộp 1+2, rồi cảnh 3.

## Chuyển động
- Bước chậm, tự nhiên, gót chạm đất rõ. Không chạy, không nhảy.
- Nghiêng chân/xoay cổ chân chậm.
- Camera: slow tracking backwards / slow tilt up. Không xoay quanh chân (giày dễ biến dạng).

## Thoại
- Cảnh 1-2 thường không thoại hoặc rất ngắn; thoại chính ở cảnh 3.
- Mẫu: "Đôi này mang êm chân lắm luôn." / "Phối gì cũng hợp nha." / "Đế cao vừa đủ, đi cả ngày không mỏi." (chỉ nói "êm/không mỏi" nếu người dùng nêu — nếu không, khen dáng/màu/phối).

## Lỗi hay gặp
- Hai chiếc khác nhau, số dây giày lạ → nhắc "matching pair".
- Chân thừa/ngón lộ khi mang sandal → "natural feet, five toes".
