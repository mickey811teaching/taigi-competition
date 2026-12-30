/* ==========================================================================
   app.js — 臺灣台語字音字形競賽平臺 主程式邏輯
   ========================================================================== */
(function () {
  'use strict';

  const $ = id => document.getElementById(id);
  const esc = Tailo.esc;

  // ---------- Global UI State ----------
  let currentView = 'home';
  let selectedGroup = TaigiStore.getPrefs().group || 'all';
  let soundOn = TaigiStore.getPrefs().sound !== false;
  let strictMode = Boolean(TaigiStore.getPrefs().strict);

  // Active Practice Session State
  let S = null;
  let timerId = null;
  let audioEl = null;

  // Explorer State
  let expFiltered = [];
  let expPage = 1;
  const EXP_PAGE_SIZE = 50;

  // Print State
  let lastPrintData = null;

  // ---------- Web Audio SFX ----------
  let audioCtx = null;
  function getAudioCtx() {
    if (!audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) audioCtx = new Ctx();
    }
    if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
    return audioCtx;
  }

  function beep(freq, delay, dur, type, vol) {
    const ctx = getAudioCtx();
    if (!ctx) return;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type || 'sine';
    osc.frequency.setValueAtTime(freq, t0);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(vol || 0.2, t0 + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.03);
  }

  function playSfx(kind) {
    if (!soundOn) return;
    try {
      if (kind === 'ok') { beep(880, 0, 0.14, 'sine', 0.22); beep(1318.5, 0.1, 0.26, 'sine', 0.22); }
      else if (kind === 'no') { beep(240, 0, 0.18, 'square', 0.07); beep(180, 0.12, 0.24, 'square', 0.07); }
      else if (kind === 'tick') { beep(1000, 0, 0.05, 'square', 0.05); }
      else if (kind === 'finish') { [523, 659, 784, 1047].forEach((f, i) => beep(f, i * 0.1, 0.22, 'triangle', 0.18)); }
    } catch (e) { /* ignore */ }
  }

  // ---------- Toast ----------
  let toastTimer = null;
  function showToast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2400);
  }

  // ---------- View Navigation ----------
  const ZYZX_VIEWS = new Set(['practice', 'zyzx-banks', 'explorer', 'mistakes', 'print']);

  function switchView(viewName, opts) {
    currentView = viewName;
    const isZyzx = ZYZX_VIEWS.has(viewName);
    document.querySelectorAll('.view').forEach(v => v.classList.toggle('active', v.id === `view-${viewName}`));
    document.querySelectorAll('.nav-btn').forEach(b => {
      const active = b.dataset.navGroup === 'zyzx' ? isZyzx : (b.dataset.view === viewName);
      b.classList.toggle('active', active);
    });
    const subNav = $('zyzxSubNav');
    if (subNav) {
      subNav.classList.toggle('hidden', !isZyzx);
      subNav.querySelectorAll('.subnav-btn').forEach(b => b.classList.toggle('active', b.dataset.view === viewName));
    }
    window.scrollTo(0, 0);

    if (viewName === 'home') renderHome();
    if (viewName === 'zyzx-banks') renderZyzxBanks();
    if (viewName === 'practice' && !S) updateSetupPoolInfo();
    if (viewName === 'explorer') renderExplorer();
    if (viewName === 'mistakes') renderMistakesView();
    if (viewName === 'print' && !lastPrintData) generatePrintSheet(false);
    if (viewName === 'dict') renderDictResults();
    if ((viewName === 'reading' || viewName === 'speech') && window.ReadingSpeech) {
      window.ReadingSpeech.onShow(viewName, opts);
    }
  }

  function updateMistakeBadge() {
    const count = Object.keys(TaigiStore.getMistakes()).length;
    [$('navMistakeBadge'), $('navZyzxBadge')].forEach(badge => {
      if (!badge) return;
      badge.textContent = count;
      badge.classList.toggle('hidden', count === 0);
    });
  }

  // ---------- Populate Bank Dropdowns ----------
  function populateBankSelects() {
    const customCount = TaigiStore.getCustomBank().length;
    const options = [
      { group: '📌 綜合推薦題庫（依參賽組別彙整）', items: [
        { id: 'combo_teacher_social', label: '👩‍🏫 教師組／社會組 全題庫綜合（歷屆全國賽＋千詞＋900例句＋700字＋高階特訓）' },
        { id: 'combo_junior', label: '🎒 國中學生組 全題庫綜合（歷屆學生組＋千詞＋900例句＋700字）' },
        { id: 'combo_all', label: '🌐 全部題庫大集合（跨組別綜合）' },
      ]},
      { group: '🏆 歷屆全國語文競賽官方正式試題（每份 200 題）', items: TaigiStore.BANK_CATALOG.filter(b => b.kind === 'exam').map(b => ({
        id: b.id, label: `${b.name}（200題）`,
      }))},
      { group: '📚 各縣市公告題庫與教育部核心語料', items: TaigiStore.BANK_CATALOG.filter(b => b.kind !== 'exam').map(b => ({
        id: b.id, label: `${b.name}（${TaigiStore.getBankCount(b.id)}詞）`,
      }))},
    ];
    if (customCount > 0) {
      options.push({ group: '📥 我的自訂題庫', items: [{ id: 'custom_bank', label: `自訂匯入題庫（${customCount}詞）` }] });
    }

    const html = options.map(og =>
      `<optgroup label="${esc(og.group)}">${og.items.map(it => `<option value="${esc(it.id)}">${esc(it.label)}</option>`).join('')}</optgroup>`
    ).join('');

    ['selBank', 'expBank', 'printBank'].forEach(selId => {
      const sel = $(selId);
      const prev = sel.value;
      sel.innerHTML = html;
      if (prev && Array.from(sel.options).some(o => o.value === prev)) {
        sel.value = prev;
      } else if (selId === 'selBank') {
        sel.value = 'nat115_teacher_social';
      } else if (selId === 'expBank') {
        sel.value = 'nat115_teacher_social';
      } else if (selId === 'printBank') {
        sel.value = 'nat115_teacher_social';
      }
    });
  }

  // ==================== VIEW 1: HOME ====================
  function renderHome() {
    const meta = window.TAIGI_DATA?.meta || {};
    const mistakesCnt = Object.keys(TaigiStore.getMistakes()).length;
    const history = TaigiStore.getHistory();
    const totalPracticed = history.reduce((sum, r) => sum + (r.total || 0), 0);
    const totalCorrect = history.reduce((sum, r) => sum + (r.correct || 0), 0);
    const avgRate = totalPracticed ? Math.round((totalCorrect / totalPracticed) * 100) + '%' : '—';
    const customCnt = TaigiStore.getCustomBank().length;

    const totalWords =
      (meta.national_exam_questions || 0) +
      (meta.taichung_words || 0) * 2 +
      (meta.ntpc900_words || 0) * 2 +
      (meta.moe700_words || 0) * 2 +
      (meta.extra_words || 0) * 2 +
      (meta.advanced_words || 0) * 2 +
      customCnt * 2;

    const readingList = window.TAIGI_DATA?.reading || [];
    const readingCnt = readingList.length;
    const readingAudioCnt = readingList.filter(a => (a.audioSources && a.audioSources.length) || a.youtubeId).length;
    const speechCnt = (window.TAIGI_DATA?.speechBank || []).length;

    $('homeStatsGrid').innerHTML = `
      <div class="stat-card">
        <div class="stat-label">✍️ 字音字形可練習考點</div>
        <div class="stat-val accent">${totalWords.toLocaleString()}+</div>
        <div class="stat-sub">9 大題庫（含全國賽 ${meta.national_exam_questions || 800} 題・錯題 ${mistakesCnt}）</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">🎙️ 台語朗讀歷屆題庫</div>
        <div class="stat-val teal">${readingCnt} 篇</div>
        <div class="stat-sub">含 ${readingAudioCnt} 篇直連 MP3／影片・自動臺羅／教羅</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">🎤 新版情境式演說</div>
        <div class="stat-val teal">${speechCnt}+ 題</div>
        <div class="stat-sub">114–115 文字題・自動生題・段落架構・模擬稿</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">📖 離線教育部辭典</div>
        <div class="stat-val">${(meta.dict_entries || 24565).toLocaleString()}</div>
        <div class="stat-sub">累積練習 ${totalPracticed.toLocaleString()} 題（正確率 ${avgRate}）</div>
      </div>
    `;

    // Sync group pills across Home & ZYZX Banks
    document.querySelectorAll('#homeGroupPills .pill, #zyzxBankGroupPills .pill').forEach(p => {
      p.classList.toggle('active', p.dataset.group === selectedGroup);
    });
    const tipEl = $('homeGroupTip');
    if (tipEl) {
      tipEl.textContent = selectedGroup === 'all'
        ? '目前顯示全部組別；點選上方組別即可讓三大項目自動對準您的參賽組別'
        : `已鎖定「${selectedGroup}」：點選下方任一競賽入口將自動篩選對應組別題庫`;
    }
    renderZyzxBanks();
  }

  function renderZyzxBanks() {
    document.querySelectorAll('#homeGroupPills .pill, #zyzxBankGroupPills .pill').forEach(p => {
      p.classList.toggle('active', p.dataset.group === selectedGroup);
    });

    const filteredBanks = TaigiStore.BANK_CATALOG.filter(b =>
      selectedGroup === 'all' || b.groups.includes(selectedGroup)
    );

    $('homeBankHeading').textContent = selectedGroup === 'all'
      ? `字音字形公開官方題庫與核心語料（共 ${filteredBanks.length} 大題庫）`
      : `「${selectedGroup}」字音字形推薦必練題庫（共 ${filteredBanks.length} 大題庫）`;

    $('homeBanksGrid').innerHTML = filteredBanks.map(b => {
      const cnt = TaigiStore.getBankCount(b.id);
      const unit = b.kind === 'exam' ? '題（字音100＋字形100）' : '詞（可雙向練字音／字形）';
      const groupTags = b.groups.map(g =>
        `<span class="tag ${g === selectedGroup ? 'tag-red' : ''}">${esc(g)}</span>`
      ).join('');
      return `
        <article class="bank-card">
          <div>
            <div class="bank-card-tags">
              <span class="tag tag-teal">${esc(b.region)}</span>
              ${b.badge ? `<span class="tag tag-gold">${esc(b.badge)}</span>` : ''}
              ${groupTags}
            </div>
            <h3>${esc(b.name)}</h3>
            <p>${esc(b.desc)}</p>
          </div>
          <div class="bank-card-foot">
            <span class="bank-count">${cnt.toLocaleString()} ${unit}</span>
            <div class="inline-row" style="gap:6px;">
              <button class="btn btn-primary btn-sm" data-action="practice" data-bank="${esc(b.id)}">練習</button>
              <button class="btn btn-sm" data-action="explore" data-bank="${esc(b.id)}">瀏覽</button>
              <button class="btn btn-sm" data-action="print" data-bank="${esc(b.id)}">印卷</button>
            </div>
          </div>
        </article>
      `;
    }).join('');
  }

  // ==================== VIEW 2: PRACTICE & EXAM ====================
  function syncToggleButtons() {
    $('btnSoundToggle').textContent = soundOn ? '🔊 音效開' : '🔇 音效關';
    $('btnStrictToggle').textContent = strictMode ? '⚖️ 評分：嚴格原字' : '⚖️ 評分：寬容異體';
  }

  function getSetupOptions() {
    const bankId = $('selBank').value;
    const qMode = $('selQType').value;
    return {
      bankId,
      mode: $('selMode').value,
      qMode,
      count: Math.max(1, parseInt($('inpCount').value, 10) || 20),
      timeSetting: $('selTime').value,
      order: $('selOrder').value,
      pageFrom: Math.max(1, Math.min(25, parseInt($('tcPageFrom').value, 10) || 1)),
      pageTo: Math.max(1, Math.min(25, parseInt($('tcPageTo').value, 10) || 25)),
      onlyVariants: $('chkMoe700Var').checked,
      advCategory: $('selAdvCat').value,
      bothDirections: true,
    };
  }

  function updateSetupPoolInfo() {
    const opts = getSetupOptions();
    $('extraFilterTaichung').classList.toggle('hidden', opts.bankId !== 'tc115_1000');
    $('extraFilterMoe700').classList.toggle('hidden', opts.bankId !== 'moe_700');
    $('extraFilterAdv').classList.toggle('hidden', opts.bankId !== 'moe_advanced');

    const pool = TaigiStore.getQuestionsForBank(opts.bankId, opts);
    const zyCnt = pool.filter(q => q.type === 'ziyin').length;
    const zxCnt = pool.filter(q => q.type === 'zixing').length;
    $('setupPoolInfo').textContent = `目前題池共 ${pool.length.toLocaleString()} 題可用（字音 ${zyCnt.toLocaleString()} 題、字形 ${zxCnt.toLocaleString()} 題）`;
  }

  function startPracticeFromSetup(overrideOpts) {
    const opts = Object.assign(getSetupOptions(), overrideOpts || {});
    let qs;

    if (opts.customQuestions) {
      qs = opts.customQuestions.slice();
    } else {
      const pool = TaigiStore.getQuestionsForBank(opts.bankId, {
        ...opts,
        deterministic: opts.order === 'sequential',
      });
      if (!pool.length) {
        showToast('此題庫條件下沒有可用題目，請調整篩選！');
        return;
      }

      if (opts.qMode === 'mixed') {
        let zy = pool.filter(q => q.type === 'ziyin');
        let zx = pool.filter(q => q.type === 'zixing');
        if (opts.order === 'shuffle') {
          zy = TaigiStore.shuffle(zy);
          zx = TaigiStore.shuffle(zx);
        }
        const half = Math.ceil(opts.count / 2);
        const takeZy = zy.slice(0, half);
        const takeZx = zx.slice(0, opts.count - takeZy.length);
        // 正式模擬考維持「先字音、後字形」順序；特訓模式可交錯或依序
        qs = opts.mode === 'exam' || opts.order === 'sequential'
          ? [...takeZy, ...takeZx]
          : TaigiStore.shuffle([...takeZy, ...takeZx]);
      } else {
        const list = opts.order === 'shuffle' ? TaigiStore.shuffle(pool) : pool;
        qs = list.slice(0, opts.count);
      }
    }

    if (!qs.length) {
      showToast('沒有可用題目！');
      return;
    }

    // Compute timer seconds
    let totalSec = 0;
    if (opts.timeSetting === 'per4.5') totalSec = Math.round(qs.length * 4.5);
    else if (opts.timeSetting === 'per6') totalSec = qs.length * 6;
    else totalSec = parseInt(opts.timeSetting, 10) || 0;

    // Pre-generate choices if choice mode
    if (opts.mode === 'choice') {
      qs = qs.map(q => ({ ...q, choices: TaigiStore.generateChoices(q, qs) }));
    }

    const bankLabel = opts.customLabel || ($('selBank').selectedOptions[0]?.textContent || opts.bankId);

    S = {
      opts,
      bankLabel,
      qs,
      index: 0,
      answers: new Array(qs.length).fill(null), // { input, ok, skipped }
      startedAt: Date.now(),
      totalSec,
      remainSec: totalSec,
      finished: false,
      showingFeedback: false,
    };

    $('practiceSetup').classList.add('hidden');
    $('practiceResult').classList.add('hidden');
    $('practiceArena').classList.remove('hidden');

    // Setup timer
    stopTimer();
    if (S.totalSec > 0) {
      $('arenaTimer').classList.remove('hidden');
      updateTimerDisplay();
      timerId = setInterval(tickTimer, 1000);
    } else {
      $('arenaTimer').classList.add('hidden');
    }

    $('btnFinishExamNow').classList.toggle('hidden', S.opts.mode !== 'exam');
    renderQuestion(0);
  }

  function stopTimer() {
    if (timerId) {
      clearInterval(timerId);
      timerId = null;
    }
  }

  function tickTimer() {
    if (!S || S.finished) return;
    S.remainSec = Math.max(0, S.remainSec - 1);
    updateTimerDisplay();
    if (S.remainSec > 0 && S.remainSec <= 5) playSfx('tick');
    if (S.remainSec <= 0) {
      showToast('⏱ 時間到！系統已自動交卷計分。');
      finishPractice('timeup');
    }
  }

  function formatTime(sec) {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  function updateTimerDisplay() {
    if (!S) return;
    $('arenaTimerText').textContent = formatTime(S.remainSec);
    $('arenaTimer').classList.toggle('low', S.remainSec <= 60);
  }

  function renderQuestion(idx) {
    if (!S) return;
    S.index = idx;
    S.showingFeedback = false;
    const q = S.qs[idx];
    const isZiyin = q.type === 'ziyin';

    $('arenaBankTag').textContent = q.bankLabel || S.bankLabel;
    $('arenaTypeTag').textContent = isZiyin ? '字音（寫臺羅）' : '字形（寫漢字）';
    $('arenaProgressText').textContent = `第 ${idx + 1} / ${S.qs.length} 題`;
    const answeredCount = S.answers.filter(a => a && !a.skipped).length;
    $('arenaProgressBar').style.width = `${Math.round((answeredCount / S.qs.length) * 100)}%`;

    $('arenaInstruction').textContent = isZiyin
      ? '請寫出「」內臺灣台語漢字之臺羅拼音（本調）：'
      : '請依詞彙中「」內之音讀，寫出臺灣台語漢字：';

    const noteParts = [];
    if (q.no) noteParts.push(`原卷第 ${q.no} 題`);
    if (q.page) noteParts.push(`第 ${q.page} 頁`);
    if (q.cat) noteParts.push(q.cat);
    if (q.note) noteParts.push(`※ ${q.note}`);
    $('arenaNoteHint').textContent = noteParts.join(' ・ ');

    const promptEl = $('arenaPrompt');
    promptEl.className = `q-prompt ${isZiyin ? 'han-text' : 'roman-text'}`;
    promptEl.innerHTML = Tailo.renderPromptHTML(q.prompt, !isZiyin);

    // Optional Context Sentence (for NTPC 900 / MOE 700)
    const ctxEl = $('arenaContext');
    if (q.exampleHan && (S.opts.mode !== 'exam')) {
      ctxEl.classList.remove('hidden');
      if (isZiyin) {
        ctxEl.innerHTML = `<strong>語境例句：</strong>${esc(q.exampleHan)}${q.meaning ? ` <span class="muted">（${esc(q.meaning)}）</span>` : ''}`;
      } else {
        ctxEl.innerHTML = q.exampleRom
          ? `<strong>語境例句：</strong><span class="roman-text">${Tailo.romanHTML(q.exampleRom)}</span>`
          : (q.meaning ? `<strong>華語釋義提示：</strong>${esc(q.meaning)}` : '');
      }
      if (!ctxEl.innerHTML.trim()) ctxEl.classList.add('hidden');
    } else if (q.meaning && !isZiyin && S.opts.mode === 'drill' && q.bankId === 'moe_700') {
      ctxEl.classList.remove('hidden');
      ctxEl.innerHTML = `<strong>對應華語提示：</strong>${esc(q.meaning)}`;
    } else {
      ctxEl.classList.add('hidden');
    }

    // Audio button & Star button
    $('btnPlayAudio').classList.toggle('hidden', !q.audio);
    syncStarButton(q);

    // Reset feedback
    $('arenaFeedback').classList.add('hidden');
    $('arenaFeedback').innerHTML = '';

    // Show appropriate input UI
    const mode = S.opts.mode;
    $('arenaTypeArea').classList.toggle('hidden', mode !== 'drill' && mode !== 'exam');
    $('arenaChoiceArea').classList.toggle('hidden', mode !== 'choice');
    $('arenaHandwriteArea').classList.toggle('hidden', mode !== 'handwrite');

    if (mode === 'drill' || mode === 'exam') {
      const inp = $('ansInput');
      const prev = S.answers[idx];
      inp.value = prev && !prev.skipped ? prev.input : '';
      inp.readOnly = false;
      inp.placeholder = isZiyin ? '輸入臺羅拼音（如 tsuah8）' : '輸入臺灣台語漢字';
      $('ansWrap').classList.toggle('mirror', isZiyin);
      $('toneBar').classList.toggle('hidden', !isZiyin);
      $('hanInputTip').classList.toggle('hidden', isZiyin);
      $('btnSubmitAns').classList.remove('hidden');
      $('btnSkipAns').classList.remove('hidden');
      $('btnNextQ').classList.add('hidden');
      syncAnsMirror();
      setTimeout(() => inp.focus(), 10);
    } else if (mode === 'choice') {
      $('btnChoiceNext').classList.add('hidden');
      const grid = $('choicesGrid');
      grid.innerHTML = (q.choices || []).map((ch, ci) => {
        const display = isZiyin ? Tailo.romanHTML(ch) : esc(ch);
        return `<button type="button" class="choice-btn ${isZiyin ? 'roman-text' : 'han-text'}" data-choice="${esc(ch)}"><span class="muted" style="font-size:13px; margin-right:6px;">${ci + 1}.</span>${display}</button>`;
      }).join('');
    } else if (mode === 'handwrite') {
      $('hwStep1').classList.remove('hidden');
      $('hwStep2').classList.add('hidden');
    }

    renderQNav();
  }

  function syncStarButton(q) {
    const starred = TaigiStore.isStarred(q.uid);
    $('btnStarCurrent').textContent = starred ? '★ 已收藏' : '☆ 收藏';
    $('btnStarCurrent').classList.toggle('btn-teal', starred);
  }

  function syncAnsMirror() {
    const inp = $('ansInput');
    const v = inp.value;
    if ($('ansWrap').classList.contains('mirror')) {
      const converted = Tailo.convertDigitsToTones(v, v.length).value;
      $('ansMirror').innerHTML = `<span>${Tailo.romanHTML(converted)}</span>`;
    }
  }

  function evaluateAnswer(q, rawInput) {
    if (q.type === 'ziyin') {
      const converted = Tailo.convertDigitsToTones(rawInput).value.trim();
      return {
        input: converted,
        ok: Tailo.matchRoman(converted, q.answer, strictMode),
      };
    }
    const clean = String(rawInput || '').trim();
    return {
      input: clean,
      ok: Tailo.matchHanzi(clean, q.answer, strictMode),
    };
  }

  function submitCurrentTyping(skip) {
    if (!S || S.finished) return;
    if (S.showingFeedback) {
      advanceNext();
      return;
    }

    const q = S.qs[S.index];
    if (skip) {
      S.answers[S.index] = { input: '', ok: false, skipped: true };
      advanceNext();
      return;
    }

    const inp = $('ansInput');
    if (q.type === 'ziyin') {
      const conv = Tailo.convertDigitsToTones(inp.value, inp.selectionStart);
      inp.value = conv.value;
      syncAnsMirror();
    }
    const val = inp.value.trim();
    if (!val) {
      inp.focus();
      return;
    }

    const res = evaluateAnswer(q, val);
    S.answers[S.index] = { input: res.input, ok: res.ok, skipped: false };

    if (!res.ok) {
      TaigiStore.addMistake(q, res.input);
      updateMistakeBadge();
    }

    if (S.opts.mode === 'exam') {
      // 全真模擬考模式：不立即洩漏答案，直接進下一題
      renderQNav();
      advanceNext();
      return;
    }

    // 即時特訓模式：顯示詳細解說
    playSfx(res.ok ? 'ok' : 'no');
    showInstantFeedback(q, res.input, res.ok);
    inp.readOnly = true;
    $('btnSubmitAns').classList.add('hidden');
    $('btnSkipAns').classList.add('hidden');
    $('btnNextQ').classList.remove('hidden');
    S.showingFeedback = true;
    renderQNav();
  }

  function showInstantFeedback(q, userInput, ok) {
    const isZiyin = q.type === 'ziyin';
    const ansDisp = isZiyin
      ? `<span class="roman-text" style="font-size:22px; font-weight:700;">${Tailo.romanHTML(q.answer)}</span>`
      : `<span class="han-text" style="font-size:24px; font-weight:700;">${esc(q.answer)}</span>`;

    const details = [];
    if (q.word && q.fullReading) {
      details.push(`完整詞彙：<strong>${esc(q.word)}</strong>（<span class="roman-text">${Tailo.romanHTML(q.fullReading)}</span>）`);
    } else if (q.word) {
      details.push(`詞彙：<strong>${esc(q.word)}</strong>`);
    }
    if (q.meaning) details.push(`華語釋義：${esc(q.meaning)}`);
    if (q.variant) details.push(`常見異用字（非推薦）：${esc(q.variant)}`);
    if (q.exampleHan) details.push(`例句：${esc(q.exampleHan)}${q.exampleRom ? ` <span class="roman-text muted">(${Tailo.romanHTML(q.exampleRom)})</span>` : ''}`);
    if (q.note) details.push(`官方註記：${esc(q.note)}`);

    const sutianLink = q.sutianUrl || TaigiStore.sutianSearchUrl(q.word || q.target);
    const fb = $('arenaFeedback');
    fb.className = `feedback-box ${ok ? 'ok' : 'no'}`;
    fb.innerHTML = `
      <div class="feedback-title">${ok ? '✓ 答對了！' : '✕ 答錯了（已自動收入錯題本）'}</div>
      <div style="margin-bottom:6px;">
        標準答案：${ansDisp}
        ${!ok && userInput ? `　｜　你的作答：<span class="${isZiyin ? 'roman-text' : ''}">${isZiyin ? Tailo.romanHTML(userInput) : esc(userInput)}</span>` : ''}
      </div>
      ${details.length ? `<div class="muted" style="color:var(--ink-2); line-height:1.7;">${details.join('<br>')}</div>` : ''}
      <div class="inline-row" style="margin-top:8px;">
        <a class="btn btn-sm" href="${esc(sutianLink)}" target="_blank" rel="noopener">📖 查教育部辭典</a>
        ${q.audio ? `<button type="button" class="btn btn-sm" onclick="window.__playCurAudio()">🔊 播放官方發音</button>` : ''}
      </div>
    `;
    fb.classList.remove('hidden');
  }

  function advanceNext() {
    if (!S || S.finished) return;
    // 找下一個尚未作答的題目（優先往後找）
    for (let i = S.index + 1; i < S.qs.length; i++) {
      if (!S.answers[i]) {
        renderQuestion(i);
        return;
      }
    }
    // 再找跳過或前面未答的
    const firstUnanswered = S.answers.findIndex(a => !a || a.skipped);
    if (firstUnanswered >= 0 && S.opts.mode !== 'exam') {
      if (S.answers[firstUnanswered]?.skipped && S.index !== firstUnanswered) {
        renderQuestion(firstUnanswered);
        return;
      }
    }
    if (S.opts.mode === 'exam') {
      if (S.index + 1 < S.qs.length) {
        renderQuestion(S.index + 1);
      } else {
        showToast('已到最後一題，可點擊上方題號檢查或按「交卷計分」！');
      }
      return;
    }
    finishPractice('done');
  }

  function renderQNav() {
    if (!S) return;
    const answered = S.answers.filter(a => a && !a.skipped).length;
    const skipped = S.answers.filter(a => a && a.skipped).length;
    $('arenaLiveStat').textContent = `已作答 ${answered} 題・跳過 ${skipped} 題・未答 ${S.qs.length - answered - skipped} 題`;

    $('arenaQNavGrid').innerHTML = S.qs.map((_, i) => {
      const a = S.answers[i];
      let cls = 'qnav-btn';
      if (i === S.index) cls += ' cur';
      else if (a && !a.skipped) cls += ' done';
      else if (a && a.skipped) cls += ' skipped';
      return `<button type="button" class="${cls}" data-goto="${i}">${i + 1}</button>`;
    }).join('');
  }

  function finishPractice(reason) {
    if (!S || S.finished) return;
    S.finished = true;
    stopTimer();
    playSfx('finish');

    const total = S.qs.length;
    let correct = 0;
    const wrongList = [];

    S.qs.forEach((q, i) => {
      const a = S.answers[i];
      if (a && a.ok) {
        correct++;
      } else {
        wrongList.push(q);
        // 模擬考模式交卷時補收錄錯題
        if (S.opts.mode === 'exam') {
          TaigiStore.addMistake(q, a ? a.input : '（未作答）');
        }
      }
    });
    updateMistakeBadge();

    const score = Math.round((correct / total) * 1000) / 10; // 200題每題0.5分精準顯示
    const usedSec = Math.round((Date.now() - S.startedAt) / 1000);

    TaigiStore.addHistory({
      date: new Date().toLocaleString('zh-TW', { hour12: false }),
      bank: S.bankLabel,
      mode: S.opts.mode,
      qMode: S.opts.qMode,
      correct,
      total,
      score,
      usedSec,
    });

    $('practiceArena').classList.add('hidden');
    $('practiceResult').classList.remove('hidden');

    $('resScore').textContent = score;
    const reasonText = reason === 'timeup' ? '（時間到自動交卷）' : (reason === 'quit' ? '（提前結束）' : '');
    $('resTitle').textContent = `測驗完成！${reasonText}`;
    $('resMeta').textContent = `${S.bankLabel} ｜ 答對 ${correct} / ${total} 題（正確率 ${Math.round((correct / total) * 100)}%）｜ 用時 ${formatTime(usedSec)}`;
    $('btnResRetryWrong').classList.toggle('hidden', wrongList.length === 0);
    $('chkResOnlyWrong').checked = false;

    renderResultTable();
  }

  function renderResultTable() {
    if (!S) return;
    const onlyWrong = $('chkResOnlyWrong').checked;
    const rows = S.qs.map((q, i) => ({ q, i, a: S.answers[i] }))
      .filter(x => !onlyWrong || !(x.a && x.a.ok));

    $('resTableBody').innerHTML = rows.map(({ q, i, a }) => {
      const isZiyin = q.type === 'ziyin';
      const ok = Boolean(a && a.ok);
      const yours = !a || a.skipped || !a.input
        ? '<span class="muted">（未作答）</span>'
        : (isZiyin ? `<span class="roman-text">${Tailo.romanHTML(a.input)}</span>` : esc(a.input));
      const ans = isZiyin ? `<span class="roman-text">${Tailo.romanHTML(q.answer)}</span>` : esc(q.answer);
      const promptHtml = Tailo.renderPromptHTML(q.prompt, !isZiyin);
      const link = q.sutianUrl || TaigiStore.sutianSearchUrl(q.word || q.target);
      return `
        <tr>
          <td>${i + 1}</td>
          <td><span class="tag ${isZiyin ? 'tag-teal' : 'tag-gold'}">${isZiyin ? '字音' : '字形'}</span></td>
          <td class="${isZiyin ? 'han-text' : 'roman-text'}" style="font-size:17px;">${promptHtml}</td>
          <td style="color:${ok ? 'var(--good)' : 'var(--bad)'}; font-weight:600;">${yours}</td>
          <td style="font-weight:700; font-size:17px;">${ans}</td>
          <td>
            <div style="font-size:13.5px;">${esc(q.meaning || '')}</div>
            <a href="${esc(link)}" target="_blank" rel="noopener" style="font-size:12.5px;">查教典 ↗</a>
          </td>
          <td style="font-size:18px; font-weight:800; color:${ok ? 'var(--good)' : 'var(--bad)'};">${ok ? '○' : '✕'}</td>
        </tr>
      `;
    }).join('');
  }

  // ==================== VIEW 3: QUESTION BANK EXPLORER ====================
  function renderExplorer() {
    const bankId = $('expBank').value;
    const typeFilter = $('expType').value;
    const query = $('expSearch').value.trim();
    const maskOn = $('chkMaskAns').checked;

    const qMode = typeFilter === 'all' ? 'mixed' : typeFilter;
    let list = TaigiStore.getQuestionsForBank(bankId, {
      qMode,
      deterministic: true,
      bothDirections: typeFilter === 'all',
    });

    if (query) {
      const qLow = query.toLowerCase();
      const qStrip = Tailo.stripTones(query);
      list = list.filter(item => {
        const hay = `${item.prompt} ${item.answer} ${item.word || ''} ${item.fullReading || ''} ${item.meaning || ''} ${item.exampleHan || ''} ${item.variant || ''}`;
        return hay.toLowerCase().includes(qLow) || Tailo.stripTones(hay).includes(qStrip);
      });
    }

    expFiltered = list;
    const totalPages = Math.max(1, Math.ceil(list.length / EXP_PAGE_SIZE));
    if (expPage > totalPages) expPage = totalPages;

    $('expSummary').textContent = `共找到 ${list.length.toLocaleString()} 題（第 ${expPage} / ${totalPages} 頁）`;
    const slice = list.slice((expPage - 1) * EXP_PAGE_SIZE, expPage * EXP_PAGE_SIZE);

    const stars = TaigiStore.getStars();
    $('expTableBody').innerHTML = slice.map((q, idx) => {
      const globalIdx = (expPage - 1) * EXP_PAGE_SIZE + idx + 1;
      const isZiyin = q.type === 'ziyin';
      const promptHtml = Tailo.renderPromptHTML(q.prompt, !isZiyin);
      const ansHtml = isZiyin ? `<span class="roman-text">${Tailo.romanHTML(q.answer)}</span>` : esc(q.answer);
      const starred = Boolean(stars[q.uid]);
      const metaLines = [];
      if (q.word && q.fullReading) metaLines.push(`<strong>${esc(q.word)}</strong> <span class="roman-text muted">${Tailo.romanHTML(q.fullReading)}</span>`);
      if (q.meaning) metaLines.push(esc(q.meaning));
      if (q.variant) metaLines.push(`<span class="tag tag-gold">異用字：${esc(q.variant)}</span>`);
      if (q.exampleHan) metaLines.push(`<span class="muted">例：${esc(q.exampleHan)}</span>`);
      if (q.note) metaLines.push(`<span class="tag tag-red">${esc(q.note)}</span>`);
      const sutianUrl = q.sutianUrl || TaigiStore.sutianSearchUrl(q.word || q.target);

      return `
        <tr>
          <td class="muted">${q.no || globalIdx}</td>
          <td>
            <span class="tag ${isZiyin ? 'tag-teal' : 'tag-gold'}">${isZiyin ? '字音' : '字形'}</span>
            ${q.page ? `<span class="muted" style="font-size:12px;">p.${q.page}</span>` : ''}
            ${q.cat ? `<span class="tag">${esc(q.cat)}</span>` : ''}
          </td>
          <td class="${isZiyin ? 'han-text' : 'roman-text'}" style="font-size:18px;">${promptHtml}</td>
          <td style="font-size:18px; font-weight:700;">
            <span class="mask-cell ${maskOn ? 'masked' : ''}" data-mask-toggle="1">${ansHtml}</span>
          </td>
          <td style="font-size:13.5px; line-height:1.55;">${metaLines.join('<br>')}</td>
          <td>
            <div class="inline-row" style="gap:5px;">
              <button type="button" class="btn btn-sm ${starred ? 'btn-teal' : ''}" data-exp-star="${idx}" title="收藏">${starred ? '★' : '☆'}</button>
              <a class="btn btn-sm" href="${esc(sutianUrl)}" target="_blank" rel="noopener" title="查教育部辭典">辭典</a>
            </div>
          </td>
        </tr>
      `;
    }).join('') || `<tr><td colspan="6" style="text-align:center; padding:28px;" class="muted">查無符合條件的題目。</td></tr>`;

    $('expPagination').innerHTML = `
      <span class="muted">顯示第 ${list.length ? (expPage - 1) * EXP_PAGE_SIZE + 1 : 0} – ${Math.min(expPage * EXP_PAGE_SIZE, list.length)} 筆，共 ${list.length.toLocaleString()} 筆</span>
      <div class="inline-row">
        <button class="btn btn-sm" id="btnExpPrev" ${expPage <= 1 ? 'disabled' : ''}>← 上一頁</button>
        <span style="font-size:14px; font-weight:600;">${expPage} / ${totalPages}</span>
        <button class="btn btn-sm" id="btnExpNext" ${expPage >= totalPages ? 'disabled' : ''}>下一頁 →</button>
      </div>
    `;
    $('btnExpPrev').onclick = () => { if (expPage > 1) { expPage--; renderExplorer(); window.scrollTo(0, 0); } };
    $('btnExpNext').onclick = () => { if (expPage < totalPages) { expPage++; renderExplorer(); window.scrollTo(0, 0); } };

    $('customCountLabel').textContent = `目前已匯入自訂詞條：${TaigiStore.getCustomBank().length} 筆`;
  }

  // ==================== VIEW 4: MISTAKES / STARS / HISTORY ====================
  function renderMistakesView() {
    const mistakesObj = TaigiStore.getMistakes();
    const mistakes = Object.values(mistakesObj).sort((a, b) => b.updatedAt - a.updatedAt);
    const stars = Object.values(TaigiStore.getStars()).sort((a, b) => b.savedAt - a.savedAt);
    const history = TaigiStore.getHistory();

    $('cntMistakes').textContent = mistakes.length;
    $('cntStars').textContent = stars.length;
    $('cntHistory').textContent = history.length;

    // Mistakes Table
    $('mistakesEmpty').classList.toggle('hidden', mistakes.length > 0);
    $('mistakesTable').classList.toggle('hidden', mistakes.length === 0);
    $('mistakesTbody').innerHTML = mistakes.map(({ q, count, lastWrong }) => {
      const isZiyin = q.type === 'ziyin';
      return `
        <tr>
          <td>
            <span class="tag ${isZiyin ? 'tag-teal' : 'tag-gold'}">${isZiyin ? '字音' : '字形'}</span>
            <div class="muted" style="font-size:12px;">${esc(q.bankLabel || '')}</div>
          </td>
          <td class="${isZiyin ? 'han-text' : 'roman-text'}" style="font-size:18px;">${Tailo.renderPromptHTML(q.prompt, !isZiyin)}</td>
          <td style="font-weight:700; font-size:17px;">${isZiyin ? `<span class="roman-text">${Tailo.romanHTML(q.answer)}</span>` : esc(q.answer)}</td>
          <td style="color:var(--bad);">${isZiyin ? `<span class="roman-text">${Tailo.romanHTML(lastWrong)}</span>` : esc(lastWrong)}</td>
          <td><span class="tag tag-red">${count} 次</span></td>
          <td>
            <button type="button" class="btn btn-sm" data-del-mistake="${esc(q.uid)}">移除</button>
          </td>
        </tr>
      `;
    }).join('');

    // Stars Table
    $('starsEmpty').classList.toggle('hidden', stars.length > 0);
    $('starsTable').classList.toggle('hidden', stars.length === 0);
    $('starsTbody').innerHTML = stars.map(({ q }) => {
      const isZiyin = q.type === 'ziyin';
      return `
        <tr>
          <td>
            <span class="tag ${isZiyin ? 'tag-teal' : 'tag-gold'}">${isZiyin ? '字音' : '字形'}</span>
            <div class="muted" style="font-size:12px;">${esc(q.bankLabel || '')}</div>
          </td>
          <td class="${isZiyin ? 'han-text' : 'roman-text'}" style="font-size:18px;">${Tailo.renderPromptHTML(q.prompt, !isZiyin)}</td>
          <td style="font-weight:700; font-size:17px;">${isZiyin ? `<span class="roman-text">${Tailo.romanHTML(q.answer)}</span>` : esc(q.answer)}</td>
          <td class="muted">${esc(q.meaning || '')}</td>
          <td><button type="button" class="btn btn-sm" data-del-star="${esc(q.uid)}">取消收藏</button></td>
        </tr>
      `;
    }).join('');

    // History Table
    $('historyEmpty').classList.toggle('hidden', history.length > 0);
    $('historyTable').classList.toggle('hidden', history.length === 0);
    const modeNames = { drill: '即時特訓', exam: '全真模擬考', choice: '四選一', handwrite: '手寫自評' };
    const qModeNames = { mixed: '混合', ziyin: '字音', zixing: '字形' };
    if (history.length) {
      const avg = Math.round(history.reduce((s, r) => s + r.score, 0) / history.length * 10) / 10;
      const best = Math.max(...history.map(r => r.score));
      $('historyStatsLine').textContent = `累計 ${history.length} 局 ｜ 平均分數 ${avg} 分 ｜ 最高紀錄 ${best} 分`;
    } else {
      $('historyStatsLine').textContent = '';
    }
    $('historyTbody').innerHTML = history.map(r => `
      <tr>
        <td class="muted" style="font-size:13px;">${esc(r.date)}</td>
        <td>${esc(r.bank)}</td>
        <td><span class="tag">${esc(modeNames[r.mode] || r.mode)}</span> <span class="tag tag-teal">${esc(qModeNames[r.qMode] || r.qMode)}</span></td>
        <td>${r.correct} / ${r.total}</td>
        <td><strong style="color:var(--primary); font-size:17px;">${r.score}</strong></td>
        <td class="muted">${formatTime(r.usedSec || 0)}</td>
      </tr>
    `).join('');
  }

  // ==================== VIEW 5: PRINTABLE A4 EXAM SHEET ====================
  function generatePrintSheet(sequential) {
    const bankId = $('printBank').value;
    const groupLabel = $('printGroupLabel').value;
    const perPart = parseInt($('printSize').value, 10) || 100;
    const sheetMode = $('printSheetMode').value;

    let zy = TaigiStore.getQuestionsForBank(bankId, { qMode: 'ziyin', deterministic: sequential });
    let zx = TaigiStore.getQuestionsForBank(bankId, { qMode: 'zixing', deterministic: sequential });

    if (!sequential) {
      zy = TaigiStore.shuffle(zy);
      zx = TaigiStore.shuffle(zx);
    }
    zy = zy.slice(0, perPart);
    zx = zx.slice(0, perPart);

    const bankTitle = $('printBank').selectedOptions[0]?.textContent.replace(/（.*?）$/, '') || '臺灣台語字音字形';
    lastPrintData = { bankTitle, groupLabel, zy, zx, perPart };
    renderPrintSheet(sheetMode);
  }

  function buildTwoColTable(items, isZiyin, showAnswers) {
    const half = Math.ceil(items.length / 2);
    const left = items.slice(0, half);
    const right = items.slice(half);

    const renderCol = (arr, startNo) => `
      <table class="exam-sheet-table">
        <thead>
          <tr>
            <th class="col-no">題號</th>
            <th>${isZiyin ? '漢字' : '臺羅拼音'}</th>
            <th class="col-ans">${isZiyin ? '臺羅拼音' : '漢字'}</th>
          </tr>
        </thead>
        <tbody>
          ${arr.map((q, idx) => `
            <tr>
              <td class="col-no">${startNo + idx}</td>
              <td class="col-prompt ${isZiyin ? 'han-text' : 'roman-text'}">${Tailo.renderPromptHTML(q.prompt, !isZiyin)}</td>
              <td class="col-ans ${isZiyin ? 'roman-text' : 'han-text'}" style="font-weight:${showAnswers ? '700' : '400'};">
                ${showAnswers ? (isZiyin ? Tailo.romanHTML(q.answer) : esc(q.answer)) : ''}
              </td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    `;

    return `<div class="sheet-columns">${renderCol(left, 1)}${right.length ? renderCol(right, half + 1) : ''}</div>`;
  }

  function renderPrintSheet(sheetMode) {
    if (!lastPrintData) return;
    const { bankTitle, groupLabel, zy, zx } = lastPrintData;
    const total = zy.length + zx.length;
    const minutes = Math.max(5, Math.round((total / 200) * 15));

    const buildSheet = (isAnswer) => `
      <div class="${isAnswer && sheetMode === 'both' ? 'print-page-break' : ''}">
        <div class="sheet-title">臺灣台語字音字形模擬試卷${isAnswer ? '【標準解答卷】' : '【試題卷】'}</div>
        <div class="sheet-subtitle">${esc(groupLabel)} ｜ 來源：${esc(bankTitle)} ｜ 共 ${total} 題（限時 ${minutes} 分鐘，每題 ${(100 / total).toFixed(2).replace(/\.00$/, '')} 分）</div>
        ${!isAnswer ? '<div style="text-align:center; font-size:13.5px; margin-bottom:10px;">姓名：__________________　日期：______ 年 ____ 月 ____ 日　得分：________</div>' : ''}
        <div class="sheet-section-title">一、請寫出「」內臺灣台語漢字之臺羅拼音（共 ${zy.length} 題）</div>
        ${buildTwoColTable(zy, true, isAnswer)}
        <div class="sheet-section-title print-page-break">二、請依下列詞彙中「」內之音讀，寫出臺灣台語漢字（共 ${zx.length} 題）</div>
        ${buildTwoColTable(zx, false, isAnswer)}
      </div>
    `;

    let html = '';
    if (sheetMode === 'blank' || sheetMode === 'both') html += buildSheet(false);
    if (sheetMode === 'answer' || sheetMode === 'both') html += buildSheet(true);
    $('printSheetContainer').innerHTML = html;
  }

  // ==================== VIEW 6: OFFLINE DICTIONARY & RESOURCES ====================
  function renderDictResults() {
    const dict = window.TAIGI_DATA?.dict || [];
    const q = $('dictSearch').value.trim();
    let matches = [];

    if (!q) {
      matches = dict.slice(0, 60);
      $('dictStat').textContent = `共 ${dict.length.toLocaleString()} 筆官方詞條，請輸入關鍵字即時查詢（下方預覽前 60 筆）。`;
    } else {
      const qLow = q.toLowerCase();
      const qStrip = Tailo.stripTones(q);
      const exact = [];
      const partial = [];
      for (let i = 0; i < dict.length; i++) {
        const entry = dict[i]; // [w, r, alt, m]
        if (entry[0] === q || entry[1].toLowerCase() === qLow) {
          exact.push(entry);
        } else if (
          entry[0].includes(q) ||
          entry[1].toLowerCase().includes(qLow) ||
          Tailo.stripTones(entry[1]).includes(qStrip) ||
          (entry[2] && Tailo.stripTones(entry[2]).includes(qStrip)) ||
          (entry[3] && entry[3].includes(q))
        ) {
          partial.push(entry);
        }
        if (exact.length + partial.length >= 120) break;
      }
      matches = [...exact, ...partial].slice(0, 80);
      $('dictStat').textContent = `找到 ${matches.length}${matches.length >= 80 ? '+' : ''} 筆相關詞條`;
    }

    $('dictTbody').innerHTML = matches.map(([w, r, alt, m]) => `
      <tr>
        <td class="han-text" style="font-size:18px; font-weight:700;">${esc(w)}</td>
        <td class="roman-text" style="font-size:16.5px; color:var(--teal); font-weight:600;">${Tailo.romanHTML(r)}</td>
        <td class="roman-text muted">${alt ? Tailo.romanHTML(alt) : '—'}</td>
        <td style="font-size:14px;">${esc(m || '—')}</td>
        <td><a class="btn btn-sm" href="${esc(TaigiStore.sutianSearchUrl(w))}" target="_blank" rel="noopener">教典 ↗</a></td>
      </tr>
    `).join('') || `<tr><td colspan="5" style="text-align:center; padding:24px;" class="muted">查無「${esc(q)}」相關詞條，請嘗試其他漢字、無調號拼音或華語詞彙。</td></tr>`;
  }

  function renderExternalResources() {
    $('externalResourcesTbody').innerHTML = TaigiStore.EXTERNAL_RESOURCES.map(r => `
      <tr>
        <td><strong>${esc(r.name)}</strong></td>
        <td><span class="tag tag-teal">${esc(r.category)}</span></td>
        <td class="muted">${esc(r.desc)}</td>
        <td><a class="btn btn-sm" href="${esc(r.url)}" target="_blank" rel="noopener">前往 ↗</a></td>
      </tr>
    `).join('');
  }

  // ---------- Audio Playback Helper ----------
  function playCurrentAudio() {
    if (!S) return;
    const q = S.qs[S.index];
    if (!q || !q.audio) {
      showToast('此題暫無直接音檔，請點擊「查教典」聽取發音。');
      return;
    }
    if (!audioEl) audioEl = new Audio();
    audioEl.src = q.audio;
    audioEl.play().catch(() => showToast('發音載入失敗，請檢查網路連線或至教育部辭典收聽。'));
  }
  window.__playCurAudio = playCurrentAudio;

  // ---------- Event Bindings ----------
  function bindEvents() {
    // Top nav
    document.querySelectorAll('.nav-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        if (S && !S.finished && currentView === 'practice' && btn.dataset.view !== 'practice') {
          if (!confirm('練習進行中，確定要離開目前測驗畫面嗎？')) return;
          stopTimer();
          S = null;
          $('practiceArena').classList.add('hidden');
          $('practiceResult').classList.add('hidden');
          $('practiceSetup').classList.remove('hidden');
        }
        switchView(btn.dataset.view);
      });
    });
    $('brandHome').addEventListener('click', () => switchView('home'));

    // Home Group Pills
    $('homeGroupPills').addEventListener('click', e => {
      const btn = e.target.closest('.pill');
      if (!btn) return;
      selectedGroup = btn.dataset.group;
      TaigiStore.savePrefs({ group: selectedGroup });
      renderHome();
    });

    // Home Quick Actions
    $('heroOfficialSim').addEventListener('click', () => {
      const bank = selectedGroup === '國中學生組' ? 'nat114_student' : 'nat115_teacher_social';
      $('selBank').value = bank;
      $('selMode').value = 'exam';
      $('selQType').value = 'mixed';
      $('inpCount').value = 200;
      $('selTime').value = '900';
      $('selOrder').value = 'sequential';
      switchView('practice');
      startPracticeFromSetup();
    });

    $('heroQuickDrill').addEventListener('click', () => {
      const bank = selectedGroup === '國中學生組'
        ? 'combo_junior'
        : (selectedGroup === '教師組' || selectedGroup === '社會組' ? 'combo_teacher_social' : 'combo_all');
      $('selBank').value = bank;
      $('selMode').value = 'drill';
      $('selQType').value = 'mixed';
      $('inpCount').value = 20;
      $('selTime').value = '0';
      $('selOrder').value = 'shuffle';
      switchView('practice');
      startPracticeFromSetup();
    });

    $('heroMistakeDrill').addEventListener('click', () => {
      const mistakes = Object.values(TaigiStore.getMistakes()).map(m => m.q);
      if (!mistakes.length) {
        showToast('目前錯題本是空的！先做一回練習吧。');
        switchView('practice');
        return;
      }
      switchView('practice');
      startPracticeFromSetup({
        mode: 'drill',
        timeSetting: '0',
        customQuestions: TaigiStore.shuffle(mistakes),
        customLabel: `📕 錯題本弱點強化（共 ${mistakes.length} 題）`,
      });
    });

    // Subnav inside 字音字形
    $('zyzxSubNav').addEventListener('click', e => {
      const btn = e.target.closest('.subnav-btn');
      if (!btn) return;
      switchView(btn.dataset.view);
    });

    // ZYZX Banks Group Pills
    $('zyzxBankGroupPills').addEventListener('click', e => {
      const pill = e.target.closest('.pill');
      if (!pill) return;
      selectedGroup = pill.dataset.group;
      TaigiStore.savePrefs({ group: selectedGroup });
      renderZyzxBanks();
    });

    $('heroZyzxBanks').addEventListener('click', () => {
      switchView('zyzx-banks');
    });

    $('heroGoReading').addEventListener('click', () => {
      switchView('reading', { group: selectedGroup });
    });

    $('heroGoReadingAudio').addEventListener('click', () => {
      switchView('reading', { group: selectedGroup, onlyAudio: true });
    });

    $('heroGoReadingCustom').addEventListener('click', () => {
      switchView('reading', { subMode: 'custom' });
    });

    $('heroGoSpeech').addEventListener('click', () => {
      switchView('speech', { group: selectedGroup });
    });

    $('heroGoSpeechGen').addEventListener('click', () => {
      switchView('speech', { group: selectedGroup, autoGen: true });
    });

    $('heroGoSpeechCustom').addEventListener('click', () => {
      switchView('speech', { group: selectedGroup, openCustom: true });
    });

    $('heroGoDict').addEventListener('click', () => {
      switchView('dict');
    });

    $('heroPrintSheet').addEventListener('click', () => {
      $('printBank').value = selectedGroup === '國中學生組' ? 'nat114_student' : 'nat115_teacher_social';
      $('printGroupLabel').value = selectedGroup === '國中學生組' ? '【國中學生組】' : '【教師、社會組】';
      switchView('print');
      generatePrintSheet(true);
    });

    // Home Bank Card Buttons
    $('homeBanksGrid').addEventListener('click', e => {
      const btn = e.target.closest('button[data-action]');
      if (!btn) return;
      const { action, bank } = btn.dataset;
      if (action === 'practice') {
        $('selBank').value = bank;
        $('selMode').value = 'drill';
        $('inpCount').value = bank.startsWith('nat') ? 50 : 20;
        switchView('practice');
        updateSetupPoolInfo();
      } else if (action === 'explore') {
        $('expBank').value = bank;
        $('expSearch').value = '';
        expPage = 1;
        switchView('explorer');
      } else if (action === 'print') {
        $('printBank').value = bank;
        switchView('print');
        generatePrintSheet(bank.startsWith('nat'));
      }
    });

    // Practice Setup controls
    ['selBank', 'selQType', 'tcPageFrom', 'tcPageTo', 'chkMoe700Var', 'selAdvCat'].forEach(id => {
      $(id).addEventListener('change', updateSetupPoolInfo);
    });
    document.querySelectorAll('[data-preset-count]').forEach(b => {
      b.addEventListener('click', () => { $('inpCount').value = b.dataset.presetCount; });
    });
    $('btnSoundToggle').addEventListener('click', () => {
      soundOn = !soundOn;
      TaigiStore.savePrefs({ sound: soundOn });
      syncToggleButtons();
      if (soundOn) playSfx('ok');
    });
    $('btnStrictToggle').addEventListener('click', () => {
      strictMode = !strictMode;
      TaigiStore.savePrefs({ strict: strictMode });
      syncToggleButtons();
      showToast(strictMode ? '已切換為「嚴格原字模式」' : '已切換為「寬容異體模式」');
    });
    $('btnStartPractice').addEventListener('click', () => startPracticeFromSetup());

    // Practice Arena Inputs
    const ansInput = $('ansInput');
    ansInput.addEventListener('input', e => {
      if (!e.isComposing && $('ansWrap').classList.contains('mirror')) {
        const conv = Tailo.convertDigitsToTones(ansInput.value, ansInput.selectionStart);
        if (conv.value !== ansInput.value) {
          ansInput.value = conv.value;
          try { ansInput.setSelectionRange(conv.cursor, conv.cursor); } catch (err) { /* ignore */ }
        }
      }
      syncAnsMirror();
    });
    ansInput.addEventListener('compositionend', () => {
      setTimeout(() => {
        if ($('ansWrap').classList.contains('mirror')) {
          const conv = Tailo.convertDigitsToTones(ansInput.value, ansInput.selectionStart);
          if (conv.value !== ansInput.value) {
            ansInput.value = conv.value;
            try { ansInput.setSelectionRange(conv.cursor, conv.cursor); } catch (err) { /* ignore */ }
          }
        }
        syncAnsMirror();
      }, 0);
    });
    ansInput.addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) {
        e.preventDefault();
        submitCurrentTyping(false);
      }
    });

    // Global Enter when showing feedback (even if input is blurred) & 1-4 for choice mode
    document.addEventListener('keydown', e => {
      if (currentView !== 'practice' || !S || S.finished) return;
      if (S.opts.mode === 'choice' && !S.showingFeedback && ['1', '2', '3', '4'].includes(e.key)) {
        const btn = $('choicesGrid').querySelectorAll('.choice-btn')[parseInt(e.key, 10) - 1];
        if (btn && !btn.disabled) btn.click();
      } else if (e.key === 'Enter' && S.showingFeedback && document.activeElement !== ansInput) {
        e.preventDefault();
        advanceNext();
      }
    });

    // Tone buttons
    document.querySelectorAll('#toneBar .tone-btn').forEach(btn => {
      const mark = btn.dataset.mark;
      const num = btn.textContent.trim().split(/\s+/)[0];
      btn.innerHTML = `${num} <b>${Tailo.romanHTML('a' + mark)}</b>`;
      btn.addEventListener('mousedown', e => e.preventDefault());
      btn.addEventListener('click', () => {
        if (ansInput.readOnly) return;
        const res = Tailo.applyToneAtCursor(ansInput.value, ansInput.selectionStart ?? ansInput.value.length, mark);
        if (res) {
          ansInput.value = res.value;
          try { ansInput.setSelectionRange(res.cursor, res.cursor); } catch (err) { /* ignore */ }
          syncAnsMirror();
        }
        ansInput.focus();
      });
    });

    $('btnSubmitAns').addEventListener('click', () => submitCurrentTyping(false));
    $('btnSkipAns').addEventListener('click', () => submitCurrentTyping(true));
    $('btnNextQ').addEventListener('click', () => advanceNext());
    $('btnPlayAudio').addEventListener('click', playCurrentAudio);

    // Star current question
    $('btnStarCurrent').addEventListener('click', () => {
      if (!S) return;
      const q = S.qs[S.index];
      const nowStarred = TaigiStore.toggleStar(q);
      syncStarButton(q);
      showToast(nowStarred ? '★ 已加入星號收藏' : '已取消收藏');
    });

    // Choice mode click
    $('choicesGrid').addEventListener('click', e => {
      const btn = e.target.closest('.choice-btn');
      if (!btn || btn.disabled || !S || S.showingFeedback) return;
      const q = S.qs[S.index];
      const chosen = btn.dataset.choice;
      const res = evaluateAnswer(q, chosen);
      S.answers[S.index] = { input: chosen, ok: res.ok, skipped: false };
      if (!res.ok) {
        TaigiStore.addMistake(q, chosen);
        updateMistakeBadge();
      }
      playSfx(res.ok ? 'ok' : 'no');
      $('choicesGrid').querySelectorAll('.choice-btn').forEach(b => {
        b.disabled = true;
        const isCorrectBtn = evaluateAnswer(q, b.dataset.choice).ok;
        if (isCorrectBtn) b.classList.add('correct');
        else if (b === btn && !res.ok) b.classList.add('wrong');
      });
      showInstantFeedback(q, chosen, res.ok);
      $('btnChoiceNext').classList.remove('hidden');
      S.showingFeedback = true;
      renderQNav();
    });
    $('btnChoiceNext').addEventListener('click', () => advanceNext());

    // Handwriting self-check mode
    $('btnHwReveal').addEventListener('click', () => {
      if (!S) return;
      const q = S.qs[S.index];
      const isZiyin = q.type === 'ziyin';
      $('hwAnswerDisplay').innerHTML = isZiyin ? `<span class="roman-text">${Tailo.romanHTML(q.answer)}</span>` : esc(q.answer);
      const info = [];
      if (q.word && q.fullReading) info.push(`整詞：${q.word}（${q.fullReading}）`);
      if (q.meaning) info.push(`釋義：${q.meaning}`);
      $('hwExtraInfo').textContent = info.join(' ｜ ');
      $('hwStep1').classList.add('hidden');
      $('hwStep2').classList.remove('hidden');
    });
    $('btnHwRight').addEventListener('click', () => {
      if (!S) return;
      S.answers[S.index] = { input: '（紙筆手寫正確）', ok: true, skipped: false };
      playSfx('ok');
      advanceNext();
    });
    $('btnHwWrong').addEventListener('click', () => {
      if (!S) return;
      const q = S.qs[S.index];
      S.answers[S.index] = { input: '（紙筆手寫錯誤）', ok: false, skipped: false };
      TaigiStore.addMistake(q, '（紙筆手寫錯誤）');
      updateMistakeBadge();
      playSfx('no');
      advanceNext();
    });

    // QNav click
    $('arenaQNavGrid').addEventListener('click', e => {
      const btn = e.target.closest('[data-goto]');
      if (!btn || !S || S.finished) return;
      renderQuestion(parseInt(btn.dataset.goto, 10));
    });

    $('btnFinishExamNow').addEventListener('click', () => {
      if (!S) return;
      const unanswered = S.answers.filter(a => !a || a.skipped).length;
      if (unanswered > 0 && !confirm(`還有 ${unanswered} 題未作答，確定要現在交卷計分嗎？`)) return;
      finishPractice('done');
    });
    $('btnQuitPractice').addEventListener('click', () => {
      if (!S) return;
      if (!confirm('確定要結束本局並查看目前得分嗎？')) return;
      finishPractice('quit');
    });

    // Results actions
    $('chkResOnlyWrong').addEventListener('change', renderResultTable);
    $('btnResAgain').addEventListener('click', () => {
      const prevOpts = S ? S.opts : {};
      S = null;
      startPracticeFromSetup({ ...prevOpts, customQuestions: null, customLabel: null });
    });
    $('btnResRetryWrong').addEventListener('click', () => {
      if (!S) return;
      const wrongs = S.qs.filter((_, i) => !(S.answers[i] && S.answers[i].ok));
      if (!wrongs.length) return;
      startPracticeFromSetup({
        mode: 'drill',
        timeSetting: '0',
        customQuestions: wrongs,
        customLabel: `📕 本局錯題重練（${wrongs.length} 題）`,
      });
    });
    $('btnResBackSetup').addEventListener('click', () => {
      S = null;
      $('practiceResult').classList.add('hidden');
      $('practiceSetup').classList.remove('hidden');
      updateSetupPoolInfo();
    });

    // Explorer controls
    $('expBank').addEventListener('change', () => { expPage = 1; renderExplorer(); });
    $('expType').addEventListener('change', () => { expPage = 1; renderExplorer(); });
    $('chkMaskAns').addEventListener('change', renderExplorer);
    let expSearchTimer = null;
    $('expSearch').addEventListener('input', () => {
      clearTimeout(expSearchTimer);
      expSearchTimer = setTimeout(() => { expPage = 1; renderExplorer(); }, 180);
    });

    $('expTableBody').addEventListener('click', e => {
      const maskCell = e.target.closest('[data-mask-toggle]');
      if (maskCell) {
        maskCell.classList.toggle('masked');
        return;
      }
      const starBtn = e.target.closest('[data-exp-star]');
      if (starBtn) {
        const localIdx = parseInt(starBtn.dataset.expStar, 10);
        const q = expFiltered[(expPage - 1) * EXP_PAGE_SIZE + localIdx];
        if (q) {
          const on = TaigiStore.toggleStar(q);
          starBtn.textContent = on ? '★' : '☆';
          starBtn.classList.toggle('btn-teal', on);
          showToast(on ? '★ 已加入星號收藏' : '已取消收藏');
        }
      }
    });

    $('btnExpPracticeFiltered').addEventListener('click', () => {
      if (!expFiltered.length) {
        showToast('目前沒有篩選題目可以出題！');
        return;
      }
      const take = TaigiStore.shuffle(expFiltered).slice(0, Math.min(50, expFiltered.length));
      switchView('practice');
      startPracticeFromSetup({
        mode: 'drill',
        timeSetting: '0',
        customQuestions: take,
        customLabel: `⚡ 題庫篩選特訓（${take.length} 題）`,
      });
    });

    // Custom import
    $('btnToggleImport').addEventListener('click', () => {
      $('customImportBox').classList.toggle('hidden');
    });
    $('inpCustomFile').addEventListener('change', e => {
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => { $('txtCustomImport').value = reader.result; };
      reader.readAsText(file, 'utf-8');
    });
    $('btnDoCustomImport').addEventListener('click', () => {
      try {
        const parsed = TaigiStore.parseCustomText($('txtCustomImport').value);
        if (!parsed.length) {
          showToast('未解析到有效資料，請確認格式為「漢字,臺羅,釋義」或 JSON。');
          return;
        }
        const merged = [...TaigiStore.getCustomBank(), ...parsed];
        TaigiStore.saveCustomBank(merged);
        populateBankSelects();
        $('expBank').value = 'custom_bank';
        expPage = 1;
        renderExplorer();
        showToast(`✅ 成功匯入 ${parsed.length} 筆自訂詞條！`);
      } catch (err) {
        showToast('匯入失敗：格式解析錯誤。');
      }
    });
    $('btnClearCustom').addEventListener('click', () => {
      if (!confirm('確定要清除所有已匯入的自訂題庫嗎？')) return;
      TaigiStore.saveCustomBank([]);
      populateBankSelects();
      renderExplorer();
      showToast('已清除自訂題庫');
    });

    // Mistakes / Stars / History Subtabs
    $('mistakeSubTabs').addEventListener('click', e => {
      const btn = e.target.closest('.pill');
      if (!btn) return;
      const sub = btn.dataset.sub;
      $('mistakeSubTabs').querySelectorAll('.pill').forEach(p => p.classList.toggle('active', p === btn));
      $('subMistakes').classList.toggle('hidden', sub !== 'mistakes');
      $('subStars').classList.toggle('hidden', sub !== 'stars');
      $('subHistory').classList.toggle('hidden', sub !== 'history');
    });

    $('btnPracticeMistakes').addEventListener('click', () => {
      const list = Object.values(TaigiStore.getMistakes()).map(x => x.q);
      if (!list.length) { showToast('目前沒有錯題！'); return; }
      switchView('practice');
      startPracticeFromSetup({
        mode: 'drill',
        timeSetting: '0',
        customQuestions: TaigiStore.shuffle(list),
        customLabel: `📕 錯題本弱點強化（${list.length} 題）`,
      });
    });

    $('btnPracticeStars').addEventListener('click', () => {
      const list = Object.values(TaigiStore.getStars()).map(x => x.q);
      if (!list.length) { showToast('尚未收藏任何題目！'); return; }
      switchView('practice');
      startPracticeFromSetup({
        mode: 'drill',
        timeSetting: '0',
        customQuestions: TaigiStore.shuffle(list),
        customLabel: `⭐ 星號收藏精練（${list.length} 題）`,
      });
    });

    $('mistakesTbody').addEventListener('click', e => {
      const btn = e.target.closest('[data-del-mistake]');
      if (!btn) return;
      TaigiStore.removeMistake(btn.dataset.delMistake);
      updateMistakeBadge();
      renderMistakesView();
    });
    $('starsTbody').addEventListener('click', e => {
      const btn = e.target.closest('[data-del-star]');
      if (!btn) return;
      const stars = TaigiStore.getStars();
      const entry = stars[btn.dataset.delStar];
      if (entry) TaigiStore.toggleStar(entry.q);
      renderMistakesView();
    });

    $('btnClearMistakes').addEventListener('click', () => {
      if (!confirm('確定要清空全部錯題本嗎？')) return;
      TaigiStore.clearMistakes();
      updateMistakeBadge();
      renderMistakesView();
    });
    $('btnClearHistory').addEventListener('click', () => {
      if (!confirm('確定要清除所有歷史測驗紀錄嗎？')) return;
      TaigiStore.clearHistory();
      renderMistakesView();
    });

    // Export / Import Backup
    $('btnExportBackup').addEventListener('click', () => {
      const blob = new Blob([TaigiStore.exportBackup()], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `taigi_competition_backup_${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast('已下載學習備份檔 (.json)');
    });
    $('inpImportBackup').addEventListener('change', e => {
      const f = e.target.files[0];
      if (!f) return;
      const r = new FileReader();
      r.onload = () => {
        try {
          TaigiStore.importBackup(r.result);
          populateBankSelects();
          updateMistakeBadge();
          renderMistakesView();
          showToast('✅ 已成功還原學習備份資料！');
        } catch (err) {
          showToast('匯入失敗：備份檔格式不正確。');
        }
      };
      r.readAsText(f, 'utf-8');
    });

    // Print View controls
    $('btnGenerateSheet').addEventListener('click', () => generatePrintSheet(false));
    $('btnGenerateSheetSeq').addEventListener('click', () => generatePrintSheet(true));
    $('printSheetMode').addEventListener('change', () => renderPrintSheet($('printSheetMode').value));
    $('btnDoPrint').addEventListener('click', () => {
      if (!lastPrintData) generatePrintSheet(false);
      window.print();
    });

    // Dictionary search
    let dictTimer = null;
    $('dictSearch').addEventListener('input', () => {
      clearTimeout(dictTimer);
      dictTimer = setTimeout(renderDictResults, 160);
    });
  }

  // ---------- Boot ----------
  function init() {
    populateBankSelects();
    syncToggleButtons();
    updateMistakeBadge();
    renderHome();
    updateSetupPoolInfo();
    renderExternalResources();
    bindEvents();
  }

  document.addEventListener('DOMContentLoaded', init);
})();
