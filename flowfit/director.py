"""AI đạo diễn + AI kiểm tra chất lượng, chạy qua agy CLI với CLOUD_CODE_URL trỏ proxy app (:18639).

- Mỗi lần gọi chạy trong 1 thư mục tạm chỉ chứa ảnh của job (agent có quyền tool).
- Gọi tuần tự (1 lúc 1 lệnh) — agy khá nặng CPU.
- Không dùng --json-schema (agy trả sai); tự parse + kiểm tra + gọi sửa.
"""
import asyncio
import json
import math
import os
import re
import shutil
import signal
import time
from pathlib import Path

from agy_workspace import agy_workspace, cleanup_wrapper_marker

SKILLS_DIR = Path(__file__).resolve().parent / "skills"
AGY_BIN = os.environ.get("AGY_BIN", "agy")
CLOUD_CODE_URL_DEFAULT = "http://127.0.0.1:18639"  # proxy xoay vòng tài khoản của EM BÔNG (src/ai-proxy.js)
AGY_MODELS = os.environ.get("AGYXT_MODELS", "gemini-3.8-flash-high,gemini-3.8-flash-medium").split(",")
AGY_TIMEOUT = int(os.environ.get("AGYXT_TIMEOUT", "300"))

_lock = asyncio.Lock()


class DirectorError(Exception):
    pass


# ─── Skills ───────────────────────────────────────────────────────────────────

def _parse_skill(path: Path) -> dict:
    text = path.read_text()
    meta, body = {}, text
    m = re.match(r"^---\n(.*?)\n---\n(.*)$", text, re.S)
    if m:
        body = m.group(2)
        for line in m.group(1).splitlines():
            if ":" in line:
                k, v = line.split(":", 1)
                meta[k.strip()] = v.strip()
    meta.setdefault("id", path.stem)
    meta.setdefault("desc", meta.get("description", ""))  # #161: chuẩn mới gọi là `description`
    meta["default_scenes"] = int(meta.get("default_scenes", 3))
    meta["allow_match_cut"] = meta.get("allow_match_cut", "false").lower() == "true"
    meta["body"] = body.strip()
    return meta


def load_skills() -> list[dict]:
    """Đọc lại mỗi lần gọi — sửa file skill là có hiệu lực ngay, không cần restart."""
    return [_parse_skill(p) for p in sorted(SKILLS_DIR.glob("*.md")) if not p.name.startswith("_")]


def get_skill(skill_id: str) -> dict:
    for s in load_skills():
        if s["id"] == skill_id:
            return s
    raise DirectorError(f"Không có skill '{skill_id}'")


def base_handbook() -> str:
    import skill_select as SS  # craft/ có front matter (#161): bỏ trước khi nối, prompt giữ như cũ
    craft = "\n\n".join(SS.front(p.read_text())[1] for p in sorted((SKILLS_DIR / "craft").glob("*.md"))
                         if not p.name.startswith("_"))
    return (SKILLS_DIR / "_base.md").read_text() + "\n\n" + craft


def sensitive_groups(brief: str = "", group: str | None = None) -> list[str]:
    """Nhóm sản phẩm cần nạp luật (#161): nhóm đã biết (Làm lại cảnh) → đúng nhóm đó; brief khớp trigger nhóm
    (bộ chọn tầng luật, ví dụ "đồ bơi" → swimwear) → nhóm khớp; không chắc → mọi nhóm (như cũ)."""
    import skill_select as SS
    every = [p.stem for p in sorted((SKILLS_DIR / "nhom-sp").glob("*.md"))]
    if group in every:
        return [group]
    if brief.strip():
        sel = SS.select(brief, "dao-dien", groups=("nhom-sp",), semantic=False, k=2, log="dao-dien")
        picked = [p["id"] for p in sel["picks"] if p["id"] in every]
        if picked:
            return picked
    return every


def sensitive_handbook(brief: str = "", group: str | None = None) -> str:
    """Chế độ nhạy cảm (18+, #122): sổ tay chung + luật các nhóm `nhom-sp/` đã chọn, chỉ nạp khi user tích."""
    import skill_select as SS
    every = sorted((SKILLS_DIR / "nhom-sp").glob("*.md"))
    keep = set(sensitive_groups(brief, group))
    parts = [(SKILLS_DIR / "_sensitive.md").read_text().rstrip()]
    parts += [SS.front(p.read_text())[1].strip() for p in every if p.stem in keep]
    rest = [f"`{p.stem}` ({SS.front(p.read_text())[0].get('name', '')})" for p in every if p.stem not in keep]
    if rest:
        parts.append("Nhóm khác chưa nạp luật vì brief không khớp: " + ", ".join(rest)
                     + ". Sản phẩm thật thuộc nhóm đó thì vẫn ghi đúng `sensitive_group` và viết thận trọng theo từ cấm chung.")
    return "\n\n".join(parts) + "\n"


def handbook(sensitive: bool = False, brief: str = "", group: str | None = None) -> str:
    return base_handbook() + ("\n\n---\n\n" + sensitive_handbook(brief, group) if sensitive else "")


def qc_rubric() -> str:
    return (SKILLS_DIR / "_qc.md").read_text()


# ─── AGYXT runner ─────────────────────────────────────────────────────────────

