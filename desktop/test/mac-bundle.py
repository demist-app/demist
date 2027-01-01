# Checks the built Demist.app on disk: every native file runs on Apple Silicon
# and on the macOS version the app says it supports, and nothing is missing.
#   python3 test/mac-bundle.py path/to/Demist.app
import os, plistlib, struct, sys
app = sys.argv[1]
info = plistlib.load(open(f'{app}/Contents/Info.plist', 'rb'))
want = tuple(int(x) for x in info['LSMinimumSystemVersion'].split('.')[:2])
bad, seen = [], 0
def slices(d):
    m = struct.unpack_from('>I', d)[0]
    if m == 0xCAFEBABE:
        for i in range(struct.unpack_from('>I', d, 4)[0]):
            cpu, _, off, size, _ = struct.unpack_from('>IIIII', d, 8 + i * 20)
            yield cpu, d[off:off + size]
    elif struct.unpack_from('<I', d)[0] == 0xFEEDFACF:
        yield struct.unpack_from('<I', d, 4)[0], d
for root, _, names in os.walk(app):
    for name in names:
        p = os.path.join(root, name)
        if os.path.islink(p) or os.path.getsize(p) < 4096: continue
        with open(p, 'rb') as f:
            head = f.read(4)
            if head not in (b'\xca\xfe\xba\xbe', b'\xcf\xfa\xed\xfe'): continue
            d = head + f.read()
        found = list(slices(d))
        if not found: continue
        seen += 1
        arm = [s for cpu, s in found if cpu == 0x0100000C]
        if not arm: bad.append(f'{p}: no Apple Silicon code'); continue
        s, o = arm[0], 32
        for _ in range(struct.unpack_from('<I', s, 16)[0]):
            cmd, size = struct.unpack_from('<II', s, o)
            if cmd == 0x32:
                v = struct.unpack_from('<I', s, o + 12)[0]
                if (v >> 16, (v >> 8) & 255) > want: bad.append(f'{p}: needs macOS {v >> 16}.{(v >> 8) & 255}, app says {want}')
            o += size
res = f'{app}/Contents/Resources/app.asar.unpacked'
for need in ['llama-server/llama-server', 'native/worker.js', 'models/llm/hf_bartowski_Qwen2.5-1.5B-Instruct.Q4_K_M.gguf',
             'models/Xenova/whisper-base.en/onnx', 'models/Xenova/whisper-small.en/onnx']:
    if not os.path.exists(f'{res}/{need}'): bad.append(f'missing {need}')
if not info.get('NSMicrophoneUsageDescription'): bad.append('no microphone explanation: macOS would kill the app')
print(f"{info['CFBundleIdentifier']} {info['CFBundleShortVersionString']} ({info['CFBundleVersion']}), {seen} native files, macOS {want[0]}.{want[1]}+")
for b in bad: print('::error::' + b)
sys.exit(1 if bad else 0)
