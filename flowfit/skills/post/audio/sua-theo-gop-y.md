---
id: sua-theo-gop-y
name: Sửa âm thanh theo góp ý của người dùng
area: hau-ky
description: Bảng sửa âm thanh theo câu chê của người dùng trong chat (nghe không rõ lời, nhạc lên xuống, ồn, cụt cuối...). Dùng khi góp ý là câu lệnh về tiếng; câu hỏi thì trả lời rồi chờ.
triggers: nghe không rõ lời, chỉnh âm thanh, sửa tiếng, âm thanh dở, góp ý âm thanh, audio feedback
inputs: câu góp ý của người dùng, trạng thái audio hiện tại
outputs: audio.set (volume_db, music, whoosh, chime) theo bảng
examples: nghe không rõ lời | am thanh nghe chan qua, sua lai | tiếng vụt với cha ching nhiều quá
---

# Sửa âm thanh theo góp ý

## Khi dùng
Câu góp ý về tiếng. Câu hỏi ("có nên…", "được không") → trả lời và chờ; câu lệnh → làm ngay (`post/ops.md` mục 4).

## Các bước
| Người dùng nói | Làm | Ghi chú |
|---|---|---|
| "Nghe không rõ lời" | `volume_db` −3; còn → đổi bài nhẹ hơn; còn → bỏ nhạc | EQ giọng cần B7 |
| "Nhạc nhỏ quá, không nghe" | `volume_db` +3 (tối đa +6 với thoại dày) | Bài sub-bass: đổi bài có dải giữa |
| "Nhạc lên xuống khó chịu" | `duck-tinh-chinh.md` bước 3 | Độ sâu/release cần B6 |
| "Tiếng vụt / cha-ching nhiều quá" | `whoosh: false` / `chime: false` | Chọn từng chỗ cần B1/B2 |
| "Đổi tiếng chốt khác" | Chưa đổi được: cần B2; đề xuất tắt chime | Nói thật giới hạn |
| "Giọng mỗi cảnh một kiểu" | Đề xuất `voice_lock`, chờ đồng ý | `khoa-giong.md` |
| "Có tiếng rè / ồn" | `giam-on.md` | Khử ồn cần B7 |
| "Nhạc cụt ở cuối" | `ket-nhac.md`: thêm 0,8–1,2 s hình sau câu chốt | Kết theo câu nhạc cần B3 |
| "Nhạc không hợp" | Bài khác cùng hoặc gần mood; nói tên bài | `chon-nhac-theo-nhip.md` |
| "Nhỏ hơn video khác" | Giải thích một câu: đã chuẩn −14 LUFS, nền tảng tự cân | Không đẩy gain |
| "Thêm tiếng khi chữ bật" | Cần B1; nói chưa làm được | Không giả bằng `fx.add` |

## Kiểm tra
- Một dòng chat nói đã đổi gì (`Giảm nhạc 3 dB.`) + render lại.
- Không đổi thứ người dùng không chê.

## Lỗi hay gặp
- Hứa làm thứ bộ trộn chưa có → mất lòng tin. Nói "cần bổ sung bộ trộn" rồi làm cách gần nhất.