def extract_json(text: str):
    text = text.strip()
    m = re.search(r"```(?:json)?\s*(\{.*\})\s*```", text, re.S)
    if m:
        text = m.group(1)
    else:
        a, b = text.find("{"), text.rfind("}")
        if a == -1 or b == -1:
            raise DirectorError("AI không trả JSON")
        text = text[a:b + 1]
    try:
        return json.loads(text)
    except json.JSONDecodeError as e:
        raise DirectorError(f"JSON hỏng: {e}") from e


def agy_env() -> dict:
    """Proxy Antigravity của app đang tắt thì để agy dùng tài khoản đăng nhập sẵn của nó (chạy thật 28/10:
    trỏ vào proxy tắt → agy báo "model … is not recognized")."""
    import socket
    from urllib.parse import urlparse
    url = os.environ.get("CLOUD_CODE_URL", CLOUD_CODE_URL_DEFAULT)
    u = urlparse(url)
    if url.rstrip("/") != CLOUD_CODE_URL_DEFAULT:  # URL khác do người dùng / test đặt: giữ nguyên
        return {**os.environ, "CLOUD_CODE_URL": url}
    try:
        socket.create_connection((u.hostname or "127.0.0.1", u.port or 80), timeout=0.5).close()
    except OSError:
        return {k: v for k, v in os.environ.items() if k != "CLOUD_CODE_URL"}
    return {**os.environ, "CLOUD_CODE_URL": url}


def model_id(model: str) -> str:
    """Tên model lưu từ `agy models` bản mới có dạng "id<Tab>tên hiển thị": chỉ lấy id."""
    return (model or '').split('\t')[0].strip()


async def run_agy(prompt: str, files: dict[str, Path], model: str, *, workspace: Path | None = None,
                  timeout: int | None = None, mcp_servers: dict | None = None, receipt_path: Path | None = None,
                  on_start=None) -> str:
    """Chạy 1 lệnh agy -p trong thư mục tạm chứa `files` (tên → đường dẫn), qua proxy CLOUD_CODE_URL.

    `on_start` được gọi khi tới lượt (đã giữ khóa), trước khi agy chạy."""
    async with _lock:
        if on_start is not None:
            on_start()
        return await exec_agy(prompt, files, model, workspace=workspace, timeout=timeout, mcp_servers=mcp_servers,
                              receipt_path=receipt_path)


async def exec_agy(prompt: str, files: dict[str, Path], model: str, *, workspace: Path | None = None,
                   timeout: int | None = None, mcp_servers: dict | None = None, receipt_path: Path | None = None,
                   agent: str | None = None, artifacts: Path | None = None) -> str:
    """Thân của `run_agy`, không giữ `_lock`: dịch vụ tạo ảnh tự giới hạn số tiến trình chạy song song.

    `agent`: agent riêng trong `<workspace>/.agents/agents/` (`--agent`). `artifacts`: chép ảnh agy lưu trong
    `brain/<conversation>/` (state tạm, bị xoá khi xong) vào thư mục này trước khi dọn (#207)."""
    with agy_workspace(mcp_servers, receipt_path) as (work, gemini):
        work = workspace.resolve() if workspace is not None else work
        limit = AGY_TIMEOUT if timeout is None else timeout
        proc = None
        try:
            for name, src in files.items():
                shutil.copy(src, work / name)
            proc = await asyncio.create_subprocess_exec(
                AGY_BIN, "--gemini_dir", str(gemini), "--app_data_dir", "antigravity-cli", "-p", prompt, "--model", model_id(model), "--dangerously-skip-permissions",
                "--output-format", "json", "--print-timeout", f"{limit}s",
                *(("--agent", agent) if agent else ()),
                cwd=work, env=agy_env(),
                stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE, start_new_session=True,
            )
            if receipt_path is not None:
                from post_plan import write_json
                write_json(receipt_path, {'pid': proc.pid, 'model': model, 'started': time.time(),
                                         'workspace': str(work), 'ephemeralState': True, 'cleaned': False})
            try:
                out, err = await asyncio.wait_for(proc.communicate(), limit + 30)
            except asyncio.TimeoutError:
                raise DirectorError("AGYXT quá thời gian")
            raw = out.decode(errors="replace")
            a = raw.find("{")
            if a == -1:
                raise DirectorError(f"AGYXT không phản hồi: {(raw + err.decode(errors='replace'))[-300:]}")
            data = json.loads(raw[a:raw.rfind("}") + 1])
            if data.get("status") != "SUCCESS":
                raise DirectorError(f"AGYXT lỗi: {str(data)[:300]}")
            return data.get("response", "")
        except BaseException:
            if proc is not None and proc.returncode is None:
                try:
                    os.killpg(proc.pid, signal.SIGKILL)
                except ProcessLookupError:
                    pass
                await proc.communicate()
            raise
        finally:
            if proc is not None:
                cleanup_wrapper_marker(proc.pid)
            if artifacts is not None:
                save_artifacts(gemini / "antigravity-cli" / "brain", artifacts)


def save_artifacts(brain: Path, dest: Path):
    """Ảnh agy tạo nằm trong brain/<conversation>/ (không tính ảnh tải lên `.user_uploaded` và log hệ thống)."""
    dest.mkdir(parents=True, exist_ok=True)
    for src in sorted(brain.rglob("*")) if brain.is_dir() else ():
        parts = src.relative_to(brain).parts
        if src.is_file() and src.suffix.lower() in (".png", ".jpg", ".jpeg", ".webp") and not \
                {".user_uploaded", ".system_generated"} & set(parts):
            shutil.copy2(src, dest / "-".join(parts))


