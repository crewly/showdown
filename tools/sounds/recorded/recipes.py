"""What each sound is made of. Every layer is a recording; nothing is generated."""
import numpy as np
from lab import SR, band, cut, load, mix, onsets, pitch

G = 'the-free-firearm-sound-library/**/'
MW, BF, SF, S2 = '100-cc0-metal-and-wood-sfx/x/', '75-cc0-breaking-falling-hit-sfx/x/bfh1_', '100-cc0-sfx/x/', '100-cc0-sfx-2/x/sfx100v2_'
PUNCH, STEP, BANG = '37-hitspunches/x/hits/hit%02d*', 'fantozzis-footsteps-grasssand-stone/x/**/flac/Fantozzi-', '25-cc0-bang-firework-sfx/x/'

# ---------- guns ----------
# near and mid are two microphones on the same kind of shot. weight: how much of the slowed-down copy goes underneath.
GUNS = {
    'carbine': dict(near='AR-15/D_32P.wav', mid='AR-15/D_24P.wav', dur=0.55, weight=0),
    'smg': dict(near='Carl Gustav M45/G_31P.wav', mid='Carl Gustav M45/G_20P.wav', dur=0.42, weight=-1),
    'shotgun': dict(near='Model 12/K_22P.wav', mid='Model 12/K_17P.wav', dur=0.75, weight=1, rate=0.94),
    'longrifle': dict(near='Tikka/W_29P.wav', mid='Tikka/W_24P.wav', dur=0.95, weight=2, rate=0.95),
    'revolver': dict(near='Smith & Wesson 642/V_27P.wav', mid='Smith & Wesson 642/V_22P.wav', dur=0.7, weight=1, rate=0.86),
    'pistol': dict(near='Walther PPQ/X_39P.wav', mid='Walther PPQ/X_31P.wav', dur=0.45, weight=-1),
    'autopistol': dict(near='Bersa/F_47P.wav', mid='Bersa/F_41P.wav', dur=0.34, weight=-3, rate=1.04),
}


def action(name):
    """The hand-worked action after the shot, from an airsoft gun recorded up close."""
    if name == 'shotgun': return [(cut('gun-reload-sounds/shotguncock_0.wav', at=0.035, dur=0.36, rate=0.92, lo=150), -11, 340)]
    if name == 'longrifle':
        r = 'gun-reload-sounds/assaultriflereload1_0.wav'
        return [(cut(MW + 'lock_open_01.ogg', at=0.04, dur=0.12, lo=200), -21, 440), (cut(r, at=1.02, dur=0.2, rate=0.95, lo=200), -14, 540), (cut(r, at=1.17, dur=0.3, rate=0.9, lo=180), -13, 790)]
    return []


def gun(name, take, heavy):
    if name == 'ricochet':  # A 40 mm launcher: low pressure, wide tube. Fireworks mortars are the closest free recording.
        a = cut(BANG + ['cannon_02', 'cannon_04', 'cannon_02', 'cannon_04'][take] + '.ogg', dur=0.5, rate=[1.25, 1.2, 1.18, 1.3][take], hi=2600)
        b = cut(PUNCH % [3, 1, 11, 3][take], dur=0.22, rate=0.8, hi=900)
        return mix((a, 0, 0), (b, 1 if heavy else -4, 0), (cut(MW + 'metal_close_01.ogg', dur=0.12, lo=300), -20, 45))
    w, r = GUNS[name], GUNS[name].get('rate', 1) * [1, 1, 0.985, 1.015][take]
    near = cut(G + w['near'], [0, 1, 0, 1][take], dur=w['dur'], rate=r, lo=30, fade=0.7)
    # The far microphone caught a bounce off the ground or trees about 0.1 s later, nearly as loud as the shot. Only its first
    # part is used in full, or every shot would sound like two. The rest stays quietly behind as the tail.
    far = lambda dur, fade: cut(G + w['mid'], [0, 1, 1, 0][take], dur=dur, rate=r, lo=40, fade=fade)
    mid = mix((far(0.085, 0.6), 0, 0), (far(w['dur'], 0.7), -15, 0))
    # The same shot an octave and more down, with only its bottom kept: the push you feel, from the gun's own recording.
    low = cut(G + w['near'], [0, 1, 0, 1][take], dur=min(0.34, w['dur']), rate=r * 0.42, lo=36, hi=190, fade=0.8)
    if heavy: x = mix((band(near, None, 9000), 0, 0), (mid, -5, 0), (low, w['weight'] - 0.5, 0))
    else: x = mix((near, 0, 0), (mid, -4, 0), (low, -7 + w['weight'], 0))
    x = np.tanh(x / np.abs(x).max() * (2.4 if heavy else 1.7))  # tape-like squeeze, which brings the body up behind the crack
    return mix((x / np.abs(x).max(), 0, 0), *action(name))


