# QA v2 · issue #94 · PR #96 @ 7f2b70c

| AC | Kết quả | Bằng chứng |
|---|---|---|
| 1 Rebase sạch lên staging, test #95/#97 xanh | ✅ | merge-tree với staging `43aa1c8` (#98 vào sau) không xung đột, không file chung · `test_post_agent.py` 12/12 |
| 2 "bỏ nhạc" direct, "lookbook" plan, prompt nhỏ hơn #97 | ✅ | `test_small_request_goes_direct…`, `test_big_request_goes_to_big_model…` |
| 3 Model nhẹ vắng mặt | ✅ | `test_light_models_prefers…`, `test_no_light_model_in_agy_models…`, `test_light_model_failure_falls_back…`, `test_agy_models_reads…` |
| 4 Test cho mọi luật cứng | ✅ | `test_each_rule_in_the_table_fires_alone` 8/8 + `test_every_rule_in_the_table_has_a_test` |
| 5 Số đo thật 3 tin chat | ✅ | bảng trong PR body, Solution |
| 6 npm test · check:py · check · smoke | ✅* | npm test 124/124 · check OK · smoke OK · check:py 316/317: `test_storyboard_api.py::test_storyboard_has_one_complete_clip_per_requested_clip` lỗi y hệt trên staging `43aa1c8` (cổng 18639 đóng), không do PR này |

## Test the tests (đột biến, đã hoàn nguyên)
- `skill_router.py` nhánh `at == 'tail'` đổi thành `False`: `still-tail` đỏ (1 failed)
- `post_agent.py` bỏ tuyến direct (`if False and await direct`): `test_small_request…` đỏ
- Hoàn nguyên: `test_skill_router.py` 22/22 xanh

## Test gaps (not written)
- Medium: tuyến direct có `ops` rỗng (chỉ `say`) chưa có test
- Medium: thao tác direct thứ 2 lỗi `OpError` giữa chừng (thao tác 1 đã commit) chưa có test
- Low: biên luật `still-head` (`t0` = 0,1 / 0,11) và `min` đúng 0,4 s chưa ghim
