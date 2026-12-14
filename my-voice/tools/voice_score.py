# 화자 유사도 측정: GPT-SoVITS에 들어 있는 ERes2NetV2 화자 인식 모델로 임베딩을 뽑아 코사인 유사도 계산
# 사용: python voice_score.py <기준 wav 폴더 또는 목록 파일> <비교할 wav ...>
import os, sys, json
import numpy as np, soundfile as sf, torch, librosa

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "GPT-SoVITS")
os.chdir(ROOT); sys.path.insert(0, os.path.join(ROOT, "GPT_SoVITS"))
from sv import SV  # noqa: E402

sv = SV("cpu", False)


def emb(path):
    y, sr = sf.read(path, dtype="float32", always_2d=True)
    y = librosa.resample(y.mean(1), orig_sr=sr, target_sr=16000)
    # 음량 차이가 점수에 섞이지 않도록 모든 파일을 같은 RMS(-20dBFS)로 맞춤
    rms = np.sqrt(np.mean(y ** 2)) + 1e-9
    y = np.clip(y * (0.1 / rms), -1, 1).astype("float32")
    e = sv.compute_embedding3(torch.from_numpy(y).unsqueeze(0))[0].numpy()
    return e / np.linalg.norm(e)


def main():
    a = sys.argv[1]  # JSON 또는 JSON 파일 경로: {"truth":[...], "groups":{"name":[files]}}
    spec = json.load(open(a, encoding="utf-8-sig")) if os.path.exists(a) else json.loads(a)
    T = np.stack([emb(f) for f in spec["truth"]]); c = T.mean(0); c /= np.linalg.norm(c)
    out = {}
    for name, files in spec["groups"].items():
        s = [float(emb(f) @ c) for f in files]
        out[name] = {"mean": round(float(np.mean(s)), 3), "each": [round(x, 3) for x in s]}
    print(json.dumps(out, ensure_ascii=False))


main()
