































const FIELD_ALIASES = {
  'tytul': 'tytul',
  'tytul *': 'tytul',
  'miejscowosc orszaku': 'miejscowoscOrszaku',
  'liczba uczestnikow': 'liczbaUczestnikow',
  'rodzaj podmiotu': 'rodzajPodmiotu',
  'diecezja': 'diecezja',
  'wojewodztwo': 'wojewodztwo',
  'szerokosc geograficzna': 'szerokoscGeograficzna',
  'dlugosc geograficzna': 'dlugoscGeograficzna',
  'strona internetowa': 'stronaInternetowa',
  'strona internetowa podmiotu': 'stronaInternetowa',
};



const WOJEWODZTWA = [
  'dolnoslaskie', 'kujawsko-pomorskie', 'lubelskie', 'lubuskie',
  'lodzkie', 'malopolskie', 'mazowieckie', 'opolskie',
  'podkarpackie', 'podlaskie', 'pomorskie', 'slaskie',
  'swietokrzyskie', 'warminsko-mazurskie', 'wielkopolskie',
  'zachodniopomorskie', 'inne - zagranica',
];

const RODZAJE_PODMIOTU = [
  'parafia', 'instytucja kultury', 'stowarzyszenie',
  'jednostka samorzadu terytorialnego i in.',
  'podmiot edukacyjny', 'fundacja', 'inny',
  'kuria', 'szkola', 'inna organizacja religijna',
];





function stripDiacritics(s) {
  if (!s) return '';
  const map = {
    'ą': 'a', 'ć': 'c', 'ę': 'e', 'ł': 'l', 'ń': 'n',
    'ó': 'o', 'ś': 's', 'ż': 'z', 'ź': 'z',
    'Ą': 'a', 'Ć': 'c', 'Ę': 'e', 'Ł': 'l', 'Ń': 'n',
    'Ó': 'o', 'Ś': 's', 'Ż': 'z', 'Ź': 'z',
  };
  return s.replace(/[ąćęłńóśżźĄĆĘŁŃÓŚŻŹ]/g, ch => map[ch] || ch);
}





function normalizeKey(raw) {
  let k = (raw || '').trim().toLowerCase();
  k = k.replace(/^\*+\s*/, '');
  k = k.replace(/\s*:\s*$/, '');
  k = stripDiacritics(k);
  k = k.replace(/\s+/g, ' ').trim();
  return k;
}







function normalizeValue(raw) {
  let v = (raw || '').trim().toLowerCase();
  v = stripDiacritics(v);
  v = v.replace(/_/g, ' ');
  v = v.replace(/\s+/g, ' ').trim();
  return v;
}




function extractTags(text) {
  if (!text) return [];
  const re = /#([a-zA-ZąćęłńóśżźĄĆĘŁŃÓŚŻŹ][a-zA-ZąćęłńóśżźĄĆĘŁŃÓŚŻŹ0-9_]*)/g;
  const tags = [];
  let m;
  while ((m = re.exec(text)) !== null) tags.push(m[1].toLowerCase());
  return [...new Set(tags)];
}




