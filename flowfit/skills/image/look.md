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

## Mục đích

Ba ô ngang nhau, **cùng một người, cùng một bộ đồ**, ba dáng: đứng, đi, ngồi. Khách thấy phom đồ khi đứng yên, khi chuyển động và khi ngồi (vải gãy, nhăn, xoè ra sao). Chất lượng tạp chí thời trang, không phải ảnh tự chụp.

## Bố cục và khung (4:5)

- Triptych: ba ô dọc bằng nhau cạnh nhau, viền trắng mảnh, cùng nền, cùng mức sàn, cùng ánh sáng.
- Ô 1 **đứng thẳng** chính diện, toàn thân, chừa khoảng trống nhỏ trên đầu và dưới chân.
- Ô 2 **đang bước** ba phần tư, vạt áo / chân váy / ống quần chuyển động nhẹ.
- Ô 3 **ngồi** trên ghế đẩu thấp / bậc thềm, góc ba phần tư, thấy phom đồ khi ngồi, không che đồ bằng tay.
- `full-body shot, 50mm lens at waist height` cho mọi ô (không méo chân). Không chữ.

## Ánh sáng

- `large soft key light from the left, subtle rim light, soft floor shadow`, nhiệt màu trung tính ấm. Giống nhau ở cả ba ô.

## Chất liệu bề mặt

- Tả vải theo mô tả ảnh trang phục: sợi, độ rủ, độ dày (`fluid silk with soft sheen`, `crisp cotton poplin`, `chunky ribbed knit`). Nếp vải thật theo dáng.

## Màu và tông

- Nền studio liền một mảng màu trung tính hợp đồ (be ấm, xám ấm, đào nhạt) hoặc góc phố sạch nếu người dùng xin. Màu đồ đúng mô tả, không ám màu nền.

## Vai trò từng ảnh tham chiếu

- Nhân vật: mặt, tóc, màu da, vóc dáng giữ ở cả 3 ô.
- Trang phục ảnh sản phẩm: chép thiết kế, màu, chất liệu, chi tiết. Trang phục "người khác mặc": **chỉ lấy đồ**, người đó không xuất hiện.
- Nhiều ảnh trang phục: mỗi ảnh một món, mặc cùng nhau thành một bộ, không lai thiết kế.
- Phụ kiện (nếu có): đeo đúng chỗ, như nhau ở 3 ô. Bối cảnh (nếu có): chỉ lấy nền và ánh sáng.

## Câu chống lỗi

`same face and the exact same outfit in all three panels, no garment changes between panels, natural hands with five fingers, no text, no logos`.

## Khung prompt

```text
Fashion lookbook triptych, three equal vertical panels side by side with thin white borders, photorealistic editorial photography, 4:5 overall.
Same person from reference image 1 and the exact same outfit in all three panels: [garment] from reference image [N] [with garment from reference image N], [fabric, fit and color from the descriptions].
Panel 1: standing straight, front view, full body. Panel 2: walking mid-stride, three-quarter view, fabric moving slightly. Panel 3: seated on a low [stool / step], three-quarter view, showing how the garment drapes when sitting.
Background: [warm beige seamless studio], identical in every panel, same floor line.
Light: large soft key light from the left, subtle rim light, soft floor shadow. 50mm lens at waist height.
Realistic fabric texture and folds, natural hands with five fingers, no text.
```

## Ví dụ prompt hay (học cách viết, không chép)

```text
Fashion lookbook triptych, three equal vertical panels side by side with thin white borders, photorealistic editorial photography. The woman from reference image 1 — same face, long black hair and slim build — wears the exact same outfit in all three panels: the cream fluid silk long-sleeve blouse with a soft sheen and the beige high-waisted tailored trousers from reference image 2, taken only as clothes. Panel 1: standing straight, front view, full body, arms relaxed. Panel 2: walking mid-stride toward camera-left, three-quarter view, trouser legs swinging softly. Panel 3: seated on a low pale oak stool, three-quarter view, blouse draping naturally over the waistband. Warm peach seamless studio, identical in every panel, same floor line. Large soft key light from the left, subtle rim light on the hair and shoulders, soft floor shadows. 50mm lens at waist height. Realistic fabric folds, natural hands with five fingers, no text, no logos.
```

```text
Editorial lookbook triptych, three equal vertical panels, thin white borders. The man from reference image 1 in the exact same look in every panel: the navy chunky ribbed knit sweater from reference image 2 over the light grey straight-leg chinos from reference image 3. Panel 1: standing, front view, full body. Panel 2: walking, three-quarter view, sleeves and hem moving. Panel 3: sitting on concrete steps, knees bent, sweater bunching naturally at the waist. Clean light grey studio, same in all panels. Soft key light from the left, gentle rim light. 50mm lens at waist height. Same face in every panel, realistic knit texture, no text.
```
