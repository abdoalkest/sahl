#!/usr/bin/env python3
"""
Fetch demo photographs from Wikimedia Commons and cut them into the sizes the
site serves.

Commons is used because it needs no account, no key and no payment, and every
file carries its licence and its author on the file page, which is written next
to the pictures in CREDITS.md so the demo can say where each one came from.

  python3 scripts/fetch-demo-images.py food 24
"""
import io
import json
import os
import sys
import urllib.parse
import urllib.request

from PIL import Image, ImageOps

OUT = '/workspace/sahl/apps/web/public/img/demo'
SIZES = (640, 960, 1280)
UA = 'SAHL-demo/1.0 (student platform demo; contact: abdoalkest1@gmail.com)'
API = 'https://commons.wikimedia.org/w/api.php'

GROUPS = {
    'food': [
        'koshary', 'Egyptian food plate', 'shawarma sandwich', 'falafel plate', 'grilled chicken plate',
        'pizza slice', 'burger meal', 'cheese sandwich', 'french fries', 'rice with meat', 'fried fish plate',
        'salad bowl', 'breakfast plate eggs', 'pastry bakery', 'cake slice', 'dessert plate',
        'orange juice glass', 'iced coffee glass', 'latte cup', 'tea glass mint', 'mango smoothie',
        'baklava plate', 'ice cream cup', 'lentil soup bowl', 'stuffed vegetables plate', 'chicken shawarma plate',
        'biryani dish', 'pasta plate', 'coffee beans cup', 'hot chocolate cup',
    ],
    'flat': [
        'apartment living room', 'bedroom interior', 'studio apartment interior', 'furnished bedroom',
        'kitchen apartment interior', 'apartment balcony', 'small living room sofa', 'dining room table chairs',
        'shared apartment room', 'bedroom wardrobe', 'apartment window light', 'simple bedroom desk',
        'living room rug', 'apartment corridor', 'bed with pillows', 'apartment kitchen table',
    ],
    'cafe': [
        'cafe interior', 'coffee shop interior', 'cafe terrace tables', 'restaurant interior tables',
        'coffee bar counter', 'cafe chairs window', 'cafe outdoor seating', 'bakery interior',
        'juice bar counter', 'tea house interior', 'coffee shop tables chairs', 'cafe window seat',
        'restaurant tables wooden', 'coffee machine counter', 'patisserie display', 'cafe plants interior',
    ],
    'study': [
        'library reading room', 'university library interior', 'study room desk', 'coworking space desks',
        'quiet reading room', 'library shelves reading', 'study desk lamp', 'library study tables',
        'cafe study table laptop', 'library staircase interior', 'library bookshelves', 'study carrel desk',
        'public library hall', 'university study area', 'reading table books',
    ],
    'car': [
        'sedan car side', 'white sedan car', 'silver sedan car', 'hatchback car', 'car front view street',
        'taxi car Egypt', 'car interior dashboard', 'black sedan car',
    ],
}


def search(term, limit=8):
    query = {
        'action': 'query', 'generator': 'search', 'gsrsearch': f'filetype:bitmap {term}',
        'gsrnamespace': '6', 'gsrlimit': str(limit), 'prop': 'imageinfo',
        'iiprop': 'url|size|extmetadata', 'iiurlwidth': '1280', 'format': 'json',
    }
    url = f'{API}?{urllib.parse.urlencode(query)}'
    request = urllib.request.Request(url, headers={'User-Agent': UA})
    with urllib.request.urlopen(request, timeout=30) as response:
        data = json.load(response)
    pages = (data.get('query') or {}).get('pages') or {}
    return sorted(pages.values(), key=lambda p: p.get('index', 0))


def download(url):
    request = urllib.request.Request(url, headers={'User-Agent': UA})
    with urllib.request.urlopen(request, timeout=60) as response:
        return response.read()


def write_variants(image, slug):
    width, height = image.size
    made = []
    for size in SIZES:
        target = image.copy()
        target.thumbnail((size, size * 3), Image.LANCZOS)
        path = os.path.join(OUT, f'{slug}-{size}.webp')
        target.save(path, 'WEBP', quality=72, method=4)
        made.append(path)
    return width, height, made


def main():
    group = sys.argv[1]
    want = int(sys.argv[2]) if len(sys.argv) > 2 else 10
    os.makedirs(OUT, exist_ok=True)
    credits_path = os.path.join(OUT, 'CREDITS.md')
    credits = []
    if os.path.exists(credits_path):
        credits = [line for line in open(credits_path, encoding='utf-8').read().splitlines() if line.startswith('- ')]

    terms = GROUPS[group]
    seen = set()
    # continue the numbering instead of overwriting what is already there
    existing = [name for name in os.listdir(OUT) if name.startswith(f'{group}-') and name.endswith('-640.webp')]
    count = len(existing)
    for term in terms:
        if count >= want:
            break
        try:
            results = search(term)
        except Exception as error:
            print(f'  search failed for {term}: {error}')
            continue
        per_term = 0
        for page in results:
            if count >= want or per_term >= 3:
                break
            info = (page.get('imageinfo') or [{}])[0]
            title = page.get('title', '')
            if title in seen:
                continue
            seen.add(title)
            url = info.get('thumburl') or info.get('url')
            if not url:
                continue
            try:
                raw = download(url)
                image = Image.open(io.BytesIO(raw))
                image = ImageOps.exif_transpose(image).convert('RGB')
            except Exception as error:
                print(f'  skip {title}: {error}')
                continue
            width, height = image.size
            if width < 800 or height < 450:
                continue
            ratio = width / height
            if ratio < 1.0 or ratio > 2.4:
                continue
            slug = f'{group}-{count + 1:02d}'
            image = ImageOps.fit(image, (1280, 853), Image.LANCZOS, centering=(0.5, 0.5))
            write_variants(image, slug)
            meta = info.get('extmetadata') or {}
            artist = (meta.get('Artist') or {}).get('value', '') or 'unknown'
            artist = artist.replace('<', ' ').replace('>', ' ').strip()[:80]
            licence = (meta.get('LicenseShortName') or {}).get('value', 'see file page')
            page_url = info.get('descriptionurl', '')
            credits.append(f'- `{slug}` — {title} — {artist} — {licence} — {page_url}')
            count += 1
            per_term += 1
            print(f'  {slug}  {term:<28} {width}x{height}')
    with open(credits_path, 'w', encoding='utf-8') as fh:
        fh.write('# Demo photographs\n\nEvery picture below comes from Wikimedia Commons, with its author and licence.\n\n')
        fh.write('\n'.join(sorted(set(credits))) + '\n')
    print(f'{group}: {count} pictures')


if __name__ == '__main__':
    main()
