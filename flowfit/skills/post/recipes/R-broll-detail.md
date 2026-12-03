---
id: R-broll-detail
name: Chèn B-roll chi tiết khi lời nói về chi tiết
area: hau-ky
description: Chèn đoạn B-roll cận chi tiết (chất vải, đường may, khoá, kết cấu kem) đè lên khung người nói, giữ nguyên tiếng. Dùng khi lời nói nhắc tới một chi tiết mà hình đang là người nói, hoặc cần che jump cut sau khi cắt lặng / bỏ câu lặp.
triggers: chèn b-roll, cảnh cận chi tiết, cho thấy chất vải, đè hình minh hoạ, che jump cut bằng b-roll, b-roll, cutaway, insert shot
inputs: lời chép có từ chỉ chi tiết + mốc giây, clip/đoạn footage cho thấy đúng chi tiết đó
outputs: thao tác `broll.add` (đoạn chèn t0–t1, tiếng clip chính giữ nguyên)
examples: chỗ nói vải dày chèn cảnh cận vải vô | che chỗ nhảy hình bằng cảnh đường may | them broll chi tiet khoa tui
category: retention
cost: vừa
---

# R-broll-detail — B-roll chi tiết đè lên lời

## Khi dùng
- Người xem cần **thấy** chi tiết: "vải dày dặn", "đường may kỹ", "khoá kim loại", "kem mịn".
- Có clip/đoạn khác trong bản dựng (hoặc footage người dùng đưa) cho thấy đúng chi tiết đó.
- Che jump cut sau R-cut-silence-breath / R-cut-retake.

## Không dùng khi
- Không có hình chi tiết thật: không chèn hình gần giống, không thay bằng chữ khẳng định — báo người dùng cần thêm clip.
- Khoảnh khắc người nói biểu cảm mạnh (cười, ngạc nhiên): cảm xúc thắng (R-pace-rule-of-six).
- Đoạn chi tiết lấy từ clip bị bỏ vì lỗi hình (tay méo).

## Các bước
```json
{"op": "broll.add", "t0": <T_chu_khoa - 0.15>, "t1": <T_chu_khoa - 0.15 + 1.2>, "src": "<src_clip_chi_tiet>", "in": <t_src>}
```
- Hình B-roll phủ toàn khung lên track chính; tiếng vẫn là lời của clip chính (đây là L-cut kiểu chèn).
- Bắt đầu ngay trước chữ khoá 0,1–0,2 s để hình đến cùng lúc tai nghe.
- Lấy đoạn B-roll từ clip **đã dùng** nhưng ở phần đã cắt bỏ (không lặp lại hình người xem vừa thấy), hoặc clip chi tiết riêng.

## Số liệu
- Dài 0,8–1,5 s (hình chi tiết cần ≥ 0,8 s để mắt đọc).
- Tối đa 1 B-roll mỗi 4 s; không quá 40% thời lượng beat là B-roll (mặt người tạo tin cậy).
- Chỗ vào/ra: cắt thẳng; được `fade` 0,1 s nếu B-roll và hình chính cùng tông.

## HyperFrames
Tự dựng bằng HTML/GSAP: lớp `<video>` thứ hai trên track chính, `data-start` = `t0`, seek tới `in`, tắt tiếng. Không có khối B-roll trong kho.

## Kiểm tra sau khi làm
- Chữ khoá trong lời và hình chi tiết trùng nhau (± 0,2 s).
- Phụ đề vẫn chạy liên tục qua đoạn B-roll, không che chi tiết (dời lên nếu chi tiết ở dải dưới).
- Hình B-roll đúng sản phẩm, đúng màu với cảnh chính.

## Lỗi hay gặp
- B-roll là chính đoạn vừa chiếu 2 s trước → người xem thấy lặp.
- B-roll có khẩu hình người đang nói câu khác → lệch tiếng.
