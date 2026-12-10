"use strict";

/* ================================================================
   ミニゲーム「IKA JUMP」（エンドレス・ドット絵）

   待ち時間に遊ぶ、上へ上へ登っていくジャンプゲーム。
   クイズ本体（script.js）とは独立していて、次の2つだけを公開する。

     SquidJumpGame.open(canvas, { onExit })  … ゲームを開く
     SquidJumpGame.close()                   … イベントやループを片付ける

   【遊び方】
     タイトル画面で泳いでいるイカをタップ → 3秒カウントダウン → スタート
     スペース長押し … 力をためる（足場の上にいるとき）
     スペースを離す … ジャンプ！ ためた分だけ高く跳ぶ
     ← → / A D   … 空中にいるときだけ、加速しながら横に動ける
     Esc         … ホームに戻る
   【ルール】
     ・画面は少しずつ上にスクロールし、時間とともに速くなる
     ・画面の下に触れるとゲームオーバー
     ・画面の上に行くと、画面外に出ないように自動で上にスクロールする
     ・左右に揺れる敵に当たるとHP -10（最大30）。HPが0でゲームオーバー
   【アイテム（宙に浮いている）】
     スター … 数秒間、無敵
     イナズマ … 力をためる速度アップ（ずっと続き、取るたびに重なる）
     ハート … HP全回復

   絵・文字はすべて canvas に描くドット絵。画像ファイルや外部フォントは使わない。

   構成:
     1. 定数
     2. ドット絵（スプライト）とドット文字
     3. 状態
     4. ワールド生成（足場・敵・アイテム）
     5. 1フレームの更新（update）
     6. 描画（draw）
     7. 入力・ループ・公開API
================================================================ */

