#!/usr/bin/env python3
"""
0154 (Paul's acceptance, 17 Dec): the shared Lebanese town catalogue, from the Lebanon localities list (UNHCR / UNICEF,
v5, 2015; Central Administration of Statistics cadastral register; UNHCR document 45210), sheet "Locations".

  python3 -I supabase/tools/towns/build_0154_towns.py <localities.xlsx> <existing.tsv> <out.csv>

existing.tsv: the towns already in the database ("id<TAB>district_code<TAB>name_en<TAB>name_ar", one per line).
Rules:
  - every locality of the list, in its district (the list's 26 districts mapped to ours);
  - a locality already present in its district is NOT added: same English name after normalisation (transliteration
    variants: articles, doubled letters, aa/a, ou/u, ch/sh, q/k, trailing -eh/-e/-a) or same Arabic name after
    normalisation (ة/ه, alef forms, ى/ي, diacritics, a leading ال, spaces) — existing towns keep their id, name and
    district, untouched;
  - the list often adds the district to a name ("Niha Zahle", "Jbaa El Nabatieh", "نيحا زحلة"): a trailing district name is
    ignored when comparing (the name added keeps the list's spelling);
  - duplicates inside the list (same district, same normalised English name) are added once;
  - names longer than the database allows (60) are skipped and counted.
Writes out.csv (district_code, name_en, name_ar, pcode) and prints the counts.
"""
import csv, collections, re, sys, unicodedata
import openpyxl

DISTRICTS = {'Akkar': 'akkar', 'Jbeil': 'jbeil', 'Chouf': 'chouf', 'El Meten': 'matn', 'Kesrwane': 'keserwan', 'Baalbek': 'baalbek',
  'El Batroun': 'batroun', 'Aley': 'aley', 'Sour': 'tyre', 'Jezzine': 'jezzine', 'Saida': 'sidon', 'Baabda': 'baabda',
  'El Minieh-Dennie': 'minieh-danniyeh', 'El Hermel': 'hermel', 'Zahle': 'zahle', 'Zgharta': 'zgharta', 'Beirut': 'beirut',
  'El Nabatieh': 'nabatieh', 'El Koura': 'koura', 'West Bekaa': 'western-beqaa', 'Bent Jbeil': 'bint-jbeil',
  'Marjaayoun': 'marjeyoun', 'Rachaya': 'rashaya', 'Hasbaya': 'hasbaya', 'Tripoli': 'tripoli', 'Bcharre': 'bsharri'}

def norm_en(s):
    s = unicodedata.normalize('NFKD', str(s or '')).encode('ascii', 'ignore').decode().lower()
    s = re.sub(r"\b(el|al|ech|ed|ej|en|er|es|et|ez|ad|ash|as|az|an)[- ]", ' ', ' ' + s)
    s = re.sub(r'[^a-z]', '', s)
    for a, b in (('aa', 'a'), ('ou', 'u'), ('ee', 'i'), ('ei', 'i'), ('ie', 'i'), ('kh', 'h'), ('q', 'k'), ('gh', 'g'),
                 ('ch', 'sh'), ('dh', 'd'), ('th', 't'), ('y', 'i'), ('e', 'a'), ('ai', 'i')):
        s = s.replace(a, b)
    s = re.sub(r'(.)\1+', r'\1', s)
    return re.sub(r'(ah|ih|a|i|h)$', '', s)

def norm_ar(s):
    s = re.sub('[\u064B-\u0652\u0640]', '', str(s or '').strip())
    for a, b in (('ة', 'ه'), ('أ', 'ا'), ('إ', 'ا'), ('آ', 'ا'), ('ى', 'ي')):
        s = s.replace(a, b)
    return re.sub(r'^ال', '', re.sub(r'\s+', '', s))

