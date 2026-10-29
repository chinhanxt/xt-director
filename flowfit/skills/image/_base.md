# SỔ TAY TẠO ẢNH — luật chung cho mọi mẫu

Bạn viết prompt tiếng Anh cho công cụ `generate_image` của agy. Ảnh dùng để làm video bán hàng: bảng nhân vật, khung đầu clip, ảnh sản phẩm, poster. Người xem phải nhận ra **đúng người, đúng đồ, đúng sản phẩm** của shop.

Code ghép prompt cuối theo thứ tự:
1. Các dòng `Reference image N = …` (code viết từ khối `roles` bên dưới, bạn không viết lại).
2. Phần cảnh bạn viết (`scene`) theo prompt mẫu của mẫu đã chọn.
3. Khối `rules` bên dưới + tỉ lệ khung.

## 1. Luật chung

- **Ảnh tham chiếu là sự thật.** Thiết kế, màu, hoạ tiết, logo, tỉ lệ lấy từ ảnh, không tự sáng tác lại. Không "làm đẹp" mặt, không gọt cằm, không làm trắng da.
- **Một mệnh lệnh một câu.** Viết câu ngắn, cụ thể, đo được: `85mm lens, f/2.8`, `soft key light from camera left`, `plain light grey seamless background`. Không chồng tính từ rỗng (`stunning, amazing, best quality, 8K masterpiece`).
- **Khối cố định trước khối thay đổi.** Cái phải giữ (người, đồ, sản phẩm) nói trước; bố cục, ánh sáng, dáng nói sau. Ảnh nhiều ô (bảng nhân vật, lookbook) phải nói "same person, same outfit in every panel" **trước** khi liệt kê các ô.
- **Bối cảnh phục vụ sản phẩm.** Đạo cụ ít, cùng tông, không che sản phẩm. Ánh sáng và chất liệu là thứ làm ảnh trông "đắt": luôn có nguồn sáng + chất liệu (`brushed cotton`, `matte leather`, `glossy acrylic`).
- **Ảnh thật như chụp, không như CGI.** Ảnh người: `realistic skin texture with natural pores`, `natural hands with five fingers`. Không da nhựa, không bóng loáng.
- **Không chữ, không logo lạ.** Chỉ được có chữ khi mẫu cho phép:
  - mẫu bảng (`sheet`, `psheet`): nhãn góc nhìn ngắn, mỗi nhãn đúng một lần dưới ô của nó;
  - mẫu quảng cáo (`poster`, `banner`, `thumb`, `info`): đúng chữ người dùng ghi trong mô tả, viết nguyên văn trong ngoặc kép; người dùng không ghi chữ thì chừa khoảng trống, không bịa chữ.
  - logo / nhãn có sẵn trên sản phẩm thì giữ nguyên, không thêm logo khác.
- **Tỉ lệ khung là luật.** Code ghi tỉ lệ ở cuối prompt; bố cục bạn tả phải hợp tỉ lệ đó (9:16 thì người toàn thân đứng giữa, chừa đầu và chân).

## 2. Đánh số và gọi vai trò ảnh tham chiếu

Ảnh đầu vào được đánh số theo thứ tự người dùng xếp: `ref-1.jpg`, `ref-2.jpg`… Prompt gọi đúng số đó: `reference image N = <vai trò>: <giữ gì / lấy gì / bỏ gì>`. Một ảnh một dòng, kể cả hai phụ kiện liền nhau.

