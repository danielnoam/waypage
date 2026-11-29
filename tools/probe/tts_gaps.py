import sys, time, os, numpy as np, sherpa_onnx as so

QUIET = 0.01
LEAD_MS, SENTENCE_MS, END_MS = 30, 250, 80
PARAS = [
    "The ship left the harbour before dawn. Nobody on the quay waved. By noon the coast was a grey line, and then it was gone.",
    "Maria kept to her cabin for the first two days. She wrote letters she did not mean to send. On the third morning she went up on deck.",
    "\"Stop,\" he said. The wind took the word away.",
    "It was, she decided later, the longest summer of her life, and the shortest.",
]

def first(s):
    i = 0
    while i < len(s) and abs(s[i]) < QUIET: i += 1
    return i
def after(s):
    i = len(s)
    while i > 0 and abs(s[i-1]) < QUIET: i -= 1
    return i

def runs(x, sr, thr, min_ms=40):
    q = np.abs(x) < thr
    out, start = [], None
    for i, v in enumerate(q):
        if v and start is None: start = i
        if not v and start is not None:
            if (i - start) * 1000 / sr >= min_ms: out.append((start * 1000 // sr, (i - start) * 1000 // sr))
            start = None
    if start is not None and (len(x) - start) * 1000 / sr >= min_ms: out.append((start * 1000 // sr, (len(x) - start) * 1000 // sr))
    return out

def make(tts, text, sid, extra):
    sr = tts.sample_rate; per = max(1, sr // 1000)
    out, chunks, tail, started = [], [], [None], [False]
    t0 = time.time(); firstAt = [None]
    def cb(samples, progress):
        s = np.array(samples, dtype=np.float32)
        if firstAt[0] is None: firstAt[0] = time.time() - t0
        chunks.append(s)
        frm = 0
        if not started[0]:
            frm = max(0, first(s) - LEAD_MS * per)
            if frm >= len(s): return 1
            started[0] = True
        elif tail[0] is not None: out.append(tail[0])
        e = after(s)
        if e > frm: out.append(s[frm:e])
        keep = min(len(s) - e, SENTENCE_MS * per)
        tail[0] = s[e:e+keep] if keep > 0 else None
        return 1
    g = so.GenerationConfig(); g.sid = sid; g.speed = 1.0; g.silence_scale = 0.2
    for k, v in extra.items(): g.extra[k] = v
    tts.generate(text, g, cb)
    took = time.time() - t0
    if tail[0] is not None: out.append(tail[0][:END_MS * per])
    return chunks, np.concatenate(out) if out else np.zeros(0, np.float32), took, firstAt[0]

def report(name, tts, sid=0, extra={}):
    sr = tts.sample_rate
    print(f"\n===== {name}  sr={sr}")
    make(tts, "Warm up.", sid, extra)
    total_audio = total_took = 0
    for p in PARAS:
        chunks, o, took, fa = make(tts, p, sid, extra)
        dur = sum(len(c) for c in chunks) / sr
        total_audio += dur; total_took += took
        print(f"-- piece {p[:40]!r}: chunks={len(chunks)} audio={dur:.2f}s made in {took:.2f}s first chunk {fa:.2f}s")
        for c in chunks:
            lead = first(c) * 1000 // sr; trail = (len(c) - after(c)) * 1000 // sr
            tailpart = c[after(c):]
            floor = float(np.sqrt(np.mean(tailpart ** 2))) if len(tailpart) else 0
            print(f"   chunk {len(c)*1000//sr}ms raw lead quiet {lead}ms raw trailing quiet {trail}ms tail rms {floor:.5f}")
        print(f"   trimmed piece {len(o)*1000//sr}ms; quiet runs >=40ms at 0.01 (start,len ms): {runs(o, sr, QUIET)}")
        print(f"   quiet runs >=40ms at 0.003: {runs(o, sr, 0.003)}")
    print(f"RTF {total_took/total_audio:.2f} (threads 2)")

kind, d = sys.argv[1], sys.argv[2]
mc = so.OfflineTtsModelConfig(num_threads=2)
if kind == 'piper':
    model = [f for f in os.listdir(d) if f.endswith('.onnx')][0]
    mc.vits = so.OfflineTtsVitsModelConfig(model=f"{d}/{model}", tokens=f"{d}/tokens.txt", data_dir=f"{d}/espeak-ng-data")
else:
    lex = ",".join(f"{d}/{l}" for l in ["lexicon-us-en.txt", "lexicon-zh.txt"] if os.path.isfile(f"{d}/{l}"))
    model = [f for f in os.listdir(d) if f.endswith('.onnx')][0]
    mc.kokoro = so.OfflineTtsKokoroModelConfig(model=f"{d}/{model}", voices=f"{d}/voices.bin", tokens=f"{d}/tokens.txt", data_dir=f"{d}/espeak-ng-data", lexicon=lex)
tts = so.OfflineTts(so.OfflineTtsConfig(model=mc, max_num_sentences=1, silence_scale=0.2))
report(d, tts)
