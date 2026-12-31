"""The demo library for the Russian store screenshots, into .cache/books-ru: Tolstoy's own text of the first part of
Anna Karenina, from Wikisource, as an EPUB to open, and the covers of books.py with their titles in Russian.

Both are in the public domain (the covers' paintings and layout: Standard Ebooks, CC0). Run books.py first, then:
python scripts/store/books-ru.py
"""
import html
import json
import os
import re
import time
import urllib.error
import urllib.parse
import urllib.request
import zipfile

from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
FROM = os.path.join(HERE, '.cache', 'books')
OUT = os.path.join(HERE, '.cache', 'books-ru')
API = 'https://ru.wikisource.org/w/api.php?'
CHAPTERS = 34

# The library's order, most recently read first: the English book whose cover it is, the title, the author.
BOOKS = [
    ('leo-tolstoy_anna', 'Анна Каренина', 'Лев Толстой'),
    ('fyodor-dostoevsky', 'Преступление и наказание', 'Фёдор Достоевский'),
    ('lewis-carroll', 'Алиса в Стране чудес', 'Льюис Кэрролл'),
    ('jane-austen', 'Гордость и предубеждение', 'Джейн Остин'),
    ('mary-shelley', 'Франкенштейн', 'Мэри Шелли'),
    ('charlotte-bronte', 'Джейн Эйр', 'Шарлотта Бронте'),
    ('herman-melville', 'Моби Дик', 'Герман Мелвилл'),
    ('bram-stoker', 'Дракула', 'Брэм Стокер'),
    ('great-expectations', 'Большие надежды', 'Чарльз Диккенс'),
    ('two-cities', 'Повесть о двух городах', 'Чарльз Диккенс'),
    ('oscar-wilde', 'Портрет Дориана Грея', 'Оскар Уайльд'),
    ('conan-doyle', 'Собака Баскервилей', 'Артур Конан Дойл'),
]


def roman(n):
    out = ''
    for value, sign in ((10, 'X'), (9, 'IX'), (5, 'V'), (4, 'IV'), (1, 'I')):
        while n >= value:
            out, n = out + sign, n - value
    return out


def fetch(request):
    """One request at a time, waiting as long as Wikisource asks when it is too many."""
    for attempt in range(6):
        time.sleep(2)
        try:
            with urllib.request.urlopen(request, timeout=20) as r:
                return json.load(r)
        except urllib.error.URLError as e:
            # Too many requests, or no answer at all.
            busy = getattr(e, 'code', 429) == 429
            if not busy or attempt == 5:
                raise
            asked = getattr(e, 'headers', None) and e.headers.get('Retry-After')
            time.sleep(min(60, int(asked or 10)))


def chapter(n):
    """The paragraphs of a chapter, as plain text. Kept, so that a run that was stopped goes on from there."""
    kept = os.path.join(OUT, f'chapter-{n}.json')
    if os.path.exists(kept):
        return json.load(open(kept, encoding='utf-8'))
    page = f'Анна Каренина (Толстой)/Часть I/Глава {roman(n)}'
    query = urllib.parse.urlencode({'action': 'parse', 'page': page, 'prop': 'text', 'format': 'json', 'formatversion': 2})
    request = urllib.request.Request(API + query, headers={'User-Agent': 'StoreScreenshots/1.0 (demo book script)'})
    text = fetch(request)['parse']['text']
    text = re.sub(r'<(sup|style|table)\b.*?</\1>', '', text, flags=re.S)
    text = re.sub(r'<ol class="references">.*?</ol>', '', text, flags=re.S)
    found = [html.unescape(re.sub(r'<[^>]+>', '', p)).strip() for p in re.findall(r'<p>(.*?)</p>', text, re.S)]
    paragraphs = [re.sub(r'\s+', ' ', p) for p in found if re.search(r'[а-яё]{2}', p, re.I)]
    json.dump(paragraphs, open(kept, 'w', encoding='utf-8'), ensure_ascii=False)
    print(f'chapter {n}', flush=True)
    return paragraphs


def page(title, body):
    return ('<?xml version="1.0" encoding="utf-8"?>\n<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="ru" lang="ru">'
            f'<head><title>{title}</title><link rel="stylesheet" href="book.css"/></head><body>{body}</body></html>')


