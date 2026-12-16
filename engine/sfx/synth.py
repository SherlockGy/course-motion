# /// script
# requires-python = ">=3.12"
# dependencies = [
#     "numpy",
#     "scipy",
# ]
# ///
"""
合成基础音效与铺底音乐（无版权问题，可随 skill 分发）。
运行：uv run engine/sfx/synth.py
输出：engine/sfx/*.wav（48kHz 双声道 16bit）和 engine/sfx/bgm/bed-bright.wav

这些声音是占位级别的“干净基础款”。公司有采购的音效库时，按 index.json 的语义名替换文件即可，代码不用改。
"""
import json
from pathlib import Path

import numpy as np
from scipy.signal import butter, sosfilt, fftconvolve

SR = 48000
OUT = Path(__file__).resolve().parent
RNG = np.random.default_rng(7)


# ---------- 基础工具 ----------
def t_axis(dur):
    return np.arange(int(SR * dur)) / SR


def env_ad(n, attack, decay_tau):
    """指数衰减包络：attack 秒线性起音，之后按 decay_tau 衰减"""
    t = np.arange(n) / SR
    a = np.clip(t / max(attack, 1e-4), 0, 1)
    d = np.exp(-np.clip(t - attack, 0, None) / decay_tau)
    return a * d


def bandpass(x, lo, hi, order=4):
    sos = butter(order, [lo, hi], btype="band", fs=SR, output="sos")
    return sosfilt(sos, x)


def lowpass(x, f, order=4):
    sos = butter(order, f, btype="low", fs=SR, output="sos")
    return sosfilt(sos, x)


def highpass(x, f, order=2):
    sos = butter(order, f, btype="high", fs=SR, output="sos")
    return sosfilt(sos, x)


def room(x, tail=0.35, mix=0.18, seed=1):
    """简单的房间混响：卷积一段指数衰减噪声，给声音一点空间感"""
    r = np.random.default_rng(seed)
    n = int(SR * tail)
    ir = r.standard_normal(n) * np.exp(-np.arange(n) / (SR * tail / 5))
    ir = lowpass(ir, 6000)
    ir /= np.sqrt(np.sum(ir**2)) + 1e-9
    wet = np.zeros(len(x) + n)
    conv = fftconvolve(x, ir)
    wet[: len(conv)] = conv[: len(x) + n]
    dry = np.concatenate([x, np.zeros(n)])
    return dry * (1 - mix) + wet * mix


def stereo(x, width=0.0, pan=0.0):
    """单声道转立体声；width 用微小延迟制造宽度，pan 为 -1..1"""
    d = int(SR * 0.0006 * width)
    left = x.copy()
    right = np.concatenate([np.zeros(d), x[: len(x) - d]]) if d > 0 else x.copy()
    gl = np.sqrt((1 - pan) / 2) * np.sqrt(2)
    gr = np.sqrt((1 + pan) / 2) * np.sqrt(2)
    return np.stack([left * gl, right * gr], axis=1)


def norm(x, peak_db=-3.0):
    p = np.max(np.abs(x)) + 1e-9
    return x / p * (10 ** (peak_db / 20))


def fade_tail(x, ms=8):
    n = int(SR * ms / 1000)
    if x.ndim == 1:
        x[-n:] *= np.linspace(1, 0, n)
    else:
        x[-n:] *= np.linspace(1, 0, n)[:, None]
    return x


def write(name, x, peak_db=-3.0):
    from scipy.io import wavfile

    if x.ndim == 1:
        x = stereo(x)
    x = fade_tail(norm(x, peak_db))
    wavfile.write(OUT / f"{name}.wav", SR, (x * 32767).astype(np.int16))


def sine_sweep(f0, f1, dur, curve="exp"):
    t = t_axis(dur)
    if curve == "exp":
        f = f0 * (f1 / f0) ** (t / dur)
    else:
        f = f0 + (f1 - f0) * t / dur
    return np.sin(2 * np.pi * np.cumsum(f) / SR)


