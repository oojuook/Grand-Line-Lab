#!/usr/bin/env python3
"""Download and normalize public Bandai English card lists, without local images.

Research summary: OPTCGAPI exposes unauthenticated allSetCards/allSTCards/
allPromoCards endpoints (https://optcgapi.com/documentation)::cite[704].
vegapull-records is a public scraped dataset, but its English README snapshot
is April 2025 (https://github.com/Coko7/vegapull-records)::cite[696].
Bandai's official set listing includes detailed card categories, types, colors,
and effects (https://en.onepiece-cardgame.com/cardlist/?series=569114)::cite[686].
Use live official per-series pages to avoid the older secondary snapshots.

Run: python draw-lab/scripts/fetch-catalog.py
Dependencies: requests, beautifulsoup4. Writes ONLY src/data/catalog.json and
src/data/catalog-meta.json. No image files or raw response files are written.
"""
from __future__ import annotations

import concurrent.futures
from collections import Counter, defaultdict
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import re
import time
from urllib.parse import urljoin, urlparse, parse_qs

import requests
from bs4 import BeautifulSoup

BASE = 'https://en.onepiece-cardgame.com/cardlist/'
OUT = Path(__file__).resolve().parents[1] / 'src' / 'data'
ID = re.compile(r'^(?:OP\d{2}|ST\d{2}|EB\d{2}|P)-\d{3}$')
COLORS = {'red', 'green', 'blue', 'purple', 'black', 'yellow'}
KINDS = {'Leader', 'Character', 'Event', 'Stage'}
HEADERS = {'User-Agent': 'draw-lab-catalog/1.0 (public card data snapshot)'}


def get(url):
    error = None
    for attempt in range(3):
        try:
            response = requests.get(url, headers=HEADERS, timeout=90)
            response.raise_for_status()
            return response
        except requests.RequestException as exc:
            error = exc
            time.sleep(attempt + 1)
    raise RuntimeError(f'{url}: {error}')


def body_text(node):
    if node is None:
        return ''
    # Exclude the field heading, but preserve text around inline tags and breaks.
    clone = BeautifulSoup(str(node), 'html.parser')
    for heading in clone.select('h3'):
        heading.decompose()
    for br in clone.select('br'):
        br.replace_with('\n')
    text = clone.get_text('', strip=False)
    return '\n'.join(re.sub(r'[\t\r ]+', ' ', line).strip()
                     for line in text.splitlines() if line.strip())


def numeric(text, nullable=False):
    if text in ('', '-', '−', 'ー') and nullable:
        return None
    if not re.fullmatch(r'\d+', text):
        raise ValueError(f'Non-numeric value: {text!r}')
    return int(text)


def parse_card(node, url, series):
    spans = node.select('.infoCol span')
    if len(spans) != 3:
        raise ValueError(f'Malformed infoCol at {url}: {node.get("id")}')
    base_id, _, raw_kind = [s.get_text(strip=True) for s in spans]
    if not ID.fullmatch(base_id):
        return None
    kind = raw_kind.title()
    if kind not in KINDS:
        raise ValueError(f'Unsupported kind for {base_id}: {raw_kind}')
    color_text = body_text(node.select_one('.color')).lower()
    colors = [s.strip() for s in re.split(r'[/,\s]+', color_text) if s.strip()]
    if not colors or any(color not in COLORS for color in colors):
        raise ValueError(f'Invalid colors for {base_id}: {color_text!r}')
    cost_node = node.select_one('.cost')
    heading = cost_node.select_one('h3').get_text(strip=True) if cost_node else ''
    if heading != ('Life' if kind == 'Leader' else 'Cost'):
        raise ValueError(f'Wrong cost/life heading for {base_id}: {heading}')
    raw_cost = body_text(cost_node)
    # Bandai renders zero-cost Event fields as '-' (e.g. EB05-040,
    # independently verified as card_cost='0' in OPTCGAPI). Never apply this
    # convention to Leader life; leaders must have an explicit numeric Life.
    cost_or_life = 0 if raw_cost == '-' and kind == 'Event' else numeric(raw_cost)
    img = node.select_one('.frontCol img')
    image = urljoin(url, img.get('data-src') or img.get('src') or '') if img else ''
    if not image.startswith('https://') or 'dummy' in image:
        raise ValueError(f'Missing public card image for {base_id}')
    feature = body_text(node.select_one('.feature'))
    types = [t.strip() for t in feature.split('/') if t.strip() and t.strip() != '-']
    card = {
        'id': base_id,
        'name': node.select_one('.cardName').get_text(' ', strip=True),
        'cost': 0 if kind == 'Leader' else cost_or_life,
        'life': cost_or_life if kind == 'Leader' else None,
        'power': numeric(body_text(node.select_one('.power')), nullable=True),
        'colors': list(dict.fromkeys(colors)),
        'kind': kind,
        'types': types,
        'effect': body_text(node.select_one('.text')),
        'trigger': body_text(node.select_one('.trigger')),
        # set identifies the base card-number family, not every reprint product.
        'image': image,
        'set': base_id.split('-')[0],
    }
    if card['effect'] == '-':
        card['effect'] = ''
    if card['trigger'] == '-':
        card['trigger'] = ''
    return card, {'printingId': node.get('id'), 'url': url, 'series': series}