async def ask_json(prompt: str, files: dict[str, Path], validate=None, attempts: int = 3, models: list[str] | None = None,
                   runner=None):
    """Gọi AI, parse JSON, validate. Sai → gọi lại kèm lỗi; model dự phòng ở lần sau.

    `runner` mặc định `run_agy` (giữ `_lock`); dịch vụ tạo ảnh truyền `exec_agy`."""
    last_err, feedback = None, ""
    for i in range(attempts):
        choices = models or AGY_MODELS
        model = choices[i % len(choices)]
        try:
            text = await (runner or run_agy)(prompt + feedback, files, model)
        except (DirectorError, json.JSONDecodeError) as e:
            last_err = str(e)
            continue
        try:
            data = extract_json(text)
        except DirectorError as e:
            last_err = str(e)
            feedback = (f"\n\n## LẦN TRƯỚC BẠN TRẢ SAI — {e}. TRẢ LẠI DUY NHẤT MỘT KHỐI ```json HỢP LỆ, "
                        "ĐỦ MỌI TRƯỜNG THEO CẤU TRÚC Ở TRÊN.")
            continue
        problems = validate(data) if validate else []
        if not problems:
            return data
        last_err = "; ".join(problems)
        feedback = ("\n\n## LẦN TRƯỚC BẠN TRẢ SAI — SỬA NHỮNG LỖI SAU VÀ TRẢ LẠI TOÀN BỘ JSON:\n- "
                    + "\n- ".join(problems) + "\n\nJSON lần trước:\n" + json.dumps(data, ensure_ascii=False))
    raise DirectorError(f"AI đạo diễn thất bại: {last_err}")


# ─── Đạo diễn: viết kịch bản ──────────────────────────────────────────────────

def syllable_budget(duration: int) -> int:
    return max(4, math.floor((duration - 1.5) * 3))


def count_syllables(text: str) -> int:
    return len(re.findall(r"[0-9A-Za-zÀ-ỹđĐ]+", text or ""))


def spoken_syllables(transcript: str) -> int:
    """Âm tiết lời nói thật: bỏ chú thích kiểu `[nhạc nền]`, `(tiếng gió)`, `♪`."""
    return count_syllables(re.sub(r"\[[^\]]*\]|\([^)]*\)|（[^）]*）|[♪♫♬]", " ", transcript or ""))


def asks_for_music(prompt: str) -> bool:
    """Prompt tự yêu cầu nhạc (bỏ qua các cụm phủ định như `no music`, `không nhạc`)."""
    text = re.sub(r"\b(no|without)\s+(background\s+)?music\b|không\s+(có\s+)?nhạc(\s+nền)?", " ", (prompt or "").lower())
    return bool(re.search(r"\bmusic\b|\bnhạc\b", text))


STORYBOARD_SPEC = """{
  "kol_bible": "mô tả KOL bằng tiếng Anh (giới tính, tuổi, tóc, da, khuôn mặt, vóc dáng)",
  "product_bible": "mô tả sản phẩm cực chi tiết bằng tiếng Anh (loại, màu chính xác, chất liệu, hoạ tiết, phom, chi tiết nhận diện)",
  "product_name_vi": "tên gọi sản phẩm tiếng Việt tự nhiên, ngắn (VD: váy lụa hai dây đỏ)",
  "setting": "bối cảnh duy nhất của video (tiếng Anh, cụ thể)",
  "title": "tiêu đề ngắn tiếng Việt cho video",
  "caption": "caption TikTok tiếng Việt 1-2 câu + 3-5 hashtag",
  "scenes": [
    {
      "purpose": "mục đích cảnh (tiếng Việt, ngắn)",
      "transition": "continue | match_cut  (cảnh 1 luôn là \\"start\\")",
      "video_prompt": "prompt chuyển động tiếng Anh theo cấu trúc sổ tay",
      "dialogue": "câu thoại tiếng Việt (có thể rỗng)",
      "end_state": "trạng thái khung cuối (tiếng Anh): vị trí, tư thế, khung hình"
    }
  ]
}"""