def noise(dur):
    return RNG.standard_normal(int(SR * dur))


# ---------- 各类音效 ----------
def click(variant=0):
    """界面点击：短促明亮的“嗒”"""
    d = 0.06
    n = int(SR * d)
    body = np.sin(2 * np.pi * (2300 + variant * 250) * t_axis(d)) * env_ad(n, 0.0005, 0.008)
    tick = bandpass(noise(d), 2500, 9000) * env_ad(n, 0.0002, 0.003)
    return room(body * 0.7 + tick * 0.5, 0.15, 0.1)


def tap():
    """较柔的选中声"""
    d = 0.09
    n = int(SR * d)
    x = np.sin(2 * np.pi * 900 * t_axis(d)) * env_ad(n, 0.001, 0.018)
    x += bandpass(noise(d), 1500, 5000) * env_ad(n, 0.0003, 0.004) * 0.4
    return room(x, 0.15, 0.12)


def key(variant=0):
    """键盘敲击"""
    d = 0.05
    n = int(SR * d)
    x = bandpass(noise(d), 1800 + variant * 400, 7000) * env_ad(n, 0.0003, 0.006)
    x += np.sin(2 * np.pi * (380 + variant * 40) * t_axis(d)) * env_ad(n, 0.0005, 0.01) * 0.5
    return x


def pop(variant=0):
    """元素出现：上扬的“啵”"""
    d = 0.14
    n = int(SR * d)
    x = sine_sweep(320 + variant * 60, 760 + variant * 90, d) * env_ad(n, 0.002, 0.04)
    x += bandpass(noise(d), 2000, 8000) * env_ad(n, 0.0005, 0.004) * 0.15
    return room(x, 0.25, 0.15)


def whoosh(dur=0.55, up=True, seed=3):
    """呼啸：带通噪声扫频 + 声像移动，用于镜头推拉、物件飞行"""
    r = np.random.default_rng(seed)
    n = int(SR * dur)
    src = r.standard_normal(n)
    t = np.arange(n) / SR
    out = np.zeros(n)
    # 分块扫频，模拟带通中心频率移动
    blocks = 48
    edges = np.linspace(0, n, blocks + 1).astype(int)
    for i in range(blocks):
        a, b = edges[i], edges[i + 1]
        frac = i / blocks
        fc = (500 + 2600 * frac) if up else (3100 - 2600 * frac)
        seg = bandpass(src[max(0, a - 2000) : b], fc * 0.6, min(fc * 1.7, 20000), order=2)[-(b - a) :]
        out[a:b] = seg
    shape = np.sin(np.pi * np.clip(t / dur, 0, 1)) ** 1.6
    out *= shape
    left = out * np.linspace(1.1, 0.7, n)
    right = out * np.linspace(0.7, 1.1, n)
    return np.stack([left, right], axis=1)


def riser(dur=1.2):
    """蓄势上扬：噪声 + 上行音调，用于重要结论出现前"""
    n = int(SR * dur)
    t = np.arange(n) / SR
    tone = sine_sweep(220, 880, dur) * 0.35 + sine_sweep(330, 1320, dur) * 0.2
    nz = highpass(noise(dur), 1500) * 0.25
    shape = (t / dur) ** 2.2
    return room((tone + nz) * shape, 0.4, 0.25)


def thud(variant=0):
    """落地 / 压下：低频下沉的“咚”"""
    d = 0.45
    n = int(SR * d)
    x = sine_sweep(120 - variant * 15, 45, d) * env_ad(n, 0.002, 0.11)
    x += lowpass(noise(d), 900) * env_ad(n, 0.0005, 0.02) * 0.5
    return room(x, 0.3, 0.12)


