#!/usr/bin/env python3
"""Unpack an NScripter / ONScripter game folder into plain files a browser can fetch.

    python3 tools/extract.py "<path to Game folder>" [output dir, default: ./data]
    python3 tools/extract.py --ja "<Japanese nscript.dat, its folder, or the disc image (.bin/.cue/.iso)>"
    python3 tools/extract.py --pt "<the Portuguese patch's game folder>"
    python3 tools/extract.py --es "<the Spanish patch's folder>"
    python3 tools/extract.py --it "<the Italian patch's folder>"
    python3 tools/extract.py --chs "<the Chinese game folder, or extracted/ holding nscript.txt and arc0/arc1>"
    python3 tools/extract.py --ru "<the Ren'Py release with Russian: its .zip, .app or game folder>" \
                             --ru-english "<the copy's nscriptoriginal.dat, the old English script>"

The other forms add another language to the data that is already there (any of them can also be
given together with the first, or with one another). With one the player offers a language switch.

What it does
  * nscript.dat   -> data/script.txt   (XOR 0x84 de-obfuscation, Shift-JIS -> UTF-8)
  * arc*.nsa      -> data/arc/...      (NSA archives; LZSS / SPB members are decompressed)
  * CD/track*.ogg -> data/cd/
  * default.ttf   -> data/default.ttf
  * Walkthrough.txt (next to the game, or in ../Extras) -> data/guide.txt
  * --ja <source> -> data/script-ja.txt (the same de-obfuscation; read straight off a disc image)
  * --pt <folder> -> data/script-pt.txt, and data/pt/arc/... for the pictures and sounds of its
                     archives that differ from the ones in data/arc/ or are not there at all
  * --es <folder> -> data/script-es.txt and data/es/arc/..., the same way
  * --it <folder> -> data/script-it.txt and data/it/arc/..., the same way
  * --chs <source> -> data/script-chs.txt (GBK or UTF-8) and data/chs/arc/...;
                     numbered bgm/02.mp3 through bgm/18.mp3 reuse the shared CD tracks
  * --ru <release>  -> data/script-ru.txt: this port's script with the Russian of a Ren'Py release
                     (game/tl/russian/), paired line by line through the old English script it was
                     converted from (--ru-english); see tools/russian.py. Its pictures with Russian
                     words -> data/ru/arc/...
  * data/manifest.json lists every extracted file (lower-case, forward slashes).

Nothing is re-encoded: images and audio are written byte-for-byte as stored.
"""
import json
import os
import re
import shutil
import struct
import sys


# --------------------------------------------------------------------------- bit reader
class BitReader:
    def __init__(self, data):
        self.d = data
        self.pos = 0
        self.cur = 0
        self.left = 0

    def bits(self, n):
        v = 0
        for _ in range(n):
            if self.left == 0:
                self.cur = self.d[self.pos] if self.pos < len(self.d) else 0
                self.pos += 1
                self.left = 8
            self.left -= 1
            v = (v << 1) | ((self.cur >> self.left) & 1)
        return v


# --------------------------------------------------------------------------- NSA codecs
def decode_lzss(data, out_len):
    """NScripter LZSS: 256-byte ring, 8-bit offset, 4-bit length (+2), MSB-first bits."""
    N, F = 256, 17
    ring = bytearray(N)
    r = N - F
    br = BitReader(data)
    out = bytearray()
    while len(out) < out_len:
        if br.bits(1):
            c = br.bits(8)
            out.append(c)
            ring[r] = c
            r = (r + 1) & 0xFF
        else:
            i = br.bits(8)
            j = br.bits(4)
            for k in range(j + 2):
                c = ring[(i + k) & 0xFF]
                out.append(c)
                ring[r] = c
                r = (r + 1) & 0xFF
                if len(out) >= out_len:
                    break
    return bytes(out)