def build_director_prompt(skill: dict, user_prompt: str, manifest: list[tuple[str, str]], n_scenes: int,
                          duration: int, aspect: str, product_name: str, sensitive: bool = False) -> str:
    """manifest: [(tên file hoặc "", vai trò)] theo đúng thứ tự reference image 1..N."""
    budget = syllable_budget(duration)
    refs = "\n".join(
        f"- reference image {i + 1} = {role}: " + (f"file `{name}`" if name else
                                                  "CHƯA CÓ ẢNH — sẽ được tạo từ `kol_bible` của bạn, hãy thiết kế KOL thật cụ thể, hợp chủ đề, người Việt Nam")
        for i, (name, role) in enumerate(manifest))
    spec = STORYBOARD_SPEC.replace("{\n", "{\n" + SENSITIVE_SPEC, 1) if sensitive else STORYBOARD_SPEC
    return f"""{handbook(sensitive, f'{user_prompt} {product_name}')}

---

{skill['body']}

---

# NHIỆM VỤ

Yêu cầu của người dùng: «{user_prompt.strip() or '(không có — tự quyết theo skill)'}»
Tên sản phẩm người dùng đặt: «{product_name or '(không có — tự đặt từ ảnh)'}»

Ảnh tham chiếu (mở và xem KỸ từng file bằng công cụ xem file trước khi viết):
{refs}

Thông số video:
- Số cảnh: **đúng {n_scenes} cảnh**
- Mỗi cảnh: {duration} giây → thoại mỗi cảnh **tối đa {budget} âm tiết** (đếm từng chữ)
- Khung hình: {aspect} ({'dọc' if aspect == '9:16' else 'ngang'})
- match_cut: {'được phép theo skill' if skill['allow_match_cut'] else 'KHÔNG được dùng — mọi cảnh sau cảnh 1 là continue'}
- Mỗi cảnh là 1 clip video riêng, nối từ khung cuối clip trước (không có ảnh khung đầu riêng). Trong video_prompt, gọi ảnh theo đúng số ở trên.

Trả về DUY NHẤT một khối ```json theo đúng cấu trúc sau (không giải thích thêm):
{spec}
"""


# Chế độ nhạy cảm (#122): từ làm Muse từ chối tạo clip. Chỉ kiểm khi user bật cờ: bộ chung + bộ của nhóm sản phẩm
# đạo diễn chọn (`sensitive_group`). Tắt cờ thì không kiểm gì, tránh chặn nhầm "nude lipstick", "see-through bottle".
REFUSAL_WORDS = re.compile(
    r"\b(sexy|seductive(ly)?|sensual(ly)?|provocative(ly)?|cleavage|erotic|busty|naked|bare skin|lingerie model|wet look)\b",
    re.IGNORECASE)

GROUP_WORDS = {
    "swimwear": r"nude|see-through|thong|curves|curvy|revealing|skimpy|steamy|hot body|alluring|flirt(y|atious|ing)?",
    "cosmetics": r"before[- ](and|&)[- ]after|before/after|cures?|heals?|whiten(s|ing)?|acne[- ]free|wrinkle[- ]free|"
                 r"weight loss|fat[- ]burning|slimming",
    "health": r"doctor|lab coat|clinic|hospital|syringe|needle|injection|blood|wound|cures?|guaranteed",
    "alcohol": r"drinking|drunk|sips?|sipping|smoking|smokes?|vaping|inhal(e|es|ing)|exhal(e|es|ing)|puffs?",
    "blades": r"stab(s|bing)?|attack(s|ing)?|threaten(s|ing)?|weapon|fight(s|ing)?|blood|aims? (the )?(knife|blade)",
    "kids": r"child model|adult pose|pageant|makeup on (a )?child",
    "real_people": r"celebrity|famous|look-?alike|endorsed by|as seen on",
    "adult": r"vibrator|dildo|sex toy|masturbat\w*|orgasm|in use|intimate area",
}
GROUP_REFUSAL = {g: re.compile(rf"\b({w})\b", re.IGNORECASE) for g, w in GROUP_WORDS.items()}
SENSITIVE_GROUPS = (*GROUP_WORDS, "none")

SENSITIVE_SPEC = ('  "sensitive_group": "nhóm sản phẩm theo luật Chế độ nhạy cảm: '
                  + " | ".join(SENSITIVE_GROUPS) + '",\n')


def refusal_words(*texts: str, group: str | None = None) -> list[str]:
    pats = [REFUSAL_WORDS] + ([GROUP_REFUSAL[group]] if group in GROUP_REFUSAL else [])
    return sorted({m.group(0).lower() for t in texts for p in pats for m in p.finditer(t or "")})


def refusal_hint(group: str | None) -> str:
    return f"viết lại theo luật nhóm {group or 'none'} trong Chế độ nhạy cảm"