def block():
    """拦住：金属闭合的“咔嗒 + 咚”，比 thud 更硬"""
    d = 0.6
    n = int(SR * d)
    t = t_axis(d)
    metal = sum(np.sin(2 * np.pi * f * t) * a for f, a in [(1180, 0.5), (2730, 0.32), (4110, 0.18)]) * env_ad(n, 0.0005, 0.07)
    clk = bandpass(noise(d), 2500, 10000) * env_ad(n, 0.0002, 0.004)
    low = sine_sweep(110, 50, d) * env_ad(n, 0.002, 0.09)
    x = metal * 0.45 + clk * 0.6 + low * 0.9
    return room(x, 0.35, 0.18)


def deny():
    """否定 / 错误：两声下行短音，柔和不刺耳"""
    parts = []
    for f in (520, 390):
        d = 0.12
        n = int(SR * d)
        t = t_axis(d)
        x = (np.sin(2 * np.pi * f * t) + 0.3 * np.sin(2 * np.pi * f * 2 * t) + 0.15 * np.sin(2 * np.pi * f * 3 * t)) * env_ad(n, 0.003, 0.05)
        parts += [x, np.zeros(int(SR * 0.03))]
    return room(np.concatenate(parts), 0.3, 0.15)


def bell(freqs, dur=1.4, tau=0.35):
    n = int(SR * dur)
    t = t_axis(dur)
    x = np.zeros(n)
    for i, f in enumerate(freqs):
        for k, (ratio, amp) in enumerate([(1, 1), (2.0, 0.35), (3.01, 0.12), (4.2, 0.06)]):
            x += np.sin(2 * np.pi * f * ratio * t) * amp * env_ad(n, 0.002, tau / (1 + k * 0.6)) * (0.9**i)
    return x


def success():
    """肯定 / 打通：上行两音的清亮提示"""
    a = bell([880], 0.5, 0.18)
    b = bell([1318.5], 1.2, 0.4)
    out = np.zeros(int(SR * 1.4))
    out[: len(a)] += a
    off = int(SR * 0.11)
    out[off : off + len(b)] += b
    return room(out, 0.6, 0.2)


def ding():
    """提示 / 强调：单声清亮“叮”"""
    return room(bell([1046.5], 1.6, 0.45), 0.6, 0.2)


def tick():
    """计数跳动的细小“嘀”"""
    d = 0.03
    n = int(SR * d)
    return np.sin(2 * np.pi * 3200 * t_axis(d)) * env_ad(n, 0.0003, 0.005)


def snap():
    """吸附到位：短促的“咔”加一点低频"""
    d = 0.12
    n = int(SR * d)
    x = bandpass(noise(d), 3000, 11000) * env_ad(n, 0.0002, 0.0035)
    x += sine_sweep(260, 140, d) * env_ad(n, 0.001, 0.025) * 0.6
    return room(x, 0.2, 0.1)


def shimmer():
    """高光 / 揭示：柔和的高频闪光"""
    d = 1.0
    n = int(SR * d)
    t = t_axis(d)
    r = np.random.default_rng(11)
    x = np.zeros(n)
    for i in range(14):
        f = r.uniform(2500, 7000)
        start = int(r.uniform(0, 0.35) * SR)
        seg = np.sin(2 * np.pi * f * t[: n - start]) * env_ad(n - start, 0.004, 0.12)
        x[start:] += seg * r.uniform(0.3, 1.0)
    return room(x * np.linspace(1, 0.6, n), 0.6, 0.35)


def paper():
    """纸张 / 卡片滑动"""
    d = 0.22
    n = int(SR * d)
    t = np.arange(n) / SR
    x = bandpass(noise(d), 1200, 7000) * np.sin(np.pi * t / d) ** 2
    return x * 0.8


def connect():
    """接通：两音上行的柔和拨弦"""
    out = np.zeros(int(SR * 0.9))
    for i, f in enumerate([523.25, 783.99]):
        d = 0.7
        n = int(SR * d)
        tt = t_axis(d)
        x = (np.sin(2 * np.pi * f * tt) + 0.4 * np.sin(2 * np.pi * 2 * f * tt)) * env_ad(n, 0.002, 0.16)
        off = int(SR * 0.09 * i)
        out[off : off + n] += x
    return room(out, 0.4, 0.18)