def decode_spb(data):
    """NScripter SPB image -> 24-bit BMP."""
    width, height = struct.unpack('>HH', data[:4])
    pad = (4 - width * 3 % 4) % 4
    stride = width * 3 + pad
    total = stride * height + 54
    bmp = bytearray(total)
    bmp[0:2] = b'BM'
    struct.pack_into('<IHHI', bmp, 2, total, 0, 0, 54)
    struct.pack_into('<IiiHHIIiiII', bmp, 14, 40, width, height, 1, 24, 0, total - 54, 0, 0, 0, 0)
    br = BitReader(data[4:])
    n_px = width * height
    for ch in range(3):
        plane = bytearray(n_px + 4)
        count = 0
        c = br.bits(8)
        plane[count] = c
        count += 1
        while count < n_px:
            n = br.bits(3)
            if n == 0:
                for _ in range(4):
                    plane[count] = c
                    count += 1
                continue
            m = br.bits(1) + 1 if n == 7 else n + 2
            for _ in range(4):
                if m == 8:
                    c = br.bits(8)
                else:
                    k = br.bits(m)
                    if k & 1:
                        c = (c + (k >> 1) + 1) & 0xFF
                    else:
                        c = (c - (k >> 1)) & 0xFF
                plane[count] = c
                count += 1
        # planes are stored top-down in serpentine order; BMP rows are bottom-up
        p = 54 + stride * (height - 1) + ch
        s = 0
        for j in range(height):
            if j & 1:
                for _ in range(width):
                    bmp[p] = plane[s]
                    s += 1
                    p -= 3
                p -= stride - 3
            else:
                for _ in range(width):
                    bmp[p] = plane[s]
                    s += 1
                    p += 3
                p -= stride + 3
    return bytes(bmp)


def read_nsa(path):
    with open(path, 'rb') as f:
        count, base = struct.unpack('>HI', f.read(6))
        header = f.read(base - 6)
        p = 0
        entries = []
        for _ in range(count):
            e = header.index(b'\0', p)
            name = header[p:e].decode('cp932')
            p = e + 1
            comp, off, clen, ulen = struct.unpack('>BIII', header[p:p + 13])
            p += 13
            entries.append((name, comp, off, clen, ulen))
        for name, comp, off, clen, ulen in entries:
            f.seek(base + off)
            raw = f.read(clen)
            if comp == 0:
                data = raw
            elif comp == 1:
                data = decode_spb(raw)
            elif comp == 2:
                data = decode_lzss(raw, ulen)
            elif comp == 4:
                import bz2
                data = bz2.decompress(raw[4:])
            else:
                raise ValueError('unknown NSA compression %d for %s' % (comp, name))
            yield name, data


# --------------------------------------------------------------------------- main
def norm(name):
    return name.replace('\\', '/').lower()


