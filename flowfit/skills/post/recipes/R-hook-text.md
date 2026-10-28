---
id: R-hook-text
name: Chữ hook 0–1,5 s (5 kiểu)
category: retention
when: Mọi video; chữ hook phải có trên khung 0 (ảnh bìa) và đọc xong trước 1,5–3 s
cost: nhẹ
---

# R-hook-text — Chữ hook 0–1,5 s

## Khi dùng
- Luôn, trừ khi chinhan bảo không chữ. Chữ hook nói cùng ý với lời/hình hook, rút còn 3–7 âm tiết.

## Không dùng khi
- Hook là lời nói rất rõ và phụ đề K05 đã đập chữ đó: không chồng thêm chữ hook cùng nội dung.
- Chữ hứa điều footage không chứng minh (`_base.md` mục 9).

## Chọn kiểu (khớp `purpose` cảnh 1 của Đạo diễn)
| Kiểu hook | Mẫu chữ | Khối | Vào |
|---|---|---|---|
| Câu hỏi trực diện | `Ai dáng nhỏ coi nè` | `per-word-rise` | mỗi chữ 0,13 s, cách 0,07 s |
| POV | `POV: đồ mới về` | `typewriter` | gõ xong trước 1,0 s |
| Kết quả trước | `Mặc lên là gọn` | `blur-in` | 0,3 s |
| Nỗi đau | `Váy cứ bị nhăn?` | `kinetic-center-build` | 0,6–0,9 s cả câu |
| Một chữ đập (sale/unbox) | `MỚI VỀ` | `headline-slam` | 0,25 s, một lần |

## Các bước
```json
{"op": "text.add", "t0": 0.0, "t1": <T_het_hook>, "text": "<3-7 âm tiết>", "style": {"role": "hook", "block": "<khối>", "size": 96, "weight": 800, "stroke": 8}, "pos": "540,<y 260-480>"}
```
- `t0` = 0,0: chữ phải **đã hiện đủ ở khung 0** (ảnh bìa). Với khối có animation vào, đặt trạng thái cuối ở khung 0 cho ảnh bìa, hoặc bắt đầu animation từ −0,3 s (renderer cắt phần âm) — không để khung 0 trống chữ.
- `T_het_hook` = hết beat hook (1,5–3 s), ra bằng mờ 0,15 s.

## Số liệu
- Cỡ 84–120 px, Be Vietnam Pro ExtraBold/Black, tối đa 2 dòng × 14 ký tự, y 220–560.
- Thời gian đọc: 0,5 s + 0,3 s × số âm tiết ≤ thời lượng hook.

## HyperFrames
`per-word-rise`, `typewriter`, `blur-in`, `kinetic-center-build`, `headline-slam` (đều có trong kho; đổi font sang Be Vietnam Pro).

## Kiểm tra sau khi làm
- `snapshot --at 0`: chữ hook đọc được, đủ dấu, không che mặt/sản phẩm, trong y 220–560.
- Chữ hook và phụ đề cùng lúc: phụ đề nhỏ, hook đứng yên (`_base.md` mục 10).

## Lỗi hay gặp
- Hook dài 12 âm tiết: không đọc kịp, rút lại.
- `headline-slam` có rung: chỉ một lần 3 khung, không rung lặp.