def validate_storyboard(sb: dict, n_scenes: int, duration: int, allow_match_cut: bool,
                        sensitive: bool = False) -> list[str]:
    if not isinstance(sb, dict):
        return ["phải trả một object JSON có kol_bible, product_bible, scenes"]
    errs = []
    for k in ("kol_bible", "product_bible", "scenes"):
        if not sb.get(k):
            errs.append(f"thiếu trường '{k}'")
    scenes = sb.get("scenes") or []
    if not isinstance(scenes, list):
        return errs + ["'scenes' phải là danh sách cảnh"]
    group = sb.get("sensitive_group")
    if sensitive and group not in SENSITIVE_GROUPS:
        errs.append(f"sensitive_group phải là một trong: {', '.join(SENSITIVE_GROUPS)}")
    if sensitive and (bad := refusal_words(str(sb.get("kol_bible") or ""), str(sb.get("product_bible") or ""), group=group)):
        errs.append(f"kol_bible/product_bible có từ khiến Muse từ chối: {', '.join(bad)} — {refusal_hint(group)}")
    if len(scenes) != n_scenes:
        errs.append(f"cần đúng {n_scenes} cảnh, bạn trả {len(scenes)}")
    budget = syllable_budget(duration)
    for i, s in enumerate(scenes):
        n = i + 1
        if not isinstance(s, dict):
            errs.append(f"cảnh {n}: phải là một object JSON đủ trường")
            continue
        tr = s.get("transition") or "continue"
        if not isinstance(tr, str):
            errs.append(f"cảnh {n}: 'transition' phải là chuỗi continue hoặc match_cut")
            tr = "continue"
        tr = tr.strip()
        if i == 0:
            s["transition"] = "start"
        elif tr not in ("continue", "match_cut"):
            s["transition"] = "continue"
        elif tr == "match_cut" and not allow_match_cut:
            errs.append(f"cảnh {n}: skill này không cho phép match_cut")
        for k in ("purpose", "end_state"):
            if not str(s.get(k) or "").strip():
                errs.append(f"cảnh {n}: thiếu '{k}'")
        if not isinstance(s.get("video_prompt"), str):
            errs.append(f"cảnh {n}: 'video_prompt' phải là chuỗi")
        elif len(s["video_prompt"]) < 60:
            errs.append(f"cảnh {n}: video_prompt quá ngắn")
        elif sensitive and (bad := refusal_words(s["video_prompt"], group=group)):
            errs.append(f"cảnh {n}: video_prompt có từ khiến Muse từ chối: {', '.join(bad)} — {refusal_hint(group)}")
        dialogue = s.get("dialogue")
        if not isinstance(dialogue, str):
            errs.append(f"cảnh {n}: thiếu 'dialogue' (chuỗi rỗng nếu không thoại)")
            continue
        syl = count_syllables(dialogue)
        if syl > budget:
            errs.append(f"cảnh {n}: thoại {syl} âm tiết > ngân sách {budget} — rút gọn, giữ 1 câu trọn vẹn")
        if re.search(r"\b(k|ko|dc|đc|j)\b|\d", dialogue):
            errs.append(f"cảnh {n}: thoại có viết tắt/chữ số — viết đầy đủ như khi đọc")
    return errs


async def direct(skill_id: str, user_prompt: str, manifest: list[tuple[str, str, Path | None]], n_scenes: int,
                 duration: int, aspect: str, product_name: str = "", model: str | None = None,
                 sensitive: bool = False) -> dict:
    """manifest: [(tên file, vai trò, đường dẫn hoặc None)] theo thứ tự reference image."""
    skill = get_skill(skill_id)
    prompt = build_director_prompt(skill, user_prompt, [(n if p else "", r) for n, r, p in manifest],
                                   n_scenes, duration, aspect, product_name, sensitive)
    files = {n: p for n, _, p in manifest if p}
    sb = await ask_json(prompt, files,
                        lambda d: validate_storyboard(d, n_scenes, duration, skill["allow_match_cut"], sensitive),
                        models=[model] if model else None)
    return sb


# ─── QC ảnh & video ───────────────────────────────────────────────────────────

def validate_qc(data: dict, keys: tuple[str, ...]) -> list[str]:
    problems = [f"{key} phải là true/false" for key in keys if type(data.get(key)) is not bool]
    score = data.get("score")
    if type(score) not in (int, float) or not math.isfinite(score) or not 0 <= score <= 10:
        problems.append("score phải là số từ 0 đến 10")
    return problems

IMAGE_QC_SPEC = """{
  "face_match": true/false,      // người trong ảnh ứng viên đúng là KOL tham chiếu (bỏ qua nếu cảnh giấu mặt → true)
  "product_match": true/false,   // sản phẩm đúng màu, hoạ tiết, phom, chi tiết như ảnh sản phẩm
  "anatomy_ok": true/false,      // tay/ngón/chân/mặt bình thường, không méo
  "clean": true/false,           // không chữ lạ, logo lạ, watermark lớn, người thừa
  "framing_ok": true/false,      // khung hình đúng yêu cầu, đủ chỗ cho chuyển động, sản phẩm thấy rõ
  "score": 0-10,
  "issues": "liệt kê lỗi cụ thể (tiếng Việt), rỗng nếu không có",
  "fix": "1-2 câu tiếng Anh bổ sung vào prompt để sửa lỗi ở lần tạo lại (rỗng nếu đạt)"
}"""


KOL_PORTRAIT = ("Vertical 3:4 realistic smartphone portrait photo of {bible}. Standing in a bright plain room, "
                "upper body and face clearly visible, looking at the camera with a natural friendly smile, wearing a "
                "simple plain white fitted t-shirt. Soft natural daylight, realistic skin texture, sharp focus. "
                "No text, no watermark.")


def must_fix_block(complaint: str) -> str:
    if not complaint.strip():
        return ""
    return f"""
## NGƯỜI DÙNG ĐÃ CHÊ BẢN TRƯỚC — KIỂM TRA RIÊNG ĐIỂM NÀY
«{complaint}»
Nhìn tận mắt trong ảnh/khung hình mới: từng điểm bị chê đã THỰC SỰ hết chưa? Đừng tin prompt — prompt luôn ghi là đã sửa.
Còn bất kỳ điểm nào chưa hết → tiêu chí liên quan = false và score ≤ 6, ghi rõ trong issues "CHƯA SỬA: …".
"""


