"""Cuts, layers and levels real recordings. Recipes are in recipes.py, sources and licenses in SOURCES.md."""
import functools, glob, os, subprocess
import numpy as np
from scipy.signal import butter, fftconvolve, resample_poly, sosfilt, sosfiltfilt

SR = 48000
SRC = os.environ.get('SOUND_SOURCES', 'sound-sources')


@functools.lru_cache(maxsize=None)
def load(path):
    """Stereo float samples of a file under the sources folder. Accepts a glob, so versions of a name still resolve."""
    hits = sorted(glob.glob(os.path.join(SRC, path), recursive=True)) or [path]
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', hits[0], '-ac', '2', '-ar', str(SR), '-f', 'f32le', '-'], capture_output=True, check=True).stdout
    x = np.frombuffer(raw, np.float32).reshape(-1, 2).astype(np.float64)
    return x / (np.abs(x).max() + 1e-9)


def onsets(x, share=0.35, gap=0.25):
    """Start of every separate event, in samples. The start is where the sound first rises clearly over what came before."""
    n = 96
    m = np.abs(x).max(axis=1)
    e = np.array([m[i:i + n].max() for i in range(0, len(m) - n, n)])
    out, last = [], -10**9
    for i in np.flatnonzero(e > share * e.max()):
        if (i - last) * n > gap * SR:
            j = i
            while j > 0 and i - j < 12 and e[j - 1] > 0.04 * e.max():
                j -= 1
            out.append(max(0, j * n - 24))
        last = i
    return out


def band(x, lo=None, hi=None, order=2):
    if lo: x = sosfilt(butter(order, lo, 'hp', fs=SR, output='sos'), x, axis=0)
    if hi: x = sosfilt(butter(order, hi, 'lp', fs=SR, output='sos'), x, axis=0)
    return x


def pitch(x, rate):
    if rate == 1: return x
    up, down = 200, max(1, round(200 * rate))
    return resample_poly(x, up, down, axis=0)


def cut(path, event=0, at=None, dur=0.4, rate=1.0, lo=None, hi=None, fade=0.4, share=0.35):
    """One event from a recording: event picks the nth onset, at is a start time in seconds instead. fade is the share of dur spent fading."""
    x = load(path)
    s = int(at * SR) if at is not None else onsets(x, share)[event]
    y = pitch(x[s:s + int(dur * SR * rate) + 1], rate)[:int(dur * SR)]
    y = band(y, lo, hi).copy()
    a = min(24, len(y)); y[:a] *= np.linspace(0, 1, a)[:, None]
    f = max(1, int(len(y) * fade)); y[-f:] *= (0.5 + 0.5 * np.cos(np.linspace(0, np.pi, f)))[:, None]
    return y / (np.abs(y).max() + 1e-9)


def mix(*layers):
    """Layers are (sound, gain in dB, delay in ms)."""
    parts = [(x * 10 ** (g / 20), int(d * SR / 1000)) for x, g, d in layers]
    out = np.zeros((max(len(x) + d for x, d in parts), 2))
    for x, d in parts: out[d:d + len(x)] += x
    return out


def loudness(x):
    """Loudest 100 ms with the ITU-R BS.1770 weighting, the same measure as loudness() in ../dsp.ts."""
    y = np.vstack([x, np.zeros((SR // 10, x.shape[1]))])
    hp = sosfilt(butter(2, 38, 'hp', fs=SR, output='sos'), y, axis=0)
    y = hp + 0.585 * sosfilt(butter(1, 1500, 'hp', fs=SR, output='sos'), hp, axis=0)
    p = np.cumsum(np.vstack([np.zeros((1, y.shape[1])), y ** 2]), axis=0); n = SR // 10
    return 10 * np.log10(((p[n:] - p[:-n]) / n).mean(axis=1).max() + 1e-12)


def level(x, target, ceiling=0.89):
    """Sets the loudness. Peaks over the ceiling are rounded, never cut flat."""
    knee = 0.55 * ceiling
    soft = lambda v: np.where(np.abs(v) <= knee, v, np.sign(v) * (knee + (ceiling - knee) * np.tanh((np.abs(v) - knee) / (ceiling - knee))))
    g = 10 ** ((target - loudness(x)) / 20)
    for _ in range(8):
        y = soft(x * g); g *= 10 ** ((target - loudness(y)) / 20)
    return y


def phone(x):
    """What a phone speaker loses (dB)."""
    return loudness(sosfilt(butter(4, 500, 'hp', fs=SR, output='sos'), x, axis=0)) - loudness(x)
