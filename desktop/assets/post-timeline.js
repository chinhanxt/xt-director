"use strict";
/* Chế độ Hiện của tab Hậu kỳ (#87): timeline 5 track vẽ từ edit.json, xem trước 9:16 bằng <hyperframes-player> (#107),
   con trỏ agent diễn từng sự kiện `op` theo thứ tự rev, sửa tay gửi POST /ops (mockup docs/mockups/hau-ky-agent.html). */
(() => {
  const FPS = 24; // khớp post_render.timeline: 24 fps, mối hòa 0,25 s, nối liền bớt 1 khung
  const XFADE = 0.25;
  // post_edit.JOIN_DUR (#120): giây chồng hình mặc định của từng kiểu nối; cut / lien không chồng
  const JOIN_DUR = { fade: XFADE, blur: 0.35, "fade-through": 0.5, flash: 0.4, "light-leak": 0.6, whip: 0.3, iris: 0.5, zoom: 0.5,
    push: 0.4, slide: 0.45, wipe: 0.4, mask: 0.5, morph: 0.5, glitch: 0.3, spin: 0.5, // #141: 7 kiểu nối mới
    dissolve: 0.4, fadeblack: 0.5, slideleft: 0.4, smoothleft: 0.4, circleopen: 0.5 }; // #229: kiểu ffmpeg xfade (ghép nhanh)
  const overlap = (j) => (j && JOIN_DUR[j.type] != null ? (j.dur ?? JOIN_DUR[j.type]) : 0);
  const MIN_KEEP = 0.2; // post_edit.MIN_KEEP: clip sau khi cắt còn ít nhất chừng này giây
  const EPS = 1e-3;
  const frame = (t) => Math.round(t * FPS) / FPS;
  const r3 = (t) => Math.round(t * 1000) / 1000;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const frac = (x) => x - Math.floor(x);
  const rnd = (seed) => frac(Math.sin(seed * 12.9898 + 78.233) * 43758.5453);

  // Độ dài clip trên timeline như clip_fx.span (#92): đoạn chậm dài ra 1/rate, dừng hình thêm dur giây.
  function clipSpan(c, cin) {
    let d = c.out - cin;
    const s = c.speed;
    if (s) d += Math.max(0, Math.min(c.out, s.t1) - Math.max(cin, s.t0)) * (1 / s.rate - 1);
    const f = c.freeze;
    if (f && cin <= f.t && f.t < c.out) d += f.dur;
    return d;
  }

  // Mốc bắt đầu từng clip trên video ghép, như post_edit.starts / post_render.timeline.
  function layout(edit) {
    const list = (edit && edit.clips) || [];
    const raw = [null, ...((edit && edit.joins) || [])];
    const joins = raw.map((j) => (j ? j.type : "cut"));
    const clips = [];
    let end = 0;
    list.forEach((c, i) => {
      const cin = c.in || 0;
      let d = clipSpan(c, cin);
      const t0 = i === 0 ? 0 : end - overlap(raw[i]);
      if (i > 0 && joins[i] === "lien") d -= 1 / FPS;
      clips.push({ i, t0, t1: t0 + d, src: c.src, in: cin, out: c.out, dur: c.dur || c.out, join: joins[i] });
      end = t0 + d;
    });
    const spans = ["captions", "texts", "fx", "overlays"].flatMap((k) => ((edit && edit[k]) || []).map((x) => x.t1));
    return { clips, total: Math.max(end, 0, ...spans) };
  }

  // #143: hàng timeline theo edit.tracks: chữ → phụ đề → video chồng → video → hiệu ứng → âm thanh (như mockup CapCut)
  const KIND_ROW = { text: "txt", overlay: "ov", video: "vid", audio: "au", fx: "fx" };
  // #154: như post_edit.default_tracks: hiệu ứng một track riêng, nhạc nền và hiệu ứng âm thanh hai track riêng
  const DEFAULT_TRACKS = [{ id: "text-1", kind: "text", name: "Chữ" }, { id: "video", kind: "video", name: "Video" }, { id: "fx-1", kind: "fx", name: "Hiệu ứng" },
    { id: "audio-1", kind: "audio", name: "Nhạc" }, { id: "audio-2", kind: "audio", name: "Hiệu ứng âm thanh" }];
  function rowsOf(edit) {
    const tracks = edit && edit.tracks && edit.tracks.length ? edit.tracks : DEFAULT_TRACKS;
    const of = (kind) => tracks.filter((t) => t.kind === kind).map((t) => ({ k: KIND_ROW[kind], tid: t.id, name: t.name || t.id, t }));
    const ov = of("overlay");
    if (!ov.length && edit && (edit.broll || []).length) ov.push({ k: "ov", name: "B-roll" }); // #92 B-roll phủ khung, chưa có track video chồng
    const fx = of("fx");
    return [...of("text"), { k: "cap", name: "Phụ đề" }, ...ov, ...of("video"), ...(fx.length ? fx : [{ k: "fx", name: "Hiệu ứng" }]), ...of("audio")];
  }

  // #154: dòng con của các khối trùng giờ trên cùng một hàng (như CapCut), khớp post_hf.lanes. items [{t0, t1, lane?}]
  // → {lane: [số dòng của từng khối], n: số dòng}. #175: khối có lane (kéo tay tới) vào đúng dòng đó nếu không trùng giờ
  // khối đã ở đó; còn lại xếp theo (t0, thứ tự) vào dòng đầu tiên trống suốt [t0, t1]. Dòng trống ở giữa gọn đi.
  function lanes(items) {
    const order = items.map((it, j) => j).sort((a, b) => items[a].t0 - items[b].t0 || a - b);
    const rows = [];
    const free = (k, it) => (rows[k] || []).every(([a, b]) => it.t1 <= a + EPS || it.t0 >= b - EPS);
    const put = (k, j) => ((rows[k] || (rows[k] = [])).push([items[j].t0, items[j].t1]), (lane[j] = k));
    const lane = new Array(items.length).fill(0);
    const rest = [];
    for (const j of order) {
      const pin = items[j].lane;
      if (pin != null && pin >= 0 && free(pin, items[j])) put(pin, j);
      else rest.push(j);
    }
    for (const j of rest) {
      let k = 0;
      while (!free(k, items[j])) k++;
      put(k, j);
    }
    const used = [...new Set(lane)].sort((a, b) => a - b);
    return { lane: lane.map((k) => used.indexOf(k)), n: Math.max(1, used.length) };
  }

  // #154: kéo khối xuống hàng trống cuối nhóm → thêm track mới cùng loại rồi chuyển khối sang (như CapCut). id track mới
  // đặt như post_edit track.add: <kind>-<số lớn nhất + 1>. Track cũ hết khối (không phải track đầu / mặc định) thì gọn đi.
  const ROW_KIND = { txt: "text", fx: "fx", ov: "overlay", au: "audio" };
  const KEEP_TRACKS = ["text-1", "fx-1", "audio-1", "audio-2", "overlay-1", "video"];
  function newTrackId(edit, kind) {
    const n = Math.max(0, ...((edit && edit.tracks) || []).filter((t) => t.kind === kind && /-\d+$/.test(t.id)).map((t) => Number(t.id.split("-").pop())));
    return `${kind}-${n + 1}`;
  }
  function emptied(edit, k, tid, index) {
    if (!tid || KEEP_TRACKS.includes(tid)) return false;
    const key = { txt: "texts", fx: "fx", ov: "overlays", au: "sounds" }[k];
    return !((edit && edit[key]) || []).some((it, i) => i !== index && it.track === tid);
  }

  // #154: tên tiếng Việt của khối hiệu ứng / mục tiếng từ library.json (thư viện đã tải), không có thì id thô
  function libName(items, key, kind) {
    const it = (items || []).find((x) => (kind === "fx" ? x.tab === "hieu-ung" && x.block === key : x.tab === "am-thanh" && x.preview === key));
    return it ? it.name : "";
  }

  // Khối tiếng trên timeline: {i, tid, t0, t1, in, len, loop}. Nhạc lặp kéo tới hết video; whoosh bám chỗ nối (anchor
  // cuts) vẽ ở mỗi chỗ nối, kết thúc ngay chỗ nối như audio_bed.plan; chime bám CTA vẽ sau phụ đề cuối (ước lượng).
  function soundBlocks(edit) {
    const L = layout(edit);
    const out = [];
    const caps = (edit && edit.captions) || [];
    ((edit && edit.sounds) || []).forEach((s, i) => {
      const cin = s.in || 0;
      const own = Math.max(0.05, (s.out ?? (s.dur || 1)) - cin);
      const at = (t0) => {
        const len = s.loop ? Math.max(L.total - t0, 0.1) : own;
        out.push({ i, tid: s.track, t0, t1: t0 + len, in: cin, len, loop: Boolean(s.loop) });
      };
      if (s.anchor === "cuts") {
        L.clips.slice(1).forEach((c) => {
          const j = (edit.joins || [])[c.i - 1];
          const cut = c.t0 + (j && j.type === "fade" ? overlap(j) / 2 : 0);
          at(Math.max(0, cut - own + 0.03));
        });
      } else if (s.anchor === "cta") {
        const end = caps.length ? caps[caps.length - 1].t1 + 0.1 : L.total - 1.5;
        at(Math.max(0, Math.min(end, L.total - 0.6)));
      } else at(s.t0 || 0);
    });
    return out;
  }

  // Sóng âm thật (#143): peaks = {dur, peaks[0..1]} của cả file (GET /api/post/peaks); một vạch mỗi 3 px cho đoạn
  // in … in+len, lặp thì quấn vòng.
  function peakBars(p, seg, width) {
    const n = Math.max(1, Math.floor(width / 3));
    const N = p.peaks.length;
    return Array.from({ length: n }, (_, j) => {
      let t = seg.in + (j / n) * seg.len;
      if (seg.loop && p.dur > 0) t %= p.dur;
      return t >= p.dur ? 0 : p.peaks[Math.min(N - 1, Math.floor((t / p.dur) * N))] || 0;
    });
  }

  function activeAt(edit, t) {
    const L = layout(edit);
    let clip = null;
    for (const c of L.clips) if (t >= c.t0 - EPS && t < c.t1) clip = c; // mối hòa: clip sau thắng
    if (!clip && L.clips.length && t >= L.clips[L.clips.length - 1].t0) clip = L.clips[L.clips.length - 1];
    const caption = ((edit && edit.captions) || []).find((c) => t >= c.t0 && t < c.t1) || null;
    const word = caption ? (caption.words || []).find((w) => t >= w.t0 && t < w.t1) || null : null;
    const texts = ((edit && edit.texts) || []).filter((x) => t >= x.t0 && t < x.t1);
    return { clip, local: clip ? Math.min(clip.out, clip.in + (t - clip.t0)) : 0, caption, word, texts };
  }

  const escHtml = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

  // Sự kiện `op` → con trỏ diễn động tác gì, ở đâu (track · index · mốc giờ), so trạng thái trước / sau.
  function intent(prev, next, op) {
    const P = prev || {};
    const N = next || {};
    const name = (op && op.op) || "";
    const LP = layout(P);
    const LN = layout(N);
    const label = (x) => (x && (x.text ?? x.block ?? x.name)) || "";
    const span = (a, b, track, index) => {
      if (!b) return { track, index, action: "remove" };
      if (!a) return { track, index, action: "drop", at: b.t0, to: b.t1, text: label(b) };
      const moved = Math.abs(a.t0 - b.t0) > EPS;
      if (moved && Math.abs(a.t1 - a.t0 - (b.t1 - b.t0)) < EPS) return { track, index, action: "move", from: a.t0, to: b.t0 };
      if (Math.abs(a.t1 - b.t1) > EPS) return { track, index, action: "edge-r", from: a.t1, to: b.t1 };
      if (moved) return { track, index, action: "edge-l", from: a.t0, to: b.t0 };
      if (label(a) !== label(b)) return { track, index, action: "type", text: label(b) };
      return { track, index, action: "click" };
    };
    const list = (track, key, i) => span((P[key] || [])[i], (N[key] || [])[i], track, i);
    switch (name) {
      case "caption.set":
      case "caption.from_words": {
        const a = P.captions || [];
        const b = N.captions || [];
        const same = (x, y) => x && y && Math.abs(x.t0 - y.t0) < EPS && Math.abs(x.t1 - y.t1) < EPS && x.text === y.text;
        let i = b.findIndex((c, k) => !same(a[k], c));
        if (i < 0) i = b.length < a.length ? b.length : -1;
        if (i < 0) return { track: "cap", index: -1, action: "click" };
        if (a.length !== b.length) return b.length > a.length ? { track: "cap", index: i, action: "drop", at: b[i].t0, to: b[i].t1, text: b[i].text } : { track: "cap", index: i, action: "remove" };
        return span(a[i], b[i], "cap", i);
      }
      case "caption.style":
        return { track: "cap", index: -1, action: "click" };
      case "text.add":
        return list("txt", "texts", (N.texts || []).length - 1);
      case "text.update":
      case "text.remove":
        return list("txt", "texts", op.index);
      case "fx.add":
        return list("fx", "fx", (N.fx || []).length - 1);
      case "fx.update":
      case "fx.remove":
        return list("fx", "fx", op.index);
      case "clip.trim": {
        const a = LP.clips[op.index];
        const b = LN.clips[op.index];
        if (!a || !b) return { track: "vid", index: op.index, action: "click" };
        if (Math.abs(a.out - b.out) > EPS) return { track: "vid", index: op.index, action: "edge-r", from: a.t1, to: a.t1 + (b.out - a.out) };
        return { track: "vid", index: op.index, action: "edge-l", from: a.t0, to: a.t0 + (b.in - a.in) };
      }
      case "clip.move":
        return { track: "vid", index: op.index, action: "move", from: (LP.clips[op.index] || {}).t0 || 0, to: (LN.clips[op.to] || {}).t0 || 0 };
      case "clip.add": {
        const i = op.at ?? LN.clips.length - 1;
        const c = LN.clips[i] || { t0: 0, t1: 0 };
        return { track: "vid", index: i, action: "drop", at: c.t0, to: c.t1 };
      }
      case "clip.split":
      case "clip.cut_ranges": {
        const a = LP.clips[op.index] || { t0: 0, in: 0 };
        const t = name === "clip.split" ? op.t : op.ranges[0][0];
        return { track: "vid", index: op.index, action: "cut", at: a.t0 + (t - a.in) };
      }
      case "clip.remove":
        return { track: "vid", index: op.index, action: "remove" };
      case "join.set":
        return { track: "join", index: op.index, action: "click" };
      case "audio.set":
        return { track: "au", index: -1, action: "click" };
      case "audio.add":
      case "audio.update":
      case "audio.remove": {
        const i = name === "audio.add" ? (N.sounds || []).length - 1 : op.index;
        const a = soundBlocks(P).find((b) => b.i === i);
        const b = name === "audio.remove" ? null : soundBlocks(N).find((x) => x.i === i);
        const sp = span(a && { ...a, name: (P.sounds || [])[i]?.name }, b && { ...b, name: (N.sounds || [])[i]?.name }, "au", i);
        return { ...sp, tid: (b || a || {}).tid };
      }
      case "overlay.add":
        return list("ov", "overlays", (N.overlays || []).length - 1);
      case "overlay.update":
      case "overlay.remove":
        return list("ov", "overlays", op.index);
      case "track.add":
        return { track: "btn", btn: "#btnTlAddTrack", index: -1, action: "click" };
      case "track.set":
      case "track.remove":
        return { track: "lbl", tid: op.id, index: -1, action: "click" };
      case "undo":
        return { track: "btn", index: -1, action: "click" };
      default:
        return { track: "vid", index: -1, action: "click" };
    }
  }

  // Sửa tay → thao tác gửi server + bản dựng dự kiến để vẽ ngay (server trả trạng thái thật qua stream).
  // ch: {track: cap|txt|fx|vid, index, t0?, t1?, text?, remove?, to?, split?}
  function manual(edit, ch) {
    const E = clone(edit);
    const i = ch.index;
    const T = (t) => r3(frame(Math.max(0, t)));
    const spanEdit = (x) => {
      if (ch.t0 != null && ch.t1 != null && Math.abs(ch.t1 - ch.t0 - (x.t1 - x.t0)) < EPS) {
        const d = T(ch.t0) - x.t0; // kéo cả khối: chữ karaoke dời theo
        (x.words || []).forEach((w) => ((w.t0 = r3(w.t0 + d)), (w.t1 = r3(w.t1 + d))));
      }
      if (ch.t0 != null) x.t0 = T(ch.t0);
      if (ch.t1 != null) x.t1 = T(ch.t1);
      if (x.t1 <= x.t0) x.t1 = r3(x.t0 + 1 / FPS);
    };
    if (ch.track === "cap") {
      const caps = E.captions || (E.captions = []);
      if (ch.remove) caps.splice(i, 1);
      else {
        spanEdit(caps[i]);
        if (ch.text != null) (caps[i].text = ch.text), (caps[i].words = []); // chữ mới không còn khớp mốc từng chữ
      }
      return { op: { op: "caption.set", captions: clone(caps) }, edit: E };
    }
    if (ch.track === "txt" || ch.track === "fx" || ch.track === "ov") {
      const key = { txt: "texts", fx: "fx", ov: "overlays" }[ch.track];
      const kind = { txt: "text", fx: "fx", ov: "overlay" }[ch.track];
      const items = E[key] || (E[key] = []);
      if (ch.remove) return items.splice(i, 1), { op: { op: `${kind}.remove`, index: i }, edit: E };
      const before = { ...items[i] };
      spanEdit(items[i]);
      const op = { op: `${kind}.update`, index: i };
      if (items[i].t0 !== before.t0) op.t0 = items[i].t0;
      if (items[i].t1 !== before.t1) op.t1 = items[i].t1;
      if (ch.text != null) op.text = items[i].text = ch.text;
      if (ch.tid && ch.tid !== items[i].track) op.track = items[i].track = ch.tid; // kéo sang track khác cùng loại
      if (ch.lane != null && ch.lane !== items[i].lane) op.lane = items[i].lane = ch.lane; // #175: giữ hàng con đã kéo tới
      if (ch.set) Object.assign(op, ch.set), Object.assign(items[i], ch.set);
      return { op, edit: E };
    }
    if (ch.track === "au") return manualSound(E, ch, T);
    if (ch.track === "br") return (E.broll || []).splice(i, 1), { op: { op: "broll.remove", index: i }, edit: E }; // #92: chỉ xoá
    // video
    const clips = E.clips || [];
    const joins = E.joins || (E.joins = []);
    const L = layout(edit).clips[i];
    if (ch.remove) {
      clips.splice(i, 1);
      if (joins.length) joins.splice(Math.max(i - 1, 0), 1);
      return { op: { op: "clip.remove", index: i }, edit: E };
    }
    if (ch.to != null) {
      clips.splice(ch.to, 0, clips.splice(i, 1)[0]);
      return { op: { op: "clip.move", index: i, to: ch.to }, edit: E };
    }
    const c = clips[i];
    if (ch.split != null) {
      const t = r3(clamp(L.in + (ch.split - L.t0), c.in + MIN_KEEP, c.out - MIN_KEEP));
      clips.splice(i + 1, 0, { ...c, in: t });
      c.out = t;
      joins.splice(i, 0, { type: "lien" });
      return { op: { op: "clip.split", index: i, t }, edit: E };
    }
    if (ch.t1 != null) {
      c.out = r3(clamp(frame(L.out + (ch.t1 - L.t1)), c.in + MIN_KEEP, c.dur || c.out)); // hút khung trên file gốc
      return { op: { op: "clip.trim", index: i, out: c.out }, edit: E };
    }
    c.in = r3(clamp(frame(L.in + (ch.t0 - L.t0)), 0, c.out - MIN_KEEP));
    return { op: { op: "clip.trim", index: i, in: c.in }, edit: E };
  }

  // Khối tiếng (#143) → audio.update / audio.remove. ch.base = {t0, t1} của khối đang kéo (whoosh bám chỗ nối vẽ nhiều
  // khối cho một mục); kéo cả khối = dời t0 (thôi bám), mép phải = out (nhạc lặp thì thôi lặp), mép trái = t0 + in cùng dời.
  function manualSound(E, ch, T) {
    const i = ch.index;
    const S = E.sounds || (E.sounds = []);
    if (ch.remove) return S.splice(i, 1), { op: { op: "audio.remove", index: i }, edit: E };
    const s = S[i];
    const blk = ch.base || soundBlocks(E).find((b) => b.i === i) || { t0: s.t0 || 0, t1: (s.t0 || 0) + 1 };
    const op = { op: "audio.update", index: i };
    const cin = s.in || 0;
    const room = s.dur ? s.dur - cin : Infinity; // còn bao nhiêu giây tiếng sau điểm vào
    if (ch.t0 != null && ch.t1 != null && Math.abs(ch.t1 - ch.t0 - (blk.t1 - blk.t0)) < EPS) {
      const t0 = T(ch.t0);
      if (Math.abs(t0 - blk.t0) > EPS || s.anchor) (op.t0 = s.t0 = t0), (s.anchor = "");
    } else if (ch.t1 != null) {
      const len = r3(clamp(T(ch.t1) - blk.t0, 0.05, room));
      op.out = s.out = r3(cin + len);
      if (s.loop) op.loop = s.loop = false;
    } else if (ch.t0 != null) {
      const d = clamp(T(ch.t0) - blk.t0, -cin, blk.t1 - blk.t0 - 0.05);
      op.t0 = s.t0 = r3(blk.t0 + d);
      op.in = s.in = r3(cin + d);
      s.anchor = "";
    }
    if (ch.tid && ch.tid !== s.track) op.track = s.track = ch.tid;
    if (ch.lane != null && ch.lane !== s.lane) op.lane = s.lane = ch.lane; // #175
    if (ch.set) Object.assign(op, ch.set), Object.assign(s, ch.set);
    return { op, edit: E };
  }

  // Con trỏ như người thật: cong nhẹ (Bézier bậc hai lệch 3–8% quãng đường), thời gian theo luật Fitts,
  // vượt đích 2–4 px rồi về, dừng 80–200 ms trước khi bấm / kéo. Số ngẫu nhiên cố định theo rev để lặp lại được.
  function cursorPlan(from, to, seed = 1) {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const d = Math.hypot(dx, dy);
    const k = 0.03 + 0.05 * rnd(seed); // độ lệch lớn nhất / quãng đường
    const side = rnd(seed + 0.37) < 0.5 ? -1 : 1;
    const nx = d ? -dy / d : 0;
    const ny = d ? dx / d : 0;
    // Bézier bậc hai lệch xa nhất ở giữa đúng bằng nửa độ lệch của điểm điều khiển
    const c = { x: from.x + dx / 2 + nx * d * k * 2 * side, y: from.y + dy / 2 + ny * d * k * 2 * side };
    const over = 2 + 2 * rnd(seed + 0.71);
    const end = d ? { x: to.x + (dx / d) * over, y: to.y + (dy / d) * over } : { ...to };
    const ms = Math.round(clamp(180 + 75 * Math.log2(1 + d / 16), 250, 700));
    const pauseMs = Math.round(80 + 120 * rnd(seed + 0.13));
    return { c, end, over, ms, pauseMs, settleMs: 90, deviation: k };
  }
  const bez = (p0, c, p1, t) => ({
    x: (1 - t) ** 2 * p0.x + 2 * (1 - t) * t * c.x + t * t * p1.x,
    y: (1 - t) ** 2 * p0.y + 2 * (1 - t) * t * c.y + t * t * p1.y,
  });
  const ease = (t) => t * t * t * (10 - 15 * t + 6 * t * t); // jerk nhỏ nhất: nhanh ở giữa, chậm dần tới đích

  // Hàng diễn: sự kiện op xếp theo rev.
  function enqueue(items, task) {
    const at = items.findIndex((x) => x.rev > task.rev);
    at < 0 ? items.push(task) : items.splice(at, 0, task);
    return items;
  }

  // Còn op agent chờ diễn thì khoá sửa tay; sự kiện của chính thao tác tay (by: user) áp thẳng, không khoá.
  const waiting = (queue) => (queue || []).some((t) => t.by !== "user");

  const fmt = (t) => {
    const s = Math.max(0, t);
    return `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")},${Math.floor((s * 10) % 10)}`;
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { FPS, layout, rowsOf, lanes, libName, newTrackId, emptied, soundBlocks, peakBars, activeAt, intent, manual, cursorPlan, bez, ease, enqueue, waiting, fmt };
    return;
  }

  // ==================== UI ====================
  const $ = (sel) => document.querySelector(sel);
  const ic = (name) => `<i data-lucide="${name}"></i>`;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const nap = (ms) => (st.hurry ? Promise.resolve() : sleep(ms));
  const ROW_KEYS = ["txt", "cap", "vid", "fx", "au", "ov"];
  const ROW_ICON = { txt: "type", cap: "captions", vid: "video", fx: "sparkles", au: "audio-lines", ov: "layers" };
  // track trống: dòng gợi ý kéo thả từ thư viện (#108)
  const EMPTY = { txt: "Kéo chữ từ thư viện vào đây", cap: "Kéo kiểu phụ đề vào đây, hoặc bấm Tạo phụ đề tự động", vid: "Kéo clip từ Nguồn vào đây", fx: "Kéo hiệu ứng vào đây", au: "Kéo nhạc hoặc hiệu ứng âm thanh vào đây", ov: "Kéo clip từ Nguồn vào đây để chồng hình" };
  const JOIN_ICON = { cut: "square-split-horizontal", fade: "blend", lien: "link", blur: "layers", "fade-through": "sun",
    "light-leak": "sparkles", flash: "zap", whip: "arrow-right", iris: "eye", zoom: "zoom-in",
    push: "arrow-left-to-line", slide: "arrow-up-to-line", wipe: "columns-2", mask: "triangle-right", morph: "waves", glitch: "audio-waveform", spin: "rotate-cw",
    dissolve: "combine", fadeblack: "moon", slideleft: "arrow-left-right", smoothleft: "columns-2", circleopen: "maximize-2" };
  const JOIN_NAME = { cut: "Cắt thẳng", fade: "Mờ chéo", lien: "Nối liền", blur: "Mờ nhoè", "fade-through": "Mờ qua sáng",
    "light-leak": "Vệt sáng", flash: "Lóe sáng", whip: "Lia nhanh", iris: "Mở tròn", zoom: "Phóng qua",
    push: "Đẩy ngang", slide: "Trượt lên", wipe: "Quét ngang", mask: "Mặt nạ chéo", morph: "Hoà biến hình", glitch: "Nhiễu nhẹ", spin: "Xoay nhẹ",
    dissolve: "Tan điểm", fadeblack: "Mờ qua đen", slideleft: "Trượt ngang", smoothleft: "Lướt mượt", circleopen: "Mở vòng" };
  const POINTER = `<svg viewBox="0 0 24 24"><path d="M4.04 4.95a.75.75 0 0 1 .91-.91l15.2 5.6a.75.75 0 0 1-.02 1.42l-6.06 2.04a1 1 0 0 0-.63.63l-2.04 6.06a.75.75 0 0 1-1.42.02z" fill="var(--agent)" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>`;
  const reduced = () => window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // `base` + `rev` = bản server con trỏ đã diễn tới; `edit` = cái đang vẽ (base, hoặc base + sửa tay vừa gửi chờ server báo lại).
  // Sửa tay chỉ chạy khi hàng diễn trống (xem locked()), nên base lúc đó là bản server mới nhất.
  const st = {
    edit: null,
    base: null,
    rev: 0,
    mix: "", // #118: băm bản trộn tiếng xem trước vừa xong (server báo qua sự kiện audio), đổi thì player nạp lại
    chain: Promise.resolve(), // gửi tay nối tiếp, đúng thứ tự người dùng làm
    url: "", // /flowfit/api/post/edits/<id>
    mediaDir: "",
    t: 0,
    playing: false,
    zoom: 1,
    pps: 40,
    magnet: true,
    speed: (() => {
      const v = localStorage.getItem("pa.cursorSpeed");
      return v === "skip" ? "skip" : Number(v) === 2 ? 2 : 1;
    })(),
    trail: localStorage.getItem("pa.cursorTrail") !== "0", // vệt đường đi của con trỏ agent (bánh răng)
    stopTouch: localStorage.getItem("pa.cursorStop") === "1", // "Dừng khi tôi chạm chuột" (#109, tắt mặc định)
    lastUse: "", // "<item>:<use>" của mục thư viện vừa diễn kéo thả: các op sau cùng mục áp thẳng
    drop: null, // chỗ thả từ thư viện {track, t0, t1, label, tip?, joint?} (#108)
    sel: null, // {track, index}
    plan: [],
    queue: [],
    busy: false,
    acting: false, // con trỏ đang diễn một op agent
    hurry: false, // bấm Bỏ qua: diễn nốt tức thì rồi áp thẳng mọi op còn chờ
    mine: new Map(), // rev → "user" | "redo": sự kiện op do chính mình gửi, áp thẳng không diễn
    hist: [], // thao tác còn hiệu lực đã thấy trong phiên, để làm lại sau khi hoàn tác
    redo: [],
    gen: 0, // tăng mỗi lần mở bản dựng khác
    cur: null, // vị trí con trỏ agent
    stats: { moves: [], applied: [] },
  };

  const x = (t) => t * st.pps;
  const tAt = (px) => Math.max(0, px / st.pps);
  const total = () => layout(st.edit).total;

  function clipUrl(src) {
    const s = String(src || "");
    if (s.startsWith("/files/")) return `/flowfit${s}`;
    if (/^(https?:|\/v1\/|\/flowfit\/)/.test(s)) return s;
    const dir = String(st.mediaDir || "").replace(/\/$/, "");
    if (dir && s.startsWith(`${dir}/`)) return `/v1/media/${encodeURIComponent(s.slice(dir.length + 1))}`;
    return "";
  }

  // sóng âm giả cố định theo tên file (thoại gốc của clip, vẽ mờ dưới khối video)
  function wave(seed, w) {
    let s = [...String(seed)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 233280, 7);
    const n = Math.max(4, Math.floor(w / 4));
    const bars = Array.from({ length: n }, (_, i) => {
      s = (s * 9301 + 49297) % 233280;
      const h = 3 + (s / 233280) * 18;
      return `<rect x="${i * 4 + 1}" y="${13 - h / 2}" width="2" height="${h.toFixed(1)}" rx="1"/>`;
    }).join("");
    return `<svg class="wave" viewBox="0 0 ${n * 4} 26" preserveAspectRatio="none"><g>${bars}</g></svg>`;
  }

  // Sóng âm thật của khối tiếng (#143): đỉnh của cả file lấy một lần từ server (GET /api/post/peaks), vẽ đúng đoạn dùng
  const peaks = new Map(); // src → {dur, peaks} | "loading" | "x"
  const apiBase = () => (st.url || "").replace(/\/edits\/[^/]+$/, "");
  function peakWave(src, seg, w) {
    const p = peaks.get(src);
    if (p === undefined && apiBase()) {
      peaks.set(src, "loading");
      fetch(`${apiBase()}/peaks?src=${encodeURIComponent(src)}`)
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error(r.status))))
        .then((d) => (peaks.set(src, d), paint()))
        .catch(() => peaks.set(src, "x"));
    }
    if (!p || typeof p !== "object") return "";
    const bars = peakBars(p, seg, w);
    const rects = bars.map((v, j) => {
      const h = Math.max(1, v * 22);
      return `<rect x="${j * 3}" y="${(12 - h / 2).toFixed(1)}" width="2" height="${h.toFixed(1)}" rx="1"/>`;
    }).join("");
    return `<svg class="wave real" viewBox="0 0 ${bars.length * 3} 24" preserveAspectRatio="none"><g>${rects}</g></svg>`;
  }

  // Dải khung hình của khối clip (#153): một jpg n khung 54×96 cho cả file (GET /api/post/strip), tạo sẵn lúc chọn video.
  // Mỗi ô FW px trên khối lấy khung đúng giây của nó. Chưa có / lỗi → <video> một khung như trước.
  const FW = 16;
  const strips = new Map(); // src → {url, n} | "loading" | "x"
  function stripOf(src) {
    const s = strips.get(src);
    if (s === undefined && apiBase()) {
      strips.set(src, "loading");
      const url = `${apiBase()}/strip?src=${encodeURIComponent(src)}`;
      const img = new Image();
      img.onload = () => (strips.set(src, { url, n: Math.max(1, Math.round(img.naturalWidth / 54)) }), paint());
      img.onerror = () => strips.set(src, "x");
      img.src = url;
    }
    return s && typeof s === "object" ? s : null;
  }
  function stripHtml(sp, c, w) {
    const dur = c.dur || c.out || 1;
    const k = Math.max(1, Math.ceil(w / FW));
    let html = "";
    for (let j = 0; j < k; j++) {
      const t = c.in + ((j + 0.5) * FW) / st.pps;
      const i = Math.min(sp.n - 1, Math.max(0, Math.floor((t / dur) * sp.n)));
      html += `<i style="background-position-x:${sp.n > 1 ? ((i / (sp.n - 1)) * 100).toFixed(2) : 0}%"></i>`;
    }
    return `<span class="strip" style="--strip:url(&quot;${escHtml(sp.url)}&quot;);--sn:${sp.n}">${html}</span>`;
  }

  // ---------- vẽ timeline ----------
  function fit() {
    const box = $("#paTlScroll");
    const w = box ? box.clientWidth - 24 : 600;
    st.pps = (Math.max(w, 200) / Math.max(total(), 4)) * st.zoom;
  }

  const block = (k, i, l, w, cls, inner, title, lane) =>
    `<div class="tc ${cls}${st.sel && st.sel.track === k && st.sel.index === i ? " sel" : ""}" data-k="${k}" data-i="${i}"${lane == null ? "" : ` data-lane="${lane}"`} style="left:${l.toFixed(1)}px;width:${Math.max(w, 6).toFixed(1)}px${lane == null ? "" : `;top:calc(${lane} * var(--lh) + 5px);bottom:auto;height:calc(var(--lh) - 10px)`}" title="${escHtml(title)}">${inner}<i class="eg l"></i><i class="eg r"></i></div>`;
  const libItems = () => window.PostLibrary?.state?.lib?.items || [];
  const fxName = (b) => libName(libItems(), b, "fx") || b;
  const rowKey = (r) => r.tid || r.k;
  const trackOf = (tid) => ((st.edit && st.edit.tracks) || []).find((t) => t.id === tid) || null;
  const dbTxt = (v) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(Math.round(v * 10) / 10).toString().replace(".", ",")} dB`;
  const soundName = (snd) => libName(libItems(), snd.src, "au") || snd.name || String(snd.src || "").split("/").pop().replace(/^music-/, "").replace(/-/g, " ");

  function paint() {
    const tracks = $("#paTlTracks");
    if (!tracks) return;
    const E = st.edit;
    $("#paTl").classList.toggle("is-empty", !E);
    fit();
    const T = Math.max(total(), 4);
    const width = x(T) + 24;
    tracks.style.width = `${width}px`;
    const step = [0.5, 1, 2, 3, 5, 10, 15, 30].find((s) => x(s) >= 64) || 60;
    let ruler = "";
    for (let s = 0; s <= T + EPS; s += step) ruler += `<span style="left:${x(s).toFixed(1)}px">${fmt(s).replace(/,0$/, "")}</span>`;
    const list = rowsOf(E);
    const rows = Object.fromEntries(list.map((r) => [rowKey(r), ""]));
    const firstOf = (k) => rowKey(list.find((r) => r.k === k) || { k });
    const into = (tid, k) => (tid && rows[tid] !== undefined ? tid : firstOf(k));
    // #154: khối chữ / hiệu ứng / video chồng / tiếng gom theo hàng, trùng giờ thì xếp dòng con thay vì đè
    const stack = {};
    const put = (key, t0, t1, args, lane) => (stack[key] || (stack[key] = [])).push({ t0, t1, args, lane });
    if (E) {
      (E.texts || []).forEach((it, i) => put(into(it.track, "txt"), it.t0, it.t1, ["txt", i, x(it.t0), x(it.t1 - it.t0), "txt", `<span>${escHtml(it.text)}</span>`, `Chữ · ${fmt(it.t0)}–${fmt(it.t1)} · bấm đúp để sửa`], it.lane));
      (E.captions || []).forEach((it, i) => (rows.cap += block("cap", i, x(it.t0), x(it.t1 - it.t0), "cap", `<span>${escHtml(it.text.replace(/\n/g, " "))}</span>`, `${it.text} · ${fmt(it.t0)}–${fmt(it.t1)} · bấm đúp để sửa`)));
      (E.fx || []).forEach((it, i) => put(into(it.track, "fx"), it.t0, it.t1, ["fx", i, x(it.t0), x(it.t1 - it.t0), "fx", `<span>${escHtml(fxName(it.block))}</span>`, `Hiệu ứng ${fxName(it.block)} · ${fmt(it.t0)}–${fmt(it.t1)}`], it.lane));
      (E.overlays || []).forEach((o, i) => {
        const url = clipUrl(o.src);
        const face = url ? (o.kind === "video" ? `<video src="${escHtml(url)}#t=${(o.in || 0).toFixed(2)}" muted preload="metadata"></video>` : `<img src="${escHtml(url)}" alt="" loading="lazy" />`) : "";
        put(into(o.track, "ov"), o.t0, o.t1, ["ov", i, x(o.t0), x(o.t1 - o.t0), "ovl", `${face}<span>${escHtml(String(o.src).split("/").pop())}</span>`, `Video chồng · ${fmt(o.t0)}–${fmt(o.t1)}`], o.lane);
      });
      layout(E).clips.forEach((c) => {
        const url = clipUrl(c.src);
        const sp = stripOf(c.src);
        const thumb = sp ? stripHtml(sp, c, x(c.t1 - c.t0)) : url ? `<video src="${escHtml(url)}#t=${c.in.toFixed(2)}" muted preload="metadata"></video>` : "";
        const asr = st.gate && !st.gate.pending;
        rows[firstOf("vid")] += block("vid", c.i, x(c.t0), x(c.t1 - c.t0), `v v${c.i % 3}${asr ? " asr" : ""}`, `${thumb}${asr ? `<span class="asr-spin" title="Đang chép lời"></span>` : ""}<span>Clip ${c.i + 1}</span>${peakWave(c.src, { in: c.in, len: c.out - c.in }, x(c.t1 - c.t0)) || wave(c.src, x(c.t1 - c.t0))}`, `Clip ${c.i + 1} · ${c.src.split("/").pop()} · ${fmt(c.in)}–${fmt(c.out)}`);
        if (c.i > 0) rows[firstOf("vid")] += `<span class="joint-mk" data-k="join" data-i="${c.i - 1}" style="left:${x(c.t0).toFixed(1)}px" title="${JOIN_NAME[c.join] || c.join}">${ic(JOIN_ICON[c.join] || "link")}</span>`;
      });
      (E.broll || []).forEach((b, i) => { // #92: B-roll phủ toàn khung, hiện trên track video chồng đầu tiên
        const url = clipUrl(b.src);
        const face = url ? `<video src="${escHtml(url)}#t=${(b.in || 0).toFixed(2)}" muted preload="metadata"></video>` : "";
        rows[firstOf("ov")] += block("br", i, x(b.t0), x(b.t1 - b.t0), "ovl br", `${face}<span>B-roll · ${escHtml(String(b.src).split("/").pop())}</span>`, `B-roll phủ khung · ${fmt(b.t0)}–${fmt(b.t1)}`);
      });
      soundBlocks(E).forEach((b) => {
        const snd = E.sounds[b.i];
        const music = snd.kind === "music";
        const vol = snd.volume_db || 0;
        const lab = `${ic(music ? "music" : snd.kind === "voice" ? "mic" : "audio-lines")}${escHtml(soundName(snd))}${vol ? ` · ${dbTxt(vol)}` : ""}`;
        const tip = `${music ? "Nhạc" : snd.kind === "voice" ? "Lồng tiếng" : "Hiệu ứng âm thanh"} ${soundName(snd)} · ${fmt(b.t0)}–${fmt(b.t1)} · ${dbTxt(vol)}${snd.anchor === "cuts" ? " · ở mỗi chỗ nối" : snd.anchor === "cta" ? " · sau câu thoại cuối" : ""}`;
        put(into(b.tid, "au"), b.t0, b.t1, ["au", b.i, x(b.t0), x(b.len), `snd ${music ? "mus" : "sfx"}${snd.anchor ? " anchored" : ""}`, `<span class="lb">${lab}</span>${peakWave(snd.src, b, x(b.len))}`, tip], snd.lane);
      });
    }
    const height = {};
    for (const [key, items] of Object.entries(stack)) {
      const L = lanes(items);
      if (L.n > 1) height[key] = L.n;
      items.forEach((it, j) => (rows[key] += block(...it.args, L.n > 1 ? L.lane[j] : null)));
    }
    const tall = (r) => (height[rowKey(r)] ? ` style="height:calc(${height[rowKey(r)]} * var(--lh))"` : "");
    list.forEach((r) => rows[rowKey(r)] || (rows[rowKey(r)] = `<span class="tr-empty">${ic("plus")}${EMPTY[r.k]}</span>`));
    st.plan.forEach((p) => {
      const key = firstOf(p.track);
      if (rows[key] !== undefined) rows[key] += `<div class="tc plan" style="left:${x(p.t0).toFixed(1)}px;width:${x(p.t1 - p.t0).toFixed(1)}px" title="Kế hoạch, chưa áp">${escHtml(p.label || "")}</div>`;
    });
    tracks.innerHTML =
      `<div class="ruler" data-k="ruler">${ruler}</div>` +
      list.map((r) => `<div class="track${r.t && r.t.muted ? " off" : ""}${r.t && r.t.locked ? " locked" : ""}" data-track="${r.k}"${r.tid ? ` data-tid="${r.tid}"` : ""} data-lanes="${height[rowKey(r)] || 1}"${tall(r)}>${rows[rowKey(r)]}</div>`).join("") +
      `<span class="playhead" id="paTlHead"></span><span class="snap hidden" id="paTlSnap"></span><span class="tip-agent hidden" id="paTlTip"></span>`;
    paintLabels(list, tall);
    paintProps();
    $("#btnTlUndo").disabled = !E || st.rev < 1;
    $("#btnTlRedo").disabled = !st.redo.length;
    $("#btnTlDel").disabled = !st.sel;
    const add = $("#btnTlAddTrack");
    if (add) add.disabled = !E;
    paintHead();
  }

  // Cột tên track (#143): tên, nút tắt tiếng / ẩn, khoá. Track Video chính, Phụ đề, Hiệu ứng không có nút.
  function paintLabels(list, tall = () => "") {
    const box = $("#paTlLabels");
    if (!box) return;
    const btns = (r) => {
      if (!r.tid || r.k === "vid" || !st.edit) return "";
      const t = r.t;
      const audio = r.k === "au";
      const mute = audio ? (t.muted ? ["volume-x", "Bật tiếng track"] : ["volume-2", "Tắt tiếng track"]) : t.muted ? ["eye-off", "Hiện track"] : ["eye", "Ẩn track"];
      return `<span class="tk-btns"><button class="tk-btn${t.muted ? " on" : ""}" type="button" data-act="mute" title="${mute[1]}">${ic(mute[0])}</button><button class="tk-btn${t.locked ? " on" : ""}" type="button" data-act="lock" title="${t.locked ? "Mở khoá track" : "Khoá track"}">${ic(t.locked ? "lock" : "lock-open")}</button><button class="tk-btn tk-del" type="button" data-act="remove" title="Xoá track">${ic("trash-2")}</button></span>`;
    };
    box.innerHTML = `<div class="rh"></div>` + list.map((r) => `<div data-track="${r.k}"${r.tid ? ` data-tid="${r.tid}"` : ""} class="${r.t && r.t.muted ? "off" : ""}" title="${escHtml(r.name)}"${tall(r)}>${ic(ROW_ICON[r.k])}<span class="nm">${escHtml(r.name)}</span>${btns(r)}</div>`).join("");
  }

  // Bảng thuộc tính nhỏ của khối đang chọn (#143): khối tiếng → âm lượng, mờ vào / ra, hạ khi có thoại (nhạc), lặp;
  // lớp chồng → độ mờ, cỡ, mờ vào / ra. Kéo thanh trượt chỉ đổi số, thả tay mới gửi audio.update / overlay.update.
  function paintProps() {
    const box = $("#paTlProps");
    if (!box) return;
    const sel = st.sel;
    const E = st.edit;
    const snd = sel && sel.track === "au" && E ? (E.sounds || [])[sel.index] : null;
    const ov = sel && sel.track === "ov" && E ? (E.overlays || [])[sel.index] : null;
    box.classList.toggle("hidden", !snd && !ov);
    if (!snd && !ov) return (box.innerHTML = "");
    const key = `${sel.track}:${sel.index}:${JSON.stringify(snd || ov)}`;
    if (box.dataset.key === key) return;
    box.dataset.key = key;
    const num = (name, label, v, max, title) => `<label class="pp-num" title="${title}">${label}<input type="number" data-prop="${name}" min="0" max="${max}" step="0.1" value="${v}" /><span>s</span></label>`;
    if (snd) {
      const music = snd.kind === "music";
      const vol = snd.volume_db || 0;
      box.innerHTML =
        `<span class="pp-name">${ic(music ? "music" : "audio-lines")}${escHtml(soundName(snd))}</span>` +
        `<label class="pp-vol" title="Âm lượng so với mức chuẩn (nhạc 18 dB, hiệu ứng 12 dB dưới giọng)">${ic("volume-2")}<input type="range" data-prop="volume_db" min="-30" max="12" step="1" value="${vol}" /><b id="paPropVol">${dbTxt(vol)}</b></label>` +
        num("fade_in", "Mờ vào", snd.fade_in || 0, 10, "Mờ vào (giây)") +
        num("fade_out", "Mờ ra", snd.fade_out || 0, 10, "Mờ ra (giây)") +
        (music ? `<label class="switch" title="Tự hạ nhạc khi có thoại"><input type="checkbox" data-prop="duck" ${snd.duck ? "checked" : ""} />Hạ khi có thoại</label><label class="switch" title="Lặp tới hết video"><input type="checkbox" data-prop="loop" ${snd.loop ? "checked" : ""} />Lặp</label>` : "");
    } else {
      box.innerHTML =
        `<span class="pp-name">${ic("layers")}${escHtml(String(ov.src).split("/").pop())}</span>` +
        `<label class="pp-vol" title="Độ mờ">${ic("blend")}<input type="range" data-prop="opacity" min="0" max="1" step="0.05" value="${ov.opacity ?? 1}" /><b>${Math.round((ov.opacity ?? 1) * 100)}%</b></label>` +
        `<label class="pp-vol" title="Cỡ (bề rộng so với khung)">${ic("scaling")}<input type="range" data-prop="w" min="0.05" max="1" step="0.05" value="${ov.w ?? 0.4}" /><b>${Math.round((ov.w ?? 0.4) * 100)}%</b></label>` +
        num("fade_in", "Mờ vào", ov.fade_in || 0, 5, "Mờ vào (giây)") +
        num("fade_out", "Mờ ra", ov.fade_out || 0, 5, "Mờ ra (giây)");
    }
  }

  function paintHead() {
    const head = $("#paTlHead");
    if (head) head.style.transform = `translate3d(${x(st.t).toFixed(1)}px,0,0)`;
    const tm = $("#paLiveTime");
    if (tm) tm.innerHTML = `<b>${fmt(st.t)}</b> / ${fmt(total())}`;
    const tt = $("#paTlTotal");
    if (tt) tt.innerHTML = `<b>${fmt(st.t)}</b> / ${fmt(total())}`;
    window.PostCanvas?.paint(); // #154: khung chọn trên xem trước theo mốc / bản dựng mới
  }

  function el(track, index) {
    if (track === "join") return document.querySelector(`#paTlTracks .joint-mk[data-i="${index}"]`);
    return document.querySelector(`#paTlTracks .tc[data-k="${track}"][data-i="${index}"]`);
  }

  // ---------- xem trước 9:16: <hyperframes-player> chạy đúng composition HyperFrames của bản xuất (#107) ----------
  // Đầu phát timeline là gốc khi dừng (tua player theo st.t); khi phát, player là đồng hồ và kéo st.t theo currentTime.
  // #140: hai player chồng nhau, không chớp thẻ loading. #paLive = khung đang thấy; #paLiveNext = bộ đệm nạp ẩn bản mới
  // (rev / bản trộn / file), `painted` thì tua đúng st.t rồi đổi id: CSS mờ chéo 180 ms, bản cũ dừng và giữ làm bộ đệm.
  const SWAP_WAIT = 3000; // ready / painted không tới (tài nguyên treo): chừng này ms vẫn đổi, không kẹt khung cũ
  let playRaf = 0;
  let swapTimer = 0;
  let file = ""; // MP4 đã render mở từ hàng chờ: player phát file thay cho composition
  const player = () => $("#paLive");
  const buffer = () => $("#paLiveNext");
  // #153: st.gate (đặt từ post-agent) = đang chép lời clip vừa chọn → chưa nạp video; {pending} = đang hỏi server, chưa che
  const previewSrc = () => file || (!st.gate && st.url && st.edit && (st.edit.clips || []).length ? `${st.url}/preview/?rev=${st.rev}${st.mix ? `&a=${st.mix}` : ""}` : "");
  const srcOf = (p) => p.getAttribute("src") || "";

  function setSrc(p, src) {
    st.reloadAt = performance.now(); // op mới: nạp lại theo rev, sự kiện ready tua về st.t
    file ? p.setAttribute("type", "video/mp4") : p.removeAttribute("type");
    src ? p.setAttribute("src", src) : p.removeAttribute("src");
  }

  // vệt sáng mảnh chạy quanh mép khung trong lúc bộ đệm nạp
  const loading = (on) => $("#paPlayerCard .vframe")?.classList.toggle("is-loading", on);

  function swap() {
    const p = player();
    const q = buffer();
    clearTimeout(swapTimer);
    if (!p || !q || !srcOf(q) || srcOf(q) !== previewSrc()) return; // bản đệm đã cũ: bản mới hơn đang nạp
    if (Math.abs(q.currentTime - st.t) > EPS) q.seek(st.t);
    p.id = "paLiveNext";
    q.id = "paLive";
    p.setAttribute("aria-hidden", "true");
    q.removeAttribute("aria-hidden");
    q.style.visibility = "";
    if (!p.paused) p.pause();
    if (st.playing) q.play();
    st.swaps = (st.swaps || 0) + 1;
    st.swapMs = Math.round(performance.now() - (st.reloadAt || performance.now()));
    loading(false);
  }

  function showFrame() {
    const p = player();
    if (!p) return;
    const q = buffer();
    const src = previewSrc();
    if (srcOf(p) !== src) {
      if (!q || !src || !srcOf(p)) {
        // lần đầu / bỏ src: không có khung cũ để giữ, nạp thẳng vào khung đang thấy
        clearTimeout(swapTimer);
        loading(false);
        setSrc(p, src);
      } else if (srcOf(q) !== src) {
        clearTimeout(swapTimer);
        loading(true);
        setSrc(q, src);
        swapTimer = setTimeout(swap, SWAP_WAIT); // bản mới không nạp được (không bao giờ ready): vẫn đổi như trước #140
      } else if (q.painted || (q.ready && q.hasAttribute("type"))) swap(); // bộ đệm đã sẵn đúng bản này (vừa hoàn tác)
    } else {
      clearTimeout(swapTimer); // khung đang thấy đã đúng bản này (hoàn tác về): bản đang nạp trong bộ đệm bỏ qua
      loading(false);
      if (src && p.ready && Math.abs(p.currentTime - st.t) > (st.playing ? 0.25 : EPS)) p.seek(st.t);
    }
    const g = st.gate && !st.gate.pending ? st.gate : null;
    $("#paLiveEmpty").classList.toggle("hidden", Boolean(src) || Boolean(st.gate));
    paintAsr();
    p.style.visibility = src ? "" : "hidden"; // player giữ khung cuối sau khi bỏ src: "Video mới" không được hiện clip cũ
    if (!src && !p.paused) p.pause();
  }

  function seek(t) {
    st.t = clamp(t, 0, total());
    showFrame();
    paintHead();
    const p = player();
    if (st.playing && p && p.ready && p.paused) p.play(); // player.seek() dừng phát: đang phát thì phát tiếp từ chỗ tua (#118)
  }

  function play(on) {
    const p = player();
    st.playing = on && Boolean(previewSrc());
    $("#btnLivePlay").innerHTML = ic(st.playing ? "pause" : "play");
    cancelAnimationFrame(playRaf);
    if (!st.playing) return p.pause();
    if (st.t >= total() - 0.05) st.t = 0;
    if (p.ready) p.seek(st.t), p.play();
    const tick = () => {
      const p = player(); // #140: khung đang thấy đổi sau mỗi lần nạp bản mới
      if (p.ready && !p.paused) st.t = clamp(p.currentTime, 0, total());
      paintHead();
      playRaf = requestAnimationFrame(tick);
    };
    playRaf = requestAnimationFrame(tick);
  }

  // ---------- con trỏ agent ----------
  const layer = () => $("#paCurLayer");
  const visible = () => $("#postAgent")?.dataset.mode === "hien" && $("#view-post")?.classList.contains("active") && !document.hidden;
  const speed = () => (st.speed === "skip" ? 0 : st.speed);
  let move = null; // thống kê của lần diễn đang chạy

  function cursorEl() {
    let c = $("#paCur");
    if (!c) {
      layer().insertAdjacentHTML("beforeend", `<svg class="acur-trail" id="paCurTrail"><path d=""/></svg><div class="acur hidden" id="paCur">${POINTER}<span class="lab">Agent</span></div>`);
      c = $("#paCur");
    }
    return c;
  }

  function place(p, now) {
    st.cur = p;
    cursorEl().style.transform = `translate3d(${(p.x - 4).toFixed(2)}px,${(p.y - 4).toFixed(2)}px,0)`;
    if (!move) return;
    move.frames.push({ t: now, x: p.x, y: p.y });
    if (!st.trail) return;
    const tail = move.trailFrom != null ? move.frames.slice(move.trailFrom) : move.frames.slice(-10);
    $("#paCurTrail path").setAttribute("d", tail.map((f, i) => `${i ? "L" : "M"}${f.x.toFixed(1)},${f.y.toFixed(1)}`).join(""));
  }

  function tween(ms, fn) {
    return new Promise((done) => {
      const t0 = performance.now();
      const tick = (now) => {
        const p = st.hurry ? 1 : Math.min(1, (now - t0) / ms);
        fn(p, now);
        p < 1 ? requestAnimationFrame(tick) : done();
      };
      requestAnimationFrame(tick);
    });
  }

  function shape(kind) {
    const c = cursorEl();
    c.dataset.shape = kind || "";
    layer().classList.toggle("dragging", kind === "grabbing" || kind === "col-resize");
  }

  // Điểm đích trên màn (toạ độ trong lớp con trỏ) của một ý định.
  // mốc t trên timeline → x trong lớp con trỏ (cuộn timeline cho thấy mốc) · giữa hàng track k → y
  function atX(t) {
    const box = $("#paTlScroll");
    const px = x(t);
    if (px < box.scrollLeft + 20 || px > box.scrollLeft + box.clientWidth - 40) box.scrollLeft = Math.max(0, px - box.clientWidth / 2);
    return $("#paTlTracks").getBoundingClientRect().left + px - layer().getBoundingClientRect().left;
  }
  function rowMid(k, tid) {
    const row = (tid && document.querySelector(`#paTlTracks .track[data-tid="${tid}"]`)) || document.querySelector(`#paTlTracks .track[data-track="${k === "join" ? "vid" : k}"]`);
    const r = row.getBoundingClientRect();
    return r.top + r.height / 2 - layer().getBoundingClientRect().top;
  }

  function locate(it) {
    const base = layer().getBoundingClientRect();
    const at = atX;
    if (it.track === "btn") {
      const r = $(it.btn || "#btnTlUndo").getBoundingClientRect();
      return { x: r.left + r.width / 2 - base.left, y: r.top + r.height / 2 - base.top };
    }
    if (it.index < 0 || it.action === "drop" || it.action === "cut") {
      if (it.index < 0) {
        const lab = (it.tid && document.querySelector(`.tl-labels [data-tid="${it.tid}"]`)) || document.querySelector(`.tl-labels [data-track="${it.track === "lbl" ? "au" : it.track}"]`);
        const r = lab.getBoundingClientRect();
        return { x: r.left + 40 - base.left, y: r.top + r.height / 2 - base.top };
      }
      return { x: at(it.at || 0), y: rowMid(it.track, it.tid) };
    }
    const e = el(it.track, it.index);
    if (!e) return { x: at(0), y: rowMid(it.track, it.tid) };
    const l = parseFloat(e.style.left) || 0;
    const w = e.offsetWidth;
    const px = it.track === "join" || it.action === "edge-l" ? l : it.action === "edge-r" ? l + w : l + Math.min(w / 2, 28);
    at(tAt(px));
    const rr = e.parentElement.getBoundingClientRect(); // hàng thật của khối (nhiều track cùng loại)
    return { x: $("#paTlTracks").getBoundingClientRect().left + px - base.left, y: rr.top + rr.height / 2 - base.top };
  }

  async function glide(to, seed) {
    const from = st.cur || { x: to.x + 180, y: to.y - 260 }; // lần đầu: từ khung xem trước xuống
    const k = speed();
    const plan = cursorPlan(from, to, seed);
    move = { frames: [], seed, ms: plan.ms / k, deviation: plan.deviation, from, to, action: "" };
    if (!st.hurry) cursorEl().classList.remove("hidden", "fade");
    await tween(plan.ms / k, (p, now) => place(bez(from, plan.c, plan.end, ease(p)), now));
    await tween(plan.settleMs / k, (p, now) => place({ x: plan.end.x + (to.x - plan.end.x) * ease(p), y: plan.end.y + (to.y - plan.end.y) * ease(p) }, now));
    move.arrived = performance.now();
    move.glideFrames = move.frames.length;
    await nap(plan.pauseMs / k);
    return plan;
  }

  function tip(text, px) {
    const t = $("#paTlTip");
    if (!t) return;
    t.classList.toggle("hidden", !text);
    if (!text) return;
    t.textContent = text;
    t.style.left = `${px.toFixed(1)}px`;
  }

  // Diễn một thao tác agent trên timeline đang hiện (trạng thái trước), rồi mới áp trạng thái mới.
  async function perform(task) {
    const it = intent(st.edit, task.edit, task.op);
    // #154: op đặt vị trí (box): con trỏ agent tới khung xem trước, nắm mục ở chỗ cũ, kéo tới chỗ mới như người
    const pv = task.op && task.op.box ? window.PostCanvas?.points(st.edit, task.op, layer().getBoundingClientRect()) : null;
    const to = pv ? pv.from : locate(it);
    await glide(to, task.rev || 1);
    move.action = it.action;
    move.dragStart = performance.now();
    move.pauseMs = move.dragStart - move.arrived;
    const k = speed();
    const e = it.index >= 0 ? el(it.track, it.index) : null;
    if (pv) {
      shape("grabbing");
      await tween(clamp(260 + Math.hypot(pv.to.x - pv.from.x, pv.to.y - pv.from.y) * 1.5, 260, 700) / k, (p, now) =>
        place({ x: pv.from.x + (pv.to.x - pv.from.x) * ease(p), y: pv.from.y + (pv.to.y - pv.from.y) * ease(p) }, now));
    } else if ((it.action === "edge-r" || it.action === "edge-l" || it.action === "move") && e) {
      shape(it.action === "move" ? "grabbing" : "col-resize");
      const l0 = parseFloat(e.style.left);
      const w0 = e.offsetWidth;
      const d = x(it.to) - x(it.from);
      const ms = clamp(220 + Math.abs(d) * 1.2, 220, 650) / k;
      $("#paTlSnap").classList.remove("hidden");
      await tween(ms, (p, now) => {
        const dd = d * ease(p);
        if (it.action === "move") e.style.left = `${l0 + dd}px`;
        else if (it.action === "edge-r") e.style.width = `${Math.max(6, w0 + dd)}px`;
        else (e.style.left = `${l0 + dd}px`), (e.style.width = `${Math.max(6, w0 - dd)}px`);
        const edge = x(it.from) + dd;
        $("#paTlSnap").style.transform = `translate3d(${edge.toFixed(1)}px,0,0)`;
        tip(`${(it.from + (it.to - it.from) * ease(p)).toFixed(2).replace(".", ",")} s`, edge);
        place({ x: to.x + dd, y: to.y }, now);
      });
      $("#paTlSnap").classList.add("hidden");
    } else if (it.action === "drop") {
      shape("grabbing");
      const row = (it.tid && document.querySelector(`#paTlTracks .track[data-tid="${it.tid}"]`)) || document.querySelector(`#paTlTracks .track[data-track="${it.track}"]`);
      row.insertAdjacentHTML("beforeend", `<div class="tc drop" style="left:${x(it.at).toFixed(1)}px;width:${Math.max(6, x((it.to ?? it.at + 1) - it.at)).toFixed(1)}px">${escHtml(it.text || "")}</div>`);
      const ghost = row.lastElementChild;
      const from = { x: to.x - 40, y: to.y - 34 };
      await tween(260 / k, (p, now) => {
        const q = ease(p);
        ghost.style.transform = `translate3d(${(-40 * (1 - q)).toFixed(1)}px,${(-34 * (1 - q)).toFixed(1)}px,0)`;
        place({ x: from.x + 40 * q, y: from.y + 34 * q }, now);
      });
    } else if (it.action === "type" && e) {
      shape("text");
      const span = e.querySelector("span");
      const text = String(it.text || "");
      const n = Math.min(text.length, 40);
      await tween(Math.min(900, 30 * n) / k, (p) => span && (span.textContent = text.slice(0, Math.ceil(p * n))));
    } else {
      shape("press");
      if (it.action === "cut") $("#paTlSnap").classList.remove("hidden"), ($("#paTlSnap").style.transform = `translate3d(${x(it.at).toFixed(1)}px,0,0)`);
      await nap(140 / k);
      $("#paTlSnap").classList.add("hidden");
    }
    shape("");
    tip("");
    move.end = performance.now();
    st.stats.moves.push(move);
    move = null;
    $("#paCurTrail path").setAttribute("d", "");
    return it;
  }

  // Thao tác lấy từ thư viện (#109, mockup 09c): mở tab của mục, bay tới ô, nhấn giữ, kéo theo đường cong xuống
  // đúng track + mốc giờ, thả; apply() sau đó mới vẽ trạng thái mới. Không thấy ô (mục "nhanh") → diễn như cũ.
  async function performLib(task, item) {
    const L = window.PostLibrary;
    if (!(L.state.lib?.tabs || []).some((t) => t[0] === item.tab)) return perform(task); // mục "nhanh": không có ô, diễn trên timeline
    L.showTab(item.tab);
    await new Promise((r) => requestAnimationFrame(r));
    const node = L.tile(item.id);
    if (!node) return perform(task);
    const base = layer().getBoundingClientRect();
    const face = node.querySelector(".face, .ph") || node;
    const fr = face.getBoundingClientRect();
    const grab = { x: fr.left + fr.width / 2 - base.left, y: fr.top + fr.height / 2 - base.top };
    await glide(grab, task.rev || 1);
    const k = speed();
    const op = task.op || {};
    const track = L.TRACK_OF[item.tab] || "cap";
    const clips = layout(st.edit).clips;
    const t = item.tab === "chuyen" ? (clips[(op.index ?? 0) + 1] || clips[0] || { t0: 0 }).t0 : op.t0 ?? 0;
    const span = item.dur || (op.t1 != null ? op.t1 - op.t0 : Math.max(total(), 1));
    shape("grabbing");
    node.classList.add("lifted");
    await nap(180 / k); // nhấn giữ trước khi kéo
    const to = { x: atX(t) + (item.tab === "chuyen" ? 0 : Math.min(x(span) / 2, 28)), y: rowMid(track) };
    const ghost = document.createElement("div");
    ghost.className = "lib-ghost agent";
    ghost.innerHTML = `<div class="face">${face.innerHTML}</div><span class="cnt">${escHtml(item.name)}${item.dur ? ` · ${String(item.dur).replace(".", ",")} s` : ""}</span>`;
    document.body.appendChild(ghost);
    Object.assign(move, { action: "lib", item: item.id, dragFrom: grab, dragTo: to, dragStart: performance.now(), trailFrom: move.frames.length });
    move.pauseMs = move.dragStart - move.arrived;
    const from = st.cur || grab;
    const plan = cursorPlan(from, to, (task.rev || 1) + 0.5);
    // vòng cung rõ như kéo tay (mockup 09c): điểm điều khiển lệch 22% quãng đường, phồng về phía bên phải màn
    const d = Math.hypot(to.x - from.x, to.y - from.y) || 1;
    const n = { x: -(to.y - from.y) / d, y: (to.x - from.x) / d };
    const side = n.x < 0 ? -1 : 1;
    plan.c = { x: (from.x + to.x) / 2 + n.x * d * 0.22 * side, y: (from.y + to.y) / 2 + n.y * d * 0.22 * side };
    let hinted = false;
    await tween(clamp(plan.ms * 1.7, 520, 1200) / k, (p, now) => {
      const pt = bez(from, plan.c, to, ease(p));
      place(pt, now);
      ghost.style.transform = `translate3d(${pt.x + base.left + 8}px,${pt.y + base.top + 42}px,0) rotate(-3deg)`;
      if (!hinted && p > 0.75) (hinted = true), hint({ track, t0: t, t1: t + span, label: item.name });
    });
    await nap(120 / k); // thả
    ghost.remove();
    node.classList.remove("lifted");
    hint(null);
    shape("");
    move.end = performance.now();
    st.stats.moves.push(move);
    move = null;
    $("#paCurTrail path").setAttribute("d", "");
    return intent(st.edit, task.edit, task.op);
  }

  // ---------- áp trạng thái ----------
  const locked = () => st.acting || waiting(st.queue);
  function paintLock() {
    const on = locked();
    $("#paTl")?.classList.toggle("is-locked", on);
    $("#paTlLock")?.classList.toggle("hidden", !on);
  }

  function apply(task, it) {
    st.base = task.edit;
    st.rev = task.rev;
    st.edit = task.edit;
    st.stats.applied.push(task.rev);
    const by = st.mine.get(task.rev);
    st.mine.delete(task.rev);
    if (task.op && task.op.op === "undo") {
      const last = st.hist.pop();
      if (last) st.redo.push(last);
    } else if (task.op) {
      // #175: thao tác cùng group (một lần kéo: thêm hàng, chuyển khối, gọn hàng cũ) là một bước hoàn tác / làm lại
      const top = st.hist.at(-1);
      if (task.group && top && top.group === task.group) top.ops.push(task.op);
      else st.hist.push({ ops: [task.op], group: task.group || "" });
      if (by !== "redo") st.redo = [];
    }
    if (it && it.index >= 0) {
      const rows = { txt: "txt", cap: "cap", fx: "fx" };
      st.plan = st.plan.filter((p) => !(p.track === (rows[it.track] || it.track) && (it.at ?? it.to ?? 0) < p.t1 + EPS && (it.to ?? it.at ?? 0) > p.t0 - EPS));
    }
    if (st.sel && !el(st.sel.track, st.sel.index)) st.sel = null;
    paint();
    if (it && it.index >= 0 && it.action !== "remove") {
      const e = el(it.track, it.index);
      if (e) {
        e.classList.add("hl");
        setTimeout(() => e.classList.remove("hl"), 1200);
      }
    }
    showFrame();
    window.PostTimeline.onApplied?.(task);
  }

  async function run(task) {
    if (task.rev <= st.rev) return; // bản dựng đang hiện đã mới hơn (nối lại stream, hoặc sự kiện tới trễ)
    const key = task.item ? `${task.item}:${task.use}` : "";
    const again = key && key === st.lastUse; // op thứ 2+ của cùng một mục thư viện: đã kéo thả rồi, áp thẳng
    st.lastUse = key;
    const item = key && !again ? window.PostLibrary?.byId(task.item) : null;
    const live = !again && !st.mine.has(task.rev) && task.by !== "user" && st.speed !== "skip" && !st.hurry && !reduced() && visible() && st.edit;
    if (!live) {
      if (st.speed === "skip" || st.hurry) cursorEl().classList.add("hidden");
      return apply(task, intent(st.edit, task.edit, task.op));
    }
    const gen = st.gen;
    st.acting = true;
    try {
      const it = await (item ? performLib(task, item) : perform(task));
      if (gen === st.gen) apply(task, it); // đổi bản dựng giữa lúc diễn: bỏ, không áp trạng thái cũ lên bản mới
    } finally {
      st.acting = false;
    }
  }

  async function pump() {
    if (st.busy) return;
    st.busy = true;
    while (st.queue.length) {
      const task = st.queue.shift();
      try {
        await run(task);
      } catch (err) {
        console.warn("timeline:", err);
        apply(task, null);
      }
      paintLock();
    }
    st.busy = false;
    st.hurry = false;
    st.lastUse = ""; // lượt chat sau dùng lại cùng mục (use 0) vẫn được diễn
    paintLock();
    if (!st.busy) cursorEl().classList.add("hidden"); // #108: con trỏ agent chỉ hiện khi đang diễn một thao tác
  }

  // #175: nhiều thao tác tay gửi một lần (không phải hoàn tác) mang chung group: server hoàn tác cả lô một lần
  let groupSeq = 0;
  const groupOf = (ops) => (ops.length > 1 && !ops.some((o) => o.op === "undo") ? { group: `u${Date.now().toString(36)}-${++groupSeq}` } : {});

  // Gửi thao tác tay nối tiếp. Server báo lại qua sự kiện op (by: user), apply() vẽ bản thật.
  async function send(ops, kind) {
    const gen = st.gen;
    try {
      const res = await fetch(`${st.url}/ops`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ops, by: "user", ...groupOf(ops) }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error((typeof data.detail === "string" && data.detail) || `HTTP ${res.status}`);
      if (gen !== st.gen) return;
      const rev = Number(data.rev) || 0;
      for (let r = rev - ops.length + 1; r <= rev; r++) if (r > st.rev) st.mine.set(r, kind || "user");
    } catch (err) {
      if (gen !== st.gen) return;
      window.EmBongUI?.showToast(`Sửa tay lỗi: ${err.message}`, true);
      st.edit = st.base; // bỏ bản vẽ trước, về bản server
      paint();
      showFrame();
    }
  }

  // what: một thay đổi tay {track, index, …} cho manual(), hoặc mảng op gửi thẳng (undo / redo).
  // Agent còn op chờ diễn thì không làm gì (timeline đang khoá, dải nhắc chỉ nút Bỏ qua).
  function submit(what, kind) {
    if (!st.url || !st.edit || locked()) return false;
    let ops = what;
    if (!Array.isArray(what)) {
      const m = manual(st.edit, what);
      ops = [m.op];
      st.edit = m.edit; // vẽ ngay, chờ server báo lại
      if (st.sel && !el(st.sel.track, st.sel.index)) st.sel = null;
      paint();
      showFrame();
    }
    st.chain = st.chain.then(() => send(ops, kind));
    return true;
  }

  function hurry() {
    if (!locked()) return;
    st.hurry = true;
    cursorEl().classList.add("hidden");
    if (!st.busy) pump();
  }

  // ---------- sửa tay ----------
  function edges(skip) {
    const out = [st.t];
    const E = st.edit || {};
    ["captions", "texts", "fx", "overlays"].forEach((k) => (E[k] || []).forEach((it, i) => (skip && skip.key === k && skip.i === i) || out.push(it.t0, it.t1)));
    soundBlocks(E).forEach((b) => (skip && skip.key === "sounds" && skip.i === b.i) || out.push(b.t0, b.t1));
    layout(E).clips.forEach((c) => out.push(c.t0, c.t1));
    return out;
  }
  const KEY = { cap: "captions", txt: "texts", fx: "fx", ov: "overlays", au: "sounds", br: "broll" };
  function snapT(t, k, i) {
    if (!st.magnet) return frame(t);
    const near = edges({ key: KEY[k], i }).find((e) => Math.abs(x(e) - x(t)) <= 6);
    return frame(near ?? t);
  }

  function startDrag(e, target) {
    if (locked()) return;
    const k = target.dataset.k;
    const i = Number(target.dataset.i);
    const edge = e.target.closest(".eg");
    const mode = edge ? (edge.classList.contains("r") ? "r" : "l") : "move";
    const row = target.closest(".track");
    const blk = k === "au" ? { t0: parseFloat(target.style.left) / st.pps, t1: (parseFloat(target.style.left) + target.offsetWidth) / st.pps } : null;
    const item = k === "vid" ? layout(st.edit).clips[i] : k === "au" ? blk : (st.edit[KEY[k]] || [])[i];
    if (!item) return;
    const frozen = row && row.classList.contains("locked"); // track khoá: chọn được, không kéo
    const x0 = e.clientX;
    const l0 = parseFloat(target.style.left);
    const w0 = target.offsetWidth;
    let moved = false;
    let ch = null;
    st.sel = { track: k, index: i };
    document.querySelectorAll("#paTlTracks .tc.sel").forEach((n) => n.classList.remove("sel"));
    target.classList.add("sel");
    $("#btnTlDel").disabled = false;
    paintProps();
    window.PostCanvas?.paint();
    if (frozen || k === "br") return; // B-roll (#92): chọn để xoá, không kéo
    let spare = null; // #154: hàng trống cuối nhóm cùng loại, thả vào = thêm hàng mới
    const addSpare = () => {
      if (spare || mode !== "move" || !ROW_KIND[k] || !row.dataset.tid) return;
      const same = [...document.querySelectorAll(`#paTlTracks .track[data-track="${k}"]`)];
      const labs = [...document.querySelectorAll(`#paTlLabels [data-track="${k}"]`)];
      same.at(-1).insertAdjacentHTML("afterend", `<div class="track tr-new" data-track="${k}" data-tid="__new"><span class="tr-empty">${ic("plus")}Thả vào đây để thêm hàng mới</span></div>`);
      labs.at(-1)?.insertAdjacentHTML("afterend", `<div class="tr-new" data-track="${k}">${ic("plus")}<span class="nm">Hàng mới</span></div>`);
      spare = true;
      window.lucide?.createIcons?.();
    };
    const dropSpare = () => document.querySelectorAll("#paTlTracks .tr-new, #paTlLabels .tr-new").forEach((n) => n.remove());
    const onMove = (ev) => {
      const dx = ev.clientX - x0;
      const to = k === "au" || k === "txt" || k === "ov" || k === "fx" ? rowAt(ev.clientX, ev.clientY, row.dataset.track) : null; // kéo sang track khác cùng loại
      if (!moved && Math.abs(dx) < 3 && Math.abs(ev.clientY - e.clientY) < 3 && !(to && to !== row)) return;
      moved = true;
      addSpare();
      if (to && to !== target.parentElement && !to.classList.contains("locked")) to.appendChild(target);
      target.classList.add("dragging");
      if (mode === "r") {
        const t1 = snapT(item.t1 + dx / st.pps, k, i);
        target.style.width = `${Math.max(6, x(t1) - l0)}px`;
        ch = { track: k, index: i, t1 };
        tip(`${t1.toFixed(2).replace(".", ",")} s`, x(t1));
      } else if (mode === "l") {
        const t0 = snapT(item.t0 + dx / st.pps, k, i);
        target.style.left = `${x(t0)}px`;
        target.style.width = `${Math.max(6, l0 + w0 - x(t0))}px`;
        ch = { track: k, index: i, t0 };
        tip(`${t0.toFixed(2).replace(".", ",")} s`, x(t0));
      } else if (k === "vid") {
        target.style.transform = `translate3d(${dx}px,0,0)`;
        const mid = item.t0 + (item.t1 - item.t0) / 2 + dx / st.pps;
        const to = layout(st.edit).clips.filter((c) => c.i !== i && c.t0 + (c.t1 - c.t0) / 2 < mid).length;
        ch = to !== i ? { track: k, index: i, to } : null;
      } else {
        const t0 = snapT(item.t0 + dx / st.pps, k, i);
        target.style.left = `${x(t0)}px`;
        ch = { track: k, index: i, t0, t1: t0 + (item.t1 - item.t0) };
        tip(`${t0.toFixed(2).replace(".", ",")} s`, x(t0));
        const lane = laneAt(target.parentElement, ev.clientY); // #175: kéo lên / xuống hàng con trong cùng track
        const was = target.parentElement === row ? Number(target.dataset.lane || 0) : -1;
        if (lane != null && lane !== was) {
          ch.lane = lane;
          Object.assign(target.style, { top: `calc(${lane} * var(--lh) + 5px)`, bottom: "auto", height: "calc(var(--lh) - 10px)" });
        }
      }
      if (ch && blk) ch.base = blk;
      const tid = target.parentElement.dataset.tid;
      if (ch && tid && tid !== row.dataset.tid) ch.tid = tid;
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      target.classList.remove("dragging");
      tip("");
      const fresh = target.parentElement?.dataset.tid === "__new";
      dropSpare();
      if (!moved) return;
      if (ch && fresh) return moveRow(ch, row.dataset.tid, true) || paint();
      if (ch && ch.tid && ROW_KIND[k] && emptied(st.edit, k, row.dataset.tid, i)) return moveRow(ch, row.dataset.tid, false) || paint();
      if (!ch || !submit(ch)) paint(); // agent bắt đầu diễn giữa lúc kéo: trả khối về chỗ cũ
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }

  // #154: khối sang hàng mới (fresh: thêm track trước) và / hoặc gọn track cũ vừa hết khối. Gửi một lô op, false khi khoá.
  function moveRow(ch, from, fresh) {
    const kind = ROW_KIND[ch.track];
    const tid = fresh ? newTrackId(st.edit, kind) : ch.tid;
    const m = manual(st.edit, { ...ch, tid: undefined });
    const ops = [...(fresh ? [{ op: "track.add", kind }] : []), { ...m.op, track: tid }];
    if (emptied(st.edit, ch.track, from, ch.index)) ops.push({ op: "track.remove", id: from });
    return submit(ops);
  }

  // #175: hàng con dưới con trỏ trong một hàng track nhiều dòng con; null khi hàng chỉ một dòng
  function laneAt(trackEl, cy) {
    const n = Number(trackEl?.dataset.lanes || 1);
    if (n < 2 || trackEl.dataset.tid === "__new") return null;
    const r = trackEl.getBoundingClientRect();
    return clamp(Math.floor(((cy - r.top) / r.height) * n), 0, n - 1);
  }

  // hàng track cùng loại dưới con trỏ (kéo khối sang track khác)
  function rowAt(cx, cy, kind) {
    const hit = document.elementFromPoint(cx, cy)?.closest("#paTlTracks .track[data-tid]");
    return hit && hit.dataset.track === kind ? hit : null;
  }

  function editText(target) {
    if (locked()) return;
    const k = target.dataset.k;
    const i = Number(target.dataset.i);
    const item = (st.edit[KEY[k]] || [])[i];
    if (!item || (k !== "cap" && k !== "txt")) return;
    const input = document.createElement("input");
    input.className = "tl-edit";
    input.value = item.text;
    input.style.left = target.style.left;
    input.style.width = `${Math.max(140, target.offsetWidth)}px`;
    target.parentElement.appendChild(input);
    input.focus();
    input.select();
    let done = false;
    const finish = (ok) => {
      if (done) return;
      done = true;
      const text = input.value.trim();
      input.remove();
      if (!ok || !text || text === item.text) return;
      submit({ track: k, index: i, text });
    };
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") e.preventDefault(), finish(true);
      if (e.key === "Escape") finish(false);
      e.stopPropagation();
    });
    input.addEventListener("blur", () => finish(true));
  }

  function removeSel() {
    if (!st.sel || !st.edit) return;
    const ch = { ...st.sel, remove: true };
    st.sel = null;
    submit(ch);
  }

  function split() {
    const a = activeAt(st.edit, st.t);
    if (!a.clip || st.t - a.clip.t0 < MIN_KEEP || a.clip.t1 - st.t < MIN_KEEP) return window.EmBongUI?.showToast("Đặt đầu phát vào giữa một clip để tách", true);
    submit({ track: "vid", index: a.clip.i, split: st.t });
  }

  // ---------- track (#143) ----------
  function trackCmd(tid, act) {
    const t = trackOf(tid);
    if (!t) return;
    if (act === "remove") {
      // Xoá track: track có khối thì hỏi 1 lần (xoá luôn các khối trong track); Hoàn tác được như mọi thao tác.
      const E = st.edit;
      const n = ["texts", "sounds", "overlays", "fx"].reduce((a, k) => a + (E[k] || []).filter((x) => x.track === tid).length, 0);
      if (n && !confirm(`Xoá track "${t.name || tid}" cùng ${n} khối trong đó?`)) return;
      if (st.sel && st.sel.tid === tid) st.sel = null;
      submit([{ op: "track.remove", id: tid }]);
      return;
    }
    submit([{ op: "track.set", id: tid, [act === "mute" ? "muted" : "locked"]: !(act === "mute" ? t.muted : t.locked) }]);
  }

  function addTrack(kind) {
    openAdd(false);
    if (!submit([{ op: "track.add", kind }])) return;
    setTimeout(() => ($("#paTlGrid").scrollTop = kind === "audio" ? 1e6 : 0), 400); // track mới: cuộn tới cho thấy
  }

  function openAdd(on) {
    const pop = $("#paTrackPop");
    if (!pop) return;
    pop.classList.toggle("hidden", !on);
    $("#btnTlAddTrack").setAttribute("aria-expanded", String(on));
  }

  // thuộc tính khối đang chọn: thanh trượt đổi số khi kéo, gửi khi thả; ô số / công tắc gửi ngay
  function onProp(e, commit) {
    const inp = e.target.closest("[data-prop]");
    if (!inp || !st.sel || !st.edit) return;
    const prop = inp.dataset.prop;
    const v = inp.type === "checkbox" ? inp.checked : Number(inp.value);
    if (inp.type === "range" && !commit) {
      const b = inp.parentElement.querySelector("b");
      if (b) b.textContent = prop === "volume_db" ? dbTxt(v) : `${Math.round(v * 100)}%`;
      return;
    }
    if (inp.type === "number" && !Number.isFinite(v)) return;
    submit({ track: st.sel.track, index: st.sel.index, set: { [prop]: inp.type === "number" ? Math.max(0, Math.round(v * 100) / 100) : v } });
  }

  function bind() {
    const tracks = $("#paTlTracks");
    $("#paTlLabels")?.addEventListener("click", (e) => {
      const b = e.target.closest(".tk-btn");
      const lab = e.target.closest("[data-tid]");
      if (b && lab) trackCmd(lab.dataset.tid, b.dataset.act);
    });
    $("#btnTlAddTrack")?.addEventListener("click", () => openAdd($("#paTrackPop").classList.contains("hidden")));
    $("#paTrackPop")?.addEventListener("click", (e) => {
      const b = e.target.closest("[data-add-track]");
      if (b) addTrack(b.dataset.addTrack);
    });
    document.addEventListener("pointerdown", (e) => !e.target.closest("#paTrackPop, #btnTlAddTrack") && openAdd(false));
    const props = $("#paTlProps");
    props?.addEventListener("input", (e) => onProp(e, false));
    props?.addEventListener("change", (e) => onProp(e, true));
    tracks.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || e.target.closest(".tl-edit")) return;
      const target = e.target.closest(".tc[data-k]");
      if (target && st.edit) return e.preventDefault(), startDrag(e, target);
      if (st.sel) (st.sel = null), paint(), paintProps();
      const r = tracks.getBoundingClientRect();
      seek(tAt(e.clientX - r.left));
    });
    tracks.addEventListener("dblclick", (e) => {
      const target = e.target.closest(".tc[data-k]");
      if (target) editText(target);
    });
    $("#btnTlUndo").addEventListener("click", () => submit([{ op: "undo" }]));
    $("#btnTlRedo").addEventListener("click", () => {
      if (locked()) return;
      const step = st.redo.pop();
      if (step) submit(step.ops, "redo");
      $("#btnTlRedo").disabled = !st.redo.length;
    });
    $("#btnTlSplit").addEventListener("click", split);
    $("#btnTlHurry").addEventListener("click", hurry);
    $("#btnTlDel").addEventListener("click", removeSel);
    $("#btnTlMagnet").addEventListener("click", (e) => {
      st.magnet = !st.magnet;
      e.currentTarget.classList.toggle("is-active", st.magnet);
    });
    const pop = $("#paCurPop");
    const gear = $("#btnTlGear");
    const openPop = (on) => {
      pop.classList.toggle("hidden", !on);
      gear.classList.toggle("is-active", on);
      gear.setAttribute("aria-expanded", String(on));
    };
    gear.addEventListener("click", () => openPop(pop.classList.contains("hidden")));
    document.addEventListener("pointerdown", (e) => !pop.classList.contains("hidden") && !e.target.closest("#paCurPop, #btnTlGear") && openPop(false));
    $("#paCurTrailOn").checked = st.trail;
    $("#paCurTrailOn").addEventListener("change", (e) => {
      st.trail = e.target.checked;
      localStorage.setItem("pa.cursorTrail", st.trail ? "1" : "0");
      if (!st.trail) $("#paCurTrail path")?.setAttribute("d", "");
    });
    $("#paCurStopOn").checked = st.stopTouch;
    $("#paCurStopOn").addEventListener("change", (e) => {
      st.stopTouch = e.target.checked;
      localStorage.setItem("pa.cursorStop", st.stopTouch ? "1" : "0");
    });
    // "Dừng khi tôi chạm chuột": người dùng bấm / kéo giữa lúc agent diễn → thôi diễn, áp ngay phần còn lại, ẩn con trỏ
    document.addEventListener("pointerdown", (e) => st.stopTouch && e.isTrusted && locked() && !e.target.closest("#paCurPop, #btnTlGear") && hurry(), true);
    $("#paTlSpeed").addEventListener("click", (e) => {
      const b = e.target.closest("[data-speed]");
      if (!b) return;
      st.speed = b.dataset.speed === "skip" ? "skip" : Number(b.dataset.speed);
      localStorage.setItem("pa.cursorSpeed", String(st.speed));
      paintSpeed();
      if (st.speed === "skip") cursorEl().classList.add("hidden"), hurry();
    });
    $("#paTlZoom").addEventListener("input", (e) => {
      const box = $("#paTlScroll");
      const center = tAt(box.scrollLeft + box.clientWidth / 2);
      st.zoom = Number(e.target.value) || 1;
      paint();
      box.scrollLeft = Math.max(0, x(center) - box.clientWidth / 2);
    });
    document.addEventListener("keydown", (e) => {
      if (!visible() || !st.sel || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || "")) return;
      if (e.key === "Delete" || e.key === "Backspace") e.preventDefault(), removeSel();
    });
    $("#btnLivePlay").addEventListener("click", () => play(!st.playing));
    $("#btnLiveStart").addEventListener("click", () => seek(0));
    $("#btnLiveEnd").addEventListener("click", () => seek(total()));
    for (const p of [player(), buffer()].filter(Boolean)) {
      p.addEventListener("ready", () => {
        st.reloadMs = Math.round(performance.now() - (st.reloadAt || performance.now()));
        p.seek(st.t); // giữ vị trí tua qua lần nạp lại
        if (p === player()) return st.playing && p.play();
        clearTimeout(swapTimer); // bộ đệm: chờ painted (khung đầu đã vẽ đủ tài nguyên); file MP4 thì đổi ngay
        if (p.hasAttribute("type")) swap();
        else swapTimer = setTimeout(() => p === buffer() && swap(), SWAP_WAIT);
      });
      p.addEventListener("painted", () => p === buffer() && swap());
      p.addEventListener("ended", () => p === player() && st.playing && ((st.t = total()), paintHead(), play(false)));
    }
    window.addEventListener("resize", () => st.edit && paint());
    paintSpeed();
  }

  function paintSpeed() {
    document.querySelectorAll("#paTlSpeed [data-speed]").forEach((b) => b.classList.toggle("is-active", b.dataset.speed === String(st.speed)));
  }

  // ---------- cổng cho post-agent.js ----------
  function load(edit, opts = {}) {
    play(false);
    const rev = (edit && edit.rev) || 0;
    Object.assign(st, { gen: st.gen + 1, edit: edit || null, base: edit || null, rev, mix: "", t: 0, sel: null, plan: [], queue: [], acting: false, hurry: false, lastUse: "", mine: new Map(), hist: [], redo: [] });
    if (opts.url !== undefined) st.url = opts.url;
    if (opts.mediaDir !== undefined) st.mediaDir = opts.mediaDir;
    file = "";
    paint();
    showFrame();
    paintLock();
  }

  function onOp(data) {
    if (!data || !data.edit) return;
    if (!st.edit) return load(data.edit);
    const rev = Number(data.rev) || 0;
    enqueue(st.queue, { rev, op: data.op, edit: data.edit, by: data.by, item: data.item, use: data.use, group: data.group || "" });
    paintLock();
    pump();
  }

  // #118: bản trộn tiếng xem trước mới xong (hoặc lỗi): nạp lại player, server chọn bản trộn khớp bản dựng hiện tại
  // (lỗi thì về tiếng clip). Gộp các sự kiện tới dồn (phát lại khi nối stream) thành một lần nạp.
  let mixTimer = 0;
  function onAudio(data) {
    if (!data || !data.key || !st.edit) return;
    st.mix = data.error ? `${data.key}-x` : data.key;
    clearTimeout(mixTimer);
    mixTimer = setTimeout(showFrame, 60);
  }

  // Kế hoạch từ say / step: [{track: txt|cap|fx|vid|au, t0, t1, label}] vẽ viền đứt tới khi agent áp thao tác trùng chỗ.
  function setPlan(items) {
    st.plan = (Array.isArray(items) ? items : []).filter((p) => p && ROW_KEYS.includes(p.track) && p.t1 > p.t0);
    paint();
  }

  // post-agent gọi mỗi lần vẽ chế độ Hiện: chỉ vẽ lại khi bề rộng đổi (lúc tab vừa hiện), không cắt ngang con trỏ đang diễn.
  let lastW = -1;
  function refresh() {
    const w = $("#paTlScroll")?.clientWidth || 0;
    if (move || w === lastW) return;
    lastW = w;
    paint();
  }

  // #153: post-agent báo trạng thái chép lời của bản dựng đang mở: null = hiện video, {pending: true} = chưa biết (giữ video,
  // không che), {name, clips} = loading "Đang chép lời…" ở khung xem trước + khối clip mờ có vòng quay.
  // Bước + thanh tiến độ ước theo thời gian (Whisper không báo %): eta giây từ lúc vào bước, dừng ở 95 % tới khi xong.
  let asrTimer = 0;
  function paintAsr() {
    const g = st.gate && !st.gate.pending ? st.gate : null;
    const box = $("#paAsr");
    if (!box) return;
    box.classList.toggle("hidden", !g);
    clearTimeout(asrTimer);
    if (!g) return;
    const n = g.step === "mix" ? 2 : 1;
    $("#paAsrTitle").textContent = g.step === "mix" ? "Đang dựng xem trước…" : "Đang chép lời…";
    $("#paAsrName").textContent = `${g.name || ""}${g.clips > 1 ? ` · ${g.clips} clip` : ""}`;
    const spent = (performance.now() - (st.gateAt || performance.now())) / 1000;
    const eta = Math.max(1, Number(g.eta) || 5);
    const p = Math.min(0.95, spent / eta);
    $("#paAsrBar").style.width = `${Math.round(((n - 1 + p) / 2) * 100)}%`;
    const left = Math.max(1, Math.round(eta - spent));
    $("#paAsrMeta").textContent = `Bước ${n}/2 · ${spent < eta ? `còn khoảng ${left} giây` : "sắp xong"}`;
    asrTimer = setTimeout(paintAsr, 250);
  }

  function setGate(g) {
    const before = JSON.stringify(st.gate || null);
    if ((g && g.step) !== (st.gate && st.gate.step)) st.gateAt = performance.now();
    st.gate = g || null;
    if (JSON.stringify(st.gate) === before) return;
    if (!st.gate) st.reloadAt = performance.now();
    paint();
    showFrame();
  }

  // MP4 đã render (mở từ hàng chờ Nền) phát trên cùng player; "" = về composition của bản dựng
  function showFile(url) {
    if ((url || "") === file) return;
    file = url || "";
    showFrame();
  }

  // ---------- cổng cho thư viện kéo thả (post-library.js, #108) ----------
  const tracksBox = () => $("#paTlTracks").getBoundingClientRect();
  const timeAt = (clientX) => clamp(tAt(clientX - tracksBox().left), 0, Math.max(total(), 0));
  function trackAt(cx, cy) {
    const hit = document.elementFromPoint(cx, cy)?.closest("#paTlTracks .track[data-track]");
    return hit ? hit.dataset.track : "";
  }
  // #143: id track (audio-2, overlay-1…) dưới con trỏ; "" khi hàng không phải track của edit.tracks
  function tidAt(cx, cy) {
    const hit = document.elementFromPoint(cx, cy)?.closest("#paTlTracks .track[data-tid]");
    return hit ? hit.dataset.tid : "";
  }
  // chỗ nối gần mốc t nhất (index của joins), -1 khi chưa có chỗ nối; within: chỉ nhận trong bán kính (giây)
  function jointNear(t, within = Infinity) {
    const clips = layout(st.edit).clips;
    let best = -1;
    let d = within;
    for (let i = 1; i < clips.length; i++) if (Math.abs(clips[i].t0 - t) <= d) (d = Math.abs(clips[i].t0 - t)), (best = i - 1);
    return best;
  }
  // khung nét đứt + nhãn mốc giờ chỗ thả; null = xoá
  function hint(h) {
    st.drop = h;
    document.querySelectorAll("#paTlTracks .tc.drop.lib, #paTlTracks .drop-tip").forEach((n) => n.remove());
    document.querySelectorAll("#paTlTracks .track.hot, #paTlTracks .joint-mk.hot").forEach((n) => n.classList.remove("hot"));
    if (!h) return;
    const row = (h.tid && document.querySelector(`#paTlTracks .track[data-tid="${h.tid}"]`)) || document.querySelector(`#paTlTracks .track[data-track="${h.track}"]`);
    if (!row) return;
    row.classList.add("hot");
    if (h.joint != null) document.querySelector(`#paTlTracks .joint-mk[data-i="${h.joint}"]`)?.classList.add("hot");
    row.insertAdjacentHTML("beforeend", `<div class="tc drop lib" style="left:${x(h.t0).toFixed(1)}px;width:${Math.max(6, x(h.t1 - h.t0)).toFixed(1)}px">${escHtml(h.label || "")}</div>`);
    if (h.tip) $("#paTlTracks").insertAdjacentHTML("beforeend", `<span class="drop-tip" style="left:${x(h.t0).toFixed(1)}px;top:${row.offsetTop - 4}px">${escHtml(h.tip)}</span>`);
  }
  // thao tác lấy từ thư viện: gửi nối tiếp như sửa tay; agent còn op chờ diễn thì từ chối (false)
  const submitOps = (ops) => Array.isArray(ops) && ops.length > 0 && submit(ops);

  // #154: chọn khối từ khung xem trước (post-canvas.js): timeline sáng đúng khối; null = bỏ chọn
  function select(sel) {
    st.sel = sel;
    document.querySelectorAll("#paTlTracks .tc.sel").forEach((n) => n.classList.remove("sel"));
    if (sel) el(sel.track, sel.index)?.classList.add("sel");
    $("#btnTlDel").disabled = !sel;
    paintProps();
    window.PostCanvas?.paint();
  }

  window.PostTimeline = {
    load, onOp, onAudio, setPlan, setGate, paint: refresh, seek, showFile, x, state: st, hasEdit: () => Boolean(st.edit),
    select, change: (ch) => submit(ch), locked, removeSel, player, lanes,
    total, layout: () => layout(st.edit), timeAt, trackAt, tidAt, jointNear, hint, submitOps, fmt, snap: (t) => snapT(t, "", -1),
  };
  document.addEventListener("DOMContentLoaded", () => {
    if (!$("#paTl")) return;
    bind();
    paint();
  });
})();