async def qc_image(candidate: Path, refs: dict[str, Path], scene_prompt: str, faceless: bool,
                   complaint: str = "") -> dict:
    files = dict(refs)
    files["candidate.jpg"] = candidate
    names = "\n".join(f"- `{k}`" for k in refs)
    prompt = f"""{qc_rubric()}

# NHIỆM VỤ: KIỂM TRA ẢNH KHUNG ĐẦU

Mở và so sánh kỹ: ảnh ứng viên `candidate.jpg` với ảnh tham chiếu:
{names}

Yêu cầu của ảnh (dùng để biết khung hình/tư thế mong muốn — KHÔNG phải bằng chứng ảnh đã đúng; chỉ tin những gì bạn nhìn thấy):
«{scene_prompt}»

{'Đây là cảnh GIẤU MẶT: mặt KHÔNG được xuất hiện (nếu thấy mặt → clean=false).' if faceless else ''}
{must_fix_block(complaint)}
Trả về DUY NHẤT một khối ```json:
{IMAGE_QC_SPEC}"""
    keys = ("face_match", "product_match", "anatomy_ok", "clean", "framing_ok")
    data = await ask_json(prompt, files, lambda d: validate_qc(d, keys), attempts=2)
    data["pass"] = all(bool(data.get(k, True)) for k in keys) and float(data.get("score", 0)) >= 7
    return data


VIDEO_QC_SPEC = """{
  "watched": true/false,         // bạn đã mở được clip.mp4: xem chuyển động thật và nghe tiếng (false nếu không mở được)
  "face_stable": true/false,     // mặt KOL giữ nguyên suốt clip (bỏ qua nếu giấu mặt → true)
  "product_stable": true/false,  // sản phẩm không đổi màu/hoạ tiết/hình dạng trong clip
  "anatomy_ok": true/false,      // không tay/chân/ngón biến dạng, không người tan chảy
  "motion_ok": true/false,       // chuyển động đúng ý prompt, không đứng im cả clip, không giật cục
  "end_frame_ok": true/false,    // khung cuối rõ nét, thấy mặt + sản phẩm (để nối cảnh sau)
  "dialogue_ok": true/false,     // lời nói đúng yêu cầu âm thanh (xem mục ÂM THANH)
  "audio_ok": true/false,        // tiếng rõ, không méo, không nhạc nền (trừ khi prompt tự yêu cầu nhạc)
  "music": true/false,           // clip có nhạc nền / giai điệu (true) hay chỉ tiếng môi trường, lời nói (false)
  "transcript": "nguyên văn lời nói nghe được (tiếng gốc), rỗng nếu không ai nói; không ghi chú thích như [nhạc nền]",
  "score": 0-10,
  "issues": "lỗi cụ thể (tiếng Việt), rỗng nếu không có",
  "fix": "1 câu tiếng Anh thêm vào prompt chuyển động để sửa (rỗng nếu đạt)"
}"""

FRAMES_QC_SPEC = """{
  "face_stable": true/false,     // mặt KOL giữ nguyên suốt các khung (bỏ qua nếu giấu mặt → true)
  "product_stable": true/false,  // sản phẩm không đổi màu/hoạ tiết/hình dạng giữa các khung
  "anatomy_ok": true/false,      // không tay/chân/ngón biến dạng, không người tan chảy
  "motion_ok": true/false,       // chuyển động đúng ý prompt, không đứng im cả clip, không giật cục
  "end_frame_ok": true/false,    // khung cuối rõ nét, thấy mặt + sản phẩm (để nối cảnh sau)
  "score": 0-10,
  "issues": "lỗi cụ thể (tiếng Việt), rỗng nếu không có",
  "fix": "1 câu tiếng Anh thêm vào prompt chuyển động để sửa (rỗng nếu đạt)"
}"""

FRAME_KEYS = ("face_stable", "product_stable", "anatomy_ok", "motion_ok", "end_frame_ok")
AUDIO_KEYS = ("dialogue_ok", "audio_ok")
NOT_HEARD = "Chưa nghe được tiếng: AI không xem được video, chỉ chấm theo khung hình."


def audio_brief(dialogue: str | None, audio_mode: str) -> str:
    """`dialogue=None`: luồng không có storyboard (Muse tự nghĩ lời) — thoại tự do, không bắt im lặng."""
    if audio_mode == "off":
        want = "TẮT TIẾNG: không ai được nói; clip câm hoặc chỉ tiếng môi trường nhỏ."
    elif audio_mode == "nodialogue":
        want = "KHÔNG THOẠI: không ai được nói, không thuyết minh, không nhạc nền; chỉ tiếng môi trường và tiếng động tự nhiên."
    elif dialogue is None:
        want = ("THOẠI TỰ DO: luồng này không có kịch bản thoại cho từng clip, nhân vật nói lời gì cũng được. "
                "Chỉ chấm: có người nói thì câu không bị cắt ở cuối clip, giọng rõ; nhạc nền lấn giọng là sai. "
                "Không ai nói cũng đúng.")
    elif dialogue.strip():
        want = (f"CÓ THOẠI: nhân vật phải nói ĐÚNG NGUYÊN VĂN «{dialogue.strip()}» — đủ câu, không thêm bớt, "
                "không bị cắt ở cuối clip, khẩu hình khớp tương đối. Nhạc nền lấn giọng là sai.")
    else:
        want = "CÓ THOẠI nhưng clip này không có câu nào: không ai được nói. Nhạc nền lấn tiếng là sai."
    music = "Nhạc nền: clip không được có nhạc (nhạc ghép ở Hậu kỳ), trừ khi prompt tự yêu cầu nhạc."
    return f"## ÂM THANH (chế độ `{audio_mode}`)\n{want}\n{music}"


