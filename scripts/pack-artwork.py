"""Pack all local thumbnails into a small number of image atlases for static deployment.
Run after cache-artwork.py. The original 2,950 thumbnail files are removed only after
all atlases and the manifest are successfully written.
"""
import json
import math
import pathlib
from PIL import Image

ROOT = pathlib.Path(__file__).resolve().parents[1]
PUBLIC = ROOT / 'public'
CARDS = json.loads((ROOT / 'src/data/catalog.json').read_text())
COLUMNS, GROUP, WIDTH, HEIGHT = 10, 100, 250, 350
manifest = {}
for start in range(0, len(CARDS), GROUP):
    batch = CARDS[start:start + GROUP]
    rows = math.ceil(len(batch) / COLUMNS)
    sheet = Image.new('RGB', (COLUMNS * WIDTH, rows * HEIGHT), '#f3f1ea')
    filename = f'card-atlas-{start // GROUP + 1:02d}.webp'
    for index, card in enumerate(batch):
        with Image.open(PUBLIC / (card['id'] + '.webp')) as image:
            image = image.convert('RGB')
            image.thumbnail((WIDTH, HEIGHT))
            column, row = index % COLUMNS, index // COLUMNS
            sheet.paste(image, (column * WIDTH + (WIDTH - image.width) // 2, row * HEIGHT + (HEIGHT - image.height) // 2))
        manifest[card['id']] = {'file': filename, 'x': column, 'y': row, 'columns': COLUMNS, 'rows': rows}
    sheet.save(PUBLIC / filename, 'WEBP', quality=76, method=4)
(ROOT / 'src/data/artwork-atlas.json').write_text(json.dumps(manifest, separators=(',', ':')) + '\n')
for card in CARDS:
    (PUBLIC / (card['id'] + '.webp')).unlink()
print(f'Packed {len(manifest)} card thumbnails into {math.ceil(len(CARDS) / GROUP)} local image atlases.')