def iso_files(path):
    """Yields (name, read) for every file of an ISO9660 disc image: a plain .iso, or a raw
    .bin of 2352-byte sectors (mode 1 or mode 2 form 1)."""
    f = open(path, 'rb')
    for size, skip in ((2352, 24), (2352, 16), (2048, 0)):
        f.seek(16 * size + skip)
        if f.read(6)[1:6] == b'CD001':
            break
    else:
        raise ValueError('not an ISO9660 disc image: ' + path)

    def read(lba, length):
        out = bytearray()
        while len(out) < length:
            f.seek(lba * size + skip)
            out += f.read(2048)
            lba += 1
        return bytes(out[:length])

    def walk(lba, length, prefix):
        data = read(lba, length)
        i = 0
        while i < len(data):
            n = data[i]
            if n == 0:                      # records do not cross a sector: on to the next one
                i = (i // 2048 + 1) * 2048
                continue
            rec = data[i:i + n]
            i += n
            name = rec[33:33 + rec[32]]
            if name in (b'\x00', b'\x01'):
                continue
            e_lba, e_len = struct.unpack_from('<I', rec, 2)[0], struct.unpack_from('<I', rec, 10)[0]
            name = prefix + name.decode('cp932', 'replace').split(';')[0]
            if rec[25] & 2:
                yield from walk(e_lba, e_len, name + '/')
            else:
                yield name, (lambda a=e_lba, b=e_len: read(a, b))

    f.seek(16 * size + skip)
    root = f.read(2048)[156:190]
    yield from walk(struct.unpack_from('<I', root, 2)[0], struct.unpack_from('<I', root, 10)[0], '')


def japanese_script(src):
    """The Japanese script as text. `src` is an nscript.dat, a folder holding one, or a disc image
    (.bin / .iso, or the .cue beside it): on a disc the largest nscript.dat is the game's."""
    if os.path.isdir(src):
        src = os.path.join(src, 'nscript.dat')
    if src.lower().endswith('.cue'):
        m = re.search(r'FILE\s+"([^"]+)"', open(src, encoding='utf-8', errors='replace').read())
        folder = os.path.dirname(os.path.abspath(src))
        want = (m.group(1) if m else '').lower()
        hit = [n for n in os.listdir(folder) if n.lower() == want]
        if not hit:
            raise ValueError('the file named in the cue sheet is not beside it')
        src = os.path.join(folder, hit[0])
    if src.lower().endswith(('.bin', '.iso', '.img')):
        best = None
        for name, read in iso_files(src):
            if name.lower().rsplit('/', 1)[-1] == 'nscript.dat':
                data = read()
                if best is None or len(data) > len(best):
                    best = data
        if best is None:
            raise ValueError('no nscript.dat on the disc')
        raw = best
    else:
        raw = open(src, 'rb').read()
    return bytes(b ^ 0x84 for b in raw).decode('cp932', 'replace').replace('\r\n', '\n').replace('\r', '\n')


def add_japanese(src, out):
    """Writes data/script-ja.txt and lists it in the manifest that is already there."""
    text = japanese_script(src)
    with open(os.path.join(out, 'script-ja.txt'), 'wb') as f:
        f.write(text.encode('utf-8'))
    mpath = os.path.join(out, 'manifest.json')
    manifest = json.load(open(mpath)) if os.path.exists(mpath) else {'files': []}
    manifest['files'] = sorted(set(manifest['files']) | {'script-ja.txt'})
    with open(mpath, 'w') as f:
        json.dump(manifest, f)
    print('japanese script: %d lines' % text.count('\n'))


# The translation patches keep the game's Shift-JIS script and give their letters with accents the
# codes of half-width katakana, which each patch's own default.ttf draws as those letters. Here they
# become the letters themselves, so any font shows them, and the patch's font is not needed.

# Portuguese (Seven Nights)
PT_LETTERS = dict(zip(range(0xFF66, 0xFF7E), 'õáíúéóãâêçÇÁÍÚÉÓÕôÔÃÂÊàÀ'))

# Spanish (Saki). Three of its ¿ and ¡ were typed as Windows-1252 bytes (0xBF, 0xA1), which read as
# half-width katakana too (ｿ, ｡); the Windows game shows those as katakana. They are the marks meant.
ES_LETTERS = {0xFF67: 'á', 0xFF68: 'í', 0xFF69: 'ú', 0xFF6A: 'é', 0xFF6B: 'ó', 0xFF6F: 'ü', 0xFF71: 'Á',
              0xFF72: 'Í', 0xFF73: 'Ú', 0xFF74: 'É', 0xFF75: 'Ó', 0xFF77: '¡', 0xFF82: 'Ü', 0xFF83: 'ñ',
              0xFF86: 'Ñ', 0xFF9A: '¿', 0xFF7F: '¿', 0xFF61: '¡'}


def portuguese_text(raw):
    return raw.decode('cp932', 'replace').translate(PT_LETTERS)


def spanish_text(raw):
    """The Spanish script also has a few characters typed in Windows-1252 that Shift-JIS reads as
    part of a kanji with the letter after them (“E, èm, ár, én), and a few stray 0xF4 bytes, which
    take the next byte into a character of the user-defined area that no font draws (one of them a
    click wait "@", one a "¡"). Such a pair, standing in Latin text outside a comment (the comments
    are the original Japanese, whose kanji can have the same bytes), is read back as the two
    Windows-1252 characters, and a stray byte is dropped so the next one is read on its own."""
    out, i, n = [], 0, len(raw)
    comment = raw[:64].lstrip(b' \t')[:1] == b';'
    while i < n:
        b = raw[i]
        if b == 0x0A:
            comment = raw[i + 1:i + 1 + 64].lstrip(b' \t')[:1] == b';'
        if 0x81 <= b <= 0x9F or 0xE0 <= b <= 0xFC:            # the lead byte of a two-byte character
            t = raw[i + 1] if i + 1 < n else 0
            if 0xF0 <= b <= 0xF9:                               # the user-defined area
                i += 1
                continue
            latin = bool(out) and out[-1].isascii() and not comment
            if latin and (b in (0x93, 0x94) or 0xE0 <= b <= 0xEF) and (0x41 <= t <= 0x5A or 0x61 <= t <= 0x7A):
                out.append(bytes([b, t]).decode('cp1252'))
            else:
                out.append(raw[i:i + 2].decode('cp932', 'replace'))
            i += 2
            continue
        out.append(bytes([b]).decode('cp932', 'replace'))
        i += 1
    return repaired(''.join(out).translate(ES_LETTERS), ES_REPAIRS)


# Two slips in the Spanish script that stop the game, each put right without moving a line:
#  * The daily message is picked again while it is one of the last three shown ("skip -1/-2/-3"
#    back to "rnd"). The patch put two comments and a blank line in between, so the skips land on
#    the blank line and test the same number for ever: the game hangs as it starts, about one time
#    in seventy, in the Windows build too. They are made to reach "rnd" again.
#  * "jumpf" written "jump##SKIPPED, try again", an unknown command: every message after the 57th
#    would run into the 57th's text. The Portuguese patch has "jumpf" there.
ES_REPAIRS = [
    ('rnd %msgno,218\n;rnd2  %msgno,180,218\n;rnd2  %msgno,208,218\n\n'
     'if %msgno==%lastmsgno0 skip -1\nif %msgno==%lastmsgno1 skip -2\nif %msgno==%lastmsgno2 skip -3\n',
     'rnd %msgno,218\n;rnd2  %msgno,180,218\n;rnd2  %msgno,208,218\n\n'
     'if %msgno==%lastmsgno0 skip -4\nif %msgno==%lastmsgno1 skip -5\nif %msgno==%lastmsgno2 skip -6\n'),
    ('if %msgno!=57 jump##SKIPPED, try again\n', 'if %msgno!=57 jumpf ;jump##SKIPPED, try again\n'),
]


# The Italian script types its accented letters as signs that the patch's own font draws as them
# ("perch{", "cos+"; capitals as fullwidth signs), and most of those signs are also the script's own.
# So they are read back only where the text is: between back-ticks, and in the strings shown as text
# (the daily messages, $msgline0 and on, and the names in the gallery, $4001 and on).
IT_LETTERS = str.maketrans({'[': 'è', ']': 'à', '{': 'é', '}': 'ù', '~': 'ò', '+': 'ì', '<': 'È', '>': 'É',
                            '&': 'Ù', '¶': 'À', '￠': 'Ì', '￢': 'Ò'})
IT_STRING = re.compile(r'(mov\s+\$(msgline\d+|4\d\d\d)\s*,\s*")([^"\n]*)')
# signs that are themselves, in the lines the patch leaves in English: post numbers, "[v1]", "~nya"
IT_KEPT = re.compile(r'>>\d+|\[(?:v\d|H|Awakening)\]|(?<=official)~(?=nya)')
# Four slips, put right without moving a line:
#  * In two daily messages a word falls across the end of the line, where the other messages fill the
#    line with blanks so that the word starts the next one (engine.js, variableText).
#  * A typing error in the first question the game asks.
#  * A line left in English and without its back-tick ("Then|@"; ―――――さて。 in Japanese).
IT_REPAIRS = [
    ('nostro^compleanno.^Sono"', 'nostro^compleanno.^^^Sono"'),
    ('il^suo^padrone^e^^ne^ha', 'il^suo^padrone^e^^^ne^ha'),
    ('Sì, è voglio saltare', 'Sì, e voglio saltare'),
    ('\nThen|@\n', '\n` Allora|@\n'),
]


def italian_text(raw):
    def letters(text):
        out, at = [], 0
        for m in IT_KEPT.finditer(text):
            out += [text[at:m.start()].translate(IT_LETTERS), m.group()]
            at = m.end()
        return ''.join(out) + text[at:].translate(IT_LETTERS)

    def string(m):
        text = m.group(3)
        if m.group(2).startswith('msgline'):
            text = text.replace('$', 'ò').replace('#', 'ò')       # typed so in five of the messages
        elif ' & ' in text.replace('^', ' '):
            return m.group()                                        # two artists' names
        return m.group(1) + letters(text)

    lines = raw.decode('cp932', 'replace').replace('\r\n', '\n').replace('\r', '\n').split('\n')
    for i, line in enumerate(lines):
        if line.lstrip().startswith(';'):
            continue
        if IT_STRING.search(line):
            lines[i] = IT_STRING.sub(string, line)
        elif '`' in line:
            parts = line.split('`')
            parts[1::2] = map(letters, parts[1::2])
            lines[i] = '`'.join(parts)
    return repaired('\n'.join(lines), IT_REPAIRS)


def repaired(text, repairs):
    text = text.replace('\r\n', '\n').replace('\r', '\n')
    for old, new in repairs:
        if text.count(old) == 1:
            text = text.replace(old, new)
        else:
            print('note: a known slip of the script was not found as expected (another version of the patch?):',
                  old.strip().split('\n')[-1])
    return text


PATCHES = {'pt': ('portuguese', portuguese_text), 'es': ('spanish', spanish_text), 'it': ('italian', italian_text)}


def add_chinese(src, out):
    """Import the KID patch from a game folder or an already unpacked directory.

    Preserve script lines (relative skips depend on them), merge archive layers before
    comparing with shared files, and never replace another language's resources.
    """
    out = os.path.abspath(out)
    folder = os.path.abspath(src if os.path.isdir(src) else os.path.dirname(src))
    candidates = ('nscript.txt', 'nscript.dat', '0.txt', '00.txt', 'script-chs.txt')
    script_path = next((os.path.join(folder, n) for n in candidates
                        if os.path.isfile(os.path.join(folder, n))), None) if os.path.isdir(src) else src
    if not script_path:
        raise ValueError('no Chinese nscript.txt / nscript.dat / 0.txt found in ' + folder)
    with open(script_path, 'rb') as f:
        raw = f.read()
    if os.path.basename(script_path).lower() == 'nscript.dat':
        raw = bytes(b ^ 0x84 for b in raw)
    try:
        text = raw.decode('utf-8-sig')
    except UnicodeDecodeError:
        text = raw.decode('gbk')
    text = text.replace('\r\n', '\n').replace('\r', '\n')
    # The patch retained a commented-out increment but shortened the three
    # re-roll skips. They land on that comment and spin forever on a repeat.
    # As in the Japanese script's fix, jump back to rnd, without moving a line.
    old = ('rnd %msgno,208\n;inc %msgno\n'
           'if %msgno==%lastmsgno0 skip -1\n'
           'if %msgno==%lastmsgno1 skip -2\n'
           'if %msgno==%lastmsgno2 skip -3')
    new = ('rnd %msgno,208\n;inc %msgno\n'
           'if %msgno==%lastmsgno0 skip -2\n'
           'if %msgno==%lastmsgno1 skip -3\n'
           'if %msgno==%lastmsgno2 skip -4')
    text = text.replace(old, new)
    # Some birthday branches have a full-width space between the condition and
    # mov. It is prose to NScripter, so normalize only this command separator.
    text = re.sub(r'(?m)^(if %month==\d+ && %day==\d+)\u3000[ \t]*(?=mov\b)', r'\1 ', text)
    # Two commands stand on lines of prose, and are shown as the story's words: a second copy of
    # the command above it, behind an opening bracket (Day 6, at Arihiko's door), and a "br" left
    # on the end of a line of dialogue. Each is put out of the way in as many characters as it
    # had: a saved game is tied to the script's length, and to the places in it.
    stray = '\n\u300cld c,":a;image\\tachi\\ari_t03.jpg",%type_crossfade_fst\n'
    text = text.replace(stray, stray.replace('\u300c', ';', 1))        # a comment
    text = text.replace('\u77e5\u9053\u5417\uff1f\u300dbr\n', '\u77e5\u9053\u5417\uff1f\u300d  \n')   # spaces, which prose does not draw

    members = {}

    def collect(name, payload):
        rel = norm(name)
        if rel.startswith('/') or any(p in ('', '.', '..') or ':' in p for p in rel.split('/')):
            raise ValueError('unsafe Chinese resource path: ' + rel)
        if rel.rsplit('.', 1)[-1] in ('jpg', 'jpeg', 'png', 'bmp', 'wav', 'ogg', 'mp3'):
            members[rel] = payload

    # arc.nsa is the base; numbered archives override it, then loose files win.
    archives = sorted(n for n in os.listdir(folder) if n.lower().endswith('.nsa'))
    for n in archives:
        for name, payload in read_nsa(os.path.join(folder, n)):
            collect(name, payload)
    layers = sorted(n for n in os.listdir(folder)
                    if re.fullmatch(r'arc\d+', n, re.I) and os.path.isdir(os.path.join(folder, n)))
    layers.sort(key=lambda n: int(n[3:]))
    for layer in layers:
        base = os.path.join(folder, layer)
        for directory, _, names in os.walk(base):
            for n in names:
                full = os.path.join(directory, n)
                with open(full, 'rb') as f:
                    collect(os.path.relpath(full, base), f.read())
    for n in os.listdir(folder):
        full = os.path.join(folder, n)
        if os.path.isfile(full):
            with open(full, 'rb') as f:
                collect(n, f.read())
        elif n.lower() in ('image', 'icon', 'wave', 'ceshi', 'bgm', 'mp3'):
            for directory, _, names in os.walk(full):
                for leaf in names:
                    path = os.path.join(directory, leaf)
                    with open(path, 'rb') as f:
                        collect(os.path.relpath(path, folder), f.read())

    # Chinese MP3 numbers are the original CD numbers; the engine resolves these
    # without changing the source script or adding another copy of the soundtrack.
    tracks = set(re.findall(r'(?i)bgm[\\/](0?[2-9]|1[0-8])\.mp3', text))
    for track in tracks:
        stem = os.path.join(out, 'cd', 'track' + track.zfill(2))
        if not any(os.path.isfile(stem + ext) for ext in ('.ogg', '.mp3', '.wav')):
            raise ValueError('Chinese script needs shared CD track ' + track + '; extract base game data first')

    os.makedirs(out, exist_ok=True)
    added = {'script-chs.txt'}
    with open(os.path.join(out, 'script-chs.txt'), 'wb') as f:
        f.write(text.encode('utf-8'))
    for rel, payload in sorted(members.items()):
        if re.fullmatch(r'bgm/(0?[2-9]|1[0-8])\.mp3', rel):
            continue
        shared = os.path.join(out, 'arc', *rel.split('/'))
        if os.path.isfile(shared):
            with open(shared, 'rb') as f:
                if f.read() == payload:
                    continue
        dst = os.path.join(out, 'chs', 'arc', *rel.split('/'))
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        with open(dst, 'wb') as f:
            f.write(payload)
        added.add('chs/arc/' + rel)
    mpath = os.path.join(out, 'manifest.json')
    with open(mpath, encoding='utf-8') as f:
        manifest = json.load(f)
    manifest['files'] = sorted({n for n in manifest['files']
                                if n != 'script-chs.txt' and not n.startswith('chs/')} | added)
    with open(mpath, 'w', encoding='utf-8') as f:
        json.dump(manifest, f)
    print('Chinese script: %d lines; %d language-specific assets' % (text.count('\n'), len(added) - 1))


def add_patch(code, src, out):
    """Writes data/script-<code>.txt from a translation patch's game folder (or its nscript.dat),
    and puts every member of its archives that data/arc/ lacks, or holds with other contents, under
    data/<code>/arc/: the player looks there first while the story runs in that language."""
    if code == 'chs':
        return add_chinese(src, out)
    name, text_of = PATCHES[code]
    folder = src if os.path.isdir(src) else os.path.dirname(os.path.abspath(src))
    dat = os.path.join(src, 'nscript.dat') if os.path.isdir(src) else src
    raw = bytes(b ^ 0x84 for b in open(dat, 'rb').read())
    text = text_of(raw).replace('\r\n', '\n').replace('\r', '\n')
    script = 'script-%s.txt' % code
    with open(os.path.join(out, script), 'wb') as f:
        f.write(text.encode('utf-8'))
    added = {script}
    root = os.path.join(out, code)
    names = sorted(n for n in os.listdir(folder) if n.lower().endswith('.nsa'))
    for n in reversed(names):               # later archives win, as in the engine's search order
        cnt = 0
        for member, data in read_nsa(os.path.join(folder, n)):
            rel = 'arc/' + norm(member)
            if code + '/' + rel in added:
                continue
            shared = os.path.join(out, *rel.split('/'))
            if os.path.exists(shared) and open(shared, 'rb').read() == data:
                continue
            dst = os.path.join(root, *rel.split('/'))
            if not os.path.abspath(dst).startswith(root + os.sep):
                raise ValueError('unsafe path in archive: ' + rel)
            os.makedirs(os.path.dirname(dst), exist_ok=True)
            with open(dst, 'wb') as f:
                f.write(data)
            added.add(code + '/' + rel)
            cnt += 1
        print('%s: %d files of its own' % (n, cnt))
    mpath = os.path.join(out, 'manifest.json')
    manifest = json.load(open(mpath)) if os.path.exists(mpath) else {'files': []}
    keep = [f for f in manifest['files'] if not f.startswith(code + '/') and f != script]
    manifest['files'] = sorted(set(keep) | added)
    with open(mpath, 'w') as f:
        json.dump(manifest, f)
    print('%s script: %d lines' % (name, text.count('\n')))


def add_russian(src, english, out):
    """Writes data/script-ru.txt from a Ren'Py release's Russian (tools/russian.py) and lists it."""
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    import renpy_read
    import russian
    release = renpy_read.Release(src)
    old_text = japanese_script(english)       # the same de-obfuscation as any nscript.dat
    cur_text = open(os.path.join(out, 'script.txt'), encoding='utf-8').read()
    text, _, _ = russian.build(release, old_text, cur_text)
    with open(os.path.join(out, 'script-ru.txt'), 'wb') as f:
        f.write(text.encode('utf-8'))
    added = {'script-ru.txt'} | russian.add_pictures(release, out)
    mpath = os.path.join(out, 'manifest.json')
    manifest = json.load(open(mpath)) if os.path.exists(mpath) else {'files': []}
    keep = [f for f in manifest['files'] if not f.startswith('ru/') and f != 'script-ru.txt']
    manifest['files'] = sorted(set(keep) | added)
    with open(mpath, 'w') as f:
        json.dump(manifest, f)
    print('russian script: %d lines' % text.count('\n'))


def main():
    args = sys.argv[1:]
    extra = {}
    for flag in ('--ja', '--pt', '--es', '--it', '--chs', '--ru', '--ru-english'):
        if flag in args:
            k = args.index(flag)
            if k + 1 >= len(args):
                print(__doc__)
                return 1
            extra[flag[2:]] = args[k + 1]
            del args[k:k + 2]
    ja = extra.pop('ja', None)
    ru = extra.pop('ru', None)
    ru_english = extra.pop('ru-english', None)
    if ru and not ru_english:
        print('--ru needs --ru-english: the old English script (nscriptoriginal.dat) the release was made from')
        return 1
    here = os.path.dirname(os.path.abspath(__file__))
    if not args and (ja or ru or extra):      # only other languages, into the data that is there
        out = os.path.abspath(os.path.join(here, '..', 'data'))
        os.makedirs(out, exist_ok=True)
        if ja:
            add_japanese(ja, out)
        for code, src in extra.items():
            add_patch(code, src, out)
        if ru:
            add_russian(ru, ru_english, out)
        return 0
    if not args:
        print(__doc__)
        return 1
    game = args[0]
    out = args[1] if len(args) > 1 else os.path.join(here, '..', 'data')
    out = os.path.abspath(out)
    os.makedirs(out, exist_ok=True)
    files = []

    def put(rel, data):
        rel = norm(rel)
        dst = os.path.join(out, *rel.split('/'))
        if not os.path.abspath(dst).startswith(out + os.sep):
            raise ValueError('unsafe path in archive: ' + rel)
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        with open(dst, 'wb') as f:
            f.write(data)
        files.append(rel)

    # script
    script = None
    for cand in ('nscript.dat', '0.txt', '00.txt'):
        p = os.path.join(game, cand)
        if os.path.exists(p):
            raw = open(p, 'rb').read()
            if cand == 'nscript.dat':
                raw = bytes(b ^ 0x84 for b in raw)
            script = raw.decode('cp932', 'replace')
            break
    if script is None:
        print('no nscript.dat / 0.txt found in', game)
        return 1
    put('script.txt', script.replace('\r\n', '\n').replace('\r', '\n').encode('utf-8'))
    print('script: %d lines' % script.count('\n'))

    # archives (arc.nsa first, later archives override earlier ones like the engine's search order)
    names = sorted(n for n in os.listdir(game) if n.lower().endswith('.nsa'))
    for n in reversed(names):
        cnt = 0
        for name, data in read_nsa(os.path.join(game, n)):
            rel = 'arc/' + norm(name)
            if rel in files:
                continue
            put(rel, data)
            cnt += 1
        print('%s: %d files' % (n, cnt))

    # loose files next to the executable take priority over archives
    for root, _dirs, fnames in os.walk(game):
        for fn in fnames:
            ext = fn.lower().rsplit('.', 1)[-1]
            full = os.path.join(root, fn)
            rel = norm(os.path.relpath(full, game))
            if rel.startswith('cd/') and ext in ('ogg', 'mp3', 'wav'):
                put(rel, open(full, 'rb').read())
            elif ext in ('jpg', 'jpeg', 'bmp', 'png', 'wav', 'ogg', 'mp3') and not rel.startswith('cd/'):
                put('arc/' + rel, open(full, 'rb').read())
    # the walkthrough, if the copy came with one: the game's optional guide reads it
    for cand in (os.path.join(game, 'Walkthrough.txt'), os.path.join(game, 'Extras', 'Walkthrough.txt'),
                 os.path.join(game, '..', 'Extras', 'Walkthrough.txt')):
        if os.path.exists(cand):
            raw = open(cand, 'rb').read()
            try:
                text = raw.decode('utf-8')
            except UnicodeDecodeError:
                text = raw.decode('cp1252', 'replace')
            put('guide.txt', text.replace('\r\n', '\n').encode('utf-8'))
            print('walkthrough: copied')
            break

    ttf = os.path.join(game, 'default.ttf')
    if os.path.exists(ttf):
        shutil.copyfile(ttf, os.path.join(out, 'default.ttf'))
        files.append('default.ttf')

    files = sorted(set(files))
    with open(os.path.join(out, 'manifest.json'), 'w') as f:
        json.dump({'files': files}, f)
    print('wrote %d files to %s' % (len(files), out))
    if ja:
        add_japanese(ja, out)
    for code, src in extra.items():
        add_patch(code, src, out)
    if ru:
        add_russian(ru, ru_english, out)
    return 0


if __name__ == '__main__':
    sys.exit(main())