def write_book(path, chapters, cover):
    names = [f'chapter-{n}' for n in range(1, len(chapters) + 1)]
    items = ''.join(f'<item id="{n}" href="{n}.xhtml" media-type="application/xhtml+xml"/>' for n in names)
    toc = ''.join(f'<li><a href="{n}.xhtml">Глава {roman(i)}</a></li>' for i, n in enumerate(names, 1))
    with zipfile.ZipFile(path, 'w', zipfile.ZIP_DEFLATED) as z:
        z.writestr('mimetype', 'application/epub+zip', zipfile.ZIP_STORED)
        z.writestr('META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">'
                   '<rootfiles><rootfile full-path="book/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>')
        z.writestr('book/content.opf', '<?xml version="1.0" encoding="utf-8"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id" xml:lang="ru">'
                   '<metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">demo-anna-karenina-ru</dc:identifier><dc:title>Анна Каренина</dc:title>'
                   '<dc:creator>Лев Толстой</dc:creator><dc:language>ru</dc:language><meta property="dcterms:modified">2026-01-01T00:00:00Z</meta></metadata>'
                   f'<manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="css" href="book.css" media-type="text/css"/>'
                   f'<item id="cover" href="cover.jpg" media-type="image/jpeg" properties="cover-image"/>{items}</manifest>'
                   f'<spine>{"".join(f"<itemref idref={chr(34)}{n}{chr(34)}/>" for n in names)}</spine></package>')
        z.writestr('book/nav.xhtml', page('Оглавление', f'<nav xmlns:epub="http://www.idpf.org/2007/ops" epub:type="toc"><ol>{toc}</ol></nav>'))
        z.writestr('book/book.css', 'h2{text-align:center;font-weight:normal;margin:2em 0 1.5em}p{margin:0;text-indent:1.4em;hyphens:auto}h2+p{text-indent:0}')
        z.write(cover, 'book/cover.jpg')
        for i, (n, paragraphs) in enumerate(zip(names, chapters), 1):
            z.writestr(f'book/{n}.xhtml', page(f'Глава {roman(i)}', f'<h2>{roman(i)}</h2>' + ''.join(f'<p>{html.escape(p)}</p>' for p in paragraphs)))


def font(size, width, text):
    """The biggest size up to `size` at which `text` is no wider than `width`."""
    while True:
        f = ImageFont.truetype('segoeuib.ttf', size)
        if f.getlength(text) <= width:
            return f
        size -= 2


def russian_cover(source, title, author, out):
    """The cover with its black title plate drawn again."""
    image = Image.open(source).convert('RGB')
    draw = ImageDraw.Draw(image)
    left, top, right, bottom = 52, 1620, 1350, 2050
    draw.rectangle((left, top, right, bottom), fill='#0b0b0b')
    words, lines = title.upper().split(), [title.upper()]
    if len(title) > 15:
        # In two lines, as even as they come.
        lines = min(([' '.join(words[:i]), ' '.join(words[i:])] for i in range(1, len(words))), key=lambda l: max(map(len, l)))
    f = font(128 if len(lines) == 1 else 104, right - left - 130, max(lines, key=len))
    small = font(54, right - left - 200, author.upper())
    step = int(f.size * 1.12)
    y = (top + bottom) // 2 - (step * len(lines) + 90) // 2 + step // 2
    for line in lines:
        draw.text(((left + right) // 2, y), line, font=f, fill='white', anchor='mm')
        y += step
    draw.text(((left + right) // 2, y + 24), author.upper(), font=small, fill='white', anchor='mm')
    image.save(out, quality=92)


def main():
    os.makedirs(OUT, exist_ok=True)
    english = json.load(open(os.path.join(FROM, 'books.json'), encoding='utf-8'))
    books = []
    for part, title, author in BOOKS:
        source = next(b for b in english if part in b['file'])
        cover = os.path.splitext(source['cover'])[0] + '.jpg'
        russian_cover(os.path.join(FROM, source['cover']), title, author, os.path.join(OUT, cover))
        books.append({'file': 'anna-karenina.epub', 'title': title, 'author': author, 'cover': cover})
    book = os.path.join(OUT, 'anna-karenina.epub')
    if not os.path.exists(book):
        chapters = [chapter(n) for n in range(1, CHAPTERS + 1)]
        short = [i for i, c in enumerate(chapters, 1) if sum(map(len, c)) < 1500]
        if short:
            raise SystemExit(f'Chapters {short} came out nearly empty: Wikisource may have changed its pages')
        write_book(book, chapters, os.path.join(OUT, books[0]['cover']))
    json.dump(books, open(os.path.join(OUT, 'books.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print(len(books), 'books in', OUT)


main()
