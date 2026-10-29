"""Bộ chọn skill cho agent dựng (#94): chọn vài công thức trước khi gọi model lớn.

Tầng 1 — luật cứng (`skills/post/router-rules.json`): analysis.json + mẫu dựng + kiểu phụ đề → công thức bắt buộc.
Tầng 2 — tìm theo nghĩa: multilingual-e5-small (ONNX, CPU) trên name + when + "Khi dùng" của mọi công thức.
         Thiếu model / lỗi → bỏ qua tầng này.
Tầng 3 — điều phối nhẹ: model nhẹ có thật trong `agy models` → {route: direct | plan, recipes, ops?, say}.
         Không có model nhẹ / lỗi → None (về cách cũ).
Tải model nhúng một lần: `.venv/bin/python skill_router.py download`.
"""
import asyncio
import hashlib
import json
import os
import re
import sys
import threading
from pathlib import Path

import post_library

SKILLS = Path(__file__).resolve().parent / 'skills' / 'post'
RULES = SKILLS / 'router-rules.json'
EMBED_REPO = os.environ.get('FLOWFIT_EMBED_REPO', 'Xenova/multilingual-e5-small')
EMBED_FILES = ('onnx/model_quantized.onnx', 'tokenizer.json')  # bản lượng tử hoá ~118 MB
LIGHT_PREFER = os.environ.get('AGYXT_LIGHT_MODELS', 'gemini-3.8-flash-low').split(',')  # 28/10 đo thật ~12 s
LIGHT_TRIES = 2
LIGHT_TIMEOUT = 45
TOP_K = 5
MAX_RECIPES = 5  # trần số công thức gửi model lớn: prompt plan không dài hơn prompt #97
SHORT = 80  # tin ngắn hơn thế mới hỏi model nhẹ (~10 s); tin dài đi thẳng tuyến plan
DIRECT_HINTS = ('bỏ nhạc', 'tắt nhạc', 'đổi nhạc', 'chữ to', 'chữ nhỏ', 'to lên', 'nhỏ lại', 'to hơn',
                'nhỏ hơn', 'đổi hook', 'đổi phụ đề', 'kiểu phụ đề', 'bỏ phụ đề', 'xoá chữ', 'xóa chữ')


def front(text: str) -> dict:
    m = re.match(r'---\n(.*?)\n---', text, re.S)
    out = {}
    for line in (m.group(1).splitlines() if m else []):
        k, _, v = line.partition(':')
        out[k.strip()] = v.strip()
    return out


def section(text: str, title: str) -> str:
    m = re.search(rf'^## {re.escape(title)}\s*\n(.*?)(?=^## |\Z)', text, re.S | re.M)
    return m.group(1).strip() if m else ''


def recipes() -> dict[str, dict]:
    """Mọi công thức dựng + âm thanh: id → {id, name, when, use, path}."""
    out = {}
    for folder in ('recipes', 'audio'):
        for path in sorted((SKILLS / folder).glob('*.md')):
            if path.name.startswith('_'):
                continue
            text = path.read_text()
            meta = front(text)
            rid = meta.get('id') or path.stem
            out[rid] = {'id': rid, 'name': meta.get('name', ''), 'when': meta.get('when', ''),
                        'use': section(text, 'Khi dùng'), 'path': path}
    return out


# --- Tầng 1: luật cứng ---

def rules() -> list[dict]:
    return json.loads(RULES.read_text())['rules']


def pro_pass(text: str, first: bool) -> bool:
    """Luật cứng #121: tin đầu kiểu "dựng", "làm đẹp", "edit giúp" hoặc cụm luôn-luôn (nút "Dựng chuyên nghiệp")
    → lượt dựng chuyên nghiệp. Khớp nguyên cụm từ, không khớp giữa từ khác."""
    table = json.loads(RULES.read_text()).get('pro_pass') or {}
    low = ' '.join(text.lower().split())
    words = list(table.get('always') or []) + (list(table.get('first') or []) if first else [])
    return any(re.search(rf'(?<!\w){re.escape(w)}(?!\w)', low) for w in words)


def _cut_hits(cond: dict, clip: dict) -> bool:
    words = clip.get('words') or []
    for c in clip.get('cuts') or []:
        if c.get('kind') != cond['cut'] or c['t1'] - c['t0'] < cond.get('min', 0):
            continue
        at = cond.get('at', 'any')
        if at == 'head' and c['t0'] <= cond.get('edge', 0.1):
            return True
        if at == 'tail' and words and c['t0'] >= words[-1]['t1']:
            return True
        if at == 'mid' and words and c['t0'] >= words[0]['t1'] and c['t1'] <= words[-1]['t0']:
            return True
        if at == 'any':
            return True
    return False


def template_of(meta: dict) -> str:
    return str(meta.get('template') or meta.get('skill') or meta.get('skill_id') or '')


