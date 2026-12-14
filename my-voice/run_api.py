# GPT-SoVITS api_v2 launcher for this PC (CPU, no shared FFmpeg DLLs).
# torchaudio.load in new torch versions needs torchcodec + shared FFmpeg; replace it with soundfile.
import os, sys, runpy
import numpy as np
import soundfile as sf
import torch
import torchaudio


def _load(path, frame_offset=0, num_frames=-1, normalize=True, channels_first=True, *a, **k):
    data, sr = sf.read(str(path), dtype="float32", always_2d=True)
    if frame_offset or num_frames > 0:
        end = None if num_frames <= 0 else frame_offset + num_frames
        data = data[frame_offset:end]
    t = torch.from_numpy(np.ascontiguousarray(data.T if channels_first else data))
    return t, sr


torchaudio.load = _load

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "GPT-SoVITS")
os.chdir(ROOT)
sys.path.insert(0, ROOT)
sys.path.insert(0, os.path.join(ROOT, "GPT_SoVITS"))
sys.argv = ["api_v2.py", "-a", "127.0.0.1", "-p", "9880", "-c", "GPT_SoVITS/configs/tts_cpu.yaml"] + sys.argv[1:]
runpy.run_path(os.path.join(ROOT, "api_v2.py"), run_name="__main__")
