/* ==========================================================================
   tailo.js — 臺灣台語羅馬字（臺羅 TL ／ 教羅 POJ 白話字）核心引擎
   包含：標調規則、數字轉調號、自繪調號渲染、TL↔POJ 轉換、
         24,565 筆教育部辭典自動斷詞標音、競賽標準比對
   ========================================================================== */
(function (global) {
  'use strict';

  const COMBINING_RE = /[\u0300-\u036f]/;
  const COMBINING_GLOBAL_RE = /[\u0300-\u036f]/g;

  const MARK_TO_TONE = {
    '\u0301': 2, // acute ´
    '\u0300': 3, // grave `
    '\u0302': 5, // circumflex ˆ
    '\u0306': 6, // breve ˘
    '\u030C': 6, // caron ˇ
    '\u0304': 7, // macron ¯
    '\u030D': 8, // vertical line above ̍
    '\u030B': 9, // double acute ̋
  };

  const TONE_TO_MARK = {
    1: '', 2: '\u0301', 3: '\u0300', 4: '', 5: '\u0302',
    6: '\u030C', 7: '\u0304', 8: '\u030D', 9: '\u030B',
  };

  const DIGIT_TO_MARK = {
    '1': '', '2': '\u0301', '3': '\u0300', '4': '',
    '5': '\u0302', '6': '\u030C', '7': '\u0304', '8': '\u030D', '9': '\u030B',
  };

  const MARK_CLASS = {
    '\u0301': 't2', '\u0300': 't3', '\u0302': 't5', '\u030C': 't6',
    '\u0306': 't6', '\u0304': 't7', '\u030D': 't8', '\u030B': 't9',
  };

  const HAN_VARIANTS = {
    '臺': '台', '裏': '裡', '著': '着', '爲': '為', '敎': '教',
    '戶': '户', '眞': '真', '說': '説', '靑': '青', '溫': '温',
    '衛': '衞', '黃': '黄', '麵': '麪', '線': '綫', '館': '舘',
    '峰': '峯', '群': '羣', '眾': '衆', '污': '汙', '汙': '汙',
    '煙': '菸', '腳': '脚', '啟': '啓', '祕': '秘', '妝': '粧',
    '雇': '僱', '抬': '擡', '匯': '滙', '敘': '敍', '夠': '够',
    '查': '査', '窗': '窻', '強': '强',
  };

  // 台語朗讀／演說高頻虛詞、代詞與口語連詞（優先於單字文讀，確保標音自然道地）
  const COLLOQUIAL_OVERRIDES = {
    '的': 'ê', '个': 'ê', '佇': 'tī', '踮': 'tiàm', '佮': 'kah', '合': 'kah',
    '共': 'kā', '予': 'hōo', '咧': 'teh', '啦': '--lah', '矣': '--ah',
    '呢': '--neh', '喔': '--ooh', '諾': '--noh', '乎': '--honnh', '囉': '--looh',
    '𪜶': 'in', '伊': 'i', '我': 'guá', '阮': 'gún', '咱': 'lán', '你': 'lí', '恁': 'lín',
    '這': 'tse', '這个': 'tsit-ê', '彼': 'he', '彼个': 'hit-ê', '遮': 'tsia', '遐': 'hia',
    '遮的': 'tsia-ê', '遐的': 'hia-ê', '按呢': 'án-ne', '按怎': 'án-tsuánn',
    '是按怎': 'sī-án-tsuánn', '啥物': 'siánn-mih', '啥人': 'siánn-lâng',
    '毋': 'm̄', '毋是': 'm̄-sī', '毋過': 'm̄-koh', '猶毋過': 'iáu-m̄-koh',
    '不而過': 'put-jî-kò', '雖罔': 'sui-bóng', '干焦': 'kan-na', '逐家': 'ta̍k-ke',
    '逐工': 'ta̍k-kang', '逐擺': 'ta̍k-pái', '每擺': 'muí-pái',
    '誠': 'tsiânn', '足': 'tsiok', '真': 'tsin', '蓋': 'kài', '上': 'siōng',
    '閣': 'koh', '猶閣': 'iáu-koh', '又閣': 'iū-koh', '煞': 'suah', '攏': 'lóng',
    '就': 'tō', '嘛': 'mā', '都': 'to', '若': 'nā', '敢': 'kám', '欲': 'beh',
    '會': 'ē', '袂': 'bē', '會當': 'ē-tàng', '袂當': 'bē-tàng', '會使': 'ē-sái',
    '袂使': 'bē-sái', '有': 'ū', '無': 'bô', '著': 'tio̍h',
    '這馬': 'tsit-má', '現此時': 'hiān-tshú-sî', '往過': 'íng-kuè',
    '進前': 'tsìn-tsîng', '了後': 'liáu-āu', '紲落來': 'suà--lo̍h-lâi',
    '落尾': 'lo̍h-bué', '尾仔': 'bué-á', '頭先': 'thâu-sing', '代先': 'tāi-sing',
    '寢頭': 'tshím-thâu', '拄開始': 'tú khai-sí', '好佳哉': 'hó-ka-tsài',
    '佳哉': 'ka-tsài', '無疑悟': 'bô-gî-ngōo', '想袂到': 'siūnn-bē-kàu',
    '凡勢': 'huān-sè', '無的確': 'bô-tik-khak', '無定著': 'bô-tiānn-tio̍h',
    '可比講': 'khó-pí kóng', '親像': 'tshin-tshiūnn', '若親像': 'ná tshin-tshiūnn',
    '敢若': 'kánn-ná', '仝款': 'kāng-khuán', '無仝': 'bô-kāng', '無仝款': 'bô-kāng-khuán',
    '家己': 'ka-tī', '別人': 'pa̍t-lâng', '大家': 'ta̍k-ke',
    '爸母': 'pē-bú', '阿爸': 'a-pah', '阿母': 'a-bú', '阿公': 'a-kong', '阿媽': 'a-má',
    '阿兄': 'a-hiann', '阿姊': 'a-tsí', '小弟': 'sió-tī', '小妹': 'sió-muē',
    '囡仔': 'gín-á', '囡仔人': 'gín-á-lâng', '序大人': 'sī-tuā-lâng',
    '時陣': 'sî-tsūn', '的時': 'ê sî', '的時陣': 'ê sî-tsūn',
    '內底': 'lāi-té', '外口': 'guā-kháu', '頂懸': 'tíng-kuân', '頂面': 'tíng-bīn',
    '下跤': 'ē-kha', '邊仔': 'pinn-á', '頭前': 'thâu-tsîng', '後壁': 'āu-piah',
    '甲': 'kah', '對': 'tuì', '到': 'kàu', '去': 'khì', '來': 'lâi',
    '講': 'kóng', '看': 'khuànn', '聽': 'thiann', '食': 'tsia̍h', '啉': 'lim',
    '行': 'kiânn', '走': 'tsáu', '徛': 'khiā', '坐': 'tsē', '睏': 'khùn',
    '做': 'tsò', '寫': 'siá', '讀': 'tha̍k', '學': 'o̍h', '教': 'kà',
    '買': 'bé', '賣': 'bē', '提': 'the̍h', '囥': 'khǹg', '揣': 'tshuē',
    '耍': 'sńg', '𨑨迌': 'tshit-thô', '𬦰': 'peh', '𬦰山': 'peh-suann',
    '𫝻': 'huê', '𫝛': 'siāng', '相𫝛': 'sio-siāng', '𫇥': 'tshāi', '𰣻': 'ko',
    '癩𰣻': 'thái-ko', '𠢕': 'gâu', '𠢕早': 'gâu-tsá', '𤆬': 'tshuā',
    '𥍉': 'nih', '𩚨': 'khiū', '𠕇': 'tīng', '𩛩': 'kauh', '𤲍': 'kheh',
    '一': 'tsi̍t', '兩': 'nn̄g', '三': 'sann', '四': 'sì', '五': 'gōo',
    '六': 'la̍k', '七': 'tshit', '八': 'peh', '九': 'káu', '十': 'tsa̍p',
    '工': 'kang', '冬': 'tang', '擺': 'pái', '改': 'kái',
    '陣': 'tīn', '寡': 'kuá', '濟': 'tsē', '少': 'tsió', '大': 'tuā', '細': 'sè',
    '好': 'hó', '歹': 'pháinn', '媠': 'suí', '䆀': 'bái', '新': 'sin', '舊': 'kū',
    '燒': 'sio', '冷': 'líng', '熱': 'jua̍h', '寒': 'kuânn', '甜': 'tinn', '苦': 'khóo',
    '芳': 'phang', '臭': 'tshàu', '紅': 'âng', '白': 'pe̍h', '烏': 'oo', '青': 'tshenn',
    '黃': 'n̂g', '長': 'tn̂g', '短': 'té', '懸': 'kuân', '低': 'kē', '闊': 'khuah', '狹': 'e̍h',
    '多謝': 'to-siā', '歹勢': 'pháinn-sè', '歡喜': 'huann-hí', '快樂': 'khuài-lo̍k',
    '辛苦': 'sin-khóo', '感謝': 'kám-siā', '感恩': 'kám-un', '幸福': 'hīng-hok',
    '趣味': 'tshù-bī', '心適': 'sim-sik', '特別': 'ti̍k-pia̍t', '重要': 'tiōng-iàu',
    '臺灣': 'Tâi-uân', '台語': 'Tâi-gí', '臺灣台語': 'Tâi-uân Tâi-gí',
  };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, c => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]
    ));
  }

  function chars(s) {
    return Array.from(String(s || ''));
  }

  // ---------- 臺羅標調位置 ----------
  function tonePosition(low) {
    let i = low.indexOf('a');
    if (i >= 0) return i;
    i = low.indexOf('oo');
    if (i >= 0) return i;
    i = low.indexOf('o');
    const ei = low.lastIndexOf('e');
    if (i >= 0 && ei >= 0) return ei > i ? ei : i;
    if (i >= 0) return i;
    if (ei >= 0) return ei;
    const iu = Math.max(low.lastIndexOf('i'), low.lastIndexOf('u'));
    if (iu >= 0) return iu;
    i = low.indexOf('ng');
    if (i >= 0) return i;
    i = low.indexOf('m');
    if (i >= 0) return i;
    return low.indexOf('n');
  }

  // ---------- 教羅／白話字 (POJ) 標調位置 ----------
  function pojTonePosition(low) {
    // 例外：oai, oan, oat, oang, oah 標在 a；oeh 標在 e
    const mOax = low.match(/oa(?:i|n|t|ng|h)/);
    if (mOax) return mOax.index + 1;
    const mOeh = low.match(/oeh/);
    if (mOeh) return mOeh.index + 1;
    // oa / oe 標在 o（傳統白話字：tōa, hóe, bōe, phôe, kòaⁿ）
    let i = low.indexOf('oa');
    if (i >= 0) return i;
    i = low.indexOf('oe');
    if (i >= 0) return i;
    // o͘ / io / o 優先於一般規則中的 u/i，但 a/e 優先於一般情況
    i = low.indexOf('a');
    if (i >= 0) return i;
    i = low.indexOf('e');
    if (i >= 0) return i;
    i = low.indexOf('o');
    if (i >= 0) return i;
    // ui 與 iu 在傳統白話字皆標在 u（chúi, chhiū, tùi, kiù）
    i = low.indexOf('u');
    if (i >= 0) return i;
    i = low.indexOf('i');
    if (i >= 0) return i;
    i = low.indexOf('ng');
    if (i >= 0) return i;
    i = low.indexOf('m');
    if (i >= 0) return i;
    return low.indexOf('n');
  }

  /**
   * 單一臺羅音節轉教羅／白話字 (TL → POJ)
   */
  function convertSyllableTlToPoj(syl) {
    if (!syl || !/[A-Za-z]/.test(syl)) return syl;
    // 保留英文縮寫（全大寫如 AI, TPASS）
    if (/^[A-Z]{2,}$/.test(syl)) return syl;

    const nfd = syl.normalize('NFD');
    let tone = 0;
    let plain = '';
    for (const ch of nfd) {
      if (MARK_TO_TONE[ch]) {
        if (!tone) tone = MARK_TO_TONE[ch];
      } else if (ch === '\u0358') {
        plain += ch;
      } else if (COMBINING_RE.test(ch)) {
        // strip other diacritics
      } else if (ch === '\u0131') {
        plain += 'i';
      } else {
        plain += ch;
      }
    }

    const isCap = /^[A-Z]/.test(plain);
    let low = plain.toLowerCase();

    // 聲母轉換：tsh -> chh, ts -> ch
    if (low.startsWith('tsh')) low = 'chh' + low.slice(3);
    else if (low.startsWith('ts')) low = 'ch' + low.slice(2);

    // 韻母轉換：
    // 1. oo -> o͘ (用佔位符避免誤觸 o 規則)
    low = low.replace(/oo/g, 'o\u0358');
    // 2. ua -> oa, ue -> oe
    low = low.replace(/ua/g, 'oa').replace(/ue/g, 'oe');
    // 3. ik -> ek, ing -> eng（僅限字尾或鼻化前）
    low = low.replace(/ik$/g, 'ek').replace(/ing$/g, 'eng');
    // 4. 鼻化尾音 nn -> ⁿ（保留成音節 nng 如 nn̄g）
    if (low !== 'nng' && !low.endsWith('nng')) {
      low = low.replace(/([aeiou\u0358])nn(h?)$/g, '$1\u207f$2');
    }

    // 套用 POJ 調號
    const mark = TONE_TO_MARK[tone] || '';
    if (mark) {
      // 先找不包含 \u0358 / \u207f 的字母位置
      const cleanForPos = low.replace(/[\u0358\u207f]/g, '');
      const idxClean = pojTonePosition(cleanForPos);
      if (idxClean >= 0) {
        // 映射回 low 的實際索引
        let seen = -1;
        let realIdx = -1;
        for (let k = 0; k < low.length; k++) {
          if (low[k] !== '\u0358' && low[k] !== '\u207f') {
            seen++;
            if (seen === idxClean) {
              realIdx = k;
              break;
            }
          }
        }
        if (realIdx >= 0) {
          // 若該字後緊跟 \u0358（o͘），調號插在 o 與 \u0358 之間（o + tone + ͘）
          low = low.slice(0, realIdx + 1) + mark + low.slice(realIdx + 1);
        }
      }
    }

    if (isCap && low.length) {
      low = low[0].toUpperCase() + low.slice(1);
    }
    return low.normalize('NFC');
  }

  /**
   * 整串臺羅文句／詞彙轉教羅／白話字 (TL → POJ)
   */
  function tlToPoj(text) {
    return String(text || '').replace(/[A-Za-z\u00C0-\u024F\u1E00-\u1EFF\u0300-\u036F\u0131]+/g, token =>
      convertSyllableTlToPoj(token)
    );
  }

  function applyToneAtCursor(input, cursor, mark) {
    const str = String(input || '');
    const cur = cursor == null ? str.length : cursor;
    const nfdChars = Array.from(str.normalize('NFD'));
    let pos = Array.from(str.slice(0, cur).normalize('NFD')).length;
    const isLetter = c => /[A-Za-z\u0300-\u036f]/.test(c);
    let st = pos;
    let en = pos;
    while (st > 0 && isLetter(nfdChars[st - 1])) st--;
    while (en < nfdChars.length && isLetter(nfdChars[en])) en++;
    if (st === en) return null;

    const letters = nfdChars.slice(st, en).filter(c => !COMBINING_RE.test(c));
    const idx = tonePosition(letters.join('').toLowerCase());
    if (idx < 0) return null;
    if (mark) letters.splice(idx + 1, 0, mark);

    const before = nfdChars.slice(0, st).join('');
    const syl = letters.join('');
    const after = nfdChars.slice(en).join('');
    const nextVal = (before + syl + after).normalize('NFC');
    const nextCur = (before + syl).normalize('NFC').length;
    return { value: nextVal, cursor: nextCur };
  }

  function convertDigitsToTones(text, cursor) {
    let v = String(text || '');
    let cur = cursor == null ? v.length : cursor;
    let m;
    let guard = 0;
    while ((m = /[1-9]/.exec(v)) && guard < 30) {
      guard++;
      const i = m.index;
      const digit = m[0];
      const rest = v.slice(0, i) + v.slice(i + 1);
      const res = applyToneAtCursor(rest, i, DIGIT_TO_MARK[digit]);
      if (res) {
        v = res.value;
        cur = cur > i ? res.cursor + Math.max(0, cur - 1 - i) : cur;
      } else {
        v = rest;
        if (cur > i) cur--;
      }
    }
    return { value: v, cursor: cur };
  }

  function stripTones(s) {
    return String(s || '')
      .normalize('NFD')
      .replace(COMBINING_GLOBAL_RE, '')
      .replace(/\u0358/g, 'o')
      .replace(/\u0131/g, 'i')
      .replace(/ⁿ/g, 'nn')
      .toLowerCase();
  }

  function syllableKey(s) {
    let str = String(s || '')
      .normalize('NFD')
      .toLowerCase()
      .replace(/[\s\-–—「」『』()（）'’]/g, '');

    str = str.replace(/o\u0358/g, 'oo').replace(/\u0131/g, 'i').replace(/ⁿ/g, 'nn');

    let tone = 0;
    const dm = str.match(/([1-9])$/);
    if (dm) {
      tone = parseInt(dm[1], 10);
      str = str.slice(0, -1);
    }
    let base = '';
    for (const ch of str) {
      if (MARK_TO_TONE[ch]) {
        if (!tone) tone = MARK_TO_TONE[ch];
      } else if (COMBINING_RE.test(ch)) {
        // ignore
      } else {
        base += ch;
      }
    }
    const isEntering = /[ptkh]$/.test(base);
    if (!tone || tone === 1 || tone === 4) {
      tone = isEntering ? 4 : 1;
    }
    return base + tone;
  }

  function matchRoman(input, answer, strict) {
    const cleanInput = String(input || '').trim();
    if (!cleanInput) return false;
    const inKey = syllableKey(cleanInput);
    if (!inKey || inKey.length < 2) return false;

    const alts = String(answer || '')
      .split(/[\/、,，]/)
      .map(x => x.trim())
      .filter(Boolean);

    if (alts.some(a => syllableKey(a) === inKey)) return true;

    if (String(answer || '').includes('-') || String(answer || '').includes(' ')) {
      const inParts = cleanInput.split(/[\s\-]+/).filter(Boolean).map(syllableKey).join('-');
      for (const a of alts) {
        const aParts = a.split(/[\s\-]+/).filter(Boolean).map(syllableKey).join('-');
        if (inParts === aParts) return true;
      }
    }
    return false;
  }

  function normalizeHanzi(s, strict) {
    const clean = String(s || '').trim().replace(/[\s「」『』]/g, '');
    if (strict) return clean.normalize('NFC');
    return chars(clean.normalize('NFC')).map(c => HAN_VARIANTS[c] || c).join('');
  }

  function matchHanzi(input, answer, strict) {
    const a = normalizeHanzi(input, strict);
    if (!a) return false;
    const alts = String(answer || '').split(/[\/、,，]/).map(x => x.trim()).filter(Boolean);
    return alts.some(ans => normalizeHanzi(ans, strict) === a);
  }

  function romanWordHTML(word) {
    const nfd = Array.from(String(word || '').normalize('NFD'));
    let out = '';
    for (let i = 0; i < nfd.length; i++) {
      const base = nfd[i];
      const marks = [];
      let dotRight = '';
      while (i + 1 < nfd.length && (COMBINING_RE.test(nfd[i + 1]) || nfd[i + 1] === '\u0358')) {
        const nxt = nfd[++i];
        if (nxt === '\u0358') dotRight = '\u0358';
        else marks.push(nxt);
      }
      if (!marks.length) {
        out += esc(base + dotRight);
        continue;
      }
      const cls = marks.map(m => MARK_CLASS[m]).find(Boolean);
      if (!cls) {
        out += esc((base + marks.join('') + dotRight).normalize('NFC'));
        continue;
      }
      const displayBase = base === 'i' ? 'ı' : (base === 'j' ? 'ȷ' : base);
      out += `<span class="tm">${esc(displayBase)}<span class="mk ${cls}" aria-hidden="true"></span></span>${esc(dotRight)}`;
    }
    return out;
  }

  function romanHTML(text) {
    const s = String(text || '').normalize('NFC');
    return s.split(/(\s+)/).map(seg => {
      if (!seg) return '';
      if (/^\s+$/.test(seg)) return seg;
      return `<span class="nw">${romanWordHTML(seg)}</span>`;
    }).join('');
  }

  function renderPromptHTML(prompt, isRoman) {
    const s = String(prompt || '');
    const m = s.match(/^(.*?)「([^」]+)」(.*)$/);
    if (!m) {
      return isRoman ? romanHTML(s) : esc(s);
    }
    const before = isRoman ? romanHTML(m[1]) : esc(m[1]);
    const target = isRoman ? romanHTML(m[2]) : esc(m[2]);
    const after = isRoman ? romanHTML(m[3]) : esc(m[3]);
    return `${before}<span class="q-bracket">「</span><span class="q-target">${target}</span><span class="q-bracket">」</span>${after}`;
  }

  function splitSyllables(roman) {
    const parts = String(roman || '').normalize('NFC').split(/(\s+|-+)/);
    const sylIndices = [];
    parts.forEach((p, idx) => {
      if (p && !/^(\s+|-+)$/.test(p)) sylIndices.push(idx);
    });
    return { parts, sylIndices };
  }

  // ---------- 內建 24,565 筆教育部辭典自動斷詞與標音引擎 ----------
  let dictMap = null;
  const MAX_WORD_LEN = 6;

  function ensureDictMap() {
    if (dictMap) return dictMap;
    dictMap = new Map();
    const list = (global.TAIGI_DATA && global.TAIGI_DATA.dict) || [];
    for (let i = 0; i < list.length; i++) {
      const [w, r, alt, m] = list[i];
      if (!w || !r) continue;
      const primary = r.split('/')[0].trim();
      const allReadings = [
        ...r.split('/'),
        ...(alt ? alt.split('/') : []),
      ].map(x => x.trim()).filter(Boolean);
      const prev = dictMap.get(w);
      if (!prev) {
        dictMap.set(w, { tl: primary, alts: Array.from(new Set(allReadings)), m: m || '' });
      } else {
        allReadings.forEach(rd => {
          if (!prev.alts.includes(rd)) prev.alts.push(rd);
        });
        if (!prev.m && m) prev.m = m;
      }
    }
    // 套用高頻口語詞彙優先讀音（保留原辭典全部又音於 alts）
    Object.keys(COLLOQUIAL_OVERRIDES).forEach(w => {
      const tl = COLLOQUIAL_OVERRIDES[w];
      const prev = dictMap.get(w);
      if (!prev) {
        dictMap.set(w, { tl, alts: [tl], m: '' });
      } else {
        const alts = [tl, ...prev.alts.filter(x => x !== tl)];
        dictMap.set(w, { tl, alts, m: prev.m });
      }
    });
    return dictMap;
  }

  function lookupWord(word) {
    const map = ensureDictMap();
    return map.get(String(word || '').trim()) || null;
  }

  /**
   * 將任意台語漢文／漢羅混寫文章自動斷詞並生成臺羅 (TL) 與教羅 (POJ)
   */
  function romanizeText(text) {
    const map = ensureDictMap();
    const src = String(text || '').normalize('NFC');
    const tokens = [];
    // 先切出文中已有的羅馬字／英數片段與純漢字片段
    const parts = src.split(/([A-Za-z0-9\u00C0-\u024F\u1E00-\u1EFF\u0300-\u036F\u0358\u207F]+(?:[-'][A-Za-z0-9\u00C0-\u024F\u1E00-\u1EFF\u0300-\u036F\u0358\u207F]+)*)/g);

    for (const seg of parts) {
      if (!seg) continue;
      if (/^[A-Za-z0-9\u00C0-\u024F\u1E00-\u1EFF]/.test(seg)) {
        const isPureNum = /^\d+$/.test(seg);
        tokens.push({
          text: seg,
          tl: seg,
          poj: isPureNum ? seg : tlToPoj(seg),
          alts: [seg],
          m: '',
          isInlineRom: true,
          isPunct: isPureNum,
        });
        continue;
      }

      const arr = Array.from(seg);
      let i = 0;
      while (i < arr.length) {
        const ch = arr[i];
        // 標點符號或空白
        if (/^[\s，。、；：！？「」『』（）《》〈〉—─…‧·,.!?;:'"()\[\]]$/.test(ch)) {
          tokens.push({ text: ch, tl: ch, poj: ch, alts: [], m: '', isPunct: true });
          i++;
          continue;
        }
        // 最長詞優先比對 (MAX_WORD_LEN -> 1)
        let matched = null;
        let matchLen = 1;
        const maxTry = Math.min(MAX_WORD_LEN, arr.length - i);
        for (let len = maxTry; len >= 1; len--) {
          const cand = arr.slice(i, i + len).join('');
          const hit = map.get(cand);
          if (hit) {
            matched = hit;
            matchLen = len;
            break;
          }
        }
        const wordText = arr.slice(i, i + matchLen).join('');
        if (matched) {
          tokens.push({
            text: wordText,
            tl: matched.tl,
            poj: tlToPoj(matched.tl),
            alts: matched.alts,
            m: matched.m,
            isPunct: false,
          });
        } else {
          tokens.push({
            text: wordText,
            tl: '',
            poj: '',
            alts: [],
            m: '',
            isPunct: false,
            unknown: true,
          });
        }
        i += matchLen;
      }
    }
    return tokens;
  }

  /**
   * 將文章段落轉成純羅馬字字串（tl 或 poj）
   */
  function textToRomanString(text, system) {
    const tokens = romanizeText(text);
    const key = system === 'poj' ? 'poj' : 'tl';
    let out = '';
    for (const t of tokens) {
      if (t.isPunct) {
        out = out.trimEnd() + t.text + (/[，。、；：！？）」』]/.test(t.text) ? ' ' : '');
      } else {
        const rom = t[key] || t.text;
        if (out && !/[\s（「『—─]$/.test(out)) out += ' ';
        out += rom;
      }
    }
    return out.trim();
  }

  global.Tailo = {
    esc,
    chars,
    tonePosition,
    pojTonePosition,
    tlToPoj,
    applyToneAtCursor,
    convertDigitsToTones,
    stripTones,
    syllableKey,
    matchRoman,
    matchHanzi,
    normalizeHanzi,
    romanHTML,
    renderPromptHTML,
    splitSyllables,
    lookupWord,
    romanizeText,
    textToRomanString,
    DIGIT_TO_MARK,
  };
})(window);
