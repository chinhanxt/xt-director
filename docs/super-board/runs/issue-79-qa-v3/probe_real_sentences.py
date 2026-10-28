import sys, random
sys.path.insert(0, sys.argv[1])
import post_analyze as pa
S = [
 'Mọi người ơi, hôm nay mình review chiếc váy lụa màu đen này nha.',
 'Chất liệu rất là mát, mặc đi làm hay đi chơi đều đẹp.',
 'Size m vừa với mình luôn, không phải chỉnh gì hết.',
 'Ai mà mặc vào cũng thấy sang và trẻ hơn đó.',
 'Thêm vào giỏ hàng của bạn ngay để được giảm giá nha!',
 'Váy này có đẹp không? Đẹp lắm luôn!',
 'Mình đã mặc thử ba lần rồi và vẫn thấy rất thích.',
 'Đôi giày này đi với váy lụa thì hợp cực kỳ.',
 'Các bạn nhớ bấm theo dõi để xem những video tiếp theo nhé.',
 'Giá chỉ có một trăm chín chín nghìn thôi, rẻ quá!',
 'Bạn sẽ không tìm được chiếc váy nào đẹp hơn với giá này đâu.',
 'Mua cho mẹ, cho chị, cho bạn thân đều hợp hết á.',
 'Mặc lên dáng rất là xinh mà lại không bị nóng.',
 'Chốt đơn liền đi kẻo hết hàng nha mọi người!',
 'Cảm ơn mọi người đã xem video của mình.',
]
random.seed(3)
viol = []
for trial in range(300):
    k = random.randint(1, 4)
    sents = random.sample(S, k)
    ws, t = [], 0.0
    for s in sents:
        for tok in s.split():
            d = random.uniform(0.12, 0.3)
            ws.append({'w': tok, 't0': round(t, 3), 't1': round(t + d, 3)})
            t += d + random.choice([0.02, 0.04, 0.06, 0.1, 0.2])
        t += random.uniform(0.2, 0.6)
    for style in ('K01', 'K02', 'K04', ''):
        lo, hi = pa.LIMITS.get(style, pa.DEFAULT_LIMIT)
        caps = pa.captions(ws, style)
        assert [x['w'] for c in caps for x in c['words']] == [x['w'] for x in ws]
        for ci, c in enumerate(caps):
            cw = [x['w'] for x in c['words']]
            end = pa.ends_sentence({'w': cw[-1]}) or ci == len(caps) - 1
            if len(cw) > hi: viol.append(('over', style, cw))
            if any(pa.ends_sentence({'w': x}) for x in cw[:-1]): viol.append(('punct-mid', style, cw))
            if not end and pa.key(cw[-1]) in pa.FUNCTION: viol.append(('ends-function', style, cw))
            ls = c['text'].split('\n')
            for x in ls[:-1]:
                if pa.key(x.split()[-1]) in pa.FUNCTION: viol.append(('line-ends-function', style, ls))
            for x, y in zip(ls, ls[1:]):
                if f'{pa.key(x.split()[-1])} {pa.key(y.split()[0])}' in pa.COMPOUNDS: viol.append(('compound-line', style, ls))
        for a, b in zip(caps, caps[1:]):
            if f"{pa.key(a['words'][-1]['w'])} {pa.key(b['words'][0]['w'])}" in pa.COMPOUNDS:
                viol.append(('compound-group', style, a['text'], b['text']))
            if len(b['words']) == 1 and not pa.ends_sentence(a['words'][-1]):
                viol.append(('single-mid', style, a['text'], b['text']))
seen = set()
for v in viol:
    s = repr(v)
    if s not in seen:
        seen.add(s); print(v)
print('violations', len(viol), 'unique', len(seen))
# print one full sample per style
ws=[]; t=0
for tok in ' '.join(S[:6]).split():
    ws.append({'w': tok, 't0': round(t,3), 't1': round(t+0.25,3)}); t+=0.3
for style in ('K01','K02','K04'):
    print(style, [c['text'] for c in pa.captions(ws, style)])
