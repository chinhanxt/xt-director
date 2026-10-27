#!/usr/bin/env python3
import json, os, sys, time
folder = os.environ["FAKE_AGY_DIR"]
prompt = sys.argv[sys.argv.index("-p") + 1]
start = time.time()
time.sleep(0.8)
kind = "script" if "Chỉ in ra các dòng prompt" in prompt else "storyboard"
gd = sys.argv[sys.argv.index("--gemini_dir") + 1] if "--gemini_dir" in sys.argv else None
with open(os.path.join(folder, "calls.jsonl"), "a") as f:
    f.write(json.dumps({"kind": kind, "start": start, "end": time.time(), "gemini_dir": gd,
                        "cwd": os.getcwd(), "files": sorted(os.listdir("."))}) + "\n")
if kind == "script":
    resp = "Cận mặt KOL cầm son\nTô son, mím môi"
else:
    clip = lambda n: {"purpose": f"mục đích {n}", "transition": "continue",
        "video_prompt": f"Clip {n}: the model in reference image 1 turns slowly to show the dress from reference image 2.",
        "dialogue": "Chiếc váy này mặc đi chơi rất xinh", "end_state": f"clip {n} ends with a medium shot"}
    resp = "```json\n" + json.dumps({"kol_bible": "Vietnamese woman", "product_bible": "red dress",
        "product_name_vi": "váy đỏ", "setting": "apartment", "title": "Váy", "caption": "Váy #vay",
        "scenes": [clip(1), clip(2)]}, ensure_ascii=False) + "\n```"
print(json.dumps({"status": "SUCCESS", "response": resp}))
