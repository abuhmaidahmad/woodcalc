import sys, json, numpy as np
from PIL import Image
src, out, q, gq, gscale = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4]), int(sys.argv[5])
data = open(src, 'rb').read()
i = 0
while True:
    j = data.index(b'\n', i); line = data[i:j]; i = j + 1
    if line.startswith(b'-Y'):
        _, H, _, W = line.split(); H, W = int(H), int(W); break
rgbe = np.zeros((H, W, 4), np.uint8)
for y in range(H):
    assert data[i] == 2 and data[i+1] == 2; i += 4
    for c in range(4):
        x = 0
        while x < W:
            n = data[i]; i += 1
            if n > 128:
                n -= 128; rgbe[y, x:x+n, c] = data[i]; i += 1
            else:
                rgbe[y, x:x+n, c] = np.frombuffer(data[i:i+n], np.uint8); i += n
            x += n
e = rgbe[..., 3].astype(np.float64)
scale = np.where(e > 0, np.ldexp(1.0, (e - 136).astype(int)), 0.0)
L = rgbe[..., :3].astype(np.float64) * scale[..., None]
def to_srgb(x): return np.where(x <= 0.0031308, x * 12.92, 1.055 * np.power(np.clip(x, 0.0031308, None), 1 / 2.4) - 0.055)
def from_srgb(v): return np.where(v <= 0.04045, v / 12.92, np.power((v + 0.055) / 1.055, 2.4))
off = 1 / 64
sdr8 = np.round(np.clip(to_srgb(np.clip(L, 0, 1)), 0, 1) * 255).astype(np.uint8)
Image.fromarray(sdr8).save(f'{out}/sdr.webp', quality=q, method=6)
sdr_dec = from_srgb(np.asarray(Image.open(f'{out}/sdr.webp').convert('RGB')).astype(np.float64) / 255)
Lg = L.reshape(H // gscale, gscale, W // gscale, gscale, 3).mean(axis=(1, 3)) if gscale > 1 else L
Sg = sdr_dec.reshape(H // gscale, gscale, W // gscale, gscale, 3).mean(axis=(1, 3)) if gscale > 1 else sdr_dec
gain = np.log2((Lg + off) / (Sg + off))
gmin = np.minimum(gain.reshape(-1, 3).min(0), 0); gmax = gain.reshape(-1, 3).max(0)
rec = np.clip((gain - gmin) / (gmax - gmin), 0, 1)
Image.fromarray(np.round(rec * 255).astype(np.uint8)).save(f'{out}/gainmap.webp', quality=gq, method=6)
meta = {'gainMapMin': gmin.round(6).tolist(), 'gainMapMax': gmax.round(6).tolist(), 'gamma': [1, 1, 1],
        'offsetSdr': [off] * 3, 'offsetHdr': [off] * 3, 'hdrCapacityMin': 0, 'hdrCapacityMax': float(gmax.max().round(6))}
json.dump(meta, open(f'{out}/metadata.json', 'w'))
recd = np.asarray(Image.open(f'{out}/gainmap.webp').convert('RGB').resize((W, H), Image.BILINEAR)).astype(np.float64) / 255
dec = (sdr_dec + off) * np.exp2(gmin + (gmax - gmin) * recd) - off
lum = lambda x: x @ np.array([0.2126, 0.7152, 0.0722])
rel = np.abs(lum(dec) - lum(L)) / (lum(L) + 0.01)
import os
sz = sum(os.path.getsize(f'{out}/{f}') for f in ('sdr.webp', 'gainmap.webp', 'metadata.json'))
print(f'{W}x{H} q={q} gq={gq} gscale={gscale} bytes={sz} meanL={lum(L).mean():.4f}->{lum(dec).mean():.4f} maxL={lum(L).max():.1f}->{lum(dec).max():.1f} relErr p50={np.percentile(rel,50):.3f} p95={np.percentile(rel,95):.3f} p99={np.percentile(rel,99):.3f}', meta['gainMapMax'])
