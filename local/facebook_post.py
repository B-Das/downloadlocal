"""Resolve only attachments explicitly owned by the canonical Facebook post."""
import json
import re
from urllib.parse import urlsplit
import gallery_dl
from gallery_dl.extractor.facebook import FacebookSetExtractor, FacebookPhotoExtractor
from public_photo import Metadata


def objects(html):
    for block in re.findall(r'<script type="application/json"[^>]*>(.*?)</script>', html, re.S):
        try:
            stack = [json.loads(block)]
        except ValueError:
            continue
        while stack:
            value = stack.pop()
            if isinstance(value, dict):
                yield value
                stack.extend(value.values())
            elif isinstance(value, list):
                stack.extend(value)


def attachments(html, post_id):
    ids = []
    for story in objects(html):
        if str(story.get('post_id')) != post_id:
            continue
        for attachment in story.get('attachments') or []:
            children = (attachment.get('all_subattachments') or {}).get('nodes')
            for node in children or [attachment]:
                media = node.get('media') or {}
                photo_id = str(media.get('id'))
                if media.get('__typename') == 'Photo' and photo_id.isdigit() and photo_id not in ids:
                    ids.append(photo_id)
    return ids[:30]


def candidates(html, wanted):
    result = {key: [] for key in wanted}
    for obj in objects(html):
        key = str(obj.get('id'))
        if key not in result:
            continue
        for field in ('image', 'photo_image', 'viewer_image', 'large_image', 'original_image', 'full_image'):
            item = obj.get(field)
            if isinstance(item, dict) and item.get('uri') and item.get('width') and item.get('height'):
                result[key].append(item)
    return result


def ranked(images, original):
    groups = {}
    for image in images:
        w, h = image['width'], image['height']
        if abs(w * original['height'] / (h * original['width']) - 1) > 0.01:
            continue
        urls = groups.setdefault((w, h), [])
        if image['uri'] not in urls:
            urls.append(image['uri'])
    return [dict(width=w, height=h, sources=groups[w,h])
            for w,h in sorted(groups, key=lambda wh: wh[0]*wh[1], reverse=True)]


def resolve_photo(self, photo_id, label, extra):
    if not photo_id.isdigit():
        raise ValueError('Invalid photo ID')
    page = self.photo_page_request_wrapper(f'{self.root}/photo/?fbid={photo_id}&set=').text
    photos = candidates(page, [photo_id])[photo_id]
    if not photos:
        raise ValueError('Unverified Facebook image')
    original = max(photos, key=lambda x: x['width']*x['height'])
    variants = ranked(photos + extra, original)
    best = variants[0]
    thumb = min(variants, key=lambda x: abs(x['width'] - 540))
    return dict(type='photo', caption='Facebook ' + label, url=best['sources'][0],
                thumbnail=thumb['sources'][0], alternatives=best['sources'][1:],
                width=best['width'], height=best['height'], variants=variants)


def direct_photo(self):
    key = self.groups[0]
    print(json.dumps([resolve_photo(self, key, key, [])]))
    return iter(())


def verified_items(self):
    html = self.request(self.url).text
    meta = Metadata()
    meta.feed(html)
    path = urlsplit(meta.tags.get('og:url', '')).path
    match = re.search(r'/posts/(?:[^/]+/)?(\d+)/?$', path)
    if not match:
        raise ValueError('Unverified Facebook post')
    post_id = match[1]
    requested = urlsplit(self.url).path.strip('/').split('/')
    if requested[-1].isdigit() and requested[-1] != post_id:
        raise ValueError('Post ID mismatch')
    ids = attachments(html, post_id)
    extra = candidates(html, ids)
    results = [resolve_photo(self, key, post_id, extra[key]) for key in ids]
    print(json.dumps(results))
    return iter(())


if __name__ == '__main__':
    FacebookPhotoExtractor.items = direct_photo
    FacebookSetExtractor.items = verified_items
    raise SystemExit(gallery_dl.main())