# ---------- hits ----------
# (how many versions, recipe). Their loudness is set in build.py to match the sounds they stand beside.
punch = lambda n, **k: cut(PUNCH % n, **{'dur': 0.2, 'lo': 70, 'fade': 0.7, 'share': 0.6, **k})
HITS = {
    # Fist on a heavy bag, with a wet towel for the smack
    'hit': (4, lambda i: mix((punch([12, 13, 14, 18][i], dur=0.15, lo=110), 0, 0), (cut('12-wet-*/x/**/wet_towel_on_floor-%02d.flac' % [1, 4, 8, 6][i], dur=0.09, lo=300, rate=1.15), -5, 0))),
    # Steel: a bar struck once, over a punch
    'steel-head': (3, lambda i: mix((cut(BF + 'metal_hit_%02d.ogg' % [6, 4, 6][i], dur=0.32, rate=[1, 1.35, 1.06][i], lo=250), 0, 0), (cut('metal-impact-sounds/clink%d*.wav' % [2, 3, 2][i], dur=0.22, lo=900), -5, 0), (punch(12, dur=0.12), -5, 0), (cut(BF + 'rock_hit_01.ogg', dur=0.05), -7, 0))),
    # Crack: stone and dry wood breaking, over a punch
    'crack-head': (3, lambda i: mix((cut(BF + 'rock_hit_01.ogg', dur=0.07, rate=[1, 0.92, 1.07][i]), 0, 0), (cut(MW + 'wood_cracking_%02d.ogg' % [4, 2, 1][i], dur=0.16, lo=300), -2, 6), (cut(BF + 'wood_breaking_%02d.ogg' % [1, 1, 4][i], dur=0.12, lo=400), -4, 22), (punch(13, dur=0.14), -3, 0))),
    'steel-kill': (1, lambda i: mix((cut(BF + 'metal_hit_02.ogg', dur=0.4, lo=150), 0, 0), (punch(3, dur=0.34), 1, 0), (cut(SF + 'slam_02.ogg', dur=0.4), -3, 20))),
    'crack-kill': (1, lambda i: mix((cut(MW + 'wood_breaking_01.ogg', dur=0.3, lo=250), -3, 0), (punch(1, dur=0.36), 1, 0), (cut(SF + 'slam_04.ogg', dur=0.24), -3, 10))),
    'steel-headkill': (1, lambda i: mix((HITS['steel-head'][-1](0), 0, 0), (punch(3, dur=0.36), 0, 12), (cut(MW + 'metal_slam_01.ogg', dur=0.5), -3, 95), (cut(MW + 'metal_falling_01.ogg', at=0.1, dur=0.8, lo=500), -17, 260))),
    'crack-headkill': (1, lambda i: mix((HITS['crack-head'][-1](0), 0, 0), (punch(1, dur=0.4), 1, 12), (cut(BF + 'rock_breaking_01.ogg', dur=0.6, lo=200), -7, 90), (cut(SF + 'slam_02.ogg', dur=0.4), -3, 60))),
    # A cell block door shutting for good
    'round': (1, lambda i: mix((cut(MW + 'metal_open_01.ogg', dur=0.12), -10, 0), (cut(SF + 'slam_02.ogg', dur=0.6), 0, 110), (cut(MW + 'metal_slam_01.ogg', dur=0.55), -2, 112), (cut('metal-impact-sounds/bong1.wav', dur=1.3, rate=0.75), -9, 112))),
    'match': (1, lambda i: mix((cut(SF + 'slam_02.ogg', dur=0.5), -3, 0), (cut(MW + 'metal_slam_01.ogg', dur=0.5), -5, 0), (cut(SF + 'slam_02.ogg', dur=0.6, rate=0.9), 0, 420), (cut(MW + 'metal_slam_01.ogg', dur=0.55, rate=0.9), -2, 420), (cut(SF + 'gong_01.ogg', dur=1.4, fade=0.8), -3, 425), (cut('metal-impact-sounds/bong1.wav', dur=2, rate=0.6, fade=0.8), -5, 425))),
}

