---
id: poster
name: Poster
area: tao-anh
description: Bố cục quảng cáo 4:5 có khoảng trống cho tiêu đề, giá, nhãn giảm giá. Dùng khi cần ảnh khuyến mãi, sale đăng mạng xã hội.
triggers: poster, ảnh quảng cáo, ảnh sale, ảnh khuyến mãi, ảnh giảm giá, ad poster, promo poster, sale poster
inputs: ảnh sản phẩm (prod, tối đa 2), nhân vật (char) và bối cảnh (bg) tuỳ chọn
outputs: một ảnh 4:5 quảng cáo chừa chỗ tiêu đề, giá, nhãn giảm giá
examples: làm poster sale 50% cho son này | poster khuyen mai dang facebook | ảnh quảng cáo có chỗ ghi giá
group: video-qc
aspect: 4:5
needs: prod:2
optional: char:1, bg:1
---
# Poster bán hàng

## Mục đích

Poster đăng bài / quảng cáo 4:5. Theo "Poster Layout System" của awesome-gpt-image-2: **khoá chủ thể, tiêu đề, bố cục, bảng màu, tỉ lệ** trước; chữ ít, thứ bậc rõ; một tấm poster hoàn chỉnh, không phải mockup hay bảng moodboard.

## Bố cục và khung (4:5)

- **Một điểm nhìn chính**: sản phẩm (hoặc nhân vật cầm sản phẩm khi có ảnh nhân vật) chiếm 50–60% khung, góc ba phần tư, lệch xuống dưới hoặc sang phải.
- Vùng chữ: tiêu đề lớn ở 1/3 trên hoặc cột trái; khối giá / % giảm là một khối nhỏ ở góc dưới.
- Chữ: chỉ in đúng chữ người dùng ghi (tiêu đề, giá, % giảm), nguyên văn trong ngoặc kép, tối đa 2 dòng chữ lớn + 1 khối giá. Không có chữ thì **chừa vùng trống sạch** đúng chỗ đó, không bịa.
- Lề an toàn ≥ 6% bốn phía. Không dán kín khuyến mãi khắp ảnh.
- Sản phẩm: `85mm` / `100mm` feel, `f/5.6`; có người thì `50mm` ngang ngực.

## Ánh sáng

- `studio key light from upper left, soft fill, rim light`, bóng đổ mềm có hướng làm sản phẩm có khối. Có thể thêm một vệt sáng / quầng màu sau sản phẩm để tách nền.

## Chất liệu bề mặt

- Chất liệu sản phẩm theo mô tả (`matte`, `glossy`, `brushed`). Nền đồ hoạ phẳng hoặc gradient mịn, có thể có khối hình đơn giản (`soft circle`, `podium`).

## Màu và tông

- 3–4 màu: 2–3 màu lấy từ sản phẩm + **1 màu nhấn** cho khối giá. Tương phản chữ / nền cao để đọc ở cỡ nhỏ.

## Vai trò từng ảnh tham chiếu

- Sản phẩm: giữ form, logo, chữ in, màu; là trung tâm.
- Nhân vật (nếu có): giữ mặt, tóc; cầm / dùng sản phẩm, không che logo.
- Bối cảnh (nếu có): chỉ lấy tông màu và không khí cho nền.

## Câu chống lỗi

`single finished poster only, no mockup, no frame, text spelled exactly and nothing else written, no extra logos, product shape and logo unchanged`.

## Khung prompt

```text
One finished 4:5 sales poster, premium commercial design, single poster only (no mockup, no moodboard).
Hero: the [product] from reference image [N] [or: the person from reference image 1 holding it], [angle], large and sharp, about 55% of the frame, [position].
Layout: [headline area at the top third / left column], price block in the bottom [corner], 6% safe margins.
Text, spelled exactly and nothing else: headline "[headline]"; price block "[price / -30%]". [If no text was given: leave these areas as clean empty space, no text at all.]
Palette: [2-3 colors from the product] plus [accent] for the price; clean [flat / soft gradient] background with [one simple shape].
Light: studio key light from upper left, soft fill, rim light, soft directional shadow. Strong visual hierarchy, generous whitespace.
```

## Ví dụ prompt hay (học cách viết, không chép)

```text
One finished 4:5 sales poster, premium commercial design, single poster only, no mockup. Hero: the matte white air fryer with a black glass control panel from reference image 1, three-quarter view, large and sharp, about 55% of the frame, placed lower right on a soft round podium. Layout: headline in the top third, price block in the bottom-left corner, 6% safe margins. Text, spelled exactly and nothing else: headline "NỒI CHIÊN KHÔNG DẦU" in bold white sans-serif; price block "-30%" in a small rounded orange badge. Palette: deep teal background with a smooth gradient, white and black from the product, orange accent only on the badge. Studio key light from upper left, soft fill, rim light on the product edge, soft shadow on the podium. Strong hierarchy, generous whitespace, control panel text exactly as in the reference.
```

```text
One finished 4:5 sales poster, single poster only. Hero: the man from reference image 1, keeping his face and short hair, holding the white running shoe from reference image 2 up at shoulder height toward the camera, shoe about half of the frame, sharp, logo visible. Headline area in the left column left as clean empty space and the bottom-right corner empty for a price, no text at all. Palette: warm sand background, white and grey from the shoe, one coral accent band. Key light from upper left, rim light on the shoe, 50mm lens at chest height, f/4. No extra logos, natural hands.
```
