"""Range of debt/GDP over which the 2 bp debt effect on the Treasury rate was estimated (debt-term
bound, interest-rate.js debtTermOf). Writes scripts/measures/data/cbo-dsir-range.json.

Source: Neveu and Schafer, Revisiting the Relationship Between Debt and Long-Term Interest Rates, CBO
Working Paper 2024-05 (December 2024, pub 60314; https://www.cbo.gov/publication/60314), file
scripts/measures/data/60314-DSIR-WP.pdf (browser download, cbo.gov refuses scripts; hash in
data/cbo-sources.json). The regressor is CBO's projected debt held by the public at a five-year horizon,
83 observations from January 1976 to February 2023 (p. 14). The paper publishes no table of the
regressor, so its range is read from Figure 3 (p. 16, PDF page 19), "Projected Debt-to-GDP Ratio,
1976-2023": the page is rendered at 300 dpi (poppler pdftoppm), the y axis is calibrated on the
30/60/90 gridlines, and the series is located by its colour.
  Maximum: the centre of the highest marker (2020).
  Minimum: the 1981 observation sits on the bottom edge of the plot and its marker is clipped, so its
  value is where the falling and rising line segments into it meet (both fitted by least squares on
  their centre lines); the lowest marker that is fully drawn (2001) is reported beside it.
The text agrees in kind (p. 15: "from less than 50 percent of GDP in the early 2000s to nearly 100
percent of GDP in 2022"). Reading precision is about half a point of GDP.
Run: python3 scripts/measures/cbo-dsir-range.py (needs poppler's pdftoppm, numpy, Pillow). No randomness.
"""
import json
import pathlib
import subprocess
import tempfile

import numpy as np
from PIL import Image

ROOT = pathlib.Path(__file__).resolve().parents[2]
DATA = ROOT / 'scripts/measures/data'
PDF = DATA / '60314-DSIR-WP.pdf'
PAGE = 19  # printed page 16

with tempfile.TemporaryDirectory() as d:
    subprocess.run(['pdftoppm', '-f', str(PAGE), '-l', str(PAGE), '-r', '300', '-png', str(PDF), f'{d}/p'], check=True)
    img = np.asarray(Image.open(next(pathlib.Path(d).glob('p*.png'))).convert('RGB')).astype(int)
r, g, b = img[..., 0], img[..., 1], img[..., 2]
red = (r > 200) & (g < 170) & (b < 170)
ys, xs = np.nonzero(red)
x0, x1 = xs.min(), xs.max()

# Gridlines: light grey rows spanning most of the plot; the three inside the box are 90, 60, 30.
grey = (abs(r - g) < 6) & (abs(g - b) < 6) & (r > 200) & (r < 240)
rows = [y for y in range(img.shape[0]) if grey[y].sum() > 0.5 * (x1 - x0)]
bands = []
for y in rows:
    if bands and y - bands[-1][-1] <= 3:
        bands[-1].append(y)
    else:
        bands.append([y])
lines = [float(np.mean(bd)) for bd in bands]
box_top, box_bottom = lines[0], lines[-1]
y90, y60, y30 = lines[1:4]
ppt = (y30 - y90) / 60
val = lambda y: 30 - (y - y30) / ppt

# Marker diameter: the widest run of the highest marker (its top rows hold only the marker; the line
# leaves it below its centre). Highest marker centre = its top row + half the diameter.
top = ys.min()
cx = xs[ys == top].mean()
def width(y, xc):
    row = red[y, int(xc) - 25:int(xc) + 26]
    k = 25
    if not row[k]:
        return 0
    lo, hi = k, k
    while lo > 0 and row[lo - 1]:
        lo -= 1
    while hi < len(row) - 1 and row[hi + 1]:
        hi += 1
    return hi - lo + 1
diam = max(width(y, cx) for y in range(top, top + 16))
y_max = top + (diam - 1) / 2

# 1981 vertex: the two segments just above the bottom edge, near the lowest red pixel.
bottom = ys.max()
xb = xs[ys == bottom].mean()
left, right = [], []
for y in range(int(bottom) - 110, int(bottom) - 15):
    row = np.nonzero(red[y, int(xb) - 80:int(xb) + 90])[0] + int(xb) - 80
    if len(row) == 0:
        continue
    runs, s, p = [], row[0], row[0]
    for x in row[1:]:
        if x != p + 1:
            runs.append((s, p))
            s = x
        p = x
    runs.append((s, p))
    if len(runs) >= 2:
        left.append((y, (runs[0][0] + runs[0][1]) / 2))
        right.append((y, (runs[-1][0] + runs[-1][1]) / 2))
L, R = np.array(left), np.array(right)
a1, b1 = np.polyfit(L[:, 0], L[:, 1], 1)
a2, b2 = np.polyfit(R[:, 0], R[:, 1], 1)
y_vertex = (b2 - b1) / (a1 - a2)

# Lowest fully drawn marker (2001): the lowest red blob away from the 1981 vertex.
far = abs(xs - xb) > 150
y_low = ys[far].max()
cx_low = xs[far][ys[far] >= y_low - 2].mean()
y_low_c = y_low - (diam - 1) / 2

out = {
    'source': 'Neveu and Schafer, CBO Working Paper 2024-05 (pub 60314, December 2024), Figure 3, p. 16 (PDF page 19); sample p. 14; text p. 15',
    'regressor': "CBO's projected debt held by the public / GDP at a five-year horizon, 83 observations, January 1976 to February 2023 (p. 14)",
    'slope': '2.0 bp per point of debt/GDP, preferred specification (p. 20, Table 1 text; p. 22)',
    'axisCalibration': {'pxPerPoint': round(ppt, 3), 'gridlineRows': [round(v, 1) for v in (y90, y60, y30)],
                        'plotBottomPctGdp': round(val(box_bottom), 2), 'plotTopPctGdp': round(val(box_top), 2)},
    'minPctGdp': round(val(y_vertex), 1),
    'minNote': '1981 observation; its marker is clipped at the bottom edge of the plot, so the value is the meeting point of the two line segments into it',
    'lowestDrawnMarkerPctGdp': round(val(y_low_c), 1),
    'lowestDrawnMarkerNote': '2001 observation',
    'maxPctGdp': round(val(y_max), 1),
    'maxNote': 'highest marker, 2020',
    'markerDiameterPx': int(diam),
    'precision': 'about 0.5 point of GDP (marker and line widths at 300 dpi)',
}
(DATA / 'cbo-dsir-range.json').write_text(json.dumps(out, indent=2) + '\n')
print(json.dumps(out, indent=2))
