"use strict";

/* ================================================================
   ミニゲーム「CHORD RUN」（ピアノ・コード進行ゲーム）

   ランダムに決まったキーで、コード進行を次々に弾いていく。
   クイズ本体（script.js）とは独立していて、次のAPIだけを公開する。

     PianoGame.open(canvas, { onExit })  … ゲームを開く（開くとすぐ3秒カウントダウン）
     PianoGame.close()                   … イベントやループを片付ける
     PianoGame.catSprite(frame)          … ピアノを弾くネコのドット絵（ホーム画面を歩くネコが使う）

   【ルール】
     ・最初に、12のキーからランダムに1つ決まる（遊んでいる間は同じキー）
     ・chord_data.js の進行から、ランダムに1つずつ出題される
     ・コード1つにつき1小節（4拍）。その時間のうちに、構成音を全部鳴らせばOK
       - 順番は自由。同時でなくてよい。低いドも高いドも同じ「ド」
       - ベース音（Ⅴ/Ⅶ の「/Ⅶ」）も弾く
       - 構成音以外を弾いたら、そのコードはアウト
       - コードの切り替わりの前後 0.15秒は、少しずれても許される
     ・ミスしても進行は止まらない。1つの進行を一度もミスせず弾き切ると、次の進行へ。
       1回でもミスしたら、同じ進行をもう一度
     ・スコア = ミスなしで連続して弾けたコードの数の最大値（ベストは保存される）
     ・終わりはない。ホームに戻るまで続く
     ・進行と進行のあいだには、1小節のカウントイン（READY）が入る
   【操作】
     鍵盤をタップ（複数の指OK）／ パソコン: A S D F G H J K（白鍵）, W E T Y U（黒鍵）
     テンポ: 画面右上のスライダー（パソコンは ↑ ↓ キーでも）
     ホームへ: Esc
   【画面】
     横長（16:9）。縦向きの画面では、自動で90度回して横長に表示する

   構成:
     1. 定数
     2. 鍵盤
     3. 状態・進行の管理
     4. 判定
     5. 音
     6. 入力
     7. 描画
     8. 画面の向きと大きさ
     9. 開く・閉じる・公開API
================================================================ */