# ---------- the arena ----------
# (loudness, how many versions, recipe). Loudness was set by playing both through the game's mix and matching them.
stone = lambda i, **k: cut(STEP + 'Stone' + ['L1', 'R1', 'L2', 'R2', 'L3', 'R3'][i % 6] + '.flac', **{'dur': 0.24, 'lo': 60, **k})
WORLD = {
    'step': (-31, 6, lambda i: mix((stone(i, hi=6500), 0, 0), (cut(MW + 'wood_hammer_02.ogg', dur=0.08, hi=260), -7, 0))),
    'grate': (-30.5, 4, lambda i: mix((stone(i, hi=5000), 0, 0), (cut(SF + 'metal_%02d.ogg' % [3, 10, 7, 1][i], dur=0.2, lo=150), -6, 0))),
    'land': (-20, 2, lambda i: mix((stone(i, rate=0.8), 0, 0), (stone(i + 3), -3, 24), (cut(SF + 'slam_04.ogg', dur=0.2, hi=700), 0, 0))),
    'slide': (-23, 1, lambda i: mix(*[(cut(STEP + 'Sand' + n + '.flac', dur=0.3, rate=0.9, lo=200, fade=0.6), -i * 1.5, 110 * i) for i, n in enumerate(['L2', 'R3', 'L3', 'R2'])])),
    'hurt': (-19, 3, lambda i: mix((punch([14, 15, 17][i], dur=0.24), 0, 0), (cut('12-wet-*/x/**/wet_towel_on_floor-%02d.flac' % [3, 5, 9][i], dur=0.16, hi=1800), -2, 0))),
    'chip': (-27, 5, lambda i: mix((cut([BF + 'rock_hit_01.ogg', BF + 'rock_falling_04.ogg', S2 + 'stones_01.ogg', BF + 'rock_falling_07.ogg', S2 + 'stones_02.ogg'][i], dur=0.14), 0, 0), (cut(BF + 'rock_falling_%02d.ogg' % [5, 6, 8, 5, 6][i], dur=0.25, lo=600), -11, 55))),
    'casing': (-26, 4, lambda i: cut([BF + 'metal_falling_03.ogg', BF + 'metal_hit_01.ogg', BF + 'metal_falling_04.ogg', MW + 'metal_hit_04.ogg'][i], dur=0.2, lo=1500, rate=[1.2, 1.3, 1.6, 1.25][i])),
    'magout': (-32, 2, lambda i: mix((cut('gun-reload-sounds/assaultriflereload1_0.wav', at=0.25, dur=0.26, lo=150, rate=[1, 0.95][i]), 0, 0))),
    'magin': (-23, 3, lambda i: mix((cut('gun-reload-sound-effects/clipload%d.wav' % [1, 2, 1][i], at=[0.055, 0.035, 0.055][i], dur=0.15, rate=[1, 0.85, 0.93][i]), 0, 0), (cut(MW + 'wood_hammer_02.ogg', dur=0.09, hi=400), -8, 14))),
    'rack': (-28, 2, lambda i: cut('gun-reload-sounds/assaultriflereload1_0.wav', at=1.0, dur=0.42, rate=[1, 0.94][i], lo=120)),
    'pump': (-20, 1, lambda i: cut('gun-reload-sounds/shotguncock_0.wav', at=0.035, dur=0.38, lo=120)),
    'shell': (-26, 3, lambda i: cut('gun-reload-sound-effects/singlebullet1.wav', at=0.1, dur=0.15, rate=[1, 0.93, 1.06][i], lo=150)),
    'dry': (-33, 2, lambda i: cut('metal-interactions/x/**/metal_button_press1.wav', at=0, dur=0.08, rate=[1.15, 1.25][i], lo=300)),
    'place': (-19, 3, lambda i: mix((cut(SF + 'slam_%02d.ogg' % [2, 4, 6][i], dur=0.3), 0, 0), (cut(BF + 'rock_hit_01.ogg', dur=0.05, rate=0.8), -8, 0), (cut(BF + 'rock_falling_%02d.ogg' % [1, 2, 8][i], dur=0.3), -9, 25))),
    'breakwood': (-14.5, 2, lambda i: mix((cut(MW + 'wood_breaking_%02d.ogg' % [1, 2][i], dur=0.45), 0, 0), (cut(BF + 'wood_hit_03.ogg', dur=0.25), 0, 0), (cut(BF + 'wood_falling_%02d.ogg' % [1, 2][i], at=0.01, dur=0.44), -5, 130))),
    'breakmetal': (-16, 2, lambda i: mix((cut(MW + 'metal_slam_01.ogg', dur=0.45, rate=[1, 0.92][i]), 0, 0), (cut(MW + 'metal_sheet_%02d.ogg' % [3, 6][i], dur=0.5), -4, 10), (cut(MW + 'metal_falling_%02d.ogg' % [1, 2][i], dur=0.85), -8, 170))),
    'breakstone': (-16, 2, lambda i: mix((cut(BF + 'rock_breaking_%02d.ogg' % [1, 2][i], dur=0.6), 0, 0), (cut(SF + 'slam_02.ogg', dur=0.35), -1, 0), (cut(BF + 'rock_falling_%02d.ogg' % [3, 1][i], dur=0.8), -4, 120))),
    'glass': (-15, 2, lambda i: mix((cut(['glass-break/glass_breaking.wav', BF + 'glass_breaking_06.ogg'][i], dur=[1.0, 0.8][i]), 0, 0), (cut(BF + 'glass_breaking_03.ogg', dur=0.4), -4, 0), (cut(BF + 'glass_falling_02.ogg', dur=0.6), -9, 260))),
    'boom': (-9.5, 1, lambda i: mix((cut(BANG + 'cannon_01.ogg', dur=1.1, rate=0.7), 0, 0), (cut(G + 'Model 12/K_22P.wav', 0, dur=0.7, rate=0.45, lo=30), 1, 0), (cut(BF + 'rock_falling_03.ogg', dur=0.8), -11, 260), (cut(BF + 'rock_falling_01.ogg', dur=0.8), -13, 420))),
    'bounce': (-24, 3, lambda i: cut('metal-impact-sounds/clink%d*.wav' % [1, 2, 3][i], dur=0.22, rate=0.9)),
    'crate': (-17.5, 1, lambda i: mix((cut(BF + 'wood_hit_03.ogg', dur=0.3, rate=0.85), 0, 0), (cut(MW + 'wood_slam_04.ogg', dur=0.3, rate=0.8), 0, 0), (cut(MW + 'metal_sheet_05.ogg', dur=0.2), -12, 6))),
    'crack': (-20, 2, lambda i: mix((cut(MW + 'wood_cracking_%02d.ogg' % [4, 3][i], dur=0.24, rate=0.85), 0, 0), (cut(MW + 'wood_squeak_01.ogg', dur=0.3), -8, 30))),
}
