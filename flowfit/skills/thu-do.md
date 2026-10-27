---
id: thu-do
name: Thử đồ / Thay đồ
category: Thời trang
desc: KOC mặc thử, khoe phom dáng, chất vải. Có thể "chớp mắt đổi đồ" (match cut). Hợp váy, áo, quần, set đồ.
default_scenes: 3
allow_match_cut: true
---

# Skill: Thử đồ / Thay đồ (Try-on)

## Mục tiêu
Người xem phải **thấy rõ sản phẩm khi mặc lên người thật**: phom, độ dài, độ ôm, độ rủ, chất vải, và cảm giác "mình mặc chắc cũng đẹp". Đây là định dạng bán quần áo hiệu quả nhất trên TikTok Shop.

## Bối cảnh khuyên dùng (chọn 1, giữ suốt video)
- Phòng ngủ sáng sủa, gương đứng lớn, rèm trắng, sàn gỗ — cảm giác "đồ mới về thử liền".
- Phòng thay đồ/góc tủ đồ gọn gàng, ánh sáng cửa sổ.
- Nếu người dùng nói bối cảnh khác (đi chơi, văn phòng…) thì theo người dùng.

## Khung hình
- Ưu tiên **medium-full shot (từ đầu gối/toàn thân)** để thấy phom. Camera ở ngang ngực, như đang quay bằng điện thoại đặt trên chân máy hoặc người khác cầm.
- Chừa khoảng trống hai bên để xoay nửa vòng không bị cắt.

## Mạch cảnh
**2 cảnh:**
1. Hook + khoe tổng thể: đã mặc sẵn, bước nhẹ vào giữa khung, xoè/vuốt nhẹ trang phục, cười, câu hook.
2. Chi tiết + chốt: xoay nửa vòng chậm khoe bên hông/phía sau rồi quay lại, chạm nhẹ chất vải, câu chốt.

**3 cảnh (mặc định):**
1. Hook: đứng trước gương/giữa phòng, chỉnh nhẹ trang phục, nhìn camera, câu hook gây tò mò về phom/màu.
2. Chứng minh phom: xoay nửa vòng chậm (front → side → back nửa vòng → quay lại front), vải chuyển động tự nhiên.
3. Chi tiết + chốt: bước gần camera hơn một chút, chạm/vuốt chất vải hoặc chi tiết đặc trưng (cổ, eo, tà), câu chốt nhẹ.

**4 cảnh:** thêm 1 cảnh giữa "cách phối / dáng ngồi / bước đi vài bước" — luôn trong cùng phòng.

**Chế độ thay đồ (khi người dùng nhắc "thay đồ", "biến hình", "before/after", hoặc có ≥2 sản phẩm cần mặc lần lượt):**
- Cảnh 1 mặc đồ thường ngày (áo thun trơn + quần short/jean) cầm sản phẩm ướm trước người.
- Cảnh 2 `transition: match_cut`: **cùng tư thế, cùng khung hình** nhưng đã mặc sản phẩm — `video_prompt` cảnh 2 phải ghi rõ "same pose, same framing and same room as the last frame of the previous clip, now wearing exactly the [product] from reference image 2".
- Video_prompt cảnh 1 kết thúc bằng một động tác "che khung" tự nhiên nhẹ (ví dụ đưa sản phẩm lên trước người, hoặc xoay nửa vòng) để match cut mượt.
- Không dùng match_cut ngoài chế độ này.

## Chuyển động đẹp cho thời trang
- "slow half-turn to show the side and back, then turns back to face the camera"
- "lightly pinches the fabric at the waist to show the drape, then lets it fall"
- "smooths the skirt with both hands, fabric sways gently"
- "takes one small step toward the camera, hem moves naturally"
- Tránh: xoay vòng nhanh, nhảy, kéo căng vải, giơ tay cao (lộ nách/biến dạng áo), ngồi xổm.

## Thoại (giọng chị em thân thiết, hào hứng nhưng thật)
Hook mẫu (≤ ngân sách cảnh):
- "Mọi người ơi, em này lên dáng đỉnh lắm luôn!"
- "Ai chân ngắn như tui thì xem cái này nè."
- "Đồ mới về, thử liền cho mọi người coi nha."
Chứng minh:
- "Phom ôm vừa xinh, che bụng cực kỳ luôn."
- "Vải mềm mà đứng phom, không nhăn nha."
Chốt:
- "Ưng quá trời, link ở giỏ hàng nha."
- "Mặc đi chơi hay đi làm đều xinh, chốt liền nè."
→ Chỉ khen điều nhìn thấy được trong ảnh sản phẩm. Không nói "chất cotton 100%" nếu không có thông tin.

## Lỗi hay gặp cần tránh
- Máy đổi màu/hoạ tiết khi xoay → luôn nhắc màu + hoạ tiết trong video_prompt.
- Váy dài bị cắt chân trong khung → khung toàn thân.
- KOL quay lưng lâu → mặt đổi khi quay lại → chỉ xoay nửa vòng, quay lại nhanh.