def validate_video_qc(data: dict) -> list[str]:
    problems = validate_qc(data, ("watched",) + FRAME_KEYS + AUDIO_KEYS)
    if not isinstance(data.get("transcript"), str):
        problems.append("transcript phải là chuỗi (rỗng nếu không ai nói)")
    return problems


async def qc_video(sheet: Path, refs: dict[str, Path], video_prompt: str, faceless: bool,
                   complaint: str = "", model: str | None = None, *, clip: Path | None = None,
                   dialogue: str | None = None, audio_mode: str = "on") -> dict:
    """QC một clip: AI xem `clip.mp4` thật (chuyển động + tiếng); không xem được thì chấm bằng contact sheet."""
    names = "\n".join(f"- `{k}`" for k in refs)
    models = [model] if model else None

    def prompt(watch: bool) -> str:
        if watch:
            what = ("`clip.mp4` là clip cần chấm: MỞ VÀ XEM HẾT video, NGHE tiếng, chép lại lời nói nghe được. "
                    "`frames.jpg` là 6 khung lấy đều từ clip (trái → phải, trên → dưới), chỉ để đối chiếu.")
            audio, spec = "\n" + audio_brief(dialogue, audio_mode) + "\n", VIDEO_QC_SPEC
        else:
            what = ("`frames.jpg` là các khung hình lấy đều theo thời gian của 1 clip (đọc trái → phải, trên → dưới; "
                    "khung cuối cùng là khung kết thúc).")
            audio, spec = "", FRAMES_QC_SPEC
        return f"""{qc_rubric()}

# NHIỆM VỤ: KIỂM TRA VIDEO

{what}
So với ảnh tham chiếu:
{names}

Prompt chuyển động đã dùng:
«{video_prompt}»
{audio}
{'Đây là cảnh GIẤU MẶT: mặt KHÔNG được xuất hiện.' if faceless else ''}
{must_fix_block(complaint)}
Trả về DUY NHẤT một khối ```json:
{spec}"""

    data = None
    if clip is not None:
        try:
            data = await ask_json(prompt(True), {**refs, "frames.jpg": sheet, "clip.mp4": clip},
                                  validate_video_qc, attempts=1, models=models)
        except DirectorError:
            data = None
        if data is not None and not data["watched"]:
            data = None
        if data is not None and audio_mode in ("nodialogue", "off") and spoken_syllables(data["transcript"]):
            data["dialogue_ok"] = False
        if data is not None and data.get("music") is True and not asks_for_music(video_prompt):
            data["audio_ok"] = False
    if data is None:
        data = await ask_json(prompt(False), {**refs, "frames.jpg": sheet}, lambda d: validate_qc(d, FRAME_KEYS),
                              attempts=2, models=models)
        issues = str(data.get("issues") or "").strip()
        data.update(watched=False, dialogue_ok=True, audio_ok=True, transcript="",
                    issues=f"{issues} · {NOT_HEARD}" if issues else NOT_HEARD)
    data["pass"] = all(bool(data.get(k, True)) for k in FRAME_KEYS + AUDIO_KEYS) and float(data.get("score", 0)) >= 7
    return data


# ─── Chạy lại theo góp ý của người dùng ──────────────────────────────────────

REPLAN_SPEC = """{
  "diagnosis": "chẩn đoán tiếng Việt: chính xác cái gì sai trong ảnh/video hiện tại và NGUYÊN NHÂN từ prompt (2-4 câu)",
  "redo": "image | video",
  "keyframe_prompt": "prompt ảnh mới (chỉ khi redo=image; giữ nguyên nếu không đổi)",
  "video_prompt": "prompt chuyển động mới (luôn trả bản đầy đủ)",
  "dialogue": "thoại mới hoặc giữ nguyên",
  "end_state": "trạng thái khung cuối (giữ nguyên nếu cảnh sau vẫn nối được)",
  "changes": "liệt kê ngắn những thay đổi đã làm trong prompt (tiếng Việt)"
}"""


def history_block(s: dict) -> str:
    h = s.get("history") or []
    if not h:
        return ""
    lines = "\n".join(f"  - Lần {i + 1}: người dùng chê «{x.get('feedback') or '-'}» → đã sửa: {x.get('changes') or '-'}"
                      for i, x in enumerate(h))
    return ("- CÁC LẦN SỬA TRƯỚC (kết quả hiện tại là sau những lần này — cách cũ CHƯA hiệu quả, phải đổi cách tiếp cận "
            "mạnh hơn: đổi tư thế/khung hình để chi tiết lộ rõ, đặt chi tiết quan trọng lên đầu prompt, bỏ bớt chi tiết phụ):\n"
            + lines)