EXTRA_EN = {'western-beqaa': ['west bekaa', 'bekaa gharbi'], 'matn': ['meten', 'metn'], 'keserwan': ['kesrwane', 'kesrouan'],
            'tyre': ['sour'], 'sidon': ['saida'], 'bint-jbeil': ['bent jbeil'], 'marjeyoun': ['marjaayoun'], 'bsharri': ['bcharre'],
            'minieh-danniyeh': ['minieh', 'dennie'], 'rashaya': ['rachaya']}

def main(xlsx, existing, out):
    rows = list(openpyxl.load_workbook(xlsx, read_only=True)['Locations'].iter_rows(values_only=True))
    head = [str(x).strip() if x else '' for x in rows[0]]
    data = [dict(zip(head, r)) for r in rows[1:] if r[0]]
    suffix_en, suffix_ar = collections.defaultdict(set), collections.defaultdict(set)
    for r in data:
        d = DISTRICTS.get(str(r.get('District') or '').strip())
        if d:
            suffix_en[d].add(norm_en(r['District'])); suffix_ar[d].add(norm_ar(r.get('District_Ar')))
    for src, d in DISTRICTS.items():
        suffix_en[d].add(norm_en(d.replace('-', ' ')))
        for x in EXTRA_EN.get(d, []): suffix_en[d].add(norm_en(x))
    suffix_ar['western-beqaa'].add(norm_ar('بقاع الغربي'))
    def bare_en(d, s):
        k = norm_en(s)
        for x in sorted(suffix_en[d], key=len, reverse=True):
            if x and k.endswith(x) and len(k) > len(x) + 2: return re.sub(r'(ah|ih|a|i|h)$', '', k[:-len(x)])
        return k
    def bare_ar(d, s):
        k = norm_ar(s)
        for x in sorted(suffix_ar[d], key=len, reverse=True):
            if x and k.endswith(x) and len(k) > len(x) + 1: return k[:-len(x)]
        return k
    have = set()
    for line in open(existing, encoding='utf-8'):
        _id, d, en, ar = (line.rstrip('\n').split('\t') + ['', '', '', ''])[:4]
        have.add((d, 'e', norm_en(en))); have.add((d, 'e', bare_en(d, en)))
        if ar: have.add((d, 'a', norm_ar(ar))); have.add((d, 'a', bare_ar(d, ar)))
    seen, out_rows, n = set(), [], collections.Counter()
    for r in sorted(data, key=lambda r: (r.get('Cadastral_Type') != 'CF', str(r['Pcode']))):   # a cadastral area first
        d = DISTRICTS.get(str(r.get('District') or '').strip())
        en = re.sub(r'\s+', ' ', str(r.get('Location_Name_En') or '').strip())
        ar = re.sub(r'\s+', ' ', str(r.get('Location_Name_Arabic') or '').strip())
        if not d or len(en) < 2: n['no district or name'] += 1; continue
        if len(en) > 60: n['name too long'] += 1; continue
        if not 2 <= len(ar) <= 60: ar = ''
        if ((d, 'e', norm_en(en)) in have or (d, 'e', bare_en(d, en)) in have
                or (ar and ((d, 'a', norm_ar(ar)) in have or (d, 'a', bare_ar(d, ar)) in have))): n['already in the database'] += 1; continue
        if (d, bare_en(d, en)) in seen or (d, en.lower()) in seen: n['duplicate in the list'] += 1; continue
        seen.add((d, bare_en(d, en))); seen.add((d, en.lower()))
        out_rows.append((d, en, ar, str(r['Pcode'])))
    out_rows.sort()
    with open(out, 'w', newline='', encoding='utf-8') as f:
        w = csv.writer(f); w.writerow(['district_code', 'name_en', 'name_ar', 'pcode']); w.writerows(out_rows)
    print(f"list: {len(data)} localities; new: {len(out_rows)}; " + ", ".join(f"{k}: {v}" for k, v in n.items()))

if __name__ == '__main__':
    main(*sys.argv[1:4])