def drop():
    """沉降：结论落定时的低频“嗡”，很轻"""
    d = 1.4
    n = int(SR * d)
    x = sine_sweep(90, 42, d) * env_ad(n, 0.01, 0.4)
    x += lowpass(noise(d), 300) * env_ad(n, 0.005, 0.15) * 0.3
    return room(x, 0.5, 0.2)


# ---------- 实物撞击：木块（骨牌、积木、棋子） ----------
# 按真实撞击的结构合成：一下极短的撞击噪声 + 块体按自己的固有频率响（几个衰减正弦）+ 底部压到桌面的低频。
# 每个都用自己的随机种子，不动全局 RNG，上面已有音效重新生成后不变。
WOOD = {
    "f0": 1080,  # 块体主频
    "modes": [(1.0, 1.0, 0.020), (1.55, 0.4, 0.012), (2.42, 0.42, 0.009), (3.9, 0.2, 0.005)],  # (频率比, 响度, 衰减秒)
    "exc": (700, 0.0010, 0.7),  # 撞击噪声：(高通频率, 衰减秒, 响度)
    "body": [(330, 0.35, 0.014), (165, 0.3, 0.012)],  # 和桌面一起响的低频
    "lp": 8000,
}


def _modal(modes, d, rng):
    """几个衰减正弦叠在一起：撞击后块体按自己的固有频率响"""
    n = int(SR * d)
    t = t_axis(d)
    x = np.zeros(n)
    for f, a, tau in modes:
        x += np.sin(2 * np.pi * f * t + rng.uniform(0, 2 * np.pi)) * np.exp(-t / tau) * a
    return x


def _wood_hit(rng, d=0.12, bright=1.0):
    """一次木块撞击；每次频率、响度都有一点随机偏差，连着响时不像同一个声音反复播"""
    m = WOOD
    n = int(SR * d)
    t = t_axis(d)
    f0 = m["f0"] * rng.uniform(0.92, 1.08)
    modes = [(f0 * r * rng.uniform(0.97, 1.03), a * rng.uniform(0.8, 1.2), tau) for r, a, tau in m["modes"]]
    body = [(f * rng.uniform(0.92, 1.08), a * rng.uniform(0.8, 1.2), tau) for f, a, tau in m["body"]]
    hp, tau_e, amp_e = m["exc"]
    exc = highpass(rng.standard_normal(n), hp) * np.exp(-t / tau_e) * amp_e * bright
    x = _modal(modes, d, rng) * bright + _modal(body, d, rng) + exc
    return lowpass(x, m["lp"])


def _place(buf, x, at_s, g=1.0):
    i = int(at_s * SR)
    j = min(len(buf), i + len(x))
    buf[i:j] += x[: j - i] * g


def clack(variant=0):
    """木块相撞：主撞击 + 几毫秒后的微小回弹 + 靠上去时轻轻一蹭（多米诺一块撞上下一块）"""
    rng = np.random.default_rng(300 + variant * 7 + 1000)
    d = 0.16
    x = np.zeros(int(SR * d))
    _place(x, _wood_hit(rng), 0.0)
    _place(x, _wood_hit(rng, 0.06, 0.6), rng.uniform(0.005, 0.011), rng.uniform(0.18, 0.32))
    if variant % 3 != 2:
        _place(x, _wood_hit(rng, 0.05, 0.5), rng.uniform(0.035, 0.065), rng.uniform(0.08, 0.15))
    x = room(x, 0.12, 0.08, seed=5 + variant)
    return stereo(x, width=0.6, pan=rng.uniform(-0.15, 0.15))