def build_replan_prompt(skill: dict, storyboard: dict, scenes: list[dict], idx: int, feedback: str,
                        files: list[tuple[str, str]], target: str, duration: int, sensitive: bool = False) -> str:
    s = scenes[idx]
    others = "\n".join(
        f"- Cảnh {i + 1} [{x['transition']}] mục đích: {x['purpose']} | kết thúc: {x.get('end_state', '')}"
        for i, x in enumerate(scenes))
    can_image = s["transition"] in ("start", "match_cut")
    flist = "\n".join(f"- `{n}`: {role}" for n, role in files)
    group = (f"- Chế độ nhạy cảm BẬT · nhóm sản phẩm: {storyboard.get('sensitive_group') or 'none'} — "
             "giữ đúng luật nhóm này khi viết lại.\n" if sensitive else "")
    return f"""{handbook(sensitive, group=storyboard.get('sensitive_group'))}

---

{skill['body']}

---

# NHIỆM VỤ: SỬA CẢNH {idx + 1} THEO GÓP Ý CỦA NGƯỜI DÙNG

Người dùng đã xem cảnh {idx + 1} và KHÔNG ưng. Góp ý của họ:
«{feedback.strip() or '(không ghi cụ thể — tự tìm lỗi rõ nhất trong ảnh/video hiện tại)'}»

Việc của bạn: mở và xem KỸ các file bên dưới, tìm đúng lỗi người dùng nói (và lỗi rõ ràng khác nếu có), hiểu NGUYÊN NHÂN
trong prompt hiện tại (mơ hồ? quá nhiều hành động? thiếu chi tiết sản phẩm? camera sai? thoại dài?), rồi viết lại prompt
để sửa ĐÚNG chỗ đó. Giữ nguyên mọi thứ người dùng không chê. Không viết chung chung kiểu "better quality".

File để xem:
{flist}

Bối cảnh kịch bản:
- KOL: {storyboard.get('kol_bible', '')}
- Sản phẩm: {storyboard.get('product_bible', '')}
- Bối cảnh: {storyboard.get('setting', '')}
- Hồ sơ và phụ thuộc cảnh (giữ ID/tham chiếu trừ khi user yêu cầu đổi): {json.dumps(storyboard.get('continuity', {}), ensure_ascii=False)}
Các cảnh:
{others}

Cảnh {idx + 1} hiện tại:
- transition: {s['transition']}
- keyframe_prompt: «{s.get('keyframe_prompt', '')}»
- video_prompt: «{s['video_prompt']}»
- dialogue: «{s.get('dialogue', '')}»  (tối đa {syllable_budget(duration)} âm tiết)
- end_state: «{s.get('end_state', '')}»
- Kết quả AI kiểm tra trước đó: ảnh {s.get('qc_image') or '-'} · video {s.get('qc_video') or '-'}
{history_block(s)}
Quy định:
- {'redo có thể là "image" (lỗi nằm ở ảnh khung đầu: sai mặt, sai sản phẩm, sai bối cảnh/khung hình) hoặc "video" (lỗi ở chuyển động, thoại, biến dạng trong lúc chuyển động).' if can_image else 'Cảnh này nối từ khung cuối của cảnh trước nên KHÔNG tạo lại ảnh được → redo PHẢI là "video". Nếu lỗi nằm ở khung đầu, nói rõ trong diagnosis là cần sửa cảnh trước.'}
- Người dùng chọn: {'để AI tự quyết' if target == 'auto' else 'làm lại ' + ('ẢNH khung đầu' if target == 'image' else 'VIDEO')}.
- {'video_prompt phải bắt đầu đúng trạng thái kết thúc của cảnh trước.' if idx > 0 and s['transition'] == 'continue' else ''}
- Nếu cảnh sau nối tiếp cảnh này, cố giữ end_state tương thích.
{group}
Trả về DUY NHẤT một khối ```json:
{REPLAN_SPEC}
"""


def validate_replan(d: dict, transition: str, duration: int, sensitive: bool = False,
                    group: str | None = None) -> list[str]:
    errs = []
    if d.get("redo") not in ("image", "video"):
        errs.append("redo phải là 'image' hoặc 'video'")
    if d.get("redo") == "image" and transition == "continue":
        errs.append("cảnh continue không tạo lại ảnh được — redo phải là 'video'")
    if d.get("redo") == "image" and len(d.get("keyframe_prompt") or "") < 80:
        errs.append("redo=image cần keyframe_prompt đầy đủ")
    if len(d.get("video_prompt") or "") < 60:
        errs.append("video_prompt quá ngắn")
    elif sensitive and (bad := refusal_words(str(d.get("video_prompt")), group=group)):
        errs.append(f"video_prompt có từ khiến Muse từ chối: {', '.join(bad)} — {refusal_hint(group)}")
    if not d.get("diagnosis"):
        errs.append("thiếu diagnosis")
    syl = count_syllables(d.get("dialogue"))
    if syl > syllable_budget(duration):
        errs.append(f"thoại {syl} âm tiết > {syllable_budget(duration)}")
    return errs


async def replan(skill_id: str, storyboard: dict, scenes: list[dict], idx: int, feedback: str,
                 files: dict[str, tuple[str, Path]], target: str, duration: int, sensitive: bool = False) -> dict:
    """files: tên file → (vai trò, đường dẫn)."""
    skill = get_skill(skill_id)
    prompt = build_replan_prompt(skill, storyboard, scenes, idx, feedback,
                                 [(n, r) for n, (r, _) in files.items()], target, duration, sensitive)
    tr = scenes[idx]["transition"]
    group = storyboard.get("sensitive_group")
    d = await ask_json(prompt, {n: p for n, (_, p) in files.items()},
                       lambda x: validate_replan(x, tr, duration, sensitive, group))
    if target in ("image", "video") and not (target == "image" and tr == "continue"):
        d["redo"] = target
    return d