def fetch_series(series):
    first = BASE + '?search=true&series=' + series
    queue, seen, records, pages = [first], set(), [], []
    excluded = 0
    while queue:
        url = queue.pop(0)
        if url in seen:
            continue
        seen.add(url)
        response = get(url)
        soup = BeautifulSoup(response.text, 'html.parser')
        nodes = soup.select('dl.modalCol')
        if not nodes:
            raise RuntimeError(f'No card blocks returned for series {series} at {url}')
        for node in nodes:
            result = parse_card(node, url, series)
            if result is None:
                excluded += 1
            else:
                records.append(result)
        pages.append({'url': url, 'blocks': len(nodes),
                      'sha256': hashlib.sha256(response.content).hexdigest()})
        # Follow actual pagination links only; never guess page numbers.
        for anchor in soup.select('a[href]'):
            target = urljoin(url, anchor['href'])
            parsed = urlparse(target)
            query = parse_qs(parsed.query)
            if (parsed.netloc == urlparse(BASE).netloc
                    and parsed.path.rstrip('/') == urlparse(BASE).path.rstrip('/')
                    and query.get('series') == [series]
                    and any(k in query for k in ('page', 'pageno', 'offset', 'p'))
                    and target not in seen):
                queue.append(target)
    return records, pages, excluded


