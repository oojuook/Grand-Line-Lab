"""Make compact inline atlases so the preview needs no external asset routing."""
from pathlib import Path
from PIL import Image
ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / 'public'
OUTPUT = ROOT / 'src/assets/atlases'
OUTPUT.mkdir(parents=True, exist_ok=True)
count = 0
for file in sorted(SOURCE.glob('card-atlas-*.webp')):
    with Image.open(file) as image:
        compact = image.resize((image.width // 2, image.height // 2), Image.Resampling.LANCZOS)
        compact.save(OUTPUT / file.name, 'WEBP', quality=72, method=4)
    count += 1
for file in SOURCE.glob('card-atlas-*.webp'):
    file.unlink()
size = sum(p.stat().st_size for p in OUTPUT.glob('*.webp'))
print(f'Prepared {count} compact inline atlases; total {size / 1024 / 1024:.1f} MiB.')
