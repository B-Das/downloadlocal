import sys
import json
import re
from pathlib import Path
from html.parser import HTMLParser
from urllib.parse import urlsplit, parse_qs
import requests


class Metadata(HTMLParser):
    def __init__(self):
        super().__init__()
        self.tags = {}
        self.image = None

    def handle_starttag(self, tag, attrs):
        if tag == 'img' and 'EmbeddedMediaImage' in dict(attrs).get('class', '').split():
            self.image = dict(attrs)
        if tag == 'meta':
            data = dict(attrs)
            self.tags[data.get('property')] = data.get('content') or ''


def fetch(url):
    response = requests.get(url, timeout=15, allow_redirects=False, stream=True)
    if response.status_code != 200:
        raise ValueError('Page unavailable')
    return response


def save_preview(url):
    parser = Metadata()
    with fetch(url) as page:
        parser.feed(page.content.decode('utf8', errors='replace'))
    tags = parser.tags
    path = urlsplit(url).path.rstrip('/')
    canonical = urlsplit(tags.get('og:url', ''))
    if 'og:video' in tags or tags.get('og:type') in ('website', 'profile'):
        return
    if '/p/' in path:
        if not canonical.path.rstrip('/').endswith('/p/' + path.split('/')[-1]):
            return
    elif not canonical.path.startswith('/photo'):
        return
    save_image(tags['og:image'], Path('preview'))


def save_image(source, path, video=False):
    image = urlsplit(source)
    if image.scheme != 'https' or image.port or image.username or not image.hostname.endswith(('.cdninstagram.com', '.fbcdn.net')):
        raise ValueError('Invalid image host')
    with fetch(source) as response:
        formats = {'video/mp4':'mp4'} if video else {'image/jpeg':'jpg', 'image/png':'png', 'image/webp':'webp'}
        ext = formats[response.headers['Content-Type'].split(';')[0]]
        with path.with_suffix('.' + ext).open('wb') as output:
            for chunk in response.iter_content(65536):
                if not video and output.tell() + len(chunk) > 32000000:
                    raise ValueError('Preview too large')
                output.write(chunk)


            if not output.tell():
                raise ValueError('Empty photo')


def simple_photo(html, code):
    from PIL import ImageFile
    parser = Metadata()
    parser.feed(html)
    if not parser.image or '"isSidecar":true' in html or 'EmbeddedMediaVideo' in html:
        raise ValueError('No single photo')
    image = parser.image
    sources = [(0, image['src'])]
    for candidate in image.get('srcset', '').split(','):
        parts = candidate.split()
        if len(parts) == 2 and re.fullmatch(r'\d+w', parts[1]):
            sources.append((int(parts[1][:-1]), parts[0]))
    valid = {}
    for width, src in sources:
        url = urlsplit(src)
        transform = parse_qs(url.query).get('stp', [''])[0]
        if (url.scheme != 'https' or url.port or url.username or not url.hostname
                or not url.hostname.endswith(('.cdninstagram.com', '.fbcdn.net'))
                or re.search(r'(?:^|_)c\d+\.', transform)):
            continue
        valid[src] = max(width, valid.get(src, 0))
    for src in sorted(valid, key=valid.get, reverse=True):
        try:
            header = ImageFile.Parser()
            with fetch(src) as response:
                for i, chunk in enumerate(response.iter_content(16384)):
                    header.feed(chunk)
                    if header.image:
                        w, h = header.image.size
                        return [{'type':'photo', 'width':w, 'height':h, 'url':src,
                                 'caption':'Instagram ' + code, 'alternatives':[],
                                 'thumbnail':min(valid, key=lambda x: abs(valid[x]-480)),
                                 'variants':[{'width':w, 'height':h, 'sources':[src]}]}]
                    if i >= 31:
                        break
        except (ValueError, OSError, requests.RequestException):
            continue
    raise ValueError('No usable photo')


def photos(html, code):
    marker = re.search(r'"contextJSON"\s*:\s*', html)
    if not marker:
        return simple_photo(html, code)
    payload, _ = json.JSONDecoder().raw_decode(html, marker.end())
    if not payload:
        return simple_photo(html, code)
    post = json.loads(payload)['gql_data']['shortcode_media']
    if post['shortcode'] != code:
        raise ValueError('Wrong post')
    edges = post.get('edge_sidecar_to_children', {}).get('edges')
    nodes = [edge['node'] for edge in edges] if edges else [post]
    captions = post.get('edge_media_to_caption', {}).get('edges') or []
    caption = captions[0]['node']['text'] if captions else ''
    items = []
    for node in nodes[:30]:
        dims = node['dimensions']
        ratio = dims['width'] / dims['height']
        sizes = [r for r in node.get('display_resources', [])
                 if abs(r['config_width'] / r['config_height'] - ratio) < 0.01]

        video = node['is_video']
        if video and not node.get('video_url'):
            raise ValueError('Video requires another extractor')
        variants = []
        if not video:
            groups = {}
            candidates = [(dims['width'], dims['height'], node['display_url'])]
            candidates.extend((r['config_width'], r['config_height'], r['src']) for r in sizes)
            for width, height, src in sorted(candidates, key=lambda v: v[0]*v[1], reverse=True):
                sources = groups.setdefault((width, height), [])
                if src not in sources:
                    sources.append(src)
            variants = [dict(width=w, height=h, sources=urls)
                        for (w, h), urls in groups.items()]
            dims = variants[0]
        urls = [node['video_url']] if video else variants[0]['sources']
        small = min(sizes, key=lambda r: abs(r['config_width'] - 480), default=None)
        items.append(dict(type='video' if video else 'photo', url=urls[0],
                          alternatives=urls[1:], variants=variants,
                          thumbnail=small['src'] if small else node['display_url'],
                          caption=caption[:160], width=dims['width'], height=dims['height']))
    return items


def save_post(url):
    code = urlsplit(url).path.rstrip('/').split('/')[-1]
    if not re.fullmatch(r'[\w-]+', code):
        raise ValueError('Bad post ID')
    with fetch(f'https://www.instagram.com/p/{code}/embed/') as page:
        nodes = photos(page.content.decode(), code)
    print(json.dumps(nodes, ensure_ascii=True))


if __name__ == '__main__':
    if sys.argv[1] == 'embed':
        save_post(sys.argv[2])
    else:
        save_preview(sys.argv[1])
