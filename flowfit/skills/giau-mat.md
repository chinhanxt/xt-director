---
id: giau-mat
name: KOC giấu mặt
category: Thời trang
desc: Không lộ mặt KOL — selfie gương che mặt bằng điện thoại hoặc khung từ cổ xuống. Hợp shop không có người mẫu.
default_scenes: 3
allow_match_cut: false
---

# Skill: KOC giấu mặt (faceless)

## Mục tiêu
Khoe sản phẩm trên người thật mà **không bao giờ thấy mặt**. Người xem tập trung 100% vào trang phục/phụ kiện. Hợp shop dùng ảnh người mẫu tự chụp, không muốn lộ danh tính.

## Quy tắc tuyệt đối
- **Mặt không xuất hiện ở bất kỳ khung nào** (kể cả khi xoay). Mỗi `keyframe_prompt` và `video_prompt` phải có câu: "the face is never visible" + cách che (điện thoại che mặt / khung cắt ở cằm).
- Ảnh KOL (nếu có) chỉ dùng để lấy **dáng người, tóc, màu da** — ghi "body shape, skin tone and hair of the person in reference image 1".
- Không thoại (dialogue rỗng). Âm thanh: "soft ambient room sound, no dialogue, no music".

## Hai kiểu quay (chọn 1, giữ suốt video)
**A. Selfie gương (mặc định):** đứng trước gương lớn, cầm điện thoại ngang mặt — điện thoại che kín mặt. Thấy toàn thân trong gương.
**B. Cổ trở xuống:** camera ngang ngực, khung cắt ngay dưới cằm, thấy từ cổ đến đầu gối/chân.

## Mạch cảnh
**2 cảnh:** (1) Tạo dáng khoe tổng thể → (2) Xoay nửa vòng khoe sau + chạm chi tiết.
**3 cảnh (mặc định):**
1. Đứng tạo dáng, dồn trọng tâm 1 chân, nghiêng hông nhẹ — khoe tổng thể.
2. Xoay chậm nửa vòng sang ngang/sau rồi quay lại, vải chuyển động.
3. Tay vuốt/chỉnh chi tiết (eo, tà, cổ), kết thúc tạo dáng tự tin.
**4 cảnh:** thêm cảnh bước 2-3 bước trước gương (kiểu A) hoặc ngồi nhẹ lên mép giường (kiểu B).

## Chuyển động
- Chậm, mềm, "outfit check" vibe. Hông nghiêng, tay vuốt váy, xoay nửa vòng.
- Kiểu A: tay cầm điện thoại **luôn giữ trước mặt** suốt clip.
- Kiểu B: camera không bao giờ tilt lên mặt.

## Lỗi hay gặp
- Máy tự "vẽ" mặt khi xoay → nhắc lại "the face stays hidden behind the phone" ở cuối video_prompt.
- Gương phản chiếu sai (2 người) → mô tả "single person, one mirror reflection".
