"""python3 build.py <out folder> <client/sounds>: renders every recorded sound into a few MP3 strips with an index, and reports measurements.
Each strip starts with a click, so a player can find the exact start whatever silence its MP3 decoder adds."""
import json, os, subprocess, sys
from concurrent.futures import ProcessPoolExecutor
import numpy as np
from lab import SR, level, loudness, phone
from recipes import GUNS, HITS, WORLD, gun

out = sys.argv[1]; now = sys.argv[2]  # the folder with the sounds the game has today
os.makedirs(out, exist_ok=True)


def tidy(x):
    m = np.abs(x).max(axis=1); x = x[max(0, np.argmax(m > m.max() * 0.08) - 48):]; m = np.abs(x).max(axis=1); end = np.flatnonzero(m > m.max() * 0.003)[-1] + 480
    x = x[:end].copy(); n = min(960, len(x)); x[-n:] *= np.linspace(1, 0, n)[:, None]; return x


def one(job):
    strip, name, take = job
    if strip.startswith('guns-'): x = level(gun(name, take, strip == 'guns-heavy'), GUN_LEVEL[name])
    else: f = {**HITS, **WORLD}[name][-1]; x = level(f(take).mean(axis=1, keepdims=True).repeat(2, 1), HIT_LEVEL[name] if strip == 'hits' else WORLD[name][0])
    return strip, name, tidy(x)


jobs = [(f'guns-{v}', g, t) for v in ('raw', 'heavy') for g in [*GUNS, 'ricochet'] for t in range(3)]
jobs += [('hits', n, t) for n, (k, _) in HITS.items() for t in range(k)] + [('world', n, t) for n, (_, k, _) in WORLD.items() for t in range(k)]


def today(name):
    """How loud the game's current version of a sound is, so that both can be compared fairly."""
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', f'{now}/{name}.mp3', '-ac', '2', '-ar', str(SR), '-f', 'f32le', '-'], capture_output=True, check=True).stdout
    return loudness(np.frombuffer(raw, np.float32).reshape(-1, 2).astype(np.float64))


GUN_LEVEL = {g: today(g + '1') for g in [*GUNS, 'ricochet']}
# The game's limiter holds the current hit sounds back more than these, by this many dB when measured in the page.
HELD = {'hit': 4, 'round': 3}
HIT_LEVEL = {'hit': today('hit1'), **{f'{s}-{e}': today(f) for s in ('steel', 'crack') for e, f in (('head', 'head1'), ('kill', 'kill'), ('headkill', 'headkill'))}, 'round': today('round'), 'match': today('match')}
HIT_LEVEL = {k: v - HELD.get(k, 2) for k, v in HIT_LEVEL.items()}

if __name__ == '__main__':
    strips, index, bad = {}, {}, []
    with ProcessPoolExecutor(4) as ex:
        for strip, name, x in ex.map(one, jobs, chunksize=4):
            s = strips.setdefault(strip, [np.zeros((4800, 2))]); s[0][2400] = 0.9
            at = sum(map(len, s)) - 2400; s += [x, np.zeros((2400, 2))]
            index.setdefault(strip, {}).setdefault(name, []).append([round(at / SR, 5), round(len(x) / SR, 4)])
            if len(index[strip][name]) == 1:
                index.setdefault('shape', {})[f'{strip}/{name}'] = [round(100 * float(np.abs(x[i:i + 480]).max())) for i in range(0, len(x), 480)]
            pk, first = np.abs(x).max(), np.argmax(np.abs(x).max(axis=1) > 0.3 * np.abs(x).max()) / SR * 1000
            low = np.abs(np.fft.rfft(x[:, 0], SR)) ** 2; ph = phone(x)
            print(f'{strip}/{name:15} {len(x) / SR * 1000:5.0f} ms  peak {20 * np.log10(pk):5.1f}  loud {loudness(x):6.1f}  under 200 Hz {100 * low[:200].sum() / low.sum():3.0f}%  phone {ph:5.1f}  starts {first:4.1f} ms')
            if pk > 0.9: bad.append(f'{name} clips')
            if first > 14 and name not in ('slide', 'round', 'rack'): bad.append(f'{strip}/{name} starts {first:.0f} ms late')
            if ph < -8: bad.append(f'{strip}/{name} loses {ph:.0f} dB on a phone')
    for strip, parts in strips.items():
        x = np.vstack(parts); mono = strip in ('hits', 'world')
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '2', '-i', '-', '-ac', '1' if mono else '2', '-b:a', '112k' if mono else '192k', f'{out}/{strip}.mp3'], input=x.astype(np.float32).tobytes(), check=True)
        print(strip, f'{len(x) / SR:.0f} s', os.path.getsize(f'{out}/{strip}.mp3') // 1024, 'KB')
    json.dump(index, open(f'{out}/index.json', 'w'), separators=(',', ':'))
    print('\n'.join(['Problems:'] + sorted(set(bad))) if bad else 'No problems found')
