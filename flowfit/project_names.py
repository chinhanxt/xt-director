"""Short display names without changing existing user-entered project names."""
import re


def short_title(value: str, limit: int = 48, words: int = 8) -> str:
    text = re.sub(r"\s+", " ", value or "").strip(" .,:;–—-")
    text = re.sub(r"^(?:tạo|làm|dựng)\s+(?:một\s+)?video\s+", "", text, flags=re.I)
    text = re.sub(r"^video\s+", "", text, flags=re.I)
    text = re.split(r"[\n.!?]|\s+(?:theo ảnh|với người mẫu|với nhân vật|giữ đúng|dùng ảnh)\b", text, maxsplit=1, flags=re.I)[0]
    result = []
    for word in text.split()[:words]:
        if len(" ".join([*result, word])) > limit:
            break
        result.append(word)
    return " ".join(result).strip(" .,:;–—-") or "Dự án mới"


def display_name(batch: dict) -> str:
    original = batch.get("name") or ""
    if batch.get("auto_name") is False and original:
        return original
    automatic = batch.get("auto_name", bool(batch.get("agent_session_id")))
    automatic = automatic or bool(re.match(r"^(?:E2E\b|Lô\s+\d)", original, re.I))
    long_name = len(original) > 48 or len(original.split()) > 8
    if original and not automatic and not long_name:
        return original
    videos = batch.get("videos", [])
    storyboard = next((v.get("storyboard") for v in videos if v.get("storyboard")), {})
    product = storyboard.get("product_name_vi") or next((v.get("product", {}).get("name") for v in videos if v.get("product", {}).get("name")), "")
    source = product or storyboard.get("title") or original or batch.get("prompt") or "Dự án mới"
    name = short_title(source)
    if len(videos) > 1:
        suffix = f" · {len(videos)} sản phẩm"
        name = short_title(name, limit=48-len(suffix), words=6) + suffix
    return name