def land(variant=0):
    """木块平拍在桌面上：一下拍击 + 桌面低频 + 两三下越来越小的回弹（最后一块骨牌倒平）"""
    rng = np.random.default_rng(900 + variant + 50)
    d = 0.5
    n = int(SR * d)
    t = t_axis(d)
    x = np.zeros(n)
    slap = lowpass(rng.standard_normal(n), 3200) * np.exp(-t / 0.0022) * 0.9
    table = _modal([(rng.uniform(105, 130), 0.95, 0.05), (rng.uniform(240, 280), 0.4, 0.022)], d, rng)
    x += slap + table
    _place(x, _wood_hit(rng, 0.14, 0.9), 0.0, 0.75)
    for dt, g in [(rng.uniform(0.028, 0.036), 0.42), (rng.uniform(0.052, 0.062), 0.2), (rng.uniform(0.074, 0.084), 0.09)]:
        _place(x, _wood_hit(rng, 0.08, 0.7), dt, g)
    x = room(x, 0.25, 0.12, seed=9)
    return stereo(x, width=0.6)


def flick():
    """手指轻碰一个木块：软的“嗒”（手指是软的，去掉高频）"""
    rng = np.random.default_rng(77)
    x = lowpass(_wood_hit(rng, 0.08, 0.5), 3000)
    return stereo(room(x, 0.1, 0.06), width=0.4)


# ---------- 铺底音乐：明亮、安静、可循环 ----------
def pad_chord(freqs, dur, seed):
    r = np.random.default_rng(seed)
    n = int(SR * dur)
    t = np.arange(n) / SR
    x = np.zeros(n)
    for f in freqs:
        for det in (-0.12, 0.0, 0.13):
            ph = r.uniform(0, 2 * np.pi)
            ff = f * (2 ** (det / 12))
            # 柔和的三角波近似：奇次谐波递减
            x += np.sin(2 * np.pi * ff * t + ph) + np.sin(2 * np.pi * 3 * ff * t + ph) / 9 * 0.6
    x = lowpass(x, 2400, 2)
    att = np.clip(t / 1.2, 0, 1)
    rel = np.clip((dur - t) / 1.2, 0, 1)
    return x * att * rel


def bgm_bed(bars=16, bpm=84):
    beat = 60 / bpm
    bar = beat * 4
    # D 大调：I - vi - IV - V，声部取中高音区，保持明亮
    prog = [
        [293.66, 369.99, 440.0, 587.33],   # D
        [246.94, 293.66, 369.99, 493.88],  # Bm
        [196.0, 293.66, 392.0, 493.88],    # G
        [220.0, 277.18, 329.63, 440.0],    # A
    ]
    total = int(SR * bar * bars)
    out = np.zeros(total + SR * 3)
    for i in range(bars):
        chord = prog[i % 4]
        seg = pad_chord(chord, bar + 1.2, seed=i)
        off = int(SR * bar * i)
        out[off : off + len(seg)] += seg * 0.5
        # 低音：每小节根音，轻
        n = int(SR * bar)
        t = np.arange(n) / SR
        root = chord[0] / 2
        bass = np.sin(2 * np.pi * root * t) * env_ad(n, 0.02, bar * 0.6) * 0.6
        out[off : off + n] += bass
        # 拨弦琶音：八分音符，很轻，给一点前进感
        for k in range(8):
            f = chord[[0, 1, 2, 3, 2, 1, 2, 3][k]] * 2
            d = beat * 1.5
            nn = int(SR * d)
            tt = np.arange(nn) / SR
            pl = (np.sin(2 * np.pi * f * tt) + 0.3 * np.sin(2 * np.pi * 2 * f * tt)) * env_ad(nn, 0.003, 0.18)
            o2 = off + int(SR * beat / 2 * k)
            out[o2 : o2 + nn] += pl * (0.10 if k % 2 == 0 else 0.07)
    out = out[:total]
    out = room(out, 1.6, 0.35, seed=5)[:total]
    # 首尾交叉淡化，便于循环
    xf = int(SR * 1.0)
    out[:xf] *= np.linspace(0, 1, xf)
    out[-xf:] *= np.linspace(1, 0, xf)
    return stereo(out, width=1.0)


