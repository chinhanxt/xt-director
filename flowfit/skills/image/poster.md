---
id: poster
name: Poster bán hàng
group: quang-cao
aspect: 4:5
needs: prod:2
optional: char:1, bg:1
desc: Bố cục quảng cáo có khoảng trống cho tiêu đề, giá, nhãn giảm giá.
---
# Poster bán hàng

Poster đăng bài / quảng cáo. Theo "Poster Layout System" của awesome-gpt-image-2: khoá **chủ thể, tiêu đề, bố cục, bảng màu, tỉ lệ**; chữ ít, thứ bậc rõ.

## Bố cục (4:5)

- Sản phẩm (hoặc nhân vật cầm sản phẩm nếu có ảnh nhân vật) là **một điểm nhìn chính**, chiếm 50–60%.
- Vùng chữ: tiêu đề lớn ở trên hoặc bên trái; giá / nhãn giảm giá trong một khối nhỏ ở góc dưới.
- Chữ: chỉ in đúng chữ người dùng ghi trong mô tả (tiêu đề, giá, % giảm), viết nguyên văn trong ngoặc kép, tối đa 2 dòng chữ lớn + 1 khối giá. Không có chữ thì **chừa vùng trống** đúng chỗ đó, không bịa.
- Bảng màu 3–4 màu lấy từ sản phẩm + 1 màu nhấn cho giá.
- Không dán kín khuyến mãi khắp ảnh ("别把促销贴满全屏").

## Prompt mẫu

```text
One finished 4:5 sales poster, premium commercial design, single poster only (no mockup, no moodboard).
Hero: [product] from reference image [N] [or: the person from reference image 1 holding it], large, sharp, about 55% of the frame, [angle].
Layout: [headline area at the top / left], price block in the bottom [corner].
Text, spelled exactly and nothing else: headline "[headline]"; price block "[price / -30%]". [If no text was given: leave these areas as clean empty space, no text at all.]
Palette: [2-3 colors from the product] plus [accent color] for the price; clean background with [simple shape / soft gradient].
Studio lighting with soft shadows, crisp product detail, strong visual hierarchy, generous whitespace.
```

## Lỗi hay gặp

- Chữ sai chính tả tiếng Việt: giữ chữ ngắn, đúng nguyên văn; dài quá thì chừa trống để thêm ở Hậu kỳ.
- Thêm logo / chữ không ai yêu cầu.
