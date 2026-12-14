# 내 목소리 학습(파인튜닝) — GPT-SoVITS v2ProPlus, CPU
# 사용: python train.py <버전id> [SoVITS 에폭=8] [GPT 에폭=15]
# 진행 표시: "@@STEP n/6 이름", 끝나면 "@@DONE {json}" 출력 (대시보드 서버가 읽음)
import glob, json, os, shutil, subprocess, sys, time

import yaml

MV = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ROOT = os.path.join(MV, "GPT-SoVITS")
PY = os.path.join(MV, ".venv", "Scripts", "python.exe")
VERSION = "v2ProPlus"
PM = os.path.join(ROOT, "GPT_SoVITS", "pretrained_models")

pid = sys.argv[1]
S2_EP = int(sys.argv[2]) if len(sys.argv) > 2 else 8
S1_EP = int(sys.argv[3]) if len(sys.argv) > 3 else 15

state = json.load(open(os.path.join(MV, "state.json"), encoding="utf-8"))
prof = state["profiles"][pid]
rec_dir = os.path.join(MV, "recordings", pid)
exp = f"mv_{pid}"
opt_dir = os.path.join(ROOT, "logs", exp)
model_dir = os.path.join(MV, "models", pid)
src_dir = os.path.join(opt_dir, "src")
for d in (opt_dir, model_dir, src_dir):
    os.makedirs(d, exist_ok=True)


def step(n, label):
    print(f"@@STEP {n}/6 {label}", flush=True)


def run(script, env_extra, args=()):
    env = dict(os.environ)
    env.update({"version": VERSION, "is_half": "False", "i_part": "0", "all_parts": "1", "exp_name": exp, "opt_dir": opt_dir,
                "PYTHONIOENCODING": "utf-8", "PYTHONUTF8": "1", "KMP_DUPLICATE_LIB_OK": "TRUE",
                "PYTHONPATH": os.pathsep.join([ROOT, os.path.join(ROOT, "GPT_SoVITS")])})
    env.update(env_extra)
    t = time.time()
    subprocess.run([PY, "-s", script, *args], cwd=ROOT, env=env, check=True)
    print(f"@@TIME {script} {time.time() - t:.0f}s", flush=True)


# 0) 학습 목록: 녹음 음량 정상화(32kHz) + "경로|화자|언어|문장"
step(1, "녹음 정리")
lines = []
for k, r in sorted(prof["recs"].items(), key=lambda kv: int(kv[0])):
    src = os.path.join(rec_dir, r["file"])
    if not os.path.exists(src) or r["dur"] < 0.8:
        continue
    dst = os.path.join(src_dir, f"rec_{int(k) + 1:02d}.wav")
    subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-i", src, "-af", "highpass=f=60,loudnorm=I=-18:TP=-1.5:LRA=11",
                    "-ar", "32000", "-ac", "1", dst], check=True)
    text = r["text"].replace("|", " ").strip()
    lines.append(f"{dst}|{exp}|ko|{text}")
if len(lines) < 5:
    raise SystemExit("녹음이 너무 적어요 (5개 이상 필요)")
inp_text = os.path.join(opt_dir, "train.list")
open(inp_text, "w", encoding="utf-8").write("\n".join(lines) + "\n")
print(f"@@INFO {len(lines)}개 녹음으로 학습", flush=True)

# 이전 학습 중간 파일 지우고 새로
for f in ["2-name2text.txt", "6-name2semantic.tsv"]:
    p = os.path.join(opt_dir, f)
    if os.path.exists(p):
        os.remove(p)
for d in ["3-bert", "4-cnhubert", "5-wav32k", "7-sv_cn", "logs_s2_" + VERSION, "logs_s1_" + VERSION]:
    shutil.rmtree(os.path.join(opt_dir, d), ignore_errors=True)

common = {"inp_text": inp_text, "inp_wav_dir": ""}
step(2, "글자·발음 특징 뽑기")
run("GPT_SoVITS/prepare_datasets/1-get-text.py", {**common, "bert_pretrained_dir": os.path.join(PM, "chinese-roberta-wwm-ext-large")})
os.replace(os.path.join(opt_dir, "2-name2text-0.txt"), os.path.join(opt_dir, "2-name2text.txt"))

