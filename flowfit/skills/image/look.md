---
id: look
name: Người mẫu mặc sản phẩm
group: video
aspect: 4:5
needs: char:1, outfit:3
optional: acc:4, bg:1
desc: Lookbook 3 dáng đứng, đi, ngồi với cùng bộ đồ; ánh sáng tạp chí.
---
# Người mẫu mặc sản phẩm (lookbook 3 dáng)

Ba ô ngang nhau, cùng một người, cùng một bộ đồ, ba dáng khác nhau. Khách xem được phom đồ khi đứng, khi đi, khi ngồi.

## Bố cục (4:5)

- Ba ô dọc cạnh nhau (triptych), viền trắng mảnh, cùng nền, cùng ánh sáng.
- Ô 1 **đứng thẳng** chính diện, toàn thân. Ô 2 **bước đi** ba phần tư, vạt áo / chân váy chuyển động nhẹ. Ô 3 **ngồi** trên ghế đẩu / bậc thềm, thấy phom khi ngồi.
- Không chữ.

## Cách viết cảnh

- Câu khoá trước: "Same person and the exact same outfit in all three panels."
- Tả đồ bằng chất liệu + phom từ ảnh trang phục (`relaxed wide-leg linen trousers`, `cropped boxy cardigan`). Ảnh người khác mặc chỉ lấy đồ.
- Nền: studio màu be / xám ấm, hoặc góc phố sạch. Ánh sáng tạp chí: softbox lớn, viền sáng nhẹ.

## Prompt mẫu

```text
Fashion lookbook triptych, three equal vertical panels side by side with thin white borders, photorealistic editorial photography.
Same person from reference image 1 and the exact same outfit in all three panels: [outfit description from the outfit reference images].
Panel 1: standing straight, front view, full body. Panel 2: walking mid-stride, three-quarter view, fabric moving slightly. Panel 3: seated on a [stool / step], showing how the garment drapes when sitting.
Background: [warm beige seamless studio / clean minimal street corner], same in every panel.
Lighting: large soft key light, subtle rim light, magazine quality, realistic fabric texture.
No text.
```

## Lỗi hay gặp

- Đồ khác nhau giữa ba ô (dài ngắn, màu), mặt khác nhau.
- Ô ngồi che mất đồ: chọn ghế thấp, góc ba phần tư.