def main():
    lib = {
        "click": [click(0), click(1)],
        "tap": [tap()],
        "type": [key(0), key(1), key(2)],
        "pop": [pop(0), pop(1)],
        "whoosh": [whoosh(0.55, True, 3), whoosh(0.55, False, 4)],
        "whoosh-short": [whoosh(0.28, True, 5)],
        "riser": [riser()],
        "thud": [thud(0), thud(1)],
        "block": [block()],
        "deny": [deny()],
        "success": [success()],
        "ding": [ding()],
        "tick": [tick()],
        "snap": [snap()],
        "shimmer": [shimmer()],
        "paper": [paper()],
        "connect": [connect()],
        "drop": [drop()],
        "clack": [clack(v) for v in range(8)],
        "land": [land(0), land(1)],
        "flick": [flick()],
    }
    # 各类音效的默认响度（dB，相对满幅），让同一片里的音效彼此平衡
    level = {
        "click": -16, "tap": -18, "type": -24, "pop": -17, "whoosh": -18, "whoosh-short": -20, "riser": -20,
        "thud": -13, "block": -12, "deny": -16, "success": -15, "ding": -16, "tick": -26, "snap": -15,
        "shimmer": -22, "paper": -22, "connect": -15, "drop": -16,
        "clack": -16, "land": -11, "flick": -20,
    }
    # 各类音效的用途说明：写进索引，cm sfx 从索引读出来打印
    desc = {
        "click": "界面点击：短促明亮的“嗒”",
        "tap": "较柔的选中声",
        "type": "键盘敲击（S.type 打字时自动按节奏打）",
        "pop": "元素出现：上扬的“啵”",
        "whoosh": "呼啸：镜头推拉、物件飞行",
        "whoosh-short": "短呼啸：近距离的快速飞行",
        "riser": "蓄势上扬：重要结论出现前",
        "thud": "落地、压下：低频的“咚”",
        "block": "拦住：比 thud 更硬的“咔嗒 + 咚”",
        "deny": "否定、错误：两声下行短音，柔和不刺耳",
        "success": "肯定、打通：上行两音的清亮提示",
        "ding": "提示、强调：单声清亮的“叮”",
        "tick": "计数跳动的细小“嘀”",
        "snap": "吸附到位：短促的“咔”",
        "shimmer": "高光、揭示：柔和的高频闪光",
        "paper": "纸张、卡片滑动",
        "connect": "接通：两音上行的柔和拨弦",
        "drop": "结论落定：很轻的低频“嗡”",
        "clack": "木块相撞的“嗒”（骨牌、积木、棋子碰在一起），短，带一点回弹；8 个变体轮换，连成一串时每声都响、按力道给 gain",
        "land": "木块平拍在桌面上的“啪嗒”：一下拍击 + 桌面低频 + 两三下回弹（最后一块骨牌倒平、东西落到桌上）",
        "flick": "手指轻碰实物：软的“嗒”（碰倒第一块骨牌、拨一下）"
    }
    index = {}
    for name, variants in lib.items():
        files = []
        for i, x in enumerate(variants):
            fn = f"{name}-{i + 1}"
            write(fn, x)
            files.append(f"{fn}.wav")
        index[name] = {"files": files, "gain_db": level[name], "desc": desc[name]}
    (OUT / "bgm").mkdir(exist_ok=True)
    write("bgm/bed-bright", bgm_bed(), peak_db=-6)
    meta = {
        "说明": "语义名 → 文件。替换音效时只改这里的文件，不改代码。gain_db 为默认响度。",
        "sfx": index,
        "bgm": {"bed-bright": {"file": "bgm/bed-bright.wav", "gain_db": -22, "loop": True, "desc": "明亮、安静、可循环的铺底"}},
    }
    (OUT / "index.json").write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")
    print("已生成", len(index), "类音效和 1 条铺底音乐")


if __name__ == "__main__":
    main()
