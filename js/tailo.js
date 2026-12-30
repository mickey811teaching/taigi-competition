/* ==========================================================================
   tailo.js — 臺灣台語羅馬字（臺羅）拼音核心引擎
   包含：標調規則、數字轉調號、自繪調號 HTML 渲染、競賽標準比對、異體字正規化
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

  const DIGIT_TO_MARK = {
    '1': '',
    '2': '\u0301',
    '3': '\u0300',
    '4': '',
    '5': '\u0302',
    '6': '\u030C',
    '7': '\u0304',
    '8': '\u030D',
    '9': '\u030B',
  };

  const MARK_CLASS = {
    '\u0301': 't2',
    '\u0300': 't3',
    '\u0302': 't5',
    '\u030C': 't6',
    '\u0306': 't6',
    '\u0304': 't7',
    '\u030D': 't8',
    '\u030B': 't9',
  };

  // 常見台語漢字異體／輸入法常見等價字（寬容比對用）
  const HAN_VARIANTS = {
    '臺': '台', '裏': '裡', '著': '着', '爲': '為', '敎': '教',
    '戶': '户', '眞': '真', '說': '説', '靑': '青', '溫': '温',
    '衛': '衞', '黃': '黄', '麵': '麪', '線': '綫', '館': '舘',
    '峰': '峯', '群': '羣', '眾': '衆', '污': '汙', '汙': '汙',
    '煙': '菸', '腳': '脚', '啟': '啓', '祕': '秘', '妝': '粧',
    '雇': '僱', '抬': '擡', '裡': '裡', '匯': '滙', '敘': '敍',
    '夠': '够', '查': '査', '峰': '峯', '窗': '窻', '強': '强',
  };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, c => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]
    ));
  }

  function chars(s) {
    return Array.from(String(s || ''));
  }

  /**
   * 教育部臺羅標調位置規則：
   * 1. a 優先
   * 2. o 次之（oo 標在第一個 o；但 oe/oa/oi 等含 a/e 時依序：a > oo/o > e；實際上 o 在前時 oa->a, oe->e? 依官方規則：a > oo > e > o > last(i, u) > ng > m > n）
   * 註：教育部官方規則詳解：
   * - 有 a 標在 a
   * - 有 oo 標在第一個 o
   * - 同時有 o 與 e（如 oe / ere）標在 e（註：臺羅正字法主要是 ue/ueh/ere，幾乎無 oe）
   * - 有 e 標在 e（ere 標在最後一個 e）
   * - 有 o 標在 o（io/oi/ou 標在 o）
   * - 僅有 i / u 時標在最後一個（iu->u, ui->i）
   * - 成音節鼻音 ng 標在 n，m 標在 m
   */
  function tonePosition(low) {
    let i = low.indexOf('a');
    if (i >= 0) return i;
    i = low.indexOf('oo');
    if (i >= 0) return i;
    i = low.indexOf('o');
    const ei = low.lastIndexOf('e');
    if (i >= 0 && ei >= 0) {
      // e.g. o + e rarely occurs, prefer e in oe, o in eo
      return ei > i ? ei : i;
    }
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

  /**
   * 將指定調號加在輸入字串游標所在的音節正確字母上
   */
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

  /**
   * 將輸入文字中的數字 1~9 即時轉換成對應的臺羅聲調符號
   */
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

  /**
   * 去除所有調號與標點，供模糊檢索使用
   */
  function stripTones(s) {
    return String(s || '')
      .normalize('NFD')
      .replace(COMBINING_GLOBAL_RE, '')
      .replace(/\u0358/g, 'o')
      .replace(/\u0131/g, 'i')
      .replace(/ⁿ/g, 'nn')
      .toLowerCase();
  }

  /**
   * 將單一音節正規化為「基礎拼寫 + 聲調數字 (1~9)」，用於精準比對
   */
  function syllableKey(s) {
    let str = String(s || '')
      .normalize('NFD')
      .toLowerCase()
      .replace(/[\s\-–—「」『』()（）'’]/g, '');

    // 先處理白話字 o͘ (o + U+0358) -> oo、無點 ı (U+0131) -> i、上標鼻音 ⁿ -> nn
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
        // ignore other combining marks
      } else {
        base += ch;
      }
    }
    // 常見白話字->臺羅寬容（ch->ts, chh->tsh, oa->ua, oe->ue）僅在寬容模式另外處理
    const isEntering = /[ptkh]$/.test(base);
    if (!tone || tone === 1 || tone === 4) {
      tone = isEntering ? 4 : 1;
    }
    return base + tone;
  }

  /**
   * 比對使用者輸入的臺羅音讀是否符合標準答案（支援多音讀 '/' 分隔）
   */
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

    // 支援整詞多音節輸入比對（若題目答案本身有連字號）
    if (String(answer || '').includes('-') || String(answer || '').includes(' ')) {
      const inParts = cleanInput.split(/[\s\-]+/).filter(Boolean).map(syllableKey).join('-');
      for (const a of alts) {
        const aParts = a.split(/[\s\-]+/).filter(Boolean).map(syllableKey).join('-');
        if (inParts === aParts) return true;
      }
    }

    return false;
  }

  /**
   * 比對漢字答案
   */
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

  /**
   * 自繪調號 HTML：確保 a̍、e̍、i̍、o̍、u̍、m̄、n̄、n̂ 等無預組字調號
   * 在任何系統字型下都精準對齊在字母正上方，不會飄移重疊。
   */
  function romanWordHTML(word) {
    const nfd = Array.from(String(word || '').normalize('NFD'));
    let out = '';
    for (let i = 0; i < nfd.length; i++) {
      const base = nfd[i];
      const marks = [];
      while (i + 1 < nfd.length && COMBINING_RE.test(nfd[i + 1])) {
        marks.push(nfd[++i]);
      }
      if (!marks.length) {
        out += esc(base);
        continue;
      }
      const cls = marks.map(m => MARK_CLASS[m]).find(Boolean);
      if (!cls) {
        out += esc((base + marks.join('')).normalize('NFC'));
        continue;
      }
      // 有調號的 i 換無點 ı，避免點與調號撞車
      const displayBase = base === 'i' ? 'ı' : (base === 'j' ? 'ȷ' : base);
      out += `<span class="tm">${esc(displayBase)}<span class="mk ${cls}" aria-hidden="true"></span></span>`;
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

  /**
   * 渲染帶「」考點框的題面（漢字或臺羅）
   */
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

  /**
   * 拆解臺羅詞條音節（保留空白與連字號以便組裝題面）
   */
  function splitSyllables(roman) {
    const parts = String(roman || '').normalize('NFC').split(/(\s+|-+)/);
    const sylIndices = [];
    parts.forEach((p, idx) => {
      if (p && !/^(\s+|-+)$/.test(p)) sylIndices.push(idx);
    });
    return { parts, sylIndices };
  }

  global.Tailo = {
    esc,
    chars,
    tonePosition,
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
    DIGIT_TO_MARK,
  };
})(window);
