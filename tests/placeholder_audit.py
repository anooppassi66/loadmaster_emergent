# Static audit: list placeholders on non-Field inputs (Field with label auto-overrides placeholder)
import re, glob
files = glob.glob('/app/frontend/app/**/*.tsx', recursive=True) + glob.glob('/app/frontend/src/**/*.tsx', recursive=True)
for f in sorted(files):
    src = open(f).read()
    for m in re.finditer(r'placeholder=\{?(["`\'])(.*?)\1', src):
        start = m.start()
        # nearest opening tag before
        tags = list(re.finditer(r'<([A-Z][A-Za-z.]*)', src[:start]))
        if not tags:
            continue
        t = tags[-1]
        tag = t.group(1)
        elem = src[t.start():start + 400]
        end = elem.find('/>')
        elem_text = elem[:end] if end > 0 else elem
        has_label = re.search(r'\blabel=\{?["`\']\s*[^"`\'\s]', elem_text) or re.search(r'\blabel=\{[^}"]', elem_text)
        if tag == 'Field' and has_label:
            continue
        line = src[:start].count('\n') + 1
        print(f"{f.replace('/app/frontend/','')}:{line}  <{tag}> label={'Y' if has_label else 'N'}  placeholder={m.group(2)!r}")
