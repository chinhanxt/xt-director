---
id: khoa-giong
name: Khoá giọng giữa các cảnh (voice_lock)
area: hau-ky
description: Khoá giọng nhân vật theo cảnh 1 hoặc giọng mẫu đã lưu (voice_lock). Chỉ dùng khi người dùng yêu cầu hoặc đồng ý, lúc giọng đổi rõ giữa các clip Muse (khác người, tuổi, vùng miền).
triggers: khoá giọng, giọng mỗi cảnh một kiểu, đồng bộ giọng, giữ một giọng, voice lock, giọng mẫu
inputs: giọng cảnh 1 hoặc tên giọng mẫu đã lưu
outputs: audio.set voice_lock, voice
examples: khoá giọng lại cho giống nhau | giong canh 2 khac canh 1 | dùng giọng mẫu đã lưu cho cả video
---

# Khoá giọng

## Khi dùng
Chỉ khi người dùng yêu cầu, hoặc khi đề xuất và người dùng đồng ý (giọng đổi giữa cảnh là lỗi nhận diện). Không tự bật để "làm đẹp".

## Các bước
1. Giọng cảnh 1 làm mẫu: `{"op": "audio.set", "voice_lock": true, "voice": ""}`. Giọng mẫu đã lưu: `"voice": "<tên trong /api/post/options voices>"`.
2. Cơ chế: Whisper lấy đoạn nói mỗi clip → OmniVoice nói lại cùng lời, kéo giãn đúng độ dài đoạn (atempo 0,5–2) → tắt tiếng gốc trong đoạn đó (fade 40 ms), lấp tiếng phòng của chính clip, đặt giọng mới ở mức RMS gốc.
3. Lời phải đúng: bộ khoá dùng lời Whisper (hoặc lời kịch bản nếu được truyền). Kiểm `voice_unify.json` → `spans[].text` trước khi tin; chữ sai thì giọng mới nói sai.
4. Sau khoá giọng mới trộn nhạc như thường (`nhac-duoi-thoai.md`).
5. Một job nặng một lúc: OmniVoice chạy tuần tự, không render song song.

## Kiểm tra
- Nghe từng clip: cùng một giọng, không méo do kéo giãn (atempo gần 0,5 hoặc 2 là dấu hiệu câu quá ngắn/dài so với khẩu hình).
- Khẩu hình đầu/cuối câu khớp; không còn vọng giọng gốc ở mép đoạn.
- Phụ đề vẫn theo lời đã nói (giữ nguyên chữ).

## Lỗi hay gặp
- Clip không có lời (`span.start` rỗng) bị bỏ qua: đúng, không phải lỗi.
- Ref giọng cảnh 1 có nhạc/ồn → mọi cảnh mang ồn đó; chọn giọng mẫu đã lưu.
