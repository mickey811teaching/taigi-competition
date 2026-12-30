/* ==========================================================================
   store.js — 題庫統一索引、分組推薦、出題引擎、錯題本、收藏、紀錄與自訂匯入
   ========================================================================== */
(function (global) {
  'use strict';

  const STORAGE_KEYS = {
    mistakes: 'taigi_comp_mistakes_v1',
    stars: 'taigi_comp_stars_v1',
    history: 'taigi_comp_history_v1',
    custom: 'taigi_comp_custom_v1',
    prefs: 'taigi_comp_prefs_v1',
  };

  // 官方與各縣市外部題庫下載入口總表（提供給使用者作延伸查閱與官方比對）
  const EXTERNAL_RESOURCES = [
    {
      name: '教育部語文成果入口網（全國語文競賽專區）',
      category: '全國賽官方',
      groups: ['國中學生組', '教師組', '社會組'],
      url: 'https://language.moe.gov.tw/',
      desc: '彙整歷年全國語文競賽實施要點、成果專輯、競賽規範與官方公告。',
    },
    {
      name: '115年全國語文競賽官方網站（基隆市承辦）',
      category: '全國賽官方',
      groups: ['國中學生組', '教師組', '社會組'],
      url: 'https://language115.eduweb.tw/',
      desc: '115年最新全國語文競賽官方網站（本站已收錄教師、社會組含申訴修正200題）。',
    },
    {
      name: '114年全國語文競賽官方網站（臺中市承辦）',
      category: '全國賽官方',
      groups: ['國中學生組', '教師組', '社會組'],
      url: 'https://language114.eduweb.tw/',
      desc: '114年全國語文競賽官網（本站已收錄教師社會組200題＋國小國中高中組200題）。',
    },
    {
      name: '教育部《臺灣台語常用詞辭典》官方網站',
      category: '標準依據',
      groups: ['國中學生組', '教師組', '社會組'],
      url: 'https://sutian.moe.edu.tw/',
      desc: '全國語文競賽字音字形唯一標準用字與臺羅拼音依據，附真人發音與又音說明。',
    },
    {
      name: '臺中市語文競賽官方網站（115年初賽1000詞參考題）',
      category: '縣市題庫',
      groups: ['國中學生組', '教師組', '社會組'],
      url: 'https://language.tc.edu.tw/',
      desc: '提供初賽臺灣台語字音字形參考題庫與歷年公告（本站已完整收錄1000詞）。',
    },
    {
      name: '臺北市語文競賽官方網站',
      category: '縣市題庫',
      groups: ['國中學生組', '教師組', '社會組'],
      url: 'https://language.tp.edu.tw/',
      desc: '臺北市市賽各組試題、標準解答及國高中組建議識字詞彙量。',
    },
    {
      name: '嘉義縣本土語文資訊網（民雄國小維護）',
      category: '縣市題庫',
      groups: ['國中學生組', '教師組', '社會組'],
      url: 'https://natlang.cyc.edu.tw/',
      desc: '收錄嘉義縣歷屆閩南語／臺灣台語字音字形試題與研習培訓資源。',
    },
    {
      name: 'Tâi-gí 做伙耍（字音字形出題與工具專區）',
      category: '社群工具',
      groups: ['國中學生組', '教師組', '社會組'],
      url: 'https://taigi-domiso.com/',
      desc: '彙整駱嘉鵬教授字音字形測試練習系統、自動出題工具與輸入法教學。',
    },
    {
      name: '新北市104學年度閩南語字音字形900例句工作坊（GitHub）',
      category: '開源語料',
      groups: ['國中學生組', '教師組', '社會組'],
      url: 'https://github.com/Taiwanese-Corpus/Sin1pak8tshi7_2015_900-le7ku3',
      desc: 'MIT 授權開源 900 語境例句語料庫（本站已完整整合）。',
    },
    {
      name: '天地人文創・全國語文競賽歷屆試題與解答整理',
      category: '民間整理',
      groups: ['國中學生組', '教師組', '社會組'],
      url: 'https://www.tiandiren.tw/language-competition/cover',
      desc: '歷年全國語文競賽各組字音字形與各項目試題整理入口。',
    },
  ];

  // 定義所有內建題庫元資料
  const BANK_CATALOG = [
    {
      id: 'nat115_teacher_social',
      kind: 'exam',
      name: '115年全國語文競賽【教師、社會組】',
      shortName: '115全國賽・教師社會',
      year: 115,
      region: '全國賽',
      groups: ['教師組', '社會組'],
      difficulty: '進階（正式全國賽）',
      badge: '最新115年・含申訴修正',
      desc: '2026年12月最新全國賽正式試題與官方申訴確認答案，字音100題＋字形100題。',
    },
    {
      id: 'nat114_teacher_social',
      kind: 'exam',
      name: '114年全國語文競賽【教師、社會組】',
      shortName: '114全國賽・教師社會',
      year: 114,
      region: '全國賽',
      groups: ['教師組', '社會組'],
      difficulty: '進階（正式全國賽）',
      badge: '官方正式題本',
      desc: '114年全國語文競賽教師組、社會組正式試題解答，字音100題＋字形100題。',
    },
    {
      id: 'nat114_student',
      kind: 'exam',
      name: '114年全國語文競賽【國小、國中、高中組】',
      shortName: '114全國賽・國中學生',
      year: 114,
      region: '全國賽',
      groups: ['國中學生組'],
      difficulty: '中階（正式全國賽）',
      badge: '國中組必練・修正確認版',
      desc: '114年全國語文競賽學生組（含國中組）官方修正確認版，字音100題＋字形100題。',
    },
    {
      id: 'nat113_student',
      kind: 'exam',
      name: '113年全國語文競賽【學生組（國中參考）】',
      shortName: '113全國賽・學生組',
      year: 113,
      region: '全國賽',
      groups: ['國中學生組'],
      difficulty: '中階（正式全國賽）',
      badge: '附教典官方真人發音',
      desc: '113年全國賽學生組200題，每題皆附教育部臺灣台語常用詞辭典官方錄音連結。',
    },
    {
      id: 'tc115_1000',
      kind: 'wordlist',
      name: '115年臺中市初賽官方參考題庫（1000詞）',
      shortName: '115臺中市・1000詞',
      year: 115,
      region: '臺中市',
      groups: ['國中學生組', '教師組', '社會組'],
      difficulty: '初中～中進階',
      badge: '可選第1～25頁範圍',
      desc: '115年臺中市初賽公告千詞參考題庫（共25頁），雙向可衍生2000個字音／字形考點。',
    },
    {
      id: 'ntpc_900',
      kind: 'ntpc900',
      name: '新北市閩南語字音字形 900 例句工作坊',
      shortName: '新北市・900例句',
      year: 104,
      region: '新北市',
      groups: ['國中學生組', '教師組', '社會組'],
      difficulty: '中階（含完整語境例句）',
      badge: '雙語對照例句',
      desc: '新北市工作坊精編896則高頻競賽詞條與完整台語例句，訓練語境辨音辨字能力。',
    },
    {
      id: 'moe_700',
      kind: 'moe700',
      name: '教育部《臺灣台語推薦用字 700 字詞》',
      shortName: '教育部・推薦700字',
      year: 114,
      region: '教育部標準',
      groups: ['國中學生組', '教師組', '社會組'],
      difficulty: '核心必考基礎',
      badge: '含233組異用字辨正',
      desc: '全國賽命題核心範圍！收錄700字詞音讀、又音、華語釋義、用例與常見異用字。',
    },
    {
      id: 'extra_words',
      kind: 'wordlist',
      name: '常用臺灣台語字音字形擴充題庫',
      shortName: '常用擴充詞庫',
      year: 114,
      region: '社群彙整',
      groups: ['國中學生組', '教師組', '社會組'],
      difficulty: '中階補充',
      badge: '去重精選',
      desc: '彙整自公開社群常用台語字音字形測驗表，已與臺中市1000詞去重之補充詞彙。',
    },
    {
      id: 'moe_advanced',
      kind: 'advanced',
      name: '教育部辭典・教師社會組高階特訓庫',
      shortName: '教師社會・高階特訓',
      year: 115,
      region: '教育部辭典',
      groups: ['教師組', '社會組'],
      difficulty: '高難度（教師／社會組特訓）',
      badge: '文白異讀・罕用字・熟語',
      desc: '自教育部24,565筆辭典精選文白異讀多音字、CJK罕用難字與四字熟語共1,178詞。',
    },
  ];

  // ---------- 本地儲存工具 ----------
  function readJSON(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) {
      return fallback;
    }
  }
  function writeJSON(key, val) {
    try {
      localStorage.setItem(key, JSON.stringify(val));
    } catch (e) {
      // ignore quota error
    }
  }

  // ---------- 預計算字頻（用於挑詞中最具鑑別度的考字） ----------
  const CHAR_FREQ = {};
  const SKIP_TARGETS = new Set(['仔', '的', '个', '一', '無', '不', '有', '大', '小', '人', '來', '去']);

  function initFreq() {
    const D = global.TAIGI_DATA || {};
    const addWord = w => {
      for (const c of Tailo.chars(w)) {
        CHAR_FREQ[c] = (CHAR_FREQ[c] || 0) + 1;
      }
    };
    (D.taichung?.taichung || []).forEach(e => addWord(e.w));
    (D.taichung?.extra || []).forEach(e => addWord(e.w));
    (D.ntpc900 || []).forEach(e => addWord(e.w));
    (D.advanced || []).forEach(e => addWord(e.w));
  }

  function pickSmartTargetIndex(hanChars, deterministicSeed) {
    if (hanChars.length <= 1) return 0;
    let cands = hanChars.map((c, i) => i).filter(i => !SKIP_TARGETS.has(hanChars[i]));
    if (!cands.length) cands = hanChars.map((_, i) => i);
    const minFreq = Math.min(...cands.map(i => CHAR_FREQ[hanChars[i]] || 1));
    const best = cands.filter(i => (CHAR_FREQ[hanChars[i]] || 1) === minFreq);
    if (deterministicSeed != null) {
      return best[deterministicSeed % best.length];
    }
    return best[Math.floor(Math.random() * best.length)];
  }

  /**
   * 將「完整詞條 (w, r)」轉為標準單題格式（字音或字形）
   */
  function wordEntryToQuestion(entry, qType, bankId, bankLabel, opts) {
    const cs = Tailo.chars(entry.w);
    const { parts, sylIndices } = Tailo.splitSyllables(entry.r);
    const isAligned = cs.length === sylIndices.length && cs.length > 0;

    if (!isAligned) {
      // 非對齊詞條（如單字、輕聲或特殊格式）：考整詞
      const prompt = qType === 'ziyin' ? `「${entry.w}」` : `「${entry.r}」`;
      return {
        uid: `${bankId}:${qType}:${entry.w}`,
        bankId,
        bankLabel,
        type: qType,
        prompt,
        target: qType === 'ziyin' ? entry.w : entry.r,
        answer: qType === 'ziyin' ? (entry.alt ? `${entry.r}/${entry.alt}` : entry.r) : entry.w,
        word: entry.w,
        fullReading: entry.r,
        altReading: entry.alt || '',
        meaning: entry.m || '',
        exampleHan: entry.sh || entry.ex || '',
        exampleRom: entry.sr || '',
        variant: entry.var || '',
        page: entry.p || null,
        cat: entry.cat || '',
      };
    }

    const tIdx = pickSmartTargetIndex(cs, opts && opts.deterministic ? entry.id || 0 : null);
    const targetHan = cs[tIdx];
    const targetPartIdx = sylIndices[tIdx];
    const targetRom = parts[targetPartIdx];

    let prompt = '';
    if (qType === 'ziyin') {
      prompt = cs.map((c, i) => (i === tIdx ? `「${c}」` : c)).join('');
    } else {
      prompt = parts.map((p, i) => (i === targetPartIdx ? `「${p}」` : p)).join('');
    }

    // 若單字詞且有又音，合併入答案
    let answer = qType === 'ziyin' ? targetRom : targetHan;
    if (qType === 'ziyin' && cs.length === 1 && entry.alt) {
      answer = `${targetRom}/${entry.alt}`;
    }

    return {
      uid: `${bankId}:${qType}:${entry.w}:${tIdx}`,
      bankId,
      bankLabel,
      type: qType,
      prompt,
      target: qType === 'ziyin' ? targetHan : targetRom,
      answer,
      word: entry.w,
      fullReading: entry.r,
      altReading: entry.alt || '',
      meaning: entry.m || '',
      exampleHan: entry.sh || entry.ex || '',
      exampleRom: entry.sr || '',
      variant: entry.var || '',
      page: entry.p || null,
      cat: entry.cat || '',
    };
  }

  /**
   * 取得指定題庫的所有可用題目（可指定題型：'ziyin' | 'zixing' | 'mixed'）
   */
  function getQuestionsForBank(bankId, options) {
    const D = global.TAIGI_DATA || {};
    const opts = options || {};
    const qMode = opts.qMode || 'mixed'; // 'ziyin' | 'zixing' | 'mixed'
    const wantZiyin = qMode === 'ziyin' || qMode === 'mixed';
    const wantZixing = qMode === 'zixing' || qMode === 'mixed';

    // 1. 歷屆全國賽正式試卷
    const exam = (D.exams || []).find(e => e.id === bankId);
    if (exam) {
      const out = [];
      if (wantZiyin) {
        exam.ziyin.forEach(q => {
          out.push({
            uid: `${exam.id}:ziyin:${q.no}`,
            no: q.no,
            bankId: exam.id,
            bankLabel: exam.title,
            type: 'ziyin',
            prompt: q.prompt,
            target: q.target,
            answer: q.answer,
            word: q.word || q.prompt.replace(/[「」]/g, ''),
            fullReading: q.fullReading || '',
            meaning: q.meaning || '',
            note: q.note || '',
            audio: q.audio || '',
            sutianUrl: q.sutianUrl || '',
          });
        });
      }
      if (wantZixing) {
        exam.zixing.forEach(q => {
          out.push({
            uid: `${exam.id}:zixing:${q.no}`,
            no: q.no,
            bankId: exam.id,
            bankLabel: exam.title,
            type: 'zixing',
            prompt: q.prompt,
            target: q.target,
            answer: q.answer,
            word: q.word || '',
            fullReading: q.prompt.replace(/[「」]/g, ''),
            meaning: q.meaning || '',
            note: q.note || '',
            audio: q.audio || '',
            sutianUrl: q.sutianUrl || '',
          });
        });
      }
      return out;
    }

    // 2. 臺中市 115 年 1000 詞（支援頁碼篩選）
    if (bankId === 'tc115_1000') {
      const pFrom = opts.pageFrom || 1;
      const pTo = opts.pageTo || 25;
      const rows = (D.taichung?.taichung || []).filter(e => e.p >= pFrom && e.p <= pTo);
      return buildWordlistQuestions(rows, qMode, bankId, '115年臺中市初賽參考題', opts);
    }

    // 3. 常用擴充詞庫
    if (bankId === 'extra_words') {
      const rows = D.taichung?.extra || [];
      return buildWordlistQuestions(rows, qMode, bankId, '常用台語擴充題庫', opts);
    }

    // 4. 新北市 900 例句
    if (bankId === 'ntpc_900') {
      const rows = (D.ntpc900 || []).filter(e => e.al === 1);
      return buildWordlistQuestions(rows, qMode, bankId, '新北市900例句工作坊', opts);
    }

    // 5. 教育部推薦用字 700 字詞
    if (bankId === 'moe_700') {
      let rows = D.moe700 || [];
      if (opts.onlyVariants) {
        rows = rows.filter(e => e.var && e.var.trim());
      }
      return buildWordlistQuestions(rows, qMode, bankId, '教育部推薦用字700字詞', opts);
    }

    // 6. 教師／社會組進階特訓庫
    if (bankId === 'moe_advanced') {
      let rows = D.advanced || [];
      if (opts.advCategory && opts.advCategory !== 'all') {
        rows = rows.filter(e => e.cat === opts.advCategory);
      }
      return buildWordlistQuestions(rows, qMode, bankId, '教育部辭典・進階特訓庫', opts);
    }

    // 7. 自訂匯入題庫
    if (bankId === 'custom_bank') {
      const rows = getCustomBank();
      return buildWordlistQuestions(rows, qMode, 'custom_bank', '自訂匯入題庫', opts);
    }

    // 8. 組別綜合題庫（聚合該組別全部適用題庫！）
    if (bankId === 'combo_junior') {
      return [
        ...getQuestionsForBank('nat114_student', opts),
        ...getQuestionsForBank('nat113_student', opts),
        ...getQuestionsForBank('tc115_1000', opts),
        ...getQuestionsForBank('ntpc_900', opts),
        ...getQuestionsForBank('moe_700', opts),
        ...getQuestionsForBank('extra_words', opts),
      ];
    }
    if (bankId === 'combo_teacher_social') {
      return [
        ...getQuestionsForBank('nat115_teacher_social', opts),
        ...getQuestionsForBank('nat114_teacher_social', opts),
        ...getQuestionsForBank('tc115_1000', opts),
        ...getQuestionsForBank('ntpc_900', opts),
        ...getQuestionsForBank('moe_700', opts),
        ...getQuestionsForBank('moe_advanced', opts),
        ...getQuestionsForBank('extra_words', opts),
      ];
    }
    if (bankId === 'combo_all') {
      return [
        ...getQuestionsForBank('nat115_teacher_social', opts),
        ...getQuestionsForBank('nat114_teacher_social', opts),
        ...getQuestionsForBank('nat114_student', opts),
        ...getQuestionsForBank('nat113_student', opts),
        ...getQuestionsForBank('tc115_1000', opts),
        ...getQuestionsForBank('ntpc_900', opts),
        ...getQuestionsForBank('moe_700', opts),
        ...getQuestionsForBank('moe_advanced', opts),
        ...getQuestionsForBank('extra_words', opts),
        ...getQuestionsForBank('custom_bank', opts),
      ];
    }

    return [];
  }

  function buildWordlistQuestions(rows, qMode, bankId, bankLabel, opts) {
    const out = [];
    rows.forEach((entry, idx) => {
      if (qMode === 'ziyin') {
        out.push(wordEntryToQuestion(entry, 'ziyin', bankId, bankLabel, opts));
      } else if (qMode === 'zixing') {
        out.push(wordEntryToQuestion(entry, 'zixing', bankId, bankLabel, opts));
      } else {
        // mixed: 若 opts.bothDirections，產出雙向；否則各詞條隨機分配或依序交替
        if (opts && opts.bothDirections) {
          out.push(wordEntryToQuestion(entry, 'ziyin', bankId, bankLabel, opts));
          out.push(wordEntryToQuestion(entry, 'zixing', bankId, bankLabel, opts));
        } else {
          const t = (idx % 2 === 0) ? 'ziyin' : 'zixing';
          out.push(wordEntryToQuestion(entry, t, bankId, bankLabel, opts));
        }
      }
    });
    return out;
  }

  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  /**
   * 產生選擇題的四個選項（1正解 + 3高擬真干擾項）
   */
  function generateChoices(q, pool) {
    const correctMain = String(q.answer || '').split('/')[0].trim();
    const correctKey = q.type === 'ziyin' ? Tailo.syllableKey(correctMain) : Tailo.normalizeHanzi(correctMain);
    const distractors = [];
    const usedKeys = new Set([correctKey]);

    // 1. 如果是字音題，優先產生「同音節不同聲調」的高擬真干擾項！（超像真實考場陷阱！）
    if (q.type === 'ziyin') {
      const baseNoTone = Tailo.stripTones(correctMain);
      const isEntering = /[ptkh]$/.test(baseNoTone);
      const candidateTones = isEntering ? ['4', '8'] : ['1', '2', '3', '5', '7'];
      const toneVariants = shuffle(candidateTones)
        .map(d => Tailo.convertDigitsToTones(baseNoTone + d).value)
        .filter(v => {
          const k = Tailo.syllableKey(v);
          return k && !usedKeys.has(k);
        });
      // 最多放 2 個同拼不同調 + 1 個其他詞庫音讀
      for (const tv of toneVariants.slice(0, 2)) {
        usedKeys.add(Tailo.syllableKey(tv));
        distractors.push(tv);
      }
    }

    // 2. 從同類型題池中補充其餘干擾項
    const sameType = (pool || []).filter(x => x.type === q.type);
    const sampleSource = sameType.length >= 10 ? sameType : getQuestionsForBank('tc115_1000', { qMode: q.type });
    let tries = 0;
    while (distractors.length < 3 && tries < 80 && sampleSource.length) {
      tries++;
      const pick = sampleSource[Math.floor(Math.random() * sampleSource.length)];
      const cand = String(pick.answer || '').split('/')[0].trim();
      if (!cand) continue;
      const k = q.type === 'ziyin' ? Tailo.syllableKey(cand) : Tailo.normalizeHanzi(cand);
      if (k && !usedKeys.has(k)) {
        usedKeys.add(k);
        distractors.push(cand);
      }
    }

    return shuffle([correctMain, ...distractors.slice(0, 3)]);
  }

  /**
   * 取得題庫統計數字
   */
  function getBankCount(bankId) {
    const D = global.TAIGI_DATA || {};
    const exam = (D.exams || []).find(e => e.id === bankId);
    if (exam) return exam.ziyin.length + exam.zixing.length;
    if (bankId === 'tc115_1000') return (D.taichung?.taichung || []).length;
    if (bankId === 'extra_words') return (D.taichung?.extra || []).length;
    if (bankId === 'ntpc_900') return (D.ntpc900 || []).length;
    if (bankId === 'moe_700') return (D.moe700 || []).length;
    if (bankId === 'moe_advanced') return (D.advanced || []).length;
    if (bankId === 'custom_bank') return getCustomBank().length;
    return 0;
  }

  // ---------- 錯題本 ----------
  function getMistakes() {
    return readJSON(STORAGE_KEYS.mistakes, {});
  }
  function addMistake(q, userAnswer) {
    const all = getMistakes();
    const prev = all[q.uid];
    all[q.uid] = {
      q: {
        uid: q.uid,
        bankId: q.bankId,
        bankLabel: q.bankLabel,
        type: q.type,
        prompt: q.prompt,
        target: q.target,
        answer: q.answer,
        word: q.word || '',
        fullReading: q.fullReading || '',
        meaning: q.meaning || '',
        exampleHan: q.exampleHan || '',
        exampleRom: q.exampleRom || '',
        note: q.note || '',
        audio: q.audio || '',
        sutianUrl: q.sutianUrl || '',
      },
      count: (prev ? prev.count : 0) + 1,
      lastWrong: userAnswer || '（未作答）',
      updatedAt: Date.now(),
    };
    writeJSON(STORAGE_KEYS.mistakes, all);
  }
  function removeMistake(uid) {
    const all = getMistakes();
    delete all[uid];
    writeJSON(STORAGE_KEYS.mistakes, all);
  }
  function clearMistakes() {
    writeJSON(STORAGE_KEYS.mistakes, {});
  }

  // ---------- 星號收藏 ----------
  function getStars() {
    return readJSON(STORAGE_KEYS.stars, {});
  }
  function toggleStar(q) {
    const all = getStars();
    if (all[q.uid]) {
      delete all[q.uid];
      writeJSON(STORAGE_KEYS.stars, all);
      return false;
    }
    all[q.uid] = { q, savedAt: Date.now() };
    writeJSON(STORAGE_KEYS.stars, all);
    return true;
  }
  function isStarred(uid) {
    return Boolean(getStars()[uid]);
  }

  // ---------- 練習歷史紀錄 ----------
  function getHistory() {
    return readJSON(STORAGE_KEYS.history, []);
  }
  function addHistory(rec) {
    const list = getHistory();
    list.unshift({ ...rec, id: Date.now() });
    if (list.length > 100) list.length = 100;
    writeJSON(STORAGE_KEYS.history, list);
  }
  function clearHistory() {
    writeJSON(STORAGE_KEYS.history, []);
  }

  // ---------- 自訂題庫匯入 ----------
  function getCustomBank() {
    return readJSON(STORAGE_KEYS.custom, []);
  }
  function saveCustomBank(entries) {
    writeJSON(STORAGE_KEYS.custom, entries);
  }
  function parseCustomText(text) {
    const lines = String(text || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    const parsed = [];
    // 支援 JSON 陣列或 CSV/TSV（每行：漢字詞,臺羅拼音,華語釋義(選填)）
    if (lines[0] && lines[0].startsWith('[')) {
      const arr = JSON.parse(text);
      arr.forEach((item, i) => {
        const w = (item.w || item.hanji || item.詞目 || '').trim();
        const r = (item.r || item.tailo || item.音讀 || '').trim();
        const m = (item.m || item.meaning || item.釋義 || '').trim();
        if (w && r) parsed.push({ id: i + 1, w, r, m });
      });
      return parsed;
    }
    lines.forEach((line, idx) => {
      if (idx === 0 && /漢字|詞目|hanji/i.test(line)) return; // skip header
      const cols = line.includes('\t') ? line.split('\t') : line.split(',');
      if (cols.length >= 2) {
        const w = cols[0].replace(/^"|"$/g, '').trim();
        const r = cols[1].replace(/^"|"$/g, '').trim();
        const m = (cols[2] || '').replace(/^"|"$/g, '').trim();
        if (w && r) parsed.push({ id: parsed.length + 1, w, r, m });
      }
    });
    return parsed;
  }

  // ---------- 偏好設定 ----------
  function getPrefs() {
    return readJSON(STORAGE_KEYS.prefs, {
      group: 'all',
      sound: true,
      strict: false,
    });
  }
  function savePrefs(patch) {
    const next = { ...getPrefs(), ...patch };
    writeJSON(STORAGE_KEYS.prefs, next);
    return next;
  }

  // ---------- 匯出 / 匯入個人學習資料 ----------
  function exportBackup() {
    return JSON.stringify({
      version: 1,
      exportedAt: new Date().toISOString(),
      mistakes: getMistakes(),
      stars: getStars(),
      history: getHistory(),
      custom: getCustomBank(),
    }, null, 2);
  }
  function importBackup(jsonText) {
    const data = JSON.parse(jsonText);
    if (data.mistakes) writeJSON(STORAGE_KEYS.mistakes, data.mistakes);
    if (data.stars) writeJSON(STORAGE_KEYS.stars, data.stars);
    if (data.history) writeJSON(STORAGE_KEYS.history, data.history);
    if (data.custom) writeJSON(STORAGE_KEYS.custom, data.custom);
  }

  // 取得教育部辭典線上查詢網址
  function sutianSearchUrl(word) {
    const clean = String(word || '').replace(/[「」\s]/g, '');
    return `https://sutian.moe.edu.tw/zh-hant/tshiau/?lui=tai_su&tsha=${encodeURIComponent(clean)}`;
  }

  initFreq();

  global.TaigiStore = {
    BANK_CATALOG,
    EXTERNAL_RESOURCES,
    getQuestionsForBank,
    getBankCount,
    wordEntryToQuestion,
    generateChoices,
    shuffle,
    getMistakes,
    addMistake,
    removeMistake,
    clearMistakes,
    getStars,
    toggleStar,
    isStarred,
    getHistory,
    addHistory,
    clearHistory,
    getCustomBank,
    saveCustomBank,
    parseCustomText,
    getPrefs,
    savePrefs,
    exportBackup,
    importBackup,
    sutianSearchUrl,
  };
})(window);
