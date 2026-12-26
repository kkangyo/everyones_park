import sys
from PIL import Image
im = Image.open(sys.argv[1]); rows = [int(r) for r in sys.argv[2].split(",")]; H = 260
cols = [int(c) for c in sys.argv[4].split(",")] if len(sys.argv) > 4 else list(range(im.width // 220))
out = Image.new("RGB", (220 * len(cols), H * len(rows)), "white")
for i, r in enumerate(rows):
    for j, c in enumerate(cols): out.paste(im.crop((c * 220, r * H, c * 220 + 220, r * H + H)), (j * 220, i * H))
out.save(sys.argv[3])