const PianoGame = (function () {
  const { lerp, clamp, rand, makeSprite } = RetroKit;

  /* ==============================================================
     1. 定数
     ※ 長さの単位は「ゲーム内ドット」。画面は 384 x 216（16:9）。
  ============================================================== */
  const LW = 384;
  const LH = 216;

  // --- リズム ---
  const BEATS_PER_BAR = 4;     // コード1つ = 1小節 = 4拍
  const BPM_MIN = 40;
  const BPM_MAX = 160;
  const BPM_DEFAULT = 70;
  const EARLY = 0.15;          // 次のコードを、拍より少し早く弾いても許される（秒）
  const LATE = 0.15;           // 前のコードを、拍より少し遅れて弾いても許される（秒）
  const COUNTDOWN_SEC = 3;

  // --- 鍵盤の形 ---
  const PIANO_Y = 124;
  const WHITE_W = 48;          // 白鍵8つで、ちょうど画面の横幅いっぱい（48 x 8 = 384）
  const BLACK_W = 28;
  const BLACK_H = 56;

  // --- スライダー・ミュートボタンの位置 ---
  const SLIDER = { x0: 300, x1: 376, y: 28 };
  const SLIDER_HIT = { x: 238, y: 18, w: 146, h: 22 };
  const MUTE_HIT = { x: 362, y: 2, w: 20, h: 16 };

  const BEST_KEY = "deutschKarten.pianoBest";
  const MUTE_KEY = "deutschKarten.pianoMuted";
  const FONT_FAMILY =
    '"Hiragino Sans","Hiragino Kaku Gothic ProN","Yu Gothic","Meiryo","Noto Sans CJK JP","Noto Sans JP",sans-serif';

  const COLOR = {
    ok: "#7dff9b",
    miss: "#ff6b81",
    cyan: "#5df2ff",
    text: "#e6e9f2",
    dim: "#6c7aa8",
    gold: "#ffd93d",
  };

  /* ==============================================================
     2. 鍵盤
     ドからドまで、1オクターブ。白鍵8つ + 黒鍵5つ = 13鍵。
  ============================================================== */
  const KEYS = [];
  (function buildKeys() {
    const whitePcs = [0, 2, 4, 5, 7, 9, 11, 0];
    const whiteNames = ["C", "D", "E", "F", "G", "A", "B", "C"];
    const whiteLetters = ["A", "S", "D", "F", "G", "H", "J", "K"]; // パソコンのキー
    whitePcs.forEach((pc, i) => {
      KEYS.push({
        id: KEYS.length, pc, midi: 60 + (i === 7 ? 12 : [0, 2, 4, 5, 7, 9, 11][i]), black: false,
        x: i * WHITE_W, w: WHITE_W, h: LH - PIANO_Y, label: whiteNames[i], letter: whiteLetters[i],
      });
    });
    // 黒鍵：白鍵の境目の上に重なる（ミとファ、シとドの間にはない）
    [[1, 48, "W"], [3, 96, "E"], [6, 192, "T"], [8, 240, "Y"], [10, 288, "U"]].forEach(([pc, cx, letter]) => {
      KEYS.push({ id: KEYS.length, pc, midi: 60 + pc, black: true, x: cx - BLACK_W / 2, w: BLACK_W, h: BLACK_H, label: "", letter });
    });
  })();

  // パソコンのキー → 鍵盤
  const CODE_TO_KEY = {};
  KEYS.forEach((k) => {
    CODE_TO_KEY["Key" + k.letter] = k;
  });

  // 画面の座標 (x, y) にある鍵盤（黒鍵が手前）
  function keyAt(x, y) {
    if (y < PIANO_Y || y > LH) return null;
    for (const k of KEYS) {
      if (k.black && x >= k.x && x < k.x + k.w && y < PIANO_Y + k.h) return k;
    }
    for (const k of KEYS) {
      if (!k.black && x >= k.x && x < k.x + k.w) return k;
    }
    return null;
  }

  /* ==============================================================
     3. 状態・進行の管理
  ============================================================== */
  let canvas = null;
  let ctx = null;
  let options = {};
  let isOpen = false;
  let loop = null;

  // "countdown" | "playing"
  let state = "countdown";
  let frameCount = 0;
  let clock = 0;               // ゲーム内の時間（秒）。タブを離れている間は進まない
  let lastNow = 0;
  let countdownLeft = COUNTDOWN_SEC;

  let key = ChordTheory.KEYS[0]; // 今回のキー（開くたびにランダムに決まる）
  let bpm = BPM_DEFAULT;
  let streak = 0;              // いま、ミスなしで続いているコードの数
  let best = 0;                // 最大の連続数
  let muted = false;

  let prog = null;             // いまの進行 { index, name, chords: [{name, pcs}], attempt }
  let progFailed = false;      // いまの進行でミスがあったか
  let lastProgIndex = -1;
  let chordResults = [];       // いまの進行の、各コードの結果（null / true / false）
  let prev = null;             // 直前の小節（まだ判定が終わっていないことがある）
  let cur = null;              // いまの小節
  let next = null;             // 次の小節（null = まだ決まっていない）

  const keyDown = {};          // 鍵盤が押されているか { id: true }
  const keyFlash = {};         // 鍵盤の光る色 { id: { color, until } }
  let feedback = null;         // 画面に出す OK / MISS { text, color, until }
  let showLetters = true;      // パソコンのキー表示
  let lastPressedPc = null;    // 最後に押された鍵盤の音（テスト用）

  function loadBest() {
    try {
      return Number(window.localStorage.getItem(BEST_KEY)) || 0;
    } catch (e) {
      return 0;
    }
  }
  function saveBest(v) {
    try {
      window.localStorage.setItem(BEST_KEY, String(v));
    } catch (e) {
      // 保存できなくても続けられる
    }
  }

  // 1小節の長さ（秒）。テンポ(BPM)から決まる
  function barSeconds() {
    return (60 / bpm) * BEATS_PER_BAR;
  }

  // 時間：タブを離れて戻ったときに、まとめて進まないよう、1回の進みに上限をつける
  function clockNow() {
    return clock + Math.min((performance.now() - lastNow) / 1000, 0.1);
  }
  function advanceClock() {
    const n = performance.now();
    clock += Math.min((n - lastNow) / 1000, 0.1);
    lastNow = n;
  }

  /* ---------- 進行を決めて、小節を作る ---------- */

  function pickProgressionIndex() {
    const total = CHORD_PROGRESSIONS.length;
    let idx = Math.floor(Math.random() * total);
    if (total > 1) while (idx === lastProgIndex) idx = Math.floor(Math.random() * total);
    return idx;
  }

  function buildProgression(index, attempt) {
    const [, name, text] = CHORD_PROGRESSIONS[index];
    const chords = ChordTheory.parseProgression(text).map((c) => ChordTheory.chordInKey(c, key));
    return { index, name, chords, attempt };
  }

  function makeBar(kind, index) {
    const bar = { kind, index, start: 0, dur: 0, end: 0, required: null, played: new Set(), bad: false, badCounted: false, finalized: false, ok: null };
    if (kind === "chord") bar.required = new Set(prog.chords[index].pcs);
    return bar;
  }

  // 進行を始める：カウントインの小節 → 各コードの小節、の順に並ぶ
  function beginProgression(index, attempt) {
    lastProgIndex = index;
    prog = buildProgression(index, attempt);
    progFailed = false;
    chordResults = prog.chords.map(() => null);
  }

  // 「いまの小節 b」の次に来る小節を作る（進行の最後のあとは、次の進行のカウントイン）
  function makeBarAfter(b) {
    if (b.kind === "ready") return prog && !b.pending ? makeBar("chord", 0) : null;
    if (b.index < prog.chords.length - 1) return makeBar("chord", b.index + 1);
    return { kind: "ready", index: -1, pending: true, required: null, played: new Set(), finalized: true, bad: false, start: 0, dur: 0, end: 0 };
  }

  // 小節を1つ進める
  function advanceBar() {
    if (prev && !prev.finalized) finalizeBar(prev);
    const old = cur;
    prev = old;
    cur = next;
    cur.start = old.end;
    cur.dur = barSeconds(); // テンポは、小節の頭で決まる（途中で変えると、次の小節から変わる）
    cur.end = cur.start + cur.dur;
    next = makeBarAfter(cur);
  }

  // 3秒のカウントダウンが終わったら、最初の進行を始める
  function startPlaying() {
    state = "playing";
    streak = 0;
    beginProgression(pickProgressionIndex(), 1);
    cur = { kind: "ready", index: -1, start: clock, dur: barSeconds(), end: clock + barSeconds(), required: null, played: new Set(), finalized: true, bad: false };
    prev = null;
    next = makeBar("chord", 0);
  }

  // 進行の最後のコードの判定が終わったとき：ミスがあれば同じ進行、なければ別の進行
  function decideNextProgression() {
    if (progFailed) beginProgression(prog.index, prog.attempt + 1);
    else beginProgression(pickProgressionIndex(), 1);
    cur.pending = false; // いまのカウントイン小節が、新しい進行のものになる
    next = makeBar("chord", 0);
  }

  /* ==============================================================
     4. 判定
  ============================================================== */

  function setFeedback(text, color) {
    feedback = { text, color, until: performance.now() + 900 };
  }

  // コード1つの判定を確定する
  function finalizeBar(bar) {
    if (bar.finalized) return;
    bar.finalized = true;
    if (bar.kind !== "chord") return;

    const complete = bar.played.size === bar.required.size;
    bar.ok = !bar.bad && complete;
    chordResults[bar.index] = bar.ok;

    if (bar.ok) {
      streak += 1;
      if (streak > best) {
        best = streak;
        saveBest(best);
      }
      setFeedback("OK!", COLOR.ok);
    } else {
      if (!bar.badCounted) streak = 0; // 弾き切れなかった
      progFailed = true;
      setFeedback("MISS", COLOR.miss);
    }

    if (bar.index === prog.chords.length - 1) decideNextProgression();
  }

  // 関係のない音を弾いた：そのコードはアウト。連続はここで途切れる（進行は止まらない）
  function markBad(bar) {
    bar.bad = true;
    if (!bar.badCounted) {
      bar.badCounted = true;
      streak = 0;
      progFailed = true;
      setFeedback("MISS", COLOR.miss);
    }
  }

  /**
   * 音が鳴らされた（ピッチクラス pc = 0〜11）。いまの小節に当てはめて判定する。
   * @returns {"hit"|"miss"|"ignored"} 鍵盤の光らせ方に使う
   */
  function judgeNote(pc) {
    if (state !== "playing" || !cur) return "ignored";
    const t = clockNow();
    let credited = false;

    // 1) いまのコード
    if (cur.kind === "chord" && cur.required.has(pc)) {
      cur.played.add(pc);
      credited = true;
    }
    // 2) 次のコードを、少し早めに弾いた
    if (next && next.kind === "chord" && t >= cur.end - EARLY && next.required.has(pc)) {
      next.played.add(pc);
      credited = true;
    }
    // 3) 前のコードを、少し遅れて弾いた
    if (prev && !prev.finalized && prev.kind === "chord" && t < cur.start + LATE && prev.required.has(pc)) {
      prev.played.add(pc);
      credited = true;
    }
    if (credited) return "hit";

    // どこにも当てはまらない音：コードの小節なら、アウト。カウントイン中は何も起きない
    if (cur.kind === "chord") {
      markBad(cur);
      return "miss";
    }
    return "ignored";
  }

  function update() {
    frameCount += 1;
    advanceClock();

    if (state === "countdown") {
      countdownLeft -= 1 / 60;
      if (countdownLeft <= 0) startPlaying();
      return;
    }
    // 小節の終わりに来たら、次の小節へ（長く止まっていたあとでも、1つずつ進める）
    let guard = 0;
    while (next && clock >= cur.end && guard++ < 4) advanceBar();
    // 前の小節は、少し待ってから判定を確定する（遅れて弾いた音を受けつけるため）
    if (prev && !prev.finalized && clock >= cur.start + LATE) finalizeBar(prev);
  }

  /* ==============================================================
     5. 音（ブラウザで作るピアノ風の音。音声ファイルは使わない）
  ============================================================== */
  let audio = null; // { ctx, master }
  const voices = {}; // { 鍵盤のid: { gain, oscs } }

  function ensureAudio() {
    if (!audio) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      const actx = new AC();
      const master = actx.createGain();
      master.gain.value = muted ? 0 : 0.5;
      master.connect(actx.destination);
      audio = { ctx: actx, master };
    }
    if (audio.ctx.state === "suspended") audio.ctx.resume();
    return audio;
  }

  function startTone(k) {
    const a = ensureAudio();
    if (!a) return;
    const t = a.ctx.currentTime;
    const f = 440 * Math.pow(2, (k.midi - 69) / 12);
    const gain = a.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.32, t + 0.008); // ぽん、と立ち上がる
    gain.gain.exponentialRampToValueAtTime(0.1, t + 0.5);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 3.5); // 押し続けても、ゆっくり消える
    gain.connect(a.master);
    const oscs = [
      [f, "triangle", 1],
      [f * 2, "sine", 0.28],
      [f * 3, "sine", 0.1],
    ].map(([freq, type, vol]) => {
      const o = a.ctx.createOscillator();
      const g = a.ctx.createGain();
      o.type = type;
      o.frequency.value = freq;
      g.gain.value = vol;
      o.connect(g);
      g.connect(gain);
      o.start(t);
      o.stop(t + 3.6);
      return o;
    });
    voices[k.id] = { gain, oscs };
  }

  function stopTone(k) {
    const v = voices[k.id];
    if (!v || !audio) return;
    const t = audio.ctx.currentTime;
    v.gain.gain.cancelScheduledValues(t);
    v.gain.gain.setTargetAtTime(0.0001, t, 0.09); // 指を離すと、すっと消える
    delete voices[k.id];
  }

  function setMuted(value) {
    muted = value;
    if (audio) audio.master.gain.value = muted ? 0 : 0.5;
    try {
      window.localStorage.setItem(MUTE_KEY, muted ? "1" : "0");
    } catch (e) {
      // 保存できなくても続けられる
    }
  }

  /* ==============================================================
     6. 入力
  ============================================================== */
  function pressKey(k) {
    if (keyDown[k.id]) return;
    keyDown[k.id] = true;
    lastPressedPc = k.pc;
    startTone(k);
    const result = judgeNote(k.pc);
    if (result === "hit") keyFlash[k.id] = { color: COLOR.ok, until: performance.now() + 260 };
    else if (result === "miss") keyFlash[k.id] = { color: COLOR.miss, until: performance.now() + 420 };
  }

  function releaseKey(k) {
    if (!keyDown[k.id]) return;
    delete keyDown[k.id];
    stopTone(k);
  }

  function releaseAllKeys() {
    KEYS.forEach(releaseKey);
  }

  function setBpm(v) {
    bpm = clamp(Math.round(v), BPM_MIN, BPM_MAX);
  }

  function exitGame() {
    if (options.onExit) options.onExit();
  }

  // --- キーボード ---
  function onKeyDown(e) {
    if (e.code === "ArrowUp" || e.code === "ArrowDown") {
      e.preventDefault();
      setBpm(bpm + (e.code === "ArrowUp" ? 5 : -5));
      return;
    }
    if (e.code === "Escape") {
      exitGame();
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return; // ブラウザのショートカットはじゃましない
    const k = CODE_TO_KEY[e.code];
    if (k && !e.repeat) {
      e.preventDefault();
      showLetters = true; // キーボードを使い始めたら、キーの文字を出す
      pressKey(k);
    }
  }

  function onKeyUp(e) {
    const k = CODE_TO_KEY[e.code];
    if (k) releaseKey(k);
  }

  function onBlur() {
    releaseAllKeys();
  }

  // --- タッチ・マウス ---
  const pointers = new Map(); // pointerId → { type: "key", key } | { type: "slider" }

  // 画面のポインタ位置 → ゲーム内の座標。縦向きで回して表示しているときは、回転を元に戻して求める
  function toGame(e) {
    const rect = canvas.getBoundingClientRect();
    const u = (e.clientX - rect.left) / rect.width;
    const v = (e.clientY - rect.top) / rect.height;
    if (rotated) return { x: v * LW, y: (1 - u) * LH };
    return { x: u * LW, y: v * LH };
  }

  function inRect(p, r) {
    return p.x >= r.x && p.x < r.x + r.w && p.y >= r.y && p.y < r.y + r.h;
  }

  function sliderToBpm(x) {
    return lerp(BPM_MIN, BPM_MAX, clamp((x - SLIDER.x0) / (SLIDER.x1 - SLIDER.x0), 0, 1));
  }

  function onPointerDown(e) {
    canvas.focus({ preventScroll: true });
    if (e.pointerType === "touch") showLetters = false;
    const p = toGame(e);
    if (inRect(p, MUTE_HIT)) {
      setMuted(!muted);
      return;
    }
    if (inRect(p, SLIDER_HIT)) {
      pointers.set(e.pointerId, { type: "slider" });
      setBpm(sliderToBpm(p.x));
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch (err) {
        // 何もしない
      }
      return;
    }
    const k = keyAt(p.x, p.y);
    if (k) {
      pointers.set(e.pointerId, { type: "key", key: k });
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch (err) {
        // 何もしない
      }
      pressKey(k);
    }
  }

  function onPointerMove(e) {
    const info = pointers.get(e.pointerId);
    if (info && info.type === "slider") setBpm(sliderToBpm(toGame(e).x));
  }

  function onPointerUp(e) {
    const info = pointers.get(e.pointerId);
    if (!info) return;
    pointers.delete(e.pointerId);
    if (info.type === "key") releaseKey(info.key);
  }

  function onContextMenu(e) {
    e.preventDefault(); // 長押しメニューを出さない
  }

  /* ==============================================================
     7. 描画
  ============================================================== */
  const px = (x, y, w, h, color) => RetroKit.px(ctx, x, y, w, h, color);
  const text = (t, x, y, color, scale, align) => RetroKit.drawText(ctx, t, x, y, color, scale, align);
  const textShadow = (t, x, y, color, scale, align) => RetroKit.drawTextShadow(ctx, t, x, y, color, scale, align);

  // 日本語など、ふつうの文字（ドット文字にない文字）
  function drawJapanese(t, x, y, size, color, maxWidth) {
    ctx.font = `700 ${size}px ${FONT_FAMILY}`;
    ctx.textBaseline = "alphabetic";
    ctx.textAlign = "left";
    let s = size;
    // 長い名前は、少し小さくして収める
    while (ctx.measureText(t).width > maxWidth && s > 6) {
      s -= 0.5;
      ctx.font = `700 ${s}px ${FONT_FAMILY}`;
    }
    ctx.fillStyle = "#05071a";
    ctx.fillText(t, x + 0.6, y + 0.6);
    ctx.fillStyle = color;
    ctx.fillText(t, x, y);
  }

  function drawBackground() {
    const bands = ["#0b0a22", "#100e2e", "#161338", "#1c1844"];
    const bh = PIANO_Y / bands.length;
    bands.forEach((c, i) => px(0, i * bh, LW, Math.ceil(bh) + 1, c));
    // 星
    for (let i = 0; i < 26; i++) {
      const x = (i * 97) % LW;
      const y = (i * 53) % (PIANO_Y - 10);
      px(x, y, 1, 1, i % 4 === 0 ? "#8aa0ff" : "#3b3f78");
    }
  }

  // コード名を、枠に収まるいちばん大きな文字で描く（入らなければ「/」で2行に）
  function chordLayout(name, maxW, maxScale) {
    for (let s = maxScale; s >= 1; s--) {
      if (RetroKit.textWidth(name, s) <= maxW) return { lines: [name], scale: s };
    }
    const i = name.lastIndexOf("/");
    if (i > 0) {
      const a = name.slice(0, i);
      const b = name.slice(i);
      for (let s = maxScale; s >= 1; s--) {
        if (RetroKit.textWidth(a, s) <= maxW && RetroKit.textWidth(b, s) <= maxW) return { lines: [a, b], scale: s };
      }
    }
    return { lines: [name], scale: 1 };
  }

  function drawChordName(name, cx, cy, maxW, maxScale, color, shadow) {
    const { lines, scale } = chordLayout(name, maxW, maxScale);
    const lineH = 8 * scale;
    let y = cy - (lines.length * lineH - scale) / 2;
    lines.forEach((l) => {
      if (shadow) textShadow(l, cx, y, color, scale, "center");
      else text(l, cx, y, color, scale, "center");
      y += lineH;
    });
  }

  // 上の段：進行の名前・キー・連続数・ベスト・テンポ・ミュート
  function drawHud() {
    // 進行の名前
    if (prog) drawJapanese(prog.name, 6, 15, 11, COLOR.text, 226);

    // ミュートボタン（スピーカー）
    const mx = MUTE_HIT.x + 3;
    const my = MUTE_HIT.y + 3;
    px(mx, my + 3, 3, 4, COLOR.text);
    px(mx + 3, my + 1, 2, 8, COLOR.text);
    if (muted) {
      px(mx + 7, my + 2, 1, 1, COLOR.miss);
      px(mx + 8, my + 3, 1, 1, COLOR.miss);
      px(mx + 9, my + 4, 1, 1, COLOR.miss);
      px(mx + 9, my + 2, 1, 1, COLOR.miss);
      px(mx + 7, my + 4, 1, 1, COLOR.miss);
    } else {
      px(mx + 6, my + 3, 1, 4, COLOR.text);
      px(mx + 8, my + 1, 1, 8, COLOR.dim);
    }
    textShadow("BEST " + best, MUTE_HIT.x - 2, 6, COLOR.gold, 1, "right");

    // 2段目：キー / 連続数 / やり直し
    textShadow("KEY " + key.name, 6, 22, COLOR.cyan, 1, "left");
    textShadow("STREAK " + streak, 70, 22, streak > 0 ? COLOR.ok : COLOR.dim, 1, "left");
    if (prog && prog.attempt > 1) textShadow("RETRY " + prog.attempt, 150, 22, COLOR.miss, 1, "left");

    // テンポのスライダー
    textShadow("BPM " + bpm, 242, 22, COLOR.text, 1, "left");
    px(SLIDER.x0, SLIDER.y - 1, SLIDER.x1 - SLIDER.x0, 3, "#2b2f66");
    const kx = lerp(SLIDER.x0, SLIDER.x1, (bpm - BPM_MIN) / (BPM_MAX - BPM_MIN));
    px(SLIDER.x0, SLIDER.y - 1, kx - SLIDER.x0, 3, COLOR.cyan);
    px(kx - 2, SLIDER.y - 5, 5, 11, "#ffffff");
    px(kx - 1, SLIDER.y - 4, 3, 9, COLOR.cyan);
  }

  // 真ん中：前のコード / 今のコード / 次のコード / その次のコード
  function drawChords() {
    if (!prog) return;
    const SLOTS = {
      prev: { x0: 6, x1: 74, scale: 2 },
      cur: { x0: 80, x1: 236, scale: 6 },
      next: { x0: 242, x1: 312, scale: 3 },
      next2: { x0: 318, x1: 380, scale: 2 },
    };
    const cy = 62;
    const center = (s) => (s.x0 + s.x1) / 2;
    const width = (s) => s.x1 - s.x0;

    // 各スロットに何を出すか
    let prevTxt = null;
    let curTxt = null;
    let nextTxt = null;
    let next2Txt = null;
    let prevColor = COLOR.dim;
    let curColor = "#ffffff";
    const isReady = cur.kind === "ready";
    if (isReady) {
      curTxt = "READY";
      nextTxt = prog.chords[0].name;
      next2Txt = prog.chords[1] ? prog.chords[1].name : null;
    } else {
      const i = cur.index;
      prevTxt = i > 0 ? prog.chords[i - 1].name : null;
      if (i > 0) prevColor = chordResults[i - 1] === true ? COLOR.ok : chordResults[i - 1] === false ? COLOR.miss : COLOR.dim;
      curTxt = prog.chords[i].name;
      nextTxt = prog.chords[i + 1] ? prog.chords[i + 1].name : "REST";
      next2Txt = prog.chords[i + 2] ? prog.chords[i + 2].name : null;
      if (cur.bad) curColor = COLOR.miss;
      else if (cur.played.size === cur.required.size) curColor = COLOR.ok;
    }

    if (prevTxt) drawChordName(prevTxt, center(SLOTS.prev), cy, width(SLOTS.prev), SLOTS.prev.scale, prevColor, false);
    if (nextTxt) drawChordName(nextTxt, center(SLOTS.next), cy, width(SLOTS.next), SLOTS.next.scale, "#9fb0ff", false);
    if (next2Txt) drawChordName(next2Txt, center(SLOTS.next2), cy, width(SLOTS.next2), SLOTS.next2.scale, COLOR.dim, false);

    // いまのコードは、枠で囲んで目立たせる
    const frame = isReady ? "#3b4a9a" : cur.bad ? COLOR.miss : cur.played.size === cur.required.size ? COLOR.ok : "#8aa0ff";
    px(SLOTS.cur.x0 - 2, cy - 30, width(SLOTS.cur) + 4, 2, frame);
    px(SLOTS.cur.x0 - 2, cy + 30, width(SLOTS.cur) + 4, 2, frame);
    px(SLOTS.cur.x0 - 2, cy - 30, 2, 62, frame);
    px(SLOTS.cur.x1, cy - 30, 2, 62, frame);
    drawChordName(curTxt, center(SLOTS.cur), cy, width(SLOTS.cur) - 8, SLOTS.cur.scale, curColor, true);

    // いまのコードの音の数だけ、四角を並べる（弾けた音は光る）。どの音かは教えない
    if (!isReady) {
      const n = cur.required.size;
      const total = n * 7 - 3;
      let dx = center(SLOTS.cur) - total / 2;
      for (let k = 0; k < n; k++) {
        const on = k < cur.played.size;
        px(dx, cy + 36, 4, 4, on ? COLOR.ok : "#2b2f66");
        dx += 7;
      }
    }
  }

  // メトロノームメーター：いまのコードが次に移るまでに、いっぱいになる
  function drawMeter() {
    const x0 = 8;
    const x1 = LW - 8;
    const y = 104;
    const h = 8;
    px(x0 - 1, y - 1, x1 - x0 + 2, h + 2, "#05071a");
    px(x0, y, x1 - x0, h, "#1a1d4a");
    if (!cur || !cur.dur) return;
    const ratio = clamp((clockNow() - cur.start) / cur.dur, 0, 1);
    const fill = Math.round((x1 - x0) * ratio);
    const color = cur.kind === "ready" ? "#6c7aa8" : ratio > 0.85 ? COLOR.gold : COLOR.cyan;
    px(x0, y, fill, h, color);
    // 4拍の目盛り。いまの拍は光る
    const beat = Math.min(BEATS_PER_BAR - 1, Math.floor(ratio * BEATS_PER_BAR));
    for (let b = 0; b < BEATS_PER_BAR; b++) {
      const bx = x0 + Math.round(((x1 - x0) * b) / BEATS_PER_BAR);
      if (b > 0) px(bx, y, 1, h, "#05071a");
      if (b === beat && cur.kind !== "ready") px(bx + 2, y - 3, 4, 2, "#ffffff");
    }
  }

  function drawFeedback() {
    if (!feedback || performance.now() > feedback.until) return;
    textShadow(feedback.text, LW / 2, 115, feedback.color, 1, "center");
  }

  // 鍵盤
  function drawPiano() {
    const now = performance.now();
    // 白鍵
    KEYS.filter((k) => !k.black).forEach((k) => {
      const down = !!keyDown[k.id];
      const flash = keyFlash[k.id] && keyFlash[k.id].until > now ? keyFlash[k.id].color : null;
      const top = PIANO_Y + (down ? 2 : 0);
      px(k.x, top, k.w, k.h - (down ? 2 : 0), "#10162b");
      px(k.x + 1, top, k.w - 2, k.h - 3 - (down ? 2 : 0), flash || (down ? "#bfeeff" : "#f2f2f8"));
      px(k.x + 1, top + k.h - 8 - (down ? 2 : 0), k.w - 2, 4, flash ? flash : "#dcdce8");
      text(k.label, k.x + k.w / 2, LH - 20, "#8a8fb5", 1, "center");
      if (showLetters) text(k.letter, k.x + k.w / 2, LH - 11, "#b6bad6", 1, "center");
    });
    // 黒鍵（手前）
    KEYS.filter((k) => k.black).forEach((k) => {
      const down = !!keyDown[k.id];
      const flash = keyFlash[k.id] && keyFlash[k.id].until > now ? keyFlash[k.id].color : null;
      const h = k.h - (down ? 3 : 0);
      px(k.x, PIANO_Y, k.w, h + 1, "#05071a");
      px(k.x + 1, PIANO_Y, k.w - 2, h - 3, flash || (down ? "#3a6cff" : "#1a1d33"));
      px(k.x + 3, PIANO_Y, 2, h - 8, flash ? "#ffffff" : "#3b4070");
      if (showLetters) text(k.letter, k.x + k.w / 2, PIANO_Y + h - 14, "#b6bad6", 1, "center");
    });
  }

  function drawCountdown() {
    const n = Math.max(1, Math.ceil(countdownLeft));
    text(String(n), LW / 2 + 2, 42, "#05071a", 7, "center");
    text(String(n), LW / 2, 40, "#ffffff", 7, "center");
  }

  function draw() {
    applyTransform();
    ctx.imageSmoothingEnabled = false;
    drawBackground();
    drawHud();
    if (state === "playing" && prog) {
      drawChords();
      drawMeter();
      drawFeedback();
    } else {
      textShadow("GET READY", LW / 2, 60, "#9fb0ff", 3, "center");
    }
    drawPiano();
    if (state === "countdown") drawCountdown();
  }

  /* ==============================================================
     8. 画面の向きと大きさ
     ・横長の画面：そのまま横長で表示
     ・縦長の画面：ゲームを90度回して、縦長の画面いっぱいに表示（スマホを横に持てば、まっすぐ見える）
     ・高解像度で描くので、日本語の文字もくっきり出る
  ============================================================== */
  let rotated = false;
  let scaleK = 1;

  function applyLayout() {
    if (!canvas) return;
    rotated = window.innerHeight > window.innerWidth;
    const ar = rotated ? LH / LW : LW / LH;
    canvas.style.setProperty("--game-ar", String(ar));
    const rect = canvas.getBoundingClientRect(); // 比率を変えたあとの大きさ
    const longSide = rotated ? rect.height : rect.width;
    const dpr = window.devicePixelRatio || 1;
    // ゲームの1ドットを、画面のピクセル何個で描くか（整数）。少し多めに描いて、ブラウザが縮めて表示する
    scaleK = clamp(Math.ceil((longSide * dpr) / LW), 1, 6);
    canvas.width = (rotated ? LH : LW) * scaleK;
    canvas.height = (rotated ? LW : LH) * scaleK;
  }

  // ゲーム内の座標を、キャンバスの座標へ（縦向きのときは、時計回りに90度回す）
  function applyTransform() {
    if (rotated) ctx.setTransform(0, scaleK, -scaleK, 0, LH * scaleK, 0);
    else ctx.setTransform(scaleK, 0, 0, scaleK, 0, 0);
  }

  /* ==============================================================
     ピアノを弾くネコ（ホーム画面を歩く）のドット絵（16x14）
  ============================================================== */
  const CAT_PAL = { O: "#ffb15e", o: "#e08a33", W: "#ffffff", K: "#10162b", P: "#ff8fb1", b: "#7a4a2a", N: "#ffd93d" };
  const catCache = {};

  function catRows(frame) {
    const note = frame === 1;
    const rows = [
      note ? "..OO........OO.N" : "..OO........OO..",
      note ? "..OOO......OOO.N" : "..OOO......OOO..",
      note ? "..OOOOOOOOOOOO.N" : "..OOOOOOOOOOOO..",
      note ? "..OoOOOOOOOOoONN" : "..OoOOOOOOOOoO..",
      "..OOWKOOOOKWOO..",
      "..OOOOOPPOOOOO..",
      "...OOOOOOOOOO...",
      "...OOOOOOOOOO...",
      frame === 0 ? "bbbOObbbbbbbbbbb" : "bbbbbbbbbbbOObbb",
      "WWKWWKWWWKWWKWWW",
      "WWKWWKWWWKWWKWWW",
      "WWWWWWWWWWWWWWWW",
      "bbbbbbbbbbbbbbbb",
      ".bb..........bb.",
    ];
    return rows;
  }

  function catSprite(frame) {
    const f = frame ? 1 : 0;
    if (!catCache[f]) catCache[f] = makeSprite(catRows(f), CAT_PAL);
    return catCache[f];
  }

  /* ==============================================================
     9. 開く・閉じる・公開API
  ============================================================== */
  function onResize() {
    applyLayout();
  }

  function open(targetCanvas, opts) {
    close();
    canvas = targetCanvas;
    options = opts || {};
    ctx = canvas.getContext("2d");
    canvas.style.imageRendering = "auto"; // 高解像度で描くので、ぼかしてよい（日本語がきれいに出る）

    key = ChordTheory.KEYS[Math.floor(Math.random() * ChordTheory.KEYS.length)]; // キーをランダムに決める
    bpm = BPM_DEFAULT;
    best = loadBest();
    try {
      muted = window.localStorage.getItem(MUTE_KEY) === "1";
    } catch (e) {
      muted = false;
    }
    streak = 0;
    prog = null;
    cur = null;
    prev = null;
    next = null;
    lastProgIndex = -1;
    feedback = null;
    state = "countdown";
    countdownLeft = COUNTDOWN_SEC;
    frameCount = 0;
    clock = 0;
    lastNow = performance.now();
    showLetters = !(window.matchMedia && window.matchMedia("(pointer: coarse)").matches);
    Object.keys(keyDown).forEach((id) => delete keyDown[id]);
    pointers.clear();

    applyLayout();

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    window.addEventListener("resize", onResize);
    document.addEventListener("fullscreenchange", onResize);
    canvas.addEventListener("pointerdown", onPointerDown);
    canvas.addEventListener("pointermove", onPointerMove);
    canvas.addEventListener("pointerup", onPointerUp);
    canvas.addEventListener("pointercancel", onPointerUp);
    canvas.addEventListener("contextmenu", onContextMenu);

    isOpen = true;
    loop.start();
    canvas.focus({ preventScroll: true });
  }

  function close() {
    if (!isOpen) return;
    isOpen = false;
    loop.stop();
    window.removeEventListener("keydown", onKeyDown);
    window.removeEventListener("keyup", onKeyUp);
    window.removeEventListener("blur", onBlur);
    window.removeEventListener("resize", onResize);
    document.removeEventListener("fullscreenchange", onResize);
    if (canvas) {
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerup", onPointerUp);
      canvas.removeEventListener("pointercancel", onPointerUp);
      canvas.removeEventListener("contextmenu", onContextMenu);
    }
    releaseAllKeys();
    pointers.clear();
  }

  loop = RetroKit.createLoop(update, draw);

  /* ---------- テスト・デバッグ用（ゲームの動作には影響しない）---------- */
  const barInfo = (b) =>
    b
      ? {
          kind: b.kind,
          index: b.index,
          start: b.start,
          end: b.end,
          required: b.required ? Array.from(b.required).sort((a, c) => a - c) : null,
          played: Array.from(b.played).sort((a, c) => a - c),
          bad: b.bad,
          ok: b.ok,
          finalized: b.finalized,
        }
      : null;

  function getState() {
    return {
      state,
      keyName: key.name,
      bpm,
      clock: clockNow(),
      streak,
      best,
      muted,
      rotated,
      scaleK,
      lastPressedPc,
      prog: prog ? { index: prog.index, name: prog.name, attempt: prog.attempt, chords: prog.chords.map((c) => ({ name: c.name, pcs: c.pcs })) } : null,
      progFailed,
      chordResults: chordResults.slice(),
      cur: barInfo(cur),
      prev: barInfo(prev),
      next: barInfo(next),
      constants: { LW, LH, PIANO_Y, WHITE_W, BLACK_W, BLACK_H, EARLY, LATE },
    };
  }

  const debug = {
    // 音が鳴ったことにする（音は出さない）
    note(pc) {
      return judgeNote(pc);
    },
    setBpm,
    setKeyIndex(i) {
      key = ChordTheory.KEYS[i];
    },
    // 次に始まる進行を指定する（いまのカウントインが終わったあと）
    forceNextProgression(index) {
      lastProgIndex = -1;
      beginProgression(index, 1);
      next = makeBar("chord", 0);
    },
    skipCountdown() {
      countdownLeft = 0.01;
    },
  };

  return { open, close, catSprite, getState, debug, usesLetterKeys: true, keepToolbar: true };
})();