step(3, "목소리 특징 뽑기")
run("GPT_SoVITS/prepare_datasets/2-get-hubert-wav32k.py", {**common, "cnhubert_base_dir": os.path.join(PM, "chinese-hubert-base")})
run("GPT_SoVITS/prepare_datasets/2-get-sv.py", {**common, "sv_path": os.path.join(PM, "sv", "pretrained_eres2netv2w24s4ep4.ckpt")})
s2cfg_path = os.path.join(ROOT, "GPT_SoVITS", "configs", f"s2{VERSION}.json")
run("GPT_SoVITS/prepare_datasets/3-get-semantic.py", {**common, "pretrained_s2G": os.path.join(PM, "v2Pro", "s2Gv2ProPlus.pth"), "s2config_path": s2cfg_path})
sem = open(os.path.join(opt_dir, "6-name2semantic-0.tsv"), encoding="utf-8").read().strip("\n")
open(os.path.join(opt_dir, "6-name2semantic.tsv"), "w", encoding="utf-8").write("item_name\tsemantic_audio\n" + sem + "\n")
os.remove(os.path.join(opt_dir, "6-name2semantic-0.tsv"))

# SoVITS(음색) 학습
step(4, f"음색 학습 (SoVITS {S2_EP}에폭)")
for f in glob.glob(os.path.join(model_dir, "*.pth")) + glob.glob(os.path.join(model_dir, "*.ckpt")):
    os.remove(f)
data = json.load(open(s2cfg_path, encoding="utf-8"))
data["train"].update({"fp16_run": False, "batch_size": 4, "epochs": S2_EP, "text_low_lr_rate": 0.4,
                      "pretrained_s2G": os.path.join(PM, "v2Pro", "s2Gv2ProPlus.pth"), "pretrained_s2D": os.path.join(PM, "v2Pro", "s2Dv2ProPlus.pth"),
                      "if_save_latest": True, "if_save_every_weights": True, "save_every_epoch": S2_EP, "gpu_numbers": "0", "grad_ckpt": False, "lora_rank": 32})
data["model"]["version"] = VERSION
data["data"]["exp_dir"] = data["s2_ckpt_dir"] = opt_dir
data["save_weight_dir"] = model_dir
data["name"] = exp
data["version"] = VERSION
s2tmp = os.path.join(opt_dir, "tmp_s2.json")
json.dump(data, open(s2tmp, "w", encoding="utf-8"))
os.makedirs(os.path.join(opt_dir, f"logs_s2_{VERSION}"), exist_ok=True)
run("GPT_SoVITS/s2_train.py", {}, ["--config", s2tmp])

# GPT(말투·발음 리듬) 학습
step(5, f"말투·발음 학습 (GPT {S1_EP}에폭)")
cfg = yaml.load(open(os.path.join(ROOT, "GPT_SoVITS", "configs", "s1longer-v2.yaml"), encoding="utf-8"), Loader=yaml.FullLoader)
cfg["train"].update({"precision": "32", "batch_size": 4, "epochs": S1_EP, "save_every_n_epoch": S1_EP, "if_save_every_weights": True,
                     "if_save_latest": True, "if_dpo": False, "half_weights_save_dir": model_dir, "exp_name": exp})
cfg["pretrained_s1"] = os.path.join(PM, "s1v3.ckpt")
cfg["train_semantic_path"] = os.path.join(opt_dir, "6-name2semantic.tsv")
cfg["train_phoneme_path"] = os.path.join(opt_dir, "2-name2text.txt")
cfg["output_dir"] = os.path.join(opt_dir, f"logs_s1_{VERSION}")
s1tmp = os.path.join(opt_dir, "tmp_s1.yaml")
yaml.dump(cfg, open(s1tmp, "w", encoding="utf-8"), default_flow_style=False)
run("GPT_SoVITS/s1_train.py", {"hz": "25hz"}, ["--config_file", s1tmp])

step(6, "마무리")
newest = lambda pat: max(glob.glob(os.path.join(model_dir, pat)), key=os.path.getmtime)
out = {"sovits": newest("*.pth"), "gpt": newest("*.ckpt"), "recCount": len(lines), "s2Epochs": S2_EP, "s1Epochs": S1_EP}
print("@@DONE " + json.dumps(out, ensure_ascii=False), flush=True)