def hard_rules(analysis: dict, meta: dict, caption_style: dict, table: list[dict] | None = None,
               clips: int = 0) -> list[str]:
    """Công thức bắt buộc theo bảng luật, giữ thứ tự bảng, không trùng."""
    # kiểu phụ đề: caption.style của bản dựng (op mới nhất) trước, rồi meta.caption_style mà UI gửi lúc tạo
    style = str((caption_style or {}).get('style') or meta.get('caption_style') or '').upper()
    template = template_of(meta)
    out = []
    for rule in rules() if table is None else table:
        cond = rule['when']
        if 'cut' in cond:
            hit = any(_cut_hits(cond, c) for c in analysis.get('clips') or [])
        elif 'template' in cond:
            hit = template == cond['template']
        elif 'caption_style' in cond:
            hit = style == cond['caption_style']
        elif 'clips' in cond:  # bản dựng có ít nhất chừng này clip (có chỗ nối để chọn kiểu, #120)
            hit = max(clips, len(analysis.get('clips') or [])) >= cond['clips']
        else:
            hit = False
        if hit:
            out += [r for r in rule['recipes'] if r not in out]
    return out


# --- Tầng 2: tìm theo nghĩa ---

class Semantic:
    """multilingual-e5-small trên CPU; vector công thức cache ra đĩa, làm lại khi nội dung skill đổi."""

    def __init__(self, cache: Path):
        self.cache = cache
        self.session = self.tokenizer = None
        self.ids, self.vectors = [], None
        self.lock = threading.Lock()  # hai bản dựng khác nhau có thể tìm cùng lúc (asyncio.to_thread)

    def _load(self):
        if self.session is not None:
            return
        import onnxruntime as ort
        from huggingface_hub import hf_hub_download
        from tokenizers import Tokenizer
        model, tok = (hf_hub_download(EMBED_REPO, f, local_files_only=True) for f in EMBED_FILES)
        self.tokenizer = Tokenizer.from_file(tok)
        self.tokenizer.enable_truncation(256)
        self.tokenizer.enable_padding()
        opts = ort.SessionOptions()
        opts.intra_op_num_threads = 2
        self.session = ort.InferenceSession(model, opts, providers=['CPUExecutionProvider'])

    def embed(self, texts: list[str]):
        import numpy as np
        self._load()
        enc = self.tokenizer.encode_batch(texts)
        ids = np.array([e.ids for e in enc], dtype=np.int64)
        mask = np.array([e.attention_mask for e in enc], dtype=np.int64)
        feed = {'input_ids': ids, 'attention_mask': mask}
        if 'token_type_ids' in {i.name for i in self.session.get_inputs()}:
            feed['token_type_ids'] = np.zeros_like(ids)
        hidden = self.session.run(None, feed)[0]
        vec = (hidden * mask[..., None]).sum(1) / mask.sum(1, keepdims=True)  # mean pooling theo model card e5
        return vec / np.linalg.norm(vec, axis=1, keepdims=True)

    def index(self, items: dict[str, dict]):
        import numpy as np
        texts = {rid: f"passage: {r['name']}. {r['when']}. {r['use']}" for rid, r in items.items()}
        key = hashlib.sha1((EMBED_REPO + json.dumps(texts, ensure_ascii=False, sort_keys=True)).encode()).hexdigest()
        if self.vectors is not None and getattr(self, 'key', None) == key:
            return
        npz, meta = self.cache.with_suffix('.npz'), self.cache.with_suffix('.json')
        if npz.is_file() and meta.is_file() and json.loads(meta.read_text()).get('key') == key:
            self.ids, self.vectors = json.loads(meta.read_text())['ids'], np.load(npz)['v']
        else:
            self.ids = list(texts)
            self.vectors = np.concatenate([self.embed([texts[i] for i in self.ids[a:a + 16]])
                                           for a in range(0, len(self.ids), 16)])
            self.cache.parent.mkdir(parents=True, exist_ok=True)
            np.savez(npz, v=self.vectors)
            meta.write_text(json.dumps({'key': key, 'ids': self.ids}))
        self.key = key

    def search(self, text: str, items: dict[str, dict], k: int = TOP_K) -> list[str]:
        with self.lock:
            self.index(items)
            scores = self.vectors @ self.embed([f'query: {text}'])[0]
        return [self.ids[i] for i in scores.argsort()[::-1][:k]]


# --- Tầng 3: điều phối nhẹ ---

_models: list[str] = []  # cache `agy models` (chạy ~5 s) cho tới khi khởi động lại


async def agy_models() -> list[str]:
    """Tên model agy đang nhận (`agy models`); lỗi → [] và lần sau đọc lại."""
    if _models:
        return _models
    import director as AI
    try:
        proc = await asyncio.create_subprocess_exec(AI.AGY_BIN, 'models', env=AI.agy_env(),
                                                    stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.DEVNULL)
        out, _ = await asyncio.wait_for(proc.communicate(), 30)
    except (OSError, asyncio.TimeoutError):
        return []
    _models[:] = [line.split('\t')[0].strip() for line in out.decode(errors='replace').splitlines() if '\t' in line]
    return _models


