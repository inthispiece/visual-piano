"""Build the web sampler from an unmodified Salamander Grand Piano V3 tree.

Source, revision and license in public/grand/README.txt. Requires Python 3,
NumPy, SciPy, SoundFile and FFmpeg with libmp3lame. Run from the project root.
"""
import argparse
import re
import shutil
import subprocess
from pathlib import Path

import numpy as np
import soundfile as sf
from scipy.signal import butter, sosfilt


RATE = 48000
LAYERS = (1, 3, 5, 7, 9, 11, 13, 16)
ROOTS = range(21, 109, 3)
OUT = Path("public/grand")
HP = butter(2, 18, "highpass", fs=RATE, output="sos")


def name(midi):
    return ("C", "D#", "F#", "A")[midi // 3 % 4] + str(midi // 12 - 1)


def read(root, stem):
    x, rate = sf.read(root / "Samples" / (stem + ".flac"), always_2d=True)
    assert rate == RATE and x.shape[1] == 2
    return sosfilt(HP, x, axis=0)


def windowed(x, length, fade):
    y = x[:round(RATE * length)].copy()
    size = min(len(y) // 2, round(fade * RATE))
    y[:72] *= np.linspace(0, 1, 72)[:, None]
    y[-size:] *= np.cos(np.linspace(0, np.pi / 2, size))[:, None] ** 2
    return y


def encode(ffmpeg, file, pcm):
    assert np.isfinite(pcm).all() and np.max(np.abs(pcm)) < 1, file
    # A seekable output lets LAME store its exact encoder delay and padding.
    subprocess.run([
        ffmpeg, "-hide_banner", "-loglevel", "error", "-y",
        "-f", "f32le", "-ac", "2", "-ar", str(RATE), "-i", "pipe:0",
        "-map_metadata", "-1", "-codec:a", "libmp3lame", "-q:a", "3",
        "-metadata", "artist=Alexander Holm",
        "-metadata", "album=Salamander Grand Piano V3 / Pianora",
        "-metadata", "copyright=CC BY 3.0 https://creativecommons.org/licenses/by/3.0/",
        str(OUT / file)
    ], input=pcm.astype("<f4").tobytes(), check=True)


def attacks(root, ffmpeg):
    for level in LAYERS:
        table = (root / "Data" / f"vel_{level:02}.txt").read_text()
        offsets = [int(x) for x in re.findall(r"OFF\d+\s+(\d+)", table)]
        assert len(offsets) == len(ROOTS)
        for midi, onset in zip(ROOTS, offsets):
            signal = read(root, f"{name(midi)}v{level}")
            # Preserve the leading hammer transient before the SFZ offset.
            signal = signal[max(0, onset - 240):]
            duration = np.interp(midi, [21, 48, 69, 84, 108], [13, 11, 8.5, 6.5, 3.7])
            x = windowed(signal, duration, min(1.85, duration * .24))
            # Equalise layer jumps, not the attack or body of the recording.
            # Runtime applies a continuous key-velocity curve.
            rms = np.sqrt(np.mean(x[:21600] ** 2))
            nominal = np.interp(midi, [21, 42, 60, 78, 96, 108],
                                [.125, .119, .112, .094, .057, .038])
            factor = min(nominal / max(rms, .00001), .89 / np.max(np.abs(x)))
            encode(ffmpeg, f"{midi}-{level}.mp3", x * factor)
        print("Layer", level, "ready", flush=True)


def releases(root, ffmpeg):
    # One gapless table. Each half-second slot is a different physical key.
    # The undamped resonance slots start at 44 seconds, two seconds each.
    out = np.zeros(((44 + 23 * 2) * RATE, 2), dtype=np.float32)
    for n in range(88):
        x = read(root, f"rel{n + 1}")
        ms = x[:len(x) // 48 * 48].reshape(-1, 48, 2)
        energy = np.mean(ms ** 2, axis=(1, 2))
        delay = max(0, np.argmax(energy > .0025 * energy.max()) - 9)
        y = windowed(x[delay * 48:], .475, .10)
        start = n * RATE // 2
        out[start:start + len(y)] = y * (.65 / np.max(np.abs(y)))
    for n, midi in enumerate(range(21, 88, 3)):
        y = windowed(read(root, "harmL" + name(midi)), 1.95, .5)
        start = (44 + n * 2) * RATE
        out[start:start + len(y)] = y * (.65 / np.max(np.abs(y)))
    encode(ffmpeg, "release.mp3", out)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("--ffmpeg", default="ffmpeg")
    args = parser.parse_args()
    OUT.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(args.source / "LICENSE", OUT / "LICENSE.txt")
    releases(args.source, args.ffmpeg)
    attacks(args.source, args.ffmpeg)
    print("Total bytes", sum(f.stat().st_size for f in OUT.glob("*.mp3")))
