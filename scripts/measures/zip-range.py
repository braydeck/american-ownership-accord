# Extract named members from a remote zip with HTTP range requests, without downloading the whole
# archive. Used for the World Inequality Database bulk file (820 MB), from which only the US
# members are needed (scripts/measures/data/wid/).
# Run: python3 -I scripts/measures/zip-range.py URL OUTDIR [member ...]   (no members: list them)
import sys, struct, zlib, urllib.request

url, outdir, names = sys.argv[1], sys.argv[2], sys.argv[3:]
UA = {'User-Agent': 'data-fetch'}


def get(a, b):
    req = urllib.request.Request(url, headers={'Range': f'bytes={a}-{b}', **UA})
    return urllib.request.urlopen(req, timeout=300).read()


size = int(urllib.request.urlopen(urllib.request.Request(url, method='HEAD', headers=UA)).headers['Content-Length'])
tail = get(size - 70000, size - 1)
i = tail.rfind(b'PK\x05\x06')
cd_size, cd_off = struct.unpack('<II', tail[i + 12:i + 20])
if cd_off == 0xFFFFFFFF:
    j = tail.rfind(b'PK\x06\x06')
    cd_size, cd_off = struct.unpack('<QQ', tail[j + 40:j + 56])
cd = get(cd_off, cd_off + cd_size - 1)
p, entries = 0, {}
while p < len(cd) and cd[p:p + 4] == b'PK\x01\x02':
    method, = struct.unpack('<H', cd[p + 10:p + 12])
    csize, usize = struct.unpack('<II', cd[p + 20:p + 28])
    nl, el, cl = struct.unpack('<HHH', cd[p + 28:p + 34])
    off, = struct.unpack('<I', cd[p + 42:p + 46])
    name = cd[p + 46:p + 46 + nl].decode()
    extra = cd[p + 46 + nl:p + 46 + nl + el]
    q = 0
    while q < len(extra):
        hid, hl = struct.unpack('<HH', extra[q:q + 4])
        if hid == 1:
            vals, k = list(struct.unpack('<' + 'Q' * (hl // 8), extra[q + 4:q + 4 + hl])), 0
            if usize == 0xFFFFFFFF: usize = vals[k]; k += 1
            if csize == 0xFFFFFFFF: csize = vals[k]; k += 1
            if off == 0xFFFFFFFF: off = vals[k]
        q += 4 + hl
    entries[name] = (method, csize, usize, off)
    p += 46 + nl + el + cl
if not names:
    print('\n'.join(sorted(entries)))
    sys.exit()
for n in names:
    method, csize, usize, off = entries[n]
    lh = get(off, off + 29)
    nl, el = struct.unpack('<HH', lh[26:30])
    data = get(off + 30 + nl + el, off + 30 + nl + el + csize - 1)
    out = zlib.decompress(data, -15) if method == 8 else data
    open(f'{outdir}/{n.split("/")[-1]}', 'wb').write(out)
    print(n, len(out))
