# 참조 음성 조건을 바꿔 가며 같은 문장을 만들어 비교용 wav를 남김 (엔진 :9880 사용)
import json, os, subprocess, sys, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
MV = os.path.join(HERE, "..")
REC = os.path.join(MV, "recordings")
EXP = os.path.join(MV, "test", "exp")
os.makedirs(EXP, exist_ok=True)
state = json.load(open(os.path.join(MV, "state.json"), encoding="utf-8"))
recs = {int(k): v for k, v in state["recs"].items()}

TEST = ["주말에 가족끼리 다녀온 카페를 소개할게요.", "아이가 정말 좋아해서 벌써 세 번째 샀어요.", "해리포터 덕후라면 꼭 사야 하는 집캉스 필수템이에요!"]


def ff(args):
    subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", *args], check=True)


def norm(i):
    """참조 녹음 음량 올리기(피크 -1dB 근처, 낮은 웅웅거림 제거)"""
    src = os.path.join(REC, recs[i]["file"]); dst = os.path.join(EXP, f"norm_{i}.wav")
    if not os.path.exists(dst):
        ff(["-i", src, "-af", "highpass=f=60,loudnorm=I=-18:TP=-1.5:LRA=11", "-ar", "32000", "-ac", "1", dst])
    return dst


def join(ids):
    """여러 녹음을 0.35초 간격으로 이어 붙여 긴 참조(최대 10초) 만들기"""
    dst = os.path.join(EXP, "join_" + "_".join(map(str, ids)) + ".wav")
    files = [norm(i) for i in ids]
    inputs = sum([["-i", f] for f in files], [])
    n = len(files)
    flt = "".join(f"[{k}:a]apad=pad_dur=0.35[a{k}];" for k in range(n)) + "".join(f"[a{k}]" for k in range(n)) + f"concat=n={n}:v=0:a=1[o]"
    ff([*inputs, "-filter_complex", flt, "-map", "[o]", "-ar", "32000", "-ac", "1", dst])
    return dst, " ".join(recs[i]["text"] for i in ids)


def tts(text, ref, prompt, aux=(), speed=1.0, temp=1.0, out=None):
    body = dict(text=text, text_lang="ko", ref_audio_path=ref, prompt_text=prompt, prompt_lang="ko", aux_ref_audio_paths=list(aux),
                text_split_method="cut5", batch_size=1, media_type="wav", streaming_mode=False, speed_factor=speed,
                temperature=temp, top_k=15, top_p=1, seed=1234, parallel_infer=True, repetition_penalty=1.35)
    req = urllib.request.Request("http://127.0.0.1:9880/tts", data=json.dumps(body).encode(), headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=600) as r:
        open(out, "wb").write(r.read())
    return out


def run(name, ref, prompt, aux=(), speed=1.0):
    files = []
    for k, t in enumerate(TEST):
        files.append(tts(t, ref, prompt, aux, speed, out=os.path.join(EXP, f"{name}_{k}.wav")))
    return files


if __name__ == "__main__":
    which = sys.argv[1:]
    main = state["ref"]["main"]; aux = state["ref"]["aux"]
    res = {}
    if "A" in which:  # 지금 설정 그대로 (원본 작은 녹음 + 보조 7개, 1.15배)
        res["A"] = run("A", os.path.join(REC, recs[main]["file"]), recs[main]["text"], [os.path.join(REC, recs[i]["file"]) for i in aux], 1.15)
    if "B" in which:  # 음량 정상화한 같은 참조, 보조 없음, 1.0배
        res["B"] = run("B", norm(main), recs[main]["text"], (), 1.0)
    if "C" in which:  # 음량 정상화 + 이어 붙인 긴 참조(약 8~10초), 보조 없음
        ids = json.loads(os.environ.get("JOIN", "[1,2]"))
        ref, prompt = join(ids); res["C"] = run("C", ref, prompt, (), 1.0)
    if "D" in which:  # C + 정상화한 보조 참조 3개
        ids = json.loads(os.environ.get("JOIN", "[1,2]"))
        ref, prompt = join(ids); res["D"] = run("D", ref, prompt, [norm(i) for i in aux[:3]], 1.0)
    print(json.dumps(res, ensure_ascii=False))