def main():
    index = get(BASE)
    soup = BeautifulSoup(index.text, 'html.parser')
    options = soup.select('select[name="series"] option[value]')
    series_names = {o['value']: o.get_text(' ', strip=True)
                    for o in options if o['value']}
    if not series_names:
        raise RuntimeError('Official card list has no series selector')
    records, pages, failures = [], [], []
    excluded = 0
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        futures = {pool.submit(fetch_series, series): series for series in series_names}
        for future in concurrent.futures.as_completed(futures):
            series = futures[future]
            try:
                rows, fetched_pages, skipped = future.result()
                records.extend(rows)
                pages.extend(fetched_pages)
                excluded += skipped
                print(f'{series}: {len(rows)} accepted printing rows', flush=True)
            except Exception as exc:
                failures.append({'series': series, 'name': series_names[series], 'error': str(exc)})
                print(f'FAILED {series}: {exc}', flush=True)
    if not records:
        raise RuntimeError('No valid official cards; outputs untouched')

    groups = defaultdict(list)
    for card, provenance in records:
        groups[card['id']].append((card, provenance))
    cards, conflicts, selected_urls = [], [], {}
    for card_id, entries in sorted(groups.items()):
        # Prefer unsuffixed original art, then its own prefix product, then stable
        # printing ID + URL ordering. Do not merge effects from distinct printings.
        entries.sort(key=lambda entry: (
            entry[1]['printingId'] != card_id,
            card_id.split('-')[0].replace('OP', '5691').replace('ST', '5690') != entry[1]['series'],
            entry[1]['printingId'] or '', entry[1]['url']))
        chosen, provenance = entries[0]
        cards.append(chosen)
        selected_urls[card_id] = provenance['url']
        for field in ('name', 'cost', 'life', 'power', 'colors', 'kind', 'types', 'effect', 'trigger'):
            variants = {json.dumps(card[field], ensure_ascii=False, sort_keys=True)
                        for card, _ in entries}
            if len(variants) > 1:
                conflicts.append({'id': card_id, 'field': field,
                                  'chosen': chosen[field],
                                  'source': provenance['url'],
                                  'values': [json.loads(v) for v in sorted(variants)]})

    expected = {'id', 'name', 'cost', 'life', 'power', 'colors', 'kind',
                'types', 'effect', 'trigger', 'image', 'set'}
    assert all(set(card) == expected for card in cards)
    assert len(cards) == len({card['id'] for card in cards})
    assert all(card['cost'] == 0 and isinstance(card['life'], int)
               and isinstance(card['power'], int) for card in cards if card['kind'] == 'Leader')
    assert any(card['kind'] == 'Leader' for card in cards)
    assert any(card['kind'] == 'Character' for card in cards)
    counts = dict(sorted(Counter(card['set'] for card in cards).items()))
    kinds = dict(sorted(Counter(card['kind'] for card in cards).items()))
    supplied_file = Path(__file__).resolve().parents[1] / 'src' / 'cards.ts'
    supplied = sorted(set(re.findall(r"id:'((?:OP\d{2}|ST\d{2}|EB\d{2}|P)-\d{3})'",
                                    supplied_file.read_text()) if supplied_file.exists() else []))
    present = {c['id'] for c in cards}
    fetched_at = datetime.now(timezone.utc).isoformat().replace('+00:00', 'Z')
    notes = public_notes(cards, len(series_names), len(failures), len(records), len(conflicts))
    metadata = {
        'source': 'Bandai ONE PIECE CARD GAME official English card list (live per-series HTML)',
        'sourceUrls': [BASE] + sorted({p['url'] for p in pages}) + [
            'https://optcgapi.com/documentation',
            'https://optcgapi.com/api/allSetCards/',
            'https://github.com/Coko7/vegapull-records',
            'https://github.com/ArthurG-data/opjson',
            'https://github.com/ArthurG-data/opjson/releases/latest/download/AllCards.json',
        ],
        'fetchedAt': fetched_at,
        'uniqueCards': len(cards),
        'notes': notes,
        'sets': list(counts),
    }
    OUT.mkdir(parents=True, exist_ok=True)
    # One JSON card per line: deterministic, easy diff, no image downloads.
    serialized = '[\n' + ',\n'.join(json.dumps(card, ensure_ascii=False, separators=(',', ':'))
                                  for card in cards) + '\n]\n'
    (OUT / 'catalog.json').write_text(serialized, encoding='utf-8')
    (OUT / 'catalog-meta.json').write_text(json.dumps(metadata, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({'uniqueCards':len(cards), 'kinds':kinds, 'sets':counts,
                      'fetchedAt':fetched_at, 'printingRows':len(records),
                      'conflicts':conflicts, 'failures':failures,
                      'excludedPrintingRows':excluded, 'pages':pages,
                      'suppliedMissing':sorted(set(supplied)-present)}, ensure_ascii=False, indent=2))


def public_notes(cards, series_count, failed_count, printing_rows, conflict_count):
    counts = Counter(c['set'] for c in cards)
    kinds = Counter(c['kind'] for c in cards)
    return [
        f'Live snapshot of the official Bandai English card list: {series_count-failed_count} of {series_count} listed product series fetched successfully; {failed_count} blocked series. Coverage is limited to cards actually returned by those pages, not all languages or unpublished cards.',
        f'{len(cards):,} unique base card IDs from {printing_rows:,} printing rows: {kinds["Leader"]} Leaders, {kinds["Character"]} Characters, {kinds["Event"]} Events and {kinds["Stage"]} Stages. Alternate art and reprints are deduplicated by base ID; DON!! and nonmatching IDs are excluded.',
        f'Included families are listed in sets. Recent coverage includes OP18 ({counts["OP18"]} cards) and EB05 ({counts["EB05"]} cards). Set means the base ID prefix, not every product containing a printing; PRB reprints retain their original prefixes, and English OP14/OP15 products include EB04 cards.',
        'Leader cost is 0 and life comes only from the numeric official Life field. Nonleader life is null; absent or dash Power is null. Bandai dash Cost on zero-cost Events is normalized to 0, independently cross-checked on EB05-040; unknown numeric fields are not guessed.',
        'Colors are lowercase official colors. Types are slash-separated official archetypes, preserving English names. Effects and triggers preserve official text and line breaks; missing text is an empty string. No card names or rules are invented.',
        f'Images remain public remote Bandai URLs read from lazy data-src attributes; no image files are downloaded. Browser rendering may fail or requests may time out even when earlier server-side HEAD samples succeeded; artwork fallback or caching is handled separately. Base printings are preferred; {conflict_count} differing printing fields were detected and are reported only in script diagnostics, not merged across printings.',
        'OPTCGAPI and public GitHub datasets were evaluated as alternatives, but card content comes from the live official pages. Source URLs include those official pages and the evaluated alternatives. This is a dated snapshot, not a promise of future freshness or exhaustive global coverage.',
    ]


def validate_existing(compact=False):
    cards = json.loads((OUT / 'catalog.json').read_text(encoding='utf-8'))
    meta = json.loads((OUT / 'catalog-meta.json').read_text(encoding='utf-8'))
    expected = {'id', 'name', 'cost', 'life', 'power', 'colors', 'kind',
                'types', 'effect', 'trigger', 'image', 'set'}
    assert isinstance(cards, list) and cards
    assert len(cards) == len({c['id'] for c in cards}) == meta['uniqueCards']
    for card in cards:
        assert set(card) == expected and ID.fullmatch(card['id'])
        assert card['kind'] in KINDS and type(card['cost']) is int and card['cost'] >= 0
        assert all(isinstance(card[f], str) for f in ('id', 'name', 'effect', 'trigger', 'image', 'set'))
        assert card['name'] and card['set'] == card['id'].split('-')[0]
        assert isinstance(card['types'], list) and all(isinstance(t, str) for t in card['types'])
        assert isinstance(card['colors'], list) and card['colors'] and all(c in COLORS for c in card['colors'])
        assert len(card['colors']) == len(set(card['colors']))
        assert card['power'] is None or type(card['power']) is int
        if card['kind'] == 'Leader':
            assert card['cost'] == 0 and type(card['life']) is int and type(card['power']) is int
        else:
            assert card['life'] is None
        assert card['image'].startswith('https://en.onepiece-cardgame.com/images/cardlist/card/')
        assert 'dummy' not in card['image']
    assert set(meta) == {'source', 'sourceUrls', 'fetchedAt', 'uniqueCards', 'notes', 'sets'}
    assert meta['sets'] == sorted({c['set'] for c in cards})
    datetime.fromisoformat(meta['fetchedAt'].replace('Z', '+00:00'))
    if compact:
        # Only compact metadata already produced by this script. Keep the real
        # fetch timestamp and catalog bytes unchanged; no network requests.
        old_notes = '\n'.join(meta['notes'])
        row_match = re.search(r'接受 (\d+) 条印刷记录', old_notes)
        conflict_match = re.search(r'印刷间字段冲突 (\d+) 条', old_notes)
        failure_note = next(n for n in meta['notes'] if n.startswith('失败系列：'))
        failures = json.loads(failure_note.split('：', 1)[1])
        series = {parse_qs(urlparse(u).query)['series'][0]
                  for u in meta['sourceUrls'] if u.startswith(BASE)
                  and 'series' in parse_qs(urlparse(u).query)}
        assert row_match and conflict_match
        meta['notes'] = public_notes(cards, len(series)+len(failures), len(failures),
                                     int(row_match.group(1)), int(conflict_match.group(1)))
        (OUT / 'catalog-meta.json').write_text(json.dumps(meta, ensure_ascii=False, indent=2)+'\n', encoding='utf-8')
    counts = dict(sorted(Counter(c['set'] for c in cards).items()))
    print(json.dumps({'validated': True, 'uniqueCards':len(cards),
                      'kindCounts':dict(Counter(c['kind'] for c in cards)),
                      'prefixCounts':counts, 'fetchedAt':meta['fetchedAt'],
                      'notesParagraphs':len(meta['notes']),
                      'catalogSha256':hashlib.sha256((OUT/'catalog.json').read_bytes()).hexdigest(),
                      'OP18-047':next(c for c in cards if c['id']=='OP18-047'),
                      'EB05-021':next(c for c in cards if c['id']=='EB05-021')}, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    import sys
    if '--compact-metadata' in sys.argv:
        validate_existing(compact=True)
    elif '--validate' in sys.argv:
        validate_existing()
    else:
        main()