function parseNote(rawNote) {
  const result = {
    parsed: {},
    normalized: {},
    tags: [],
    freetextPrefix: '',
    freetextSuffix: '',
    historyczne: '',
    unknownFields: [],
    status: 'empty',
    rawFragments: 0,
  };

  if (!rawNote || !rawNote.trim()) return result;


  result.tags = extractTags(rawNote);




  const working = rawNote.trim();
  const fragments = working
    .split(/\s*[|\n]\s*/)
    .map(f => f.trim())
    .filter(Boolean)
    .filter(f => !/^#/.test(f));
  result.rawFragments = fragments.length;


  const isFieldShape = (frag) => /^[^:]{1,40}:/.test(frag);

  let startIdx = 0;
  if (fragments.length > 0 && !isFieldShape(fragments[0])) {
    result.freetextPrefix = fragments[0];
    startIdx = 1;
  }

  for (let i = startIdx; i < fragments.length; i++) {
    const frag = fragments[i];
    const colonIdx = frag.indexOf(':');
    if (colonIdx === -1) {

      result.freetextSuffix += (result.freetextSuffix ? ' | ' : '') + frag;
      continue;
    }
    const rawKey = frag.substring(0, colonIdx).trim();

    const rawVal = frag.substring(colonIdx + 1)
      .replace(/(^|\s)#[a-zA-ZąćęłńóśżźĄĆĘŁŃÓŚŻŹ][a-zA-ZąćęłńóśżźĄĆĘŁŃÓŚŻŹ0-9_]*/g, '')
      .trim();
    const normKey = normalizeKey(rawKey);

    if (normKey === 'stare dane') {
      result.historyczne = rawVal;
      continue;
    }

    const canonical = FIELD_ALIASES[normKey];
    if (canonical) {
      if (!(canonical in result.parsed)) {
        result.parsed[canonical] = rawVal;
      } else {

        result.unknownFields.push({ key: 'DUPLICATE:' + rawKey, value: rawVal });
      }
    } else {
      result.unknownFields.push({ key: rawKey, value: rawVal });
    }
  }


  if (result.parsed.wojewodztwo) {
    result.normalized.wojewodztwoKey = normalizeValue(result.parsed.wojewodztwo);
  }
  if (result.parsed.rodzajPodmiotu) {
    result.normalized.rodzajPodmiotuKey = normalizeValue(result.parsed.rodzajPodmiotu);
  }
  if (result.parsed.tytul) {
    result.normalized.tytulKey = normalizeValue(result.parsed.tytul);
  }
  if (result.parsed.diecezja) {
    result.normalized.diecezjaKey = normalizeValue(result.parsed.diecezja);
  }


  if (result.parsed.liczbaUczestnikow) {
    const cleaned = result.parsed.liczbaUczestnikow.replace(/[\s,]/g, '');
    if (/^\d+$/.test(cleaned)) {
      result.normalized.liczbaUczestnikowNum = parseInt(cleaned, 10);
    }

  }


  const coreFields = ['tytul', 'miejscowoscOrszaku', 'rodzajPodmiotu',
                      'wojewodztwo', 'diecezja', 'liczbaUczestnikow'];
  const hits = coreFields.filter(k => k in result.parsed).length;
  if (hits === 0 && !result.freetextPrefix && result.unknownFields.length === 0) {
    result.status = 'empty';
  } else if (hits >= 5) {
    result.status = 'full';
  } else if (hits > 0) {
    result.status = 'partial';
  } else {
    result.status = 'no_structure';
  }

  return result;
}






if (typeof module !== 'undefined' && module.exports) {
  module.exports = { parseNote, normalizeKey, normalizeValue, stripDiacritics,
                     extractTags, WOJEWODZTWA, RODZAJE_PODMIOTU, FIELD_ALIASES,
                     postcodeWojewodztwo };
}


const PNA_2 = [
  [0, 9, 'mazowieckie'], [10, 14, 'warminsko-mazurskie'], [15, 18, 'podlaskie'], [19, 19, 'warminsko-mazurskie'],
  [20, 24, 'lubelskie'], [25, 29, 'swietokrzyskie'], [30, 34, 'malopolskie'], [35, 39, 'podkarpackie'],
  [40, 44, 'slaskie'], [45, 49, 'opolskie'], [50, 59, 'dolnoslaskie'], [60, 64, 'wielkopolskie'],
  [65, 69, 'lubuskie'], [70, 78, 'zachodniopomorskie'], [80, 84, 'pomorskie'], [85, 89, 'kujawsko-pomorskie'],
  [90, 99, 'lodzkie'],
];
const PNA_3 = {
  '085': 'lubelskie', '191': 'podlaskie', '192': 'podlaskie', '263': 'lodzkie', '264': 'mazowieckie',
  '265': 'mazowieckie', '266': 'mazowieckie', '267': 'mazowieckie', '268': 'mazowieckie', '269': 'mazowieckie',
  '271': 'mazowieckie', '273': 'mazowieckie', '343': 'slaskie', '474': 'slaskie', '672': 'dolnoslaskie',
  '762': 'pomorskie', '763': 'pomorskie', '771': 'pomorskie', '772': 'pomorskie', '773': 'pomorskie',
  '774': 'wielkopolskie', '823': 'warminsko-mazurskie', '893': 'wielkopolskie', '896': 'pomorskie',
  '963': 'mazowieckie', '965': 'mazowieckie',
};

 
function postcodeWojewodztwo(postcode, country) {
  if (country && country !== 'PL') return 'inne - zagranica';
  const d = String(postcode || '').replace(/\D/g, '');
  if (d.length !== 5) return '';
  if (PNA_3[d.slice(0, 3)]) return PNA_3[d.slice(0, 3)];
  const p2 = Number(d.slice(0, 2));
  const r = PNA_2.find(([a, b]) => p2 >= a && p2 <= b);
  return r ? r[2] : '';
}



export { parseNote, normalizeValue, extractTags, postcodeWojewodztwo, WOJEWODZTWA, RODZAJE_PODMIOTU };
//osa:h0474ccb0f2f1