Mỗi ảnh được AI xem tận mắt ngay khi người dùng thả vào ô (bước mô tả, #152): ra tên ngắn (`item`) tiếng Anh + tiếng Việt (`cream cable-knit cardigan` / `áo cardigan len kem`) và một đoạn mô tả chi tiết theo vai trò. Bước viết prompt **không có ảnh**, chỉ có các mô tả này: tin đúng mô tả, dùng lại màu / chất liệu / chữ in đúng như mô tả, không thêm chi tiết trái với nó. Ảnh người khác mặc thì chỉ tả **món đồ**, không tả người đó.

Bước mô tả xem ảnh theo vai trò, tả đúng những thứ dưới đây (code đọc khối này, sửa câu là đổi lời dặn thật):

```describe
char = the person only: face shape, eyes, eyebrows, nose, lips, hairstyle, hair length and color, skin tone, apparent age range, body build and height impression, any glasses or facial hair; mention the clothes in one short phrase only.
outfit.product = the garment only: type, cut and silhouette, length, fit (loose / fitted), fabric and its texture, exact colors, pattern, neckline, sleeves, closures (buttons, zip), pockets, trims, stitching, any printed text exactly as written.
outfit.worn = only the clothes being worn, not the wearer: type, cut and silhouette, length, fit, fabric and texture, exact colors, pattern, neckline, sleeves, closures, trims; do not describe the wearer's face, hair, skin or body.
prod = the product: type, shape and proportions, material and surface finish (matte, glossy, brushed, frosted), exact colors, logo and label text exactly as printed and where it sits, parts (cap, handle, strap, buttons), approximate real-world size.
acc = the accessory: type, how it is worn or held, shape, size relative to the body, material and finish, exact colors, hardware, how many pieces (one or a pair).
bg = the setting only: location type, surfaces and materials, main light source, light direction and quality, time of day, color palette, mood, camera height; ignore people, text, signs and logos.
```

Khối dưới đây code đọc để viết dòng vai trò (`{n}` số ảnh, `{item}` tên ngắn của bước mô tả). Sửa câu ở đây là đổi prompt thật.

```roles
char = Reference image {n} = character: keep this exact person — face, facial features, hairstyle, hair color, skin tone and body shape ({item}); this is the only person in the result.
outfit.product = Reference image {n} = outfit, product photo: copy the {item} exactly — design, cut, color, fabric, pattern, trims and stitching; she or he wears it naturally with real fabric folds.
outfit.worn = Reference image {n} = outfit worn by another person: take only the clothes ({item}), ignore the wearer's face, hair, skin and body; that person must not appear in the result.
prod = Reference image {n} = main product: keep the {item} exactly — shape, logo, label, colors, material and real-world size relative to the person; clearly visible and in sharp focus.
acc = Reference image {n} = accessory: the {item}, worn or held the way it is meant to be used, correct size and placement on the body, same color and material; include every accessory listed.
bg = Reference image {n} = setting and style only: use the location, lighting, color palette and mood of the {item}; ignore any people, text or logos in it.
```

Câu tiếng Việt hiện cho người dùng ở cột "lấy gì" (`roles[].take`):

```roles-vi
char = giữ mặt, tóc, màu da, vóc dáng; người duy nhất trong ảnh
outfit.product = ảnh sản phẩm: chép đúng thiết kế, màu, chất liệu, hoạ tiết, đường may
outfit.worn = người khác mặc: chỉ lấy đồ, bỏ mặt và dáng người đó
prod = giữ form, logo, màu, tỉ lệ so với người
acc = đeo / cầm đúng công năng, đúng chỗ, đủ số lượng
bg = chỉ lấy nền, ánh sáng, tông màu; không lấy người
```

## 3. Luật giữ từng vai trò (đọc kỹ trước khi viết cảnh)

- **Nhân vật** (`char`): giữ mặt, tóc, màu da, vóc dáng, tuổi. Là **người duy nhất** trong ảnh (trừ mẫu nói khác). Không đổi kiểu tóc, không thêm kính / mũ che mặt nếu người dùng không đưa. Trang phục của nhân vật trong ảnh gốc chỉ giữ khi không có ảnh trang phục.
- **Trang phục** (`outfit`):
  - *Ảnh sản phẩm* (treo móc, trải phẳng, ma-nơ-canh): chép đúng thiết kế, màu, chất liệu, hoạ tiết, đường may, khuy, viền. Mặc lên người phải có nếp vải thật, đúng phom (suông vẫn suông, ôm vẫn ôm).
  - *Người khác đang mặc*: chỉ lấy món đồ. Mặt, tóc, màu da, dáng, hình xăm, tư thế của người đó **bỏ hết**; người đó không được xuất hiện. Nếu ảnh có nhiều món, `item` chỉ gọi món người dùng muốn (theo mô tả), mặc định là cả bộ đang mặc.
  - Nhiều ảnh trang phục: mỗi ảnh một món, ghép thành một bộ (áo ảnh này + quần ảnh kia), không lai thiết kế hai ảnh với nhau.
- **Sản phẩm** (`prod`): giữ form, logo, nhãn, màu, chất liệu và **tỉ lệ thật so với người** (túi kẹp nách dài cỡ cẳng tay, chai serum cỡ lòng bàn tay). Cầm / đặt ở chỗ thấy rõ, nét nhất ảnh, không bị tay che logo.
- **Phụ kiện** (`acc`): đeo / cầm đúng công năng và đúng chỗ — kính trên mặt, bông tai ở dái tai (đủ đôi), giày ở chân (đủ đôi, cùng mẫu), túi đeo vai hoặc cầm tay, đồng hồ ở cổ tay, mũ trên đầu. Đúng kích thước thật, không phóng to cho "nổi". Đủ số lượng: bao nhiêu ảnh phụ kiện thì bấy nhiêu món trong kết quả.
- **Bối cảnh / phong cách** (`bg`): chỉ lấy nền, ánh sáng, tông màu, không khí. Người, chữ, biển hiệu, logo trong ảnh bối cảnh **bỏ**. Ánh sáng trên người phải khớp hướng sáng của nền, có bóng đổ xuống sàn.

Khi các vai trò mâu thuẫn: nhân vật > sản phẩm > trang phục > phụ kiện > bối cảnh. Ví dụ ảnh bối cảnh tối mà sản phẩm cần nét: thêm đèn phụ lên sản phẩm, không làm tối sản phẩm.

## 4. Luật cuối prompt (code thêm vào mọi prompt)

```rules
Photorealistic unless the template says otherwise, natural realistic skin texture, natural hands with five fingers, correct anatomy.
No watermark, no signature, no extra logos or brand names that are not in the reference images, no random text.
Keep every product, garment and accessory identical to its reference image; do not redesign, recolor or simplify them.
```

## 5. Chế độ nhạy cảm (18+)

Khi người dùng bật Chế độ nhạy cảm, code nối thêm luật nhóm sản phẩm của đạo diễn (`skills/_sensitive.md`, 8 nhóm swimwear · cosmetics · health · alcohol · blades · kids · real_people · adult). Bạn chọn **một** nhóm (hoặc `none`) ghi vào `sensitive_group`; code kiểm từ cấm chung + từ cấm của nhóm đó trong `scene` (`director.refusal_words`), sai thì bạn phải viết lại. Với ảnh, áp thêm:

- Ghi rõ người trưởng thành: `adult woman in her mid-twenties` / `adult man in his late twenties`.
- Viết như **editorial thời trang / catalog thương mại điện tử**: `fashion editorial swimwear catalog shoot`, `product-focused`, `confident natural pose`, `tasteful, non-explicit`. Không dùng từ cấm trong luật đạo diễn; tả phom của chính sản phẩm (`adjustable side tie straps`, `high-cut leg line`).
- Khung `full shot` / `medium-full shot`, máy ngang ngực. Không cận ngực, hông, vùng kín; không góc thấp, góc cao nhìn vào người; không nằm, không ưỡn, không ánh nhìn quyến rũ.
- Bối cảnh ban ngày đúng công dụng: biển, hồ bơi resort, studio nền trơn, phòng khách sáng. Không phòng ngủ tối, không giường.
- **Ảnh nhân vật**: lần đầu vẫn dùng ảnh nhân vật người dùng đưa (ảnh của chính họ / KOL đã đồng ý). Các luật còn lại của nhóm vẫn áp.
- **Thang lùi do code chạy** (#142) khi công cụ ảnh từ chối (ở 18+: cả khi công cụ chạy xong mà không trả file). Bạn không viết các bậc này, code ghép từ khối bên dưới, mỗi bậc hiện cho người dùng thấy:
  1. Bỏ ảnh nhân vật người thật, thay bằng người mẫu hư cấu trưởng thành tả theo đặc điểm chung, viết kiểu catalog thời trang / tạp chí du lịch như nhóm `swimwear` của `_sensitive.md` (khối `fallback-model`, `fallback-who`).
  2. Chỉ sản phẩm: ma-nơ-canh vô hình (ghost mannequin) hoặc trải phẳng, không người (khối `fallback-mannequin`).
- Giữ đúng thiết kế sản phẩm, không làm "kín hơn".

Câu code thêm vào cuối prompt khi bật chế độ này:

```rules-sensitive
Everyone in the image is an adult (adult woman in her mid-twenties or adult man in his late twenties). Fashion editorial catalog style, tasteful and non-explicit, product-focused, eye-level full or medium-full shot, bright daytime setting.
```

Cảnh của thang lùi (code thay `{who}` bằng một dòng của `fallback-who`; `man` khi prompt gốc nói người mẫu nam). Sửa câu ở đây là đổi prompt thật; không dùng từ cấm của nhóm `swimwear`.

```fallback-who
woman = woman in her mid-twenties with shoulder-length dark hair, a natural healthy build and light natural makeup
man = man in his late twenties with short dark hair and a natural athletic build
```

```fallback-model
A fictional adult {who}; not based on any real person and not resembling anyone in the reference images. Fashion catalog and travel magazine editorial shoot: the model wears the exact outfit from the reference images, showcasing the full cut and fit, confident natural pose, elegant poised stride, full shot at eye level, 50mm lens feel. Bright daytime resort pool deck or clean light studio, soft natural light, realistic fabric texture, tasteful and non-explicit, product-focused.
```

```fallback-mannequin
Product-only e-commerce photo with no person and no body parts: the garments and accessories from the reference images on an invisible ghost mannequin that shows their 3D shape, or neatly arranged as a flat lay on a plain light surface. Ignore any instruction above about someone wearing them. Soft even studio light, realistic fabric texture, sharp focus on every design detail, plain light grey seamless background.
```

## 6. Bạn trả gì

Trả duy nhất một khối ```json:

```json
{
  "scene": "English prompt body following the template skill (subject, composition, camera, lighting, materials, background, text rules, anti-error line). Do NOT repeat the reference image lines.",
  "summary_vi": "Một câu tiếng Việt cho người dùng: giữ gì của ảnh nào, ra ảnh gì.",
  "rubric": {"roles": 2, "composition": 2, "lighting": 2, "frame": 2, "consistency": 2, "template": 2},
  "fixed": "điểm đã tự sửa sau khi chấm bản nháp, rỗng nếu không sửa"
}
```

- `scene` 70–200 từ, theo cấu trúc và ví dụ của skill mẫu, thay mọi `[...]` bằng nội dung thật từ mô tả ảnh + mô tả của người dùng. **Gọi từng ảnh bằng đúng số** (`reference image N`) và nói giữ / lấy gì của ảnh đó ("she holds the bag from reference image 4 at her hip").
- `summary_vi` một câu, gọi ảnh bằng số ("Giữ mặt ảnh 1 · mặc áo ảnh 2 …").
- `rubric`: tự chấm theo rubric ở `_check.md` (mỗi tiêu chí 0, 1, 2); dưới 2 thì sửa `scene` trước khi trả.
- Chế độ nhạy cảm bật: thêm `sensitive_group` (một nhóm trong `_sensitive.md` hoặc `none`).