def light_models(available: list[str]) -> list[str]:
    """Model nhẹ có mặt: ưu tiên LIGHT_PREFER, rồi Gemini `*-lite` / `*-low` khác trong danh sách."""
    def light(m):
        return m.startswith('gemini') and ('lite' in m or m.endswith('-low'))
    return list(dict.fromkeys([m for m in LIGHT_PREFER if m in available] + [m for m in available if light(m)]))


def wants_light(text: str) -> bool:
    """Chỉ tin ngắn hoặc có ý sửa nhỏ mới đáng tốn một lượt model nhẹ; việc lớn khỏi chờ thêm ~10 s."""
    low = text.lower()
    return len(text.strip()) <= SHORT or any(k in low for k in DIRECT_HINTS)


def light_prompt(text: str, picks: list[dict], summary: dict, ops_spec: str) -> str:
    lines = '\n'.join(f"- {r['id']}: {r['name']} — {r['when']}" for r in picks) or '- (không có)'
    return f"""Bạn là bộ điều phối của agent dựng video. Quyết định yêu cầu mới nhất của chinhan cần làm thế nào.
- "direct": yêu cầu nhỏ, làm được ngay bằng 1–3 mục thư viện / thao tác trên bản dựng hiện tại (thêm hook, bỏ nhạc,
  chữ to hơn, đổi kiểu phụ đề, xoá một chữ…). Trả luôn `use` / `ops`.
- "plan": việc lớn (dựng lại, đổi mẫu, nhiều bước, cần xem hình) → model lớn làm. `use`, `ops` rỗng.
Chọn trong danh sách công thức dưới những id liên quan (tối đa 5).

## Yêu cầu
{text}

## Bản dựng hiện tại (tóm tắt)
{json.dumps(summary, ensure_ascii=False)}

## Công thức gợi ý
{lines}

{post_library.brief()}

{ops_spec}
Bỏ nhạc: {{"use": [{{"item": "nhanh-bo-nhac"}}]}} hoặc {{"op": "audio.set", "music": ""}} (`null` là giữ bài đang dùng).

Trả về DUY NHẤT một khối ```json (route direct: `use` áp trước, rồi tới `ops`):
{{"route": "direct" | "plan", "recipes": ["id", ...], "use": [...], "ops": [...], "say": "một câu ngắn tiếng Việt"}}"""


async def dispatch(prompt: str, call, known: set[str], models: list[str]) -> dict | None:
    """Gọi tối đa LIGHT_TRIES model nhẹ; trả {route, recipes, ops, say, model} hoặc None khi không model nào trả đúng."""
    import director as AI
    for model in models[:LIGHT_TRIES]:
        try:
            data = AI.extract_json(await call(prompt, model))
        except Exception:  # noqa: BLE001 — tầng nhẹ không bao giờ chặn đường cũ
            continue
        if not isinstance(data, dict) or data.get('route') not in ('direct', 'plan'):
            continue
        ops = data.get('ops') if isinstance(data.get('ops'), list) else []
        use = data.get('use') if isinstance(data.get('use'), list) else []
        picked = [r for r in data.get('recipes') or [] if isinstance(r, str) and r in known]
        return {'route': data['route'], 'recipes': picked, 'use': use, 'ops': ops,
                'say': str(data.get('say') or '').strip(), 'model': model}
    return None


# --- Phần thêm vào context() của #97 cho tuyến plan ---

BRIEF = ('Khi dùng', 'Các bước', 'Số liệu')  # bỏ HyperFrames / Kiểm tra / Lỗi hay gặp: QC riêng đã có checklist


def recipes_block(ids: list[str], items: dict[str, dict]) -> str:
    """Phần làm được của từng công thức đã chọn (Khi dùng, Các bước, Số liệu)."""
    parts = []
    for i in ids:
        if i in items:
            text = items[i]['path'].read_text()
            body = '\n'.join(f'### {t}\n{section(text, t)}' for t in BRIEF if section(text, t))
            parts.append(f"## Công thức {i} — {items[i]['name']}\n{body}")
    return '\n\n'.join(parts)


def plan_ops() -> str:
    """ops.md bỏ mục 0 (bảo mở recipes/_index.md: công thức đã chọn nằm sẵn trong prompt) và mục 2 (dạng thao tác
    dự kiến cũ, OPS_SPEC trong prompt là schema thật)."""
    text = (SKILLS / 'ops.md').read_text()
    return re.sub(r'^## [02]\..*?(?=^## |\Z)', '', text, flags=re.S | re.M)


if __name__ == '__main__' and sys.argv[1:] == ['download']:
    from huggingface_hub import hf_hub_download
    for f in EMBED_FILES:
        print(hf_hub_download(EMBED_REPO, f))
