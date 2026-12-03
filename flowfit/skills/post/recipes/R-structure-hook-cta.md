---
id: R-structure-hook-cta
name: Khung kể Hook → Giữa → CTA theo độ dài video
area: hau-ky
description: Chia video bán hàng thành Hook, phần giữa (vấn đề → bằng chứng) và CTA với mốc giây theo độ dài 15 / 30 / 45 s, nối các beat bằng "nhưng / nên" thay vì "rồi". Dùng khi dựng thô xong cần kiểm mạch, hoặc người dùng nói video lộn xộn, không có điểm chốt.
triggers: cấu trúc video, mạch video, bố cục video, hook giữa cta, video lộn xộn, không có điểm chốt, sắp lại thứ tự clip, story structure, video structure
inputs: timeline dựng thô, lời Whisper từng clip, độ dài khung người dùng chọn
outputs: thao tác `clip.move`, `clip.trim`, `clip.cut_ranges`, vị trí chữ hook / CTA
examples: video lộn xộn quá sắp lại giúp | khong co diem chot | sắp lại thứ tự cho có mở có chốt | video 30 giây chia đoạn sao cho hợp
category: pace
cost: vừa
---

# R-structure-hook-cta — Khung kể Hook → Giữa → CTA

## Khi dùng
- Dựng thô xong (`ops.md` mục 1 bước 3), trước phụ đề và chữ.
- Bản dựng nhiều clip, thứ tự không theo storyboard, hoặc phần giữa có hai ý chồng nhau.

## Không dùng khi
- Mẫu đã có khung riêng (`templates/`): theo mẫu, chỉ dùng bảng dưới để kiểm mốc.
- Không đủ footage cho một phần: không lấp bằng chữ khẳng định, báo người dùng (`_base.md` mục 1).

## Các bước
1. Gán mỗi clip / đoạn một vai theo lời và hình: Hook · Vấn đề / ngữ cảnh · Bằng chứng (từng ý) · CTA.
2. Sắp theo thứ tự đó bằng `clip.move` (thường giữ thứ tự storyboard; chỉ đổi khi lời sai mạch).
```json
{"op": "clip.move", "index": <i>, "to": <vi_tri_moi>}
```
3. So mốc với bảng; phần nào dài quá thì cắt lặng / câu lặp trong phần đó trước (R-cut-silence-breath, R-cut-retake), rồi mới bỏ beat yếu nhất.
4. Nối các beat bằng quan hệ "nhưng / nên": beat sau phải trả lời hoặc đẩy tiếp beat trước ("vải mỏng **nhưng** không lộ" → "**nên** mặc đi làm được"). Hai beat nối bằng "rồi… rồi…" là dấu hiệu có beat thừa.
5. Mỗi beat một ý (`_base.md` mục 2); ý thứ hai trong cùng beat → tách hoặc bỏ.

## Số liệu
| Độ dài | Hook | Vấn đề / ngữ cảnh | Bằng chứng | CTA |
|---|---|---|---|---|
| 15 s | 0–1,5 s | 1,5–3 s | 3–12 s (2–3 ý) | 12–15 s |
| 30 s | 0–2 s | 2–5 s | 5–25 s (3–5 ý, mỗi 3–5 s) | 25–30 s |
| 45 s | 0–3 s | 3–8 s | 8–40 s (4–6 ý) | 40–45 s |
- Mỗi 2–4 s có một thay đổi nhìn thấy (`_base.md` mục 2); hơn 4 s đứng yên → R-retention-pattern-interrupt.
- CTA ≥ 2 s và tới hết video; không khung "cảm ơn" sau CTA.
- Lời 3–4 âm tiết / giây: 15 s ≈ 45–60 âm tiết, 30 s ≈ 90–120; dư lời thì bỏ beat, không tua nhanh giọng.

## Kiểm tra sau khi làm
- Đọc lại lời theo thứ tự mới: nghe như một câu chuyện có mở, có lý do, có chốt.
- Hook nằm ở khung 0 (R-hook-3s), CTA trùng câu chốt trong lời (R-cta-gio-hang / R-cta-luu-lai / R-cta-binh-luan).

## Lỗi hay gặp
- Đưa CTA lên giữa video vì lời có "giỏ hàng" sớm: CTA chính vẫn ở cuối.
- Kéo chậm hoặc lặp hình để đủ độ dài: cấm, báo thiếu footage.

Nguồn tham khảo (viết lại, không chép): OpenMontage `skills/creative/storytelling.md` (khung kể, "nhưng / nên"), `skills/creative/short-form.md` (khung 15 / 30 / 60 s), giấy phép AGPLv3.