const SquidJumpGame = (function () {
  /* ==============================================================
     1. 定数
     ※ 長さの単位は「ゲーム内ドット」。画面は 210 x 320 ドットで、
        CSS で拡大して表示する（image-rendering: pixelated）。
  ============================================================== */
  const W = 210;
  const H = 320;
  const STEP_MS = 1000 / 60; // 物理演算は 60fps 固定

  // --- ジャンプ・移動 ---
  const GRAVITY = 0.17;
  const V_MIN = 2.6;         // チョン押しの最小ジャンプ（高さ約20）
  const V_MAX = 5.9;         // フルチャージのジャンプ（高さ約100）
  const MAX_FALL = 6.5;
  const AIR_ACCEL = 0.1;     // 空中の横方向の加速度
  const AIR_VMAX = 2.0;      // 空中の横方向の最高速度
  const AIR_DRAG = 0.992;
  const CHARGE_BASE_FRAMES = 66; // フルチャージまでの時間（約1.1秒）
  const CHARGE_ITEM_BONUS = 0.35; // イナズマ1個ごとに +35% 速くなる（重なる）

  const PW = 11;             // イカの大きさ
  const PH = 13;

  // --- 自動スクロール（画面は少しずつ上へ、時間とともに加速）---
  const SCROLL_START = 5;    // 開始時の速さ（ドット/秒）
  const SCROLL_ACCEL = 0.28; // 1秒ごとに増える速さ
  const SCROLL_MAX = 52;
  const TOP_MARGIN = 34;     // これより上に行くと、画面が追いかけて上にスクロールする

  // --- HP・無敵 ---
  const HP_MAX = 30;
  const DAMAGE = 10;
  const IFRAMES = 90;        // ダメージ後の無敵（約1.5秒）
  const STAR_FRAMES = 60 * 5; // スターの無敵（5秒）

  // --- ワールド生成 ---
  const GAP_MIN = 36;        // 足場どうしの縦の間隔
  const GAP_MAX = 84;        // （フルチャージの高さ約100より低く）
  const PLATFORM_H = 4;

  const BEST_KEY = "deutschKarten.squidJumpBest2";

  /* ==============================================================
     2. ドット絵（スプライト）とドット文字
     文字列の1文字が1ドット。"." は透明。色は PAL で決める。
  ============================================================== */
  const PAL = {
    G: "#c6ff3d", // イカの体
    g: "#7fc41b", // イカのヒレ・影
    W: "#ffffff",
    K: "#10162b",
    R: "#ff4d6d", // 敵の体 / ハート
    S: "#ffe9a8", // 敵のトゲ
    h: "#ffb3c1", // ハートのつや
    E: "#2e3760", // 空のハート
    Y: "#ffd93d", // スター
    C: "#5df2ff", // イナズマ
  };

  const SPRITE_ROWS = {
    enemy: [
      ".....S.....",
      ".S...S...S.",
      "..S.RRR.S..",
      "...RRRRR...",
      "S.RWKRWKR.S",
      ".SRRRRRRRS.",
      "S.RRRRRRR.S",
      "...RRRRR...",
      "..S.RRR.S..",
      ".S...S...S.",
      ".....S.....",
    ],
    heart: [
      ".RRR.RRR.",
      "RhRRRRRRR",
      "RRRRRRRRR",
      "RRRRRRRRR",
      ".RRRRRRR.",
      "..RRRRR..",
      "...RRR...",
      "....R....",
    ],
    star: [
      "....Y....",
      "....Y....",
      "...YYY...",
      "YYYYYYYYY",
      ".YYWYYYY.",
      "..YYYYY..",
      "..YYYYY..",
      ".YYY.YYY.",
      ".YY...YY.",
    ],
    bolt: [
      "....CC.",
      "...CC..",
      "..CC...",
      ".CCCCC.",
      "...CC..",
      "..CC...",
      ".CC....",
      ".C.....",
    ],
  };

  // 文字列の配列 → 1ドットずつ塗った小さな canvas にする（毎フレーム使い回す）
  function makeSprite(rows, palette) {
    const c = document.createElement("canvas");
    c.width = rows[0].length;
    c.height = rows.length;
    const g = c.getContext("2d");
    rows.forEach((row, y) => {
      for (let x = 0; x < row.length; x++) {
        const ch = row[x];
        if (ch !== "." && palette[ch]) {
          g.fillStyle = palette[ch];
          g.fillRect(x, y, 1, 1);
        }
      }
    });
    return c;
  }

  // 空のハート（HP表示用）：形はハートと同じで、色だけ暗くする
  function emptyHeartRows() {
    return SPRITE_ROWS.heart.map((r) => r.replace(/[Rh]/g, "E"));
  }

  // イカは「向き・足の動き・しゃがみ・色」で見た目が変わるので、組み合わせごとに作って保存する
  const TINTS = [
    ["#ff4d6d", "#b02a45"],
    ["#ffd93d", "#c49b00"],
    ["#5df2ff", "#2a8fb3"],
    ["#c6ff3d", "#7fc41b"],
    ["#c58bff", "#7a3fd1"],
  ];
  const squidCache = {};

  function squidRows(face, frame, crouch) {
    const eyes = face > 0 ? "..GWKGWKG.." : "..GKWGKWG..";
    const body = [
      ".....G.....",
      "....GGG....",
      "...GGGGG...",
      "..gGGGGGg..",
      ".ggGGGGGgg.",
      "..GGGGGGG..",
      eyes,
      eyes,
      "..GGGGGGG..",
      "...GGGGG...",
    ];
    const tentacles =
      frame === 0
        ? ["..G.G.G.G..", "..G.G.G.G..", ".g..g.g..g."]
        : ["...G.G.G.G.", "..G.G.G.G..", "...g.g.g.g."];
    if (crouch) {
      // しゃがんだ姿：上の方を2行へらして低くする
      return [body[0], body[2], body[3], body[4], body[5], eyes, eyes, body[8], ...tentacles.slice(1)];
    }
    return body.concat(tentacles);
  }

  function getSquidSprite(face, frame, crouch, tint) {
    const key = `${face}_${frame}_${crouch ? 1 : 0}_${tint}`;
    if (!squidCache[key]) {
      const palette = Object.assign({}, PAL);
      if (tint >= 0) {
        palette.G = TINTS[tint][0];
        palette.g = TINTS[tint][1];
      }
      squidCache[key] = makeSprite(squidRows(face, frame, crouch), palette);
    }
    return squidCache[key];
  }

  const sprites = {};
  function buildSprites() {
    sprites.enemy = makeSprite(SPRITE_ROWS.enemy, PAL);
    sprites.heart = makeSprite(SPRITE_ROWS.heart, PAL);
    sprites.heartEmpty = makeSprite(emptyHeartRows(), PAL);
    sprites.star = makeSprite(SPRITE_ROWS.star, PAL);
    sprites.bolt = makeSprite(SPRITE_ROWS.bolt, PAL);
  }

  // --- ドット文字（5x7）。"#" がドット。 ---
  const FONT_SRC = {
    A: ".###.|#...#|#...#|#####|#...#|#...#|#...#",
    B: "####.|#...#|#...#|####.|#...#|#...#|####.",
    C: ".###.|#...#|#....|#....|#....|#...#|.###.",
    D: "####.|#...#|#...#|#...#|#...#|#...#|####.",
    E: "#####|#....|#....|####.|#....|#....|#####",
    G: ".###.|#...#|#....|#.###|#...#|#...#|.###.",
    H: "#...#|#...#|#...#|#####|#...#|#...#|#...#",
    I: ".###.|..#..|..#..|..#..|..#..|..#..|.###.",
    J: "..###|...#.|...#.|...#.|...#.|#..#.|.##..",
    K: "#...#|#..#.|#.#..|##...|#.#..|#..#.|#...#",
    M: "#...#|##.##|#.#.#|#.#.#|#...#|#...#|#...#",
    N: "#...#|##..#|#.#.#|#..##|#...#|#...#|#...#",
    O: ".###.|#...#|#...#|#...#|#...#|#...#|.###.",
    P: "####.|#...#|#...#|####.|#....|#....|#....",
    Q: ".###.|#...#|#...#|#...#|#.#.#|#..#.|.##.#",
    R: "####.|#...#|#...#|####.|#.#..|#..#.|#...#",
    S: ".####|#....|#....|.###.|....#|....#|####.",
    T: "#####|..#..|..#..|..#..|..#..|..#..|..#..",
    U: "#...#|#...#|#...#|#...#|#...#|#...#|.###.",
    V: "#...#|#...#|#...#|#...#|#...#|.#.#.|..#..",
    W: "#...#|#...#|#...#|#.#.#|#.#.#|##.##|#...#",
    0: ".###.|#...#|#..##|#.#.#|##..#|#...#|.###.",
    1: "..#..|.##..|..#..|..#..|..#..|..#..|.###.",
    2: ".###.|#...#|....#|...#.|..#..|.#...|#####",
    3: ".###.|#...#|....#|..##.|....#|#...#|.###.",
    4: "...#.|..##.|.#.#.|#..#.|#####|...#.|...#.",
    5: "#####|#....|####.|....#|....#|#...#|.###.",
    6: ".###.|#....|#....|####.|#...#|#...#|.###.",
    7: "#####|....#|...#.|..#..|.#...|.#...|.#...",
    8: ".###.|#...#|#...#|.###.|#...#|#...#|.###.",
    9: ".###.|#...#|#...#|.####|....#|....#|.###.",
    "!": "..#..|..#..|..#..|..#..|..#..|.....|..#..",
    X: ".....|.....|#...#|.#.#.|..#..|.#.#.|#...#",
    L: "#....|#....|#....|#....|#....|#....|#####",
    " ": ".....|.....|.....|.....|.....|.....|.....",
  };
  const FONT = {};
  Object.keys(FONT_SRC).forEach((ch) => {
    FONT[ch] = FONT_SRC[ch].split("|");
  });

  /* ==============================================================
     3. 状態
  ============================================================== */
  let canvas = null;
  let ctx = null;
  let options = {};
  let isOpen = false;
  let rafId = null;
  let lastTs = null;
  let accumulator = 0;

  // "title" | "countdown" | "playing" | "over"
  let state = "title";
  let frameCount = 0;     // 起動してからの総フレーム数（アニメーション用）
  let playFrames = 0;     // プレイ開始からのフレーム数（スクロール加速用）
  let countdownFrames = 0;
  let goFlash = 0;        // 「GO!」を出す残りフレーム
  let overAt = 0;

  let keys = { left: false, right: false };
  let spaceDown = false;   // スペースが押されているか
  let spaceBlocked = false; // スタート操作で押したスペースは、離すまでチャージに使わない

  let player, platforms, enemies, items, particles;
  let cameraY, startY, maxHeight, altitude, best, newBest;
  let topY, lastCenterX, chargeItems, bgCanvas, stars;
  let titleHover = false;

  /* ==============================================================
     便利関数
  ============================================================== */
  const lerp = (a, b, t) => a + (b - a) * t;
  const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
  const rand = (min, max) => min + Math.random() * (max - min);

  function loadBest() {
    try {
      return Number(window.localStorage.getItem(BEST_KEY)) || 0;
    } catch (e) {
      return 0;
    }
  }
  function saveBest(value) {
    try {
      window.localStorage.setItem(BEST_KEY, String(value));
    } catch (e) {
      // 保存できなくてもゲームは続けられる
    }
  }

  // 1ドット = 1px の四角を描く（座標は整数にそろえてドットをくっきり見せる）
  function px(x, y, w, h, color) {
    ctx.fillStyle = color;
    ctx.fillRect(Math.round(x), Math.round(y), w, h);
  }

  /* ==============================================================
     4. ワールド生成
  ============================================================== */

  // 高さに応じた難しさ（0〜1）
  function difficulty() {
    return clamp(maxHeight / 1600, 0, 1);
  }

  // フルチャージで dy だけ高い足場に届くまでに、空中で横へ進める距離の目安
  function reachX(dy) {
    const disc = Math.max(0, V_MAX * V_MAX - 2 * GRAVITY * dy);
    const t = (V_MAX + Math.sqrt(disc)) / GRAVITY; // 足場の高さまで落ちてくる時間
    const tCap = AIR_VMAX / AIR_ACCEL;             // 横の加速が頭打ちになるまで
    if (t <= tCap) return 0.5 * AIR_ACCEL * t * t;
    return 0.5 * AIR_ACCEL * tCap * tCap + AIR_VMAX * (t - tCap);
  }

  const PLATFORM_THEMES = [
    ["#9ff5e8", "#2fb5a6", "#17695f"], // ミント
    ["#c9b8ff", "#7a5cff", "#3d2a99"], // バイオレット
    ["#ffc2cf", "#ff5c8a", "#9b2750"], // ピンク
  ];

  function makePlatform(x, y, w) {
    return { x, y, w, theme: Math.floor(Math.random() * PLATFORM_THEMES.length) };
  }

  function pickItemType() {
    const r = Math.random();
    if (r < 0.4) return "bolt";  // 力をためる速度アップ
    if (r < 0.7) return "star";  // 無敵
    return "heart";              // HP全回復
  }

  /**
   * 画面の上（limitY より上）まで、足場・敵・アイテムを作り足す。
   * 足場は「縦の間隔」も「横のずれ」もバラバラ。ただし次の足場は、
   * 空中の横移動で必ず届く範囲に収まるように計算している。
   * ときどき、寄り道用のもう1枚の足場も置く（届かなくてもよい）。
   */
  function spawnUntil(limitY) {
    while (topY > limitY) {
      const d = difficulty();
      const prevTopY = topY;
      const prevCenterX = lastCenterX;

      const gap = rand(GAP_MIN, GAP_MAX);
      const width = rand(24, lerp(56, 40, d));
      const maxDx = Math.min(reachX(gap) * 0.7 + width * 0.3, 95);
      const dx = (Math.random() < 0.5 ? -1 : 1) * Math.pow(Math.random(), 0.75) * maxDx;
      const centerX = clamp(prevCenterX + dx, width / 2 + 4, W - width / 2 - 4);

      topY -= gap;
      platforms.push(makePlatform(centerX - width / 2, topY, width));
      lastCenterX = centerX;

      // 寄り道の足場（ときどき）
      if (Math.random() < 0.22) {
        const w2 = rand(22, 40);
        const c2 = clamp(W - centerX + rand(-30, 30), w2 / 2 + 4, W - w2 / 2 - 4);
        if (Math.abs(c2 - centerX) > (width + w2) / 2 + 10) {
          platforms.push(makePlatform(c2 - w2 / 2, topY + rand(-12, 12), w2));
        }
      }

      const climbed = startY - topY;
      const midY = (prevTopY + topY) / 2;

      // 左右に揺れる敵（ときどき）
      let placedEnemy = false;
      if (climbed > 160 && gap > 44 && Math.random() < lerp(0.14, 0.32, d)) {
        const amp = rand(18, 48);
        enemies.push({
          baseX: rand(amp + 14, W - amp - 14),
          y: midY,
          amp,
          speed: rand(0.02, 0.045),
          phase: rand(0, Math.PI * 2),
          x: 0,
        });
        placedEnemy = true;
      }

      // 宙に浮いているアイテム（ときどき）
      if (!placedEnemy && climbed > 120 && Math.random() < 0.14) {
        items.push({
          type: pickItemType(),
          x: clamp(lerp(prevCenterX, centerX, rand(0.2, 0.8)) + rand(-14, 14), 10, W - 10),
          y: lerp(prevTopY, topY, rand(0.3, 0.7)),
          phase: rand(0, 6),
        });
      }
    }
  }

  function resetWorld() {
    platforms = [];
    enemies = [];
    items = [];
    particles = [];
    cameraY = 0; // 画面の上端が指すワールド座標（上へ登るほど小さくなる）
    chargeItems = 0;

    const groundY = H - 36;
    platforms.push(makePlatform(W / 2 - 44, groundY, 88));
    platforms[0].theme = 0;
    topY = groundY;
    lastCenterX = W / 2;

    player = {
      x: W / 2 - PW / 2,
      y: groundY - PH,
      vx: 0,
      vy: 0,
      onGround: true,
      face: 1,
      charge: 0,
      charging: false,
      hp: HP_MAX,
      iframes: 0,
      starFrames: 0,
    };

    startY = player.y;
    maxHeight = 0;
    altitude = 0;
    playFrames = 0;
    spawnUntil(cameraY - 300);
  }

  /* ==============================================================
     5. 1フレームの更新
  ============================================================== */

  function spawnParticles(x, y, count, color, power) {
    for (let i = 0; i < count; i++) {
      particles.push({
        x,
        y,
        vx: rand(-power, power),
        vy: rand(-power * 1.2, 0),
        life: rand(16, 30),
        color,
      });
    }
  }

  function updateParticles() {
    particles.forEach((p) => {
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.12;
      p.life -= 1;
    });
    particles = particles.filter((p) => p.life > 0);
  }

  // 力をためる速さ（1フレームあたり）。イナズマを取るほど速くなる。
  function chargeRate() {
    return (1 / CHARGE_BASE_FRAMES) * (1 + CHARGE_ITEM_BONUS * chargeItems);
  }

  // スペースを離したときのジャンプ。ためた量(0〜1)に応じて高さが決まる
  function doJump() {
    const v0 = lerp(V_MIN, V_MAX, clamp(player.charge, 0, 1));
    player.vy = -v0;
    player.vx = 0;
    player.onGround = false;
    player.charging = false;
    player.charge = 0;
    spawnParticles(player.x + PW / 2, player.y + PH, 5, "#c9d6ff", 1.2);
  }

  function collectItem(item) {
    const cx = player.x + PW / 2;
    const cy = player.y + PH / 2;
    if (item.type === "bolt") {
      chargeItems += 1; // 重なる（ずっと有効）
      spawnParticles(cx, cy, 10, "#5df2ff", 1.6);
    } else if (item.type === "star") {
      player.starFrames = STAR_FRAMES;
      spawnParticles(cx, cy, 10, "#ffd93d", 1.6);
    } else if (item.type === "heart") {
      player.hp = HP_MAX;
      spawnParticles(cx, cy, 10, "#ff4d6d", 1.6);
    }
  }

  function gameOver() {
    state = "over";
    overAt = performance.now();
    newBest = altitude > best;
    if (newBest) {
      best = altitude;
      saveBest(best);
    }
    keys = { left: false, right: false };
  }

  function currentScrollSpeed() {
    return Math.min(SCROLL_MAX, SCROLL_START + SCROLL_ACCEL * (playFrames / 60));
  }

  function updatePlaying() {
    playFrames += 1;

    // --- 力をためる（足場の上にいて、スペースを押している間）---
    const holding = spaceDown && !spaceBlocked;
    if (player.onGround) {
      player.vx = 0; // 足場の上では矢印キーは使えない
      if (holding) {
        player.charging = true;
        player.charge = Math.min(1, player.charge + chargeRate());
      }
    } else {
      // --- 空中：加速しながら横に動ける ---
      const dir = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
      player.vx += dir * AIR_ACCEL;
      player.vx *= AIR_DRAG;
      player.vx = clamp(player.vx, -AIR_VMAX, AIR_VMAX);
      if (dir !== 0) player.face = dir;
      player.vy = Math.min(player.vy + GRAVITY, MAX_FALL);
    }

    // --- 移動 ---
    const prevBottom = player.y + PH;
    if (!player.onGround) {
      player.x += player.vx;
      player.y += player.vy;
    }
    // 左右の壁
    if (player.x < 0) { player.x = 0; player.vx = 0; }
    if (player.x + PW > W) { player.x = W - PW; player.vx = 0; }

    // --- 足場への着地（落ちているときだけ、上から乗れる）---
    if (!player.onGround && player.vy >= 0) {
      const newBottom = player.y + PH;
      for (const p of platforms) {
        const overlapsX = player.x + PW - 2 > p.x && player.x + 2 < p.x + p.w;
        if (overlapsX && prevBottom <= p.y + 1 && newBottom >= p.y) {
          player.y = p.y - PH;
          player.vy = 0;
          player.vx = 0;
          player.onGround = true;
          player.charge = 0;
          player.charging = false;
          spawnParticles(player.x + PW / 2, p.y, 4, "#c9d6ff", 1);
          break;
        }
      }
    }

    // --- 敵との当たり判定 ---
    if (player.iframes > 0) player.iframes -= 1;
    if (player.starFrames > 0) player.starFrames -= 1;
    if (player.iframes === 0 && player.starFrames === 0) {
      for (const e of enemies) {
        const hit =
          player.x + PW - 2 > e.x - 5 &&
          player.x + 2 < e.x + 5 &&
          player.y + PH - 1 > e.y - 5 &&
          player.y + 1 < e.y + 5;
        if (hit) {
          player.hp -= DAMAGE;
          player.iframes = IFRAMES;
          spawnParticles(player.x + PW / 2, player.y + PH / 2, 8, "#ff4d6d", 1.8);
          break;
        }
      }
    }

    // --- アイテム取得 ---
    for (let i = items.length - 1; i >= 0; i--) {
      const it = items[i];
      const bob = Math.sin(frameCount / 14 + it.phase) * 2;
      const dx = player.x + PW / 2 - it.x;
      const dy = player.y + PH / 2 - (it.y + bob);
      if (Math.abs(dx) < 9 && Math.abs(dy) < 10) {
        collectItem(it);
        items.splice(i, 1);
      }
    }

    // --- 高度 ---
    maxHeight = Math.max(maxHeight, startY - player.y);
    altitude = Math.floor(maxHeight / 4);

    // --- 画面のスクロール ---
    cameraY -= currentScrollSpeed() / 60; // 少しずつ上へ（だんだん速くなる）
    const target = player.y - TOP_MARGIN;
    if (target < cameraY) cameraY += (target - cameraY) * 0.35; // 上に行きすぎたら追いかける
    if (player.y < cameraY) cameraY = player.y;                 // 画面の外には絶対に出さない

    spawnUntil(cameraY - 300);

    // 画面の下に消えたものは捨てる
    const cutoff = cameraY + H + 80;
    platforms = platforms.filter((p) => p.y < cutoff);
    enemies = enemies.filter((e) => e.y < cutoff);
    items = items.filter((it) => it.y < cutoff);

    // --- ゲームオーバー判定：HP0、または画面の下に触れた ---
    if (player.hp <= 0 || player.y + PH >= cameraY + H) gameOver();
  }

  function update() {
    frameCount += 1;
    updateParticles();

    // 敵は左右に揺れる（カウントダウン中も動かす）
    if (enemies) {
      enemies.forEach((e) => {
        e.x = e.baseX + Math.sin(frameCount * e.speed + e.phase) * e.amp;
      });
    }

    if (state === "countdown") {
      countdownFrames -= 1;
      if (countdownFrames <= 0) {
        state = "playing";
        goFlash = 40;
      }
    } else if (state === "playing") {
      if (goFlash > 0) goFlash -= 1;
      updatePlaying();
    }
  }

  /* ==============================================================
     6. 描画
  ============================================================== */

  // 背景は4色の帯＋境目のちらちら（ディザ）にして、レトロな雰囲気にする。最初に1枚だけ作る。
  function buildBackground() {
    bgCanvas = document.createElement("canvas");
    bgCanvas.width = W;
    bgCanvas.height = H;
    const g = bgCanvas.getContext("2d");
    const colors = ["#0a0e27", "#0f1738", "#152148", "#1c2c5c", "#243870"];
    const bandH = H / colors.length;
    for (let b = 0; b < colors.length; b++) {
      g.fillStyle = colors[b];
      g.fillRect(0, Math.floor(b * bandH), W, Math.ceil(bandH));
      // 次の帯との境目をチェッカー模様でつなぐ
      if (b < colors.length - 1) {
        const y0 = Math.floor((b + 1) * bandH) - 6;
        g.fillStyle = colors[b + 1];
        for (let y = 0; y < 6; y++) {
          for (let x = (y % 2) * 1; x < W; x += 2) {
            if (y < 4 || x % 4 === 0) g.fillRect(x, y0 + y, 1, 1);
          }
        }
      }
    }
  }

  function buildStars() {
    stars = [];
    for (let i = 0; i < 36; i++) {
      stars.push({ x: Math.floor(rand(0, W)), y: Math.floor(rand(0, H)), par: rand(0.1, 0.35), big: Math.random() < 0.25 });
    }
  }

  function drawBackground() {
    ctx.drawImage(bgCanvas, 0, 0);
    stars.forEach((s) => {
      const sy = ((((s.y - cameraY * s.par) % H) + H) % H);
      px(s.x, sy, s.big ? 2 : 1, s.big ? 2 : 1, s.big ? "#8aa0ff" : "#4b5c99");
    });
  }

  // ドット文字を描く。scale は整数（1,2,3...）
  function textWidth(text, scale) {
    return text.length * 6 * scale - scale;
  }

  function drawText(text, x, y, color, scale, align) {
    scale = scale || 1;
    let cx = x;
    if (align === "center") cx = x - textWidth(text, scale) / 2;
    if (align === "right") cx = x - textWidth(text, scale);
    cx = Math.round(cx);
    ctx.fillStyle = color;
    for (const ch of text.toUpperCase()) {
      const glyph = FONT[ch] || FONT[" "];
      for (let gy = 0; gy < 7; gy++) {
        for (let gx = 0; gx < 5; gx++) {
          if (glyph[gy][gx] === "#") {
            ctx.fillRect(cx + gx * scale, Math.round(y) + gy * scale, scale, scale);
          }
        }
      }
      cx += 6 * scale;
    }
  }

  // 影つきの文字（読みやすくするため）
  function drawTextShadow(text, x, y, color, scale, align) {
    drawText(text, x + scale, y + scale, "#05071a", scale, align);
    drawText(text, x, y, color, scale, align);
  }

  function drawPlatform(p) {
    const sy = Math.round(p.y - cameraY);
    if (sy < -8 || sy > H + 8) return;
    const sx = Math.round(p.x);
    const w = Math.round(p.w);
    const [light, mid, dark] = PLATFORM_THEMES[p.theme];
    px(sx, sy, w, 1, light);
    px(sx, sy + 1, w, 2, mid);
    px(sx, sy + 3, w, 1, dark);
    // レンガ風の縦線
    for (let x = 6; x < w - 2; x += 8) px(sx + x, sy + 1, 1, 2, dark);
    // 角を少し欠けさせて丸みを出す
    px(sx, sy, 1, 1, "#0f1738");
    px(sx + w - 1, sy, 1, 1, "#0f1738");
  }

  function drawItem(it) {
    const bob = Math.sin(frameCount / 14 + it.phase) * 2;
    const sy = Math.round(it.y - cameraY + bob);
    if (sy < -12 || sy > H + 12) return;
    const spr = it.type === "bolt" ? sprites.bolt : it.type === "star" ? sprites.star : sprites.heart;
    ctx.drawImage(spr, Math.round(it.x - spr.width / 2), sy - Math.round(spr.height / 2));
  }

  function drawEnemy(e) {
    const sy = Math.round(e.y - cameraY);
    if (sy < -12 || sy > H + 12) return;
    ctx.drawImage(sprites.enemy, Math.round(e.x - 5), sy - 5);
  }

  // イカ本体（タイトル画面でも使うので位置を引数にする）
  function drawSquid(x, y, face, frame, crouch, tint) {
    const spr = getSquidSprite(face, frame, crouch, tint);
    ctx.drawImage(spr, Math.round(x), Math.round(y) + (PH - spr.height));
  }

  function drawPlayer() {
    const sx = player.x;
    const sy = player.y - cameraY;

    // ダメージ後の点滅
    if (player.iframes > 0 && Math.floor(frameCount / 3) % 2 === 0) return;

    const crouch = player.onGround && player.charging && player.charge > 0.04;
    const tint = player.starFrames > 0 ? Math.floor(frameCount / 3) % TINTS.length : -1;
    const frame = player.onGround ? 0 : Math.floor(frameCount / 8) % 2;
    drawSquid(sx, sy, player.face, frame, crouch, tint);

    // ためゲージ（イカの頭の上）
    if (player.charging) {
      const bx = Math.round(sx) - 1;
      const by = Math.round(sy) - 7;
      px(bx, by, 13, 3, "#05071a");
      const full = player.charge >= 1;
      const fillColor = full ? (Math.floor(frameCount / 4) % 2 ? "#ffffff" : "#ff4d6d") : player.charge > 0.66 ? "#ff9f1c" : "#ffd93d";
      px(bx + 1, by + 1, Math.round(11 * player.charge), 1, fillColor);
    }
  }

  function drawParticles() {
    particles.forEach((p) => {
      px(p.x, p.y - cameraY, 2, 2, p.color);
    });
  }

  // --- HUD：HP・高度・イナズマの数 だけ ---
  function drawHud() {
    const hearts = Math.ceil(Math.max(0, player.hp) / DAMAGE);
    for (let i = 0; i < HP_MAX / DAMAGE; i++) {
      ctx.drawImage(i < hearts ? sprites.heart : sprites.heartEmpty, 4 + i * 11, 4);
    }
    ctx.drawImage(sprites.bolt, 5, 16);
    drawTextShadow("x" + chargeItems, 15, 17, "#5df2ff", 1);
    // 高度の文字は、背後に足場が来ても読めるよう薄い下地を敷く
    const altText = altitude + "M";
    const aw = textWidth(altText, 1);
    ctx.fillStyle = "rgba(5,7,26,0.6)";
    ctx.fillRect(W - 4 - aw - 2, 3, aw + 4, 10);
    drawTextShadow(altText, W - 4, 5, "#ffffff", 1, "right");
  }

  function drawDim(alpha) {
    ctx.fillStyle = `rgba(5,7,26,${alpha})`;
    ctx.fillRect(0, 0, W, H);
  }

  // タイトル画面の泳ぐイカ（ゆらゆら動く）。目立つよう3倍の大きさで描く。
  const TITLE_SCALE = 3;
  function titleSquidPos() {
    const t = frameCount;
    return {
      x: W / 2 - (PW * TITLE_SCALE) / 2 + Math.sin(t * 0.017) * 50,
      y: 140 + Math.sin(t * 0.031) * 22 + Math.sin(t * 0.07) * 3,
      face: Math.cos(t * 0.017) >= 0 ? 1 : -1,
    };
  }

  function drawTitle() {
    drawBackground();
    drawTextShadow("IKA", W / 2, 34, "#c6ff3d", 4, "center");
    drawTextShadow("JUMP", W / 2, 68, "#ffd93d", 4, "center");

    const s = titleSquidPos();
    // タップできる合図：ホバー中はまわりに点線の枠を出す
    const sw = PW * TITLE_SCALE;
    const sh = PH * TITLE_SCALE;
    if (titleHover) {
      const bx = Math.round(s.x) - 5;
      const by = Math.round(s.y) - 5;
      for (let i = 0; i < sw + 10; i += 4) {
        px(bx + i, by, 2, 1, "#ffffff");
        px(bx + i, by + sh + 10, 2, 1, "#ffffff");
      }
      for (let j = 0; j < sh + 10; j += 4) {
        px(bx, by + j, 1, 2, "#ffffff");
        px(bx + sw + 9, by + j, 1, 2, "#ffffff");
      }
    }
    const spr = getSquidSprite(s.face, Math.floor(frameCount / 10) % 2, false, -1);
    ctx.drawImage(spr, Math.round(s.x), Math.round(s.y), spr.width * TITLE_SCALE, spr.height * TITLE_SCALE);

    if (Math.floor(frameCount / 30) % 2 === 0) {
      drawTextShadow("TAP THE SQUID", W / 2, 236, "#ffffff", 1, "center");
    }
    drawTextShadow("BEST " + best + "M", W / 2, 268, "#8aa0ff", 1, "center");
  }

  function drawCountdown() {
    const n = Math.ceil(countdownFrames / 60);
    drawText(String(n), W / 2 + 3, 123, "#05071a", 8, "center");
    drawText(String(n), W / 2, 120, "#ffffff", 8, "center");
  }

  function drawOver() {
    drawDim(0.7);
    drawTextShadow("GAME", W / 2, 90, "#ff4d6d", 4, "center");
    drawTextShadow("OVER", W / 2, 124, "#ff4d6d", 4, "center");
    drawTextShadow(altitude + "M", W / 2, 178, "#ffffff", 3, "center");
    if (newBest) {
      if (Math.floor(frameCount / 10) % 2 === 0) drawTextShadow("NEW BEST!", W / 2, 212, "#ffd93d", 2, "center");
    } else {
      drawTextShadow("BEST " + best + "M", W / 2, 212, "#8aa0ff", 1, "center");
    }
    if (performance.now() - overAt > 600 && Math.floor(frameCount / 30) % 2 === 0) {
      drawTextShadow("TAP TO TITLE", W / 2, 262, "#ffffff", 1, "center");
    }
  }

  function drawWorld() {
    drawBackground();
    platforms.forEach(drawPlatform);
    items.forEach(drawItem);
    enemies.forEach(drawEnemy);
    drawParticles();
    drawPlayer();
  }

  function draw() {
    ctx.imageSmoothingEnabled = false;
    if (state === "title") {
      drawTitle();
      return;
    }
    drawWorld();
    drawHud();
    if (state === "countdown") drawCountdown();
    if (state === "playing" && goFlash > 0) drawTextShadow("GO!", W / 2, 110, "#c6ff3d", 6, "center");
    if (state === "over") drawOver();
  }

  /* ==============================================================
     7. 入力・ループ・公開API
  ============================================================== */

  function toTitle() {
    state = "title";
    keys = { left: false, right: false };
  }

  function startCountdown() {
    resetWorld();
    state = "countdown";
    countdownFrames = 180; // 3秒
    keys = { left: false, right: false };
  }

  // タイトル/ゲームオーバー画面での「決定」操作（タップ・スペース・Enter）
  function onConfirm(fromSpace) {
    if (state === "title") {
      startCountdown();
      if (fromSpace) spaceBlocked = true; // 押しっぱなしのスペースをチャージに使わない
    } else if (state === "over" && performance.now() - overAt > 600) {
      toTitle();
      if (fromSpace) spaceBlocked = true;
    }
  }

  const GAME_KEYS = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Space"];

  function onKeyDown(e) {
    if (GAME_KEYS.includes(e.code)) e.preventDefault(); // ページがスクロールしないように

    if (e.code === "ArrowLeft" || e.code === "KeyA") {
      keys.left = true;
    } else if (e.code === "ArrowRight" || e.code === "KeyD") {
      keys.right = true;
    } else if (e.code === "Space") {
      if (!e.repeat) {
        spaceDown = true;
        if (state === "playing") spaceBlocked = false; // 新しく押し直した
        else onConfirm(true);
      }
    } else if (e.code === "Enter") {
      if (!e.repeat) onConfirm(false);
    } else if (e.code === "Escape") {
      if (options.onExit) options.onExit();
    }
  }

  function onKeyUp(e) {
    if (GAME_KEYS.includes(e.code)) e.preventDefault(); // スペースでボタンが押されてしまうのを防ぐ

    if (e.code === "ArrowLeft" || e.code === "KeyA") keys.left = false;
    if (e.code === "ArrowRight" || e.code === "KeyD") keys.right = false;
    if (e.code === "Space") {
      const wasBlocked = spaceBlocked;
      spaceDown = false;
      spaceBlocked = false;
      // 足場の上でためていた力を、離した瞬間にジャンプへ
      if (state === "playing" && !wasBlocked && player.onGround && player.charging) doJump();
    }
  }

  function onBlur() {
    keys.left = false;
    keys.right = false;
    spaceDown = false;
    spaceBlocked = false;
    if (state === "playing" && player.charging) {
      // フォーカスが外れたら、ためていた力は捨てる
      player.charging = false;
      player.charge = 0;
    }
  }

  // ポインタ位置 → ゲーム内ドット座標
  function pointerToGame(e) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) * W) / rect.width,
      y: ((e.clientY - rect.top) * H) / rect.height,
    };
  }

  function isOnTitleSquid(pt) {
    const s = titleSquidPos();
    const cx = s.x + (PW * TITLE_SCALE) / 2;
    const cy = s.y + (PH * TITLE_SCALE) / 2;
    return Math.abs(pt.x - cx) < 26 && Math.abs(pt.y - cy) < 28;
  }

  function onPointerDown(e) {
    canvas.focus({ preventScroll: true });
    const pt = pointerToGame(e);
    if (state === "title") {
      if (isOnTitleSquid(pt)) startCountdown(); // 泳いでいるイカをタップしたらスタート
    } else if (state === "over") {
      onConfirm(false);
    }
  }

  function onPointerMove(e) {
    if (state !== "title") {
      titleHover = false;
      canvas.style.cursor = "default";
      return;
    }
    titleHover = isOnTitleSquid(pointerToGame(e));
    canvas.style.cursor = titleHover ? "pointer" : "default";
  }

  function onPointerLeave() {
    titleHover = false;
  }

  function setupCanvas() {
    canvas.width = W; // ドット絵なので、実ピクセル数はそのまま。拡大は CSS が行う
    canvas.height = H;
    ctx = canvas.getContext("2d");
    ctx.imageSmoothingEnabled = false;
  }

  function frame(ts) {
    if (!isOpen) return;
    rafId = window.requestAnimationFrame(frame);

    if (lastTs === null) lastTs = ts;
    // タブを切り替えて戻ったときなどに、一気に進まないよう上限を付ける
    accumulator += Math.min(100, ts - lastTs);
    lastTs = ts;

    while (accumulator >= STEP_MS) {
      update();
      accumulator -= STEP_MS;
    }
    draw();
  }

  function open(targetCanvas, opts) {
    close(); // 二重起動の防止
    canvas = targetCanvas;
    options = opts || {};
    setupCanvas();
    buildSprites();
    buildBackground();
    buildStars();

    best = loadBest();
    newBest = false;
    state = "title";
    frameCount = 0;
    keys = { left: false, right: false };
    spaceDown = false;
    spaceBlocked = false;
    titleHover = false;
    resetWorld(); // タイトルの裏でも描画に使う変数を初期化しておく

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    canvas.addEventListener("pointerdown", onPointerDown);
    canvas.addEventListener("pointermove", onPointerMove);
    canvas.addEventListener("pointerleave", onPointerLeave);

    isOpen = true;
    lastTs = null;
    accumulator = 0;
    rafId = window.requestAnimationFrame(frame);

    // スペースキーでボタンが反応してしまわないよう、フォーカスをキャンバスへ移す
    canvas.focus({ preventScroll: true });
  }

  function close() {
    if (!isOpen) return;
    isOpen = false;
    if (rafId !== null) window.cancelAnimationFrame(rafId);
    rafId = null;
    window.removeEventListener("keydown", onKeyDown);
    window.removeEventListener("keyup", onKeyUp);
    window.removeEventListener("blur", onBlur);
    if (canvas) {
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerleave", onPointerLeave);
      canvas.style.cursor = "default";
    }
    keys = { left: false, right: false };
    spaceDown = false;
  }

  /* ---------- テスト・デバッグ用（ゲームの動作には影響しない）---------- */
  function getState() {
    return {
      state,
      altitude,
      best,
      hp: player.hp,
      charge: player.charge,
      charging: player.charging,
      chargeItems,
      starFrames: player.starFrames,
      iframes: player.iframes,
      scrollSpeed: currentScrollSpeed(),
      titleSquid: titleSquidPos(),
      cameraY,
      player: { x: player.x, y: player.y, vx: player.vx, vy: player.vy, onGround: player.onGround },
      platforms: platforms.map((p) => ({ x: p.x, y: p.y, w: p.w })),
      enemies: enemies.map((e) => ({ x: e.x, y: e.y })),
      items: items.map((i) => ({ type: i.type, x: i.x, y: i.y })),
      config: { GRAVITY, V_MIN, V_MAX, AIR_ACCEL, AIR_VMAX, CHARGE_BASE_FRAMES, PW, PH, W, H },
    };
  }
  function debugCollect(type) {
    collectItem({ type });
  }
  function debugAddItem(type) {
    const above = platforms.filter((p) => p.y < player.y - 20).sort((a, b) => b.y - a.y)[0];
    if (!above) return;
    items.push({ type, x: above.x + above.w / 2, y: above.y - 22, phase: 0 });
  }
  function debugAddEnemy(dx) {
    enemies.push({ baseX: player.x + (dx || 0), y: player.y + PH / 2, amp: 0, speed: 0, phase: 0, x: player.x + (dx || 0) });
  }

  return { open, close, getState, debugCollect, debugAddItem, debugAddEnemy };
})();
