"use strict";

/* ================================================================
   ミニゲーム「ZOMBIE RUSH」（ドット絵・サバイバル）

   画面の端から襲ってくるゾンビから逃げながら、倒していくゲーム。
   クイズ本体（script.js）とは独立していて、次のAPIだけを公開する。

     ZombieGame.open(canvas, { onExit })  … ゲームを開く（開くとすぐ3秒カウントダウン）
     ZombieGame.close()                   … イベントやループを片付ける
     ZombieGame.zombieSprite(frame)       … ゾンビのドット絵（ホーム画面を歩くゾンビが使う）

   【ルール】
     ・ハートは3つ。ゾンビに当たると、そのゾンビとハートが1つ消える
     ・ゾンビは時間とともに増える。プレイヤーは道具を取って強くなる
     ・カメラは動かない。プレイヤーは画面の外には出られない
     ・ハートが0になったらゲームオーバー（生き残った秒数が記録）
   【操作】
     パソコン … 矢印キー（WASDも可）で移動、スペースで攻撃
     スマホ   … 左側のスティックで移動、右側のボタンで攻撃
   【道具と攻撃】
     ・道具ごとに「ゲージ」があり、時間でたまる。最初はこぶしだけ
     ・攻撃ボタンを押すと、ゲージがたまっている道具が一斉に発動する（複数あれば同時）
     ・こぶし  … 向いている方向へ短いパンチ。範囲内の全員に弱く当たり、いちばん近い1体にだけ高火力
     ・刀      … 自分のまわりをぐるっと回し斬り（全体攻撃）
     ・弓      … 向いている方向へ、貫通する矢を1本。ゲージがたまるのは遅い
     ・ファイヤーボール … ランダムな敵1体へ飛んでいき、当たった所で小さく爆発。
                          当たるまではダメージなし。ゲージがたまるのは速い
   【道具おじさん】
     ・ときどき魔法陣から現れ、まわりに一定時間ごとに道具を作ってくれる
       （こぶし・刀・弓・ファイヤーの4人。それぞれ自分の道具だけ）
     ・持っていない道具を取る → 新しいゲージが増える／持っている道具を取る → ためる速度が少し上がる
     ・おじさんの頭の上のゲージは「次の道具ができるまで」。たまりきると道具が1つ作られる
     ・おじさんもゾンビに襲われる。ゾンビは「いちばん近いプレイヤーかおじさん」へ向かう。
       1回当たると、おじさんは消える（時間がたつと魔法陣でまた来る）。
       4人は同時にいてもよい
   【特別アイテム】
     ・ときどき、ハートを全回復するアイテムが落ちている

   絵・文字はすべて canvas に描くドット絵。共通部品は retro.js。

   構成:
     1. 定数
     2. ドット絵
     3. 状態
     4. 操作（キーボード・タッチ）
     5. 更新（update）
     6. 描画（draw）
     7. 開く・閉じる・公開API
================================================================ */

const ZombieGame = (function () {
  const { lerp, clamp, rand, makeSprite } = RetroKit;

  /* ==============================================================
     1. 定数（遊びやすさを変えたいときは、ここの数字を調整する）
     ※ 長さの単位は「ゲーム内ドット」。画面は 210 x 320 ドット。
  ============================================================== */
  const W = 210;
  const H = 320;

  // --- プレイヤー ---
  const PLAYER_SPEED = 0.32;       // 1フレームに進むドット数
  const HEARTS_MAX = 3;
  const IFRAMES = 50;              // ダメージ後の無敵（約0.8秒）。同時に当たっても一気に全滅しないように
  const PICKUP_RANGE = 9;          // アイテムを拾える距離

  // --- ゾンビ ---
  const ZOMBIE_HP = 10;
  const ZOMBIE_SPEED_MIN = 0.11;
  const ZOMBIE_SPEED_MAX = 0.16;
  const ZOMBIE_MAX = 70;           // 同時に出る最大数
  const CONTACT_RANGE = 8;         // 当たりの距離

  // ゾンビが出る間隔（フレーム）。時間がたつほど短くなる＝数が増える
  function spawnInterval(sec) {
    return Math.max(24, 200 - sec * 1.15);
  }
  // 1回に出る数。後半は一度に何体か出る
  function spawnCount(sec) {
    return sec < 80 ? 1 : sec < 140 ? 2 : 3;
  }

  // --- 道具 ---
  // baseFrames … ゲージがたまりきるまでのフレーム数（60 = 1秒）。小さいほど速い
  const TOOLS = {
    fist: { baseFrames: 60, color: "#ff4d6d" }, // ふつう
    sword: { baseFrames: 120, color: "#9fc2ff" }, // ふつう
    bow: { baseFrames: 210, color: "#52c98f" },  // 遅い
    fire: { baseFrames: 70, color: "#ff9f1c" },  // 速い
  };
  const UPGRADE_RATE = 1.15; // 同じ道具をもう一度取るたびに、ためる速さが1.15倍

  // 攻撃の強さ（ゾンビのHPは5。数字は画面には出さない）
  const FIST_AREA_DAMAGE = 1;    // こぶし：パンチの範囲にいる全員
  const FIST_TARGET_DAMAGE = 5;  // こぶし：その中のいちばん近い1体だけ
  const FIST_REACH = 23;   // パンチの中心がプレイヤーからどれだけ前か
  const FIST_RADIUS = 22;
  const SWORD_DAMAGE = 3;
  const SWORD_RADIUS = 41;
  const ARROW_DAMAGE = 5;
  const ARROW_SPEED = 4.6;
  const FIRE_DAMAGE = 2;
  const FIRE_SPEED = 2.4;
  const FIRE_BLAST_RADIUS = 20;

  // --- 道具おじさん ---
  const UNCLE_TYPES = ["fist", "sword", "bow", "fire"];
  const UNCLE_ROBES = {
    fist: ["#ff4d6d", "#b02a45"],
    sword: ["#5d8bff", "#2f4fb0"],
    bow: ["#52c98f", "#2a7a54"],
    fire: ["#ff9f1c", "#b36200"],
  };
  const SUMMON_FRAMES = 75;          // 魔法陣が出てからおじさんが現れるまで
  const ITEM_INTERVAL = 300;         // おじさんが道具を作る間隔（約5秒）
  const ITEMS_PER_UNCLE_MAX = 3;     // 1人のおじさんの道具が同時に落ちている最大数
  const UNCLE_RESPAWN_MIN = 900;     // やられたあと、また来るまで（15〜25秒）
  const UNCLE_RESPAWN_MAX = 1500;

  // アイテムや魔法陣が出る範囲（下の操作ボタンに隠れないよう、下を少しあける）
  const AREA = { x0: 18, x1: W - 18, y0: 40, y1: H - 70 };

  const BEST_KEY = "deutschKarten.zombieBest";

  /* ==============================================================
     2. ドット絵
     文字列の1文字が1ドット。"." は透明。
  ============================================================== */
  const PAL = {
    // プレイヤー
    B: "#6b3f1d", F: "#ffcf9f", K: "#10162b", T: "#3a9bff", L: "#2a2f55", S: "#10162b",
    // ゾンビ
    G: "#7bd35f", g: "#4a9a3a", E: "#ff4d6d", M: "#2a1020", P: "#8b5bd6", p: "#5b3a99",
    // アイテム
    R: "#ff4d6d", r: "#b02a45", h: "#ffb3c1", W: "#ffffff", Y: "#ffd93d", O: "#ff9f1c",
    b: "#a0662f", e: "#2e3760", s: "#d8e2ff",
  };

  const SPRITE_ROWS = {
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
    // 道具のアイコン（9x9）
    fist: [
      ".RRRRRR..",
      "RRRRRRRR.",
      "RRrRrRrRR",
      "RRRRRRRRR",
      "RRRRRRRRR",
      ".RRRRRRR.",
      "..WWWWW..",
      "..WWWWW..",
      "..WWWWW..",
    ],
    sword: [
      ".......ss",
      "......sss",
      ".....sss.",
      "....sss..",
      ".Y.sss...",
      "..Yss....",
      "..bY.....",
      ".bb.Y....",
      "bb.......",
    ],
    bow: [
      "bb.......",
      ".bb......",
      "..bW.....",
      "..bW.....",
      "..bWsssss",
      "..bW.....",
      "..bW.....",
      ".bb......",
      "bb.......",
    ],
    fire: [
      "....O....",
      "...OO....",
      "...OOO...",
      "..OOYOO..",
      ".OOOYYOO.",
      ".OOYYYOO.",
      ".OOYYYOO.",
      "..OOYOO..",
      "...OOO...",
    ],
    fireball: [
      "..OOO..",
      ".OOYOO.",
      "OOYYYOO",
      "OOYYYOO",
      "OOYYYOO",
      ".OOYOO.",
      "..OOO..",
    ],
  };

  // プレイヤー（9x12）。向き(dir)と足の動き(frame)で見た目が変わる
  function playerRows(dir, frame) {
    let head;
    if (dir === "up") head = ["..BBBBB..", ".BBBBBBB.", ".BBBBBBB.", ".BBBBBBB.", "..BBBBB.."];
    else if (dir === "left") head = ["..BBBBB..", ".BBBBBBB.", ".BFFFFBB.", ".BKFFFBB.", "..FFFFB.."];
    else if (dir === "right") head = ["..BBBBB..", ".BBBBBBB.", ".BBFFFFB.", ".BBFFFKB.", "..BFFFF.."];
    else head = ["..BBBBB..", ".BBBBBBB.", ".BFFFFFB.", ".BFKFKFB.", "..FFFFF.."];
    const body = [".TTTTTTT.", "FTTTTTTTF", "F.TTTTT.F", "..TTTTT.."];
    const legs =
      frame === 0
        ? ["..LL.LL..", "..LL.LL..", "..SS.SS.."]
        : [".LL...LL.", ".LL...LL.", ".SS...SS."];
    return head.concat(body, legs);
  }

  // ゾンビ（9x12）。両腕を前に出して歩く
  function zombieRows(frame) {
    const top = [
      "..GGGGG..",
      ".GGGGGGG.",
      ".GEGGGEG.",
      ".GGGGGGG.",
      "..GMMMG..",
      "GGPPPPPGG",
      "G.PPPPP.G",
      "..PPPPP..",
      "..pPPPp..",
    ];
    const legs =
      frame === 0
        ? ["..GG.GG..", "..GG.GG..", "..gg.gg.."]
        : [".GG...GG.", ".GG...GG.", ".gg...gg."];
    return top.concat(legs);
  }

  // 道具おじさん（10x13）。ローブの色が道具ごとに違う（R = ローブ、r = ローブの影）
  const UNCLE_ROWS = [
    "...RRRR...",
    "..RRRRRR..",
    "..FFFFFF..",
    "..FKFFKF..",
    ".WWWWWWWW.",
    ".WWWWWWWW.",
    "..WWWWWW..",
    ".RRrWWrRR.",
    "RRRrRRrRRR",
    "RRRrRRrRRR",
    "RRRrRRrRRR",
    ".RRrRRrRR.",
    "..KK..KK..",
  ];

  const sprites = {};
  const spriteCache = {};

  function buildSprites() {
    sprites.heart = makeSprite(SPRITE_ROWS.heart, PAL);
    const emptyRows = SPRITE_ROWS.heart.map((r) => r.replace(/[Rh]/g, "e"));
    sprites.heartEmpty = makeSprite(emptyRows, PAL);
    UNCLE_TYPES.forEach((t) => {
      sprites[t] = makeSprite(SPRITE_ROWS[t], PAL); // 道具アイコン
    });
    sprites.fireball = makeSprite(SPRITE_ROWS.fireball, PAL);
  }

  function getPlayerSprite(dir, frame) {
    const key = `p_${dir}_${frame}`;
    if (!spriteCache[key]) spriteCache[key] = makeSprite(playerRows(dir, frame), PAL);
    return spriteCache[key];
  }

  // ダメージを受けて光っているゾンビは、全身を白くする
  function getZombieSprite(frame, flash) {
    const key = `z_${frame}_${flash ? 1 : 0}`;
    if (!spriteCache[key]) {
      let palette = PAL;
      if (flash) {
        palette = {};
        Object.keys(PAL).forEach((k) => (palette[k] = "#ffffff"));
      }
      spriteCache[key] = makeSprite(zombieRows(frame), palette);
    }
    return spriteCache[key];
  }

  function getUncleSprite(type) {
    const key = `u_${type}`;
    if (!spriteCache[key]) {
      const palette = Object.assign({}, PAL, { R: UNCLE_ROBES[type][0], r: UNCLE_ROBES[type][1] });
      spriteCache[key] = makeSprite(UNCLE_ROWS, palette);
    }
    return spriteCache[key];
  }

  /* ==============================================================
     3. 状態
  ============================================================== */
  let canvas = null;
  let ctx = null;
  let options = {};
  let isOpen = false;
  let loop = null;

  // "countdown" | "playing" | "over"
  let state = "countdown";
  let frameCount = 0;     // 起動してからの総フレーム数（アニメーション用）
  let playFrames = 0;     // プレイ開始からのフレーム数
  let countdownFrames = 0;
  let goFlash = 0;
  let overAt = 0;
  let best = 0;           // 生き残った最長の秒数
  let newBest = false;

  let player, tools;
  let zombies, uncles, circles, pickups, projectiles, effects, particles, floatTexts;
  let spawnTimer, heartTimer, uncleTimers;
  let bgCanvas;

  // 操作
  let keys = { up: false, down: false, left: false, right: false };
  let attackQueued = false;     // 攻撃ボタンが押された（次のフレームで発動）
  let touchMode = false;        // 画面にスティックとボタンを表示するか
  const stick = { id: null, startX: 0, startY: 0, x: 0, y: 0 }; // x, y は -1〜1
  let attackPointerId = null;   // 攻撃ボタンを押している指（見た目用）

  /* ==============================================================
     便利関数
  ============================================================== */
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

  const px = (x, y, w, h, color) => RetroKit.px(ctx, x, y, w, h, color);
  const drawText = (text, x, y, color, scale, align) => RetroKit.drawText(ctx, text, x, y, color, scale, align);
  const drawTextShadow = (text, x, y, color, scale, align) =>
    RetroKit.drawTextShadow(ctx, text, x, y, color, scale, align);

  const dist = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);

  function randomAreaPoint() {
    return { x: rand(AREA.x0, AREA.x1), y: rand(AREA.y0, AREA.y1) };
  }

  function seconds() {
    return Math.floor(playFrames / 60);
  }

  // 秒数を「分:秒」で表示する（例: 83秒 → 1:23）。「2S」は「25」と見間違えやすいので使わない
  function formatTime(sec) {
    return Math.floor(sec / 60) + ":" + String(sec % 60).padStart(2, "0");
  }

  function spawnParticles(x, y, count, color, power) {
    for (let i = 0; i < count; i++) {
      particles.push({
        x,
        y,
        vx: rand(-power, power),
        vy: rand(-power, power),
        life: rand(12, 26),
        color,
      });
    }
  }

  function addFloatText(text, x, y, color) {
    floatTexts.push({ text, x, y, life: 50, color });
  }

  /* ==============================================================
     ゲームの準備
  ============================================================== */
  function resetWorld() {
    zombies = [];
    uncles = [];
    circles = [];
    pickups = [];
    projectiles = [];
    effects = [];
    particles = [];
    floatTexts = [];

    player = {
      x: W / 2,
      y: H / 2 + 20,
      hearts: HEARTS_MAX,
      iframes: 0,
      face: -Math.PI / 2, // 向いている角度（最初は上向き）
      moving: false,
    };
    tools = [{ type: "fist", gauge: 0.6, level: 0 }]; // 最初はこぶしだけ

    playFrames = 0;
    spawnTimer = 90;
    heartTimer = rand(1500, 2100);
    // 道具おじさんが最初に現れるまでの時間（おじさんごとにバラバラ。5〜25秒）
    uncleTimers = {};
    UNCLE_TYPES.forEach((t) => {
      uncleTimers[t] = rand(300, 1500);
    });
  }

  // 背景：草地を、少しだけ色の違うドットでレトロな雰囲気にする。最初に1枚だけ作る
  function buildBackground() {
    bgCanvas = document.createElement("canvas");
    bgCanvas.width = W;
    bgCanvas.height = H;
    const g = bgCanvas.getContext("2d");
    g.fillStyle = "#1c3b2a";
    g.fillRect(0, 0, W, H);
    // 市松模様のうすい格子
    g.fillStyle = "#1f4230";
    for (let y = 0; y < H; y += 16) {
      for (let x = ((y / 16) % 2) * 16; x < W; x += 32) g.fillRect(x, y, 16, 16);
    }
    // 草のドット
    for (let i = 0; i < 160; i++) {
      g.fillStyle = Math.random() < 0.5 ? "#2c5a3d" : "#16301f";
      g.fillRect(Math.floor(rand(0, W)), Math.floor(rand(0, H)), 1, Math.random() < 0.3 ? 2 : 1);
    }
    // 画面のふち（ここから先へは出られない）
    g.fillStyle = "#0e2016";
    g.fillRect(0, 0, W, 2);
    g.fillRect(0, H - 2, W, 2);
    g.fillRect(0, 0, 2, H);
    g.fillRect(W - 2, 0, 2, H);
  }

  /* ==============================================================
     4. 操作（キーボード・タッチ）
  ============================================================== */

  // 今の移動の向き（-1〜1）。スティック（スマホ）が使われていればそれを優先する
  function moveVector() {
    if (stick.id !== null && (stick.x !== 0 || stick.y !== 0)) return { x: stick.x, y: stick.y };
    let x = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
    let y = (keys.down ? 1 : 0) - (keys.up ? 1 : 0);
    if (x !== 0 && y !== 0) {
      x *= Math.SQRT1_2; // ななめでも速さが同じになるように
      y *= Math.SQRT1_2;
    }
    return { x, y };
  }

  function exitGame() {
    if (options.onExit) options.onExit();
  }

  // ゲームオーバー画面での「決定」操作（タップ・スペース・Enter）→ ホームへ戻る
  function onConfirm() {
    if (state === "over" && performance.now() - overAt > 600) exitGame();
  }

  const GAME_KEYS = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Space"];

  function setKey(code, value) {
    if (code === "ArrowLeft" || code === "KeyA") keys.left = value;
    else if (code === "ArrowRight" || code === "KeyD") keys.right = value;
    else if (code === "ArrowUp" || code === "KeyW") keys.up = value;
    else if (code === "ArrowDown" || code === "KeyS") keys.down = value;
  }

  function onKeyDown(e) {
    if (GAME_KEYS.includes(e.code)) e.preventDefault(); // ページがスクロールしないように
    touchMode = false; // キーボードを使い始めたら、画面のボタンは隠す
    setKey(e.code, true);
    if (e.code === "Space") {
      if (!e.repeat) {
        if (state === "playing") attackQueued = true;
        else onConfirm();
      }
    } else if (e.code === "Enter") {
      if (!e.repeat) onConfirm();
    } else if (e.code === "Escape") {
      exitGame();
    }
  }

  function onKeyUp(e) {
    if (GAME_KEYS.includes(e.code)) e.preventDefault(); // スペースでボタンが押されてしまうのを防ぐ
    setKey(e.code, false);
  }

  function resetInput() {
    keys = { up: false, down: false, left: false, right: false };
    stick.id = null;
    stick.x = 0;
    stick.y = 0;
    attackQueued = false;
    attackPointerId = null;
  }

  function onBlur() {
    resetInput();
  }

  // ポインタ位置 → ゲーム内ドット座標
  function toGame(e) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) * W) / rect.width,
      y: ((e.clientY - rect.top) * H) / rect.height,
    };
  }

  /* タッチ操作：画面の左半分を触るとスティック（触れた位置からのドラッグ量で向きが決まる）、
     右半分を触ると攻撃。マウスでも同じように動く。 */
  const STICK_RADIUS = 18; // これだけドラッグすると、スティックが最大に倒れる
  const STICK_DEAD = 0.18; // これ以下の傾きは「動かない」とみなす

  function onPointerDown(e) {
    canvas.focus({ preventScroll: true });
    if (e.pointerType === "touch") touchMode = true;
    if (state === "over") {
      onConfirm();
      return;
    }
    const p = toGame(e);
    if (p.x < W / 2) {
      if (stick.id !== null) return;
      stick.id = e.pointerId;
      stick.startX = p.x;
      stick.startY = p.y;
      stick.x = 0;
      stick.y = 0;
    } else {
      if (state === "playing") attackQueued = true;
      attackPointerId = e.pointerId;
    }
    try {
      canvas.setPointerCapture(e.pointerId); // 指が画面の外に出ても追いかける
    } catch (err) {
      // 対応していない環境では何もしない
    }
  }

  function onPointerMove(e) {
    if (e.pointerId !== stick.id) return;
    const p = toGame(e);
    let dx = (p.x - stick.startX) / STICK_RADIUS;
    let dy = (p.y - stick.startY) / STICK_RADIUS;
    const len = Math.hypot(dx, dy);
    if (len > 1) {
      dx /= len;
      dy /= len;
    }
    if (len < STICK_DEAD) {
      dx = 0;
      dy = 0;
    }
    stick.x = dx;
    stick.y = dy;
  }

  function onPointerUp(e) {
    if (e.pointerId === stick.id) {
      stick.id = null;
      stick.x = 0;
      stick.y = 0;
    }
    if (e.pointerId === attackPointerId) attackPointerId = null;
  }

  function onContextMenu(e) {
    e.preventDefault(); // 長押しメニューを出さない
  }

  /* ==============================================================
     5. 更新（update）
  ============================================================== */

  function playerCenter() {
    return { x: player.x, y: player.y };
  }

  function aliveZombies() {
    return zombies.filter((z) => !z.dead);
  }

  function hurtZombie(z, damage, fromX, fromY, knock) {
    if (z.dead) return;
    z.hp -= damage;
    z.flash = 6;
    if (knock) {
      const d = dist(z.x, z.y, fromX, fromY) || 1;
      z.x += ((z.x - fromX) / d) * knock;
      z.y += ((z.y - fromY) / d) * knock;
    }
    if (z.hp <= 0) {
      z.dead = true;
      spawnParticles(z.x, z.y, 8, "#7bd35f", 1.6);
    } else {
      spawnParticles(z.x, z.y, 3, "#ffffff", 1);
    }
  }

  /* ---------- 攻撃 ---------- */

  function fireFist() {
    const fx = Math.cos(player.face);
    const fy = Math.sin(player.face);
    const hx = player.x + fx * FIST_REACH;
    const hy = player.y + fy * FIST_REACH;
    // 範囲に入っている全員にダメージ。そのうち、いちばん近い1体だけは高火力
    const inRange = aliveZombies().filter((z) => dist(z.x, z.y, hx, hy) < FIST_RADIUS);
    let target = null;
    let bestD = Infinity;
    inRange.forEach((z) => {
      const d = dist(z.x, z.y, hx, hy);
      if (d < bestD) {
        bestD = d;
        target = z;
      }
    });
    inRange.forEach((z) => {
      hurtZombie(z, z === target ? FIST_TARGET_DAMAGE : FIST_AREA_DAMAGE, player.x, player.y, 4);
    });
    effects.push({ type: "punch", x: hx, y: hy, angle: player.face, life: 8, max: 8 });
  }

  function fireSword() {
    aliveZombies().forEach((z) => {
      if (dist(z.x, z.y, player.x, player.y) <= SWORD_RADIUS) {
        hurtZombie(z, SWORD_DAMAGE, player.x, player.y, 6);
      }
    });
    effects.push({ type: "spin", life: 14, max: 14, start: player.face });
  }

  function fireBow() {
    projectiles.push({
      kind: "arrow",
      x: player.x,
      y: player.y,
      vx: Math.cos(player.face) * ARROW_SPEED,
      vy: Math.sin(player.face) * ARROW_SPEED,
      angle: player.face,
      hit: new Set(), // 同じゾンビに2回当たらないように
    });
  }

  function pickRandomZombie() {
    const list = aliveZombies();
    return list.length ? list[Math.floor(Math.random() * list.length)] : null;
  }

  function fireFire() {
    projectiles.push({
      kind: "fire",
      x: player.x,
      y: player.y,
      target: pickRandomZombie(),
      age: 0,
    });
  }

  // 攻撃ボタン：ゲージがたまっている道具を、まとめて発動する
  function doAttack() {
    tools.forEach((t) => {
      if (t.gauge < 1) return;
      // ファイヤーボールは、敵が1体もいないときは撃たない（ゲージはそのまま残す）
      if (t.type === "fire" && aliveZombies().length === 0) return;
      t.gauge = 0;
      if (t.type === "fist") fireFist();
      else if (t.type === "sword") fireSword();
      else if (t.type === "bow") fireBow();
      else if (t.type === "fire") fireFire();
    });
  }

  function explode(x, y) {
    aliveZombies().forEach((z) => {
      if (dist(z.x, z.y, x, y) <= FIRE_BLAST_RADIUS) hurtZombie(z, FIRE_DAMAGE, x, y, 3);
    });
    effects.push({ type: "boom", x, y, life: 14, max: 14 });
    spawnParticles(x, y, 10, "#ff9f1c", 2);
  }

  function updateProjectiles() {
    projectiles.forEach((p) => {
      if (p.kind === "arrow") {
        p.x += p.vx;
        p.y += p.vy;
        // 貫通：通り道のゾンビ全員に、1回ずつダメージ
        aliveZombies().forEach((z) => {
          if (!p.hit.has(z) && dist(z.x, z.y, p.x, p.y) < 7) {
            p.hit.add(z);
            hurtZombie(z, ARROW_DAMAGE, p.x - p.vx, p.y - p.vy, 2);
          }
        });
        if (p.x < -12 || p.x > W + 12 || p.y < -12 || p.y > H + 12) p.done = true;
      } else if (p.kind === "fire") {
        p.age += 1;
        // 標的がやられたら、別のランダムな敵へ。1体もいなければ消える
        if (!p.target || p.target.dead) p.target = pickRandomZombie();
        if (!p.target) {
          p.done = true;
          return;
        }
        const d = dist(p.x, p.y, p.target.x, p.target.y) || 1;
        // 飛んでいる間はダメージなし。標的に届いたときだけ爆発する
        if (d < 6) {
          explode(p.target.x, p.target.y);
          p.done = true;
          return;
        }
        p.x += ((p.target.x - p.x) / d) * FIRE_SPEED;
        p.y += ((p.target.y - p.y) / d) * FIRE_SPEED;
        if (p.age % 2 === 0) spawnParticles(p.x, p.y, 1, "#ff9f1c", 0.4);
      }
    });
    projectiles = projectiles.filter((p) => !p.done);
  }

  function updateEffects() {
    effects.forEach((ef) => (ef.life -= 1));
    effects = effects.filter((ef) => ef.life > 0);
  }

  /* ---------- ゾンビ ---------- */

  function spawnZombie() {
    if (zombies.length >= ZOMBIE_MAX) return;
    // 画面のランダムな端から入ってくる。プレイヤーのすぐ隣には出さない
    let x = 0;
    let y = 0;
    for (let tries = 0; tries < 6; tries++) {
      const edge = Math.floor(Math.random() * 4);
      if (edge === 0) { x = rand(0, W); y = -8; }
      else if (edge === 1) { x = W + 8; y = rand(0, H); }
      else if (edge === 2) { x = rand(0, W); y = H + 8; }
      else { x = -8; y = rand(0, H); }
      if (dist(x, y, player.x, player.y) > 50) break;
    }
    zombies.push({
      x,
      y,
      hp: ZOMBIE_HP,
      speed: rand(ZOMBIE_SPEED_MIN, ZOMBIE_SPEED_MAX),
      flash: 0,
      dead: false,
      phase: rand(0, 100),
    });
  }

  // ゾンビが向かう相手：いちばん近い「プレイヤー」か「おじさん」
  function nearestTarget(z) {
    let target = { x: player.x, y: player.y, kind: "player" };
    let bestD = dist(z.x, z.y, player.x, player.y);
    uncles.forEach((u) => {
      const d = dist(z.x, z.y, u.x, u.y);
      if (d < bestD) {
        bestD = d;
        target = { x: u.x, y: u.y, kind: "uncle", uncle: u };
      }
    });
    return target;
  }

  function updateZombies() {
    // 出現：時間がたつほど間隔が短く、数も増える
    spawnTimer -= 1;
    if (spawnTimer <= 0) {
      const n = spawnCount(seconds());
      for (let i = 0; i < n; i++) spawnZombie();
      spawnTimer = spawnInterval(seconds());
    }

    zombies.forEach((z) => {
      if (z.dead) return;
      if (z.flash > 0) z.flash -= 1;
      const t = nearestTarget(z);
      const d = dist(z.x, z.y, t.x, t.y) || 1;
      z.x += ((t.x - z.x) / d) * z.speed;
      z.y += ((t.y - z.y) / d) * z.speed;
    });

    // ゾンビどうしが重なりすぎないよう、少しだけ押し合う
    for (let i = 0; i < zombies.length; i++) {
      const a = zombies[i];
      if (a.dead) continue;
      for (let j = i + 1; j < zombies.length; j++) {
        const b = zombies[j];
        if (b.dead) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const d = Math.hypot(dx, dy);
        if (d > 0 && d < 7) {
          const push = (7 - d) * 0.25;
          a.x -= (dx / d) * push;
          a.y -= (dy / d) * push;
          b.x += (dx / d) * push;
          b.y += (dy / d) * push;
        }
      }
    }

    // --- 当たり判定 ---
    zombies.forEach((z) => {
      if (z.dead) return;
      // おじさんに当たる → おじさんは消える（ゾンビも消える）
      for (const u of uncles) {
        if (!u.dead && dist(z.x, z.y, u.x, u.y) < CONTACT_RANGE + 1) {
          u.dead = true;
          z.dead = true;
          spawnParticles(u.x, u.y, 12, UNCLE_ROBES[u.type][0], 2);
          uncleTimers[u.type] = rand(UNCLE_RESPAWN_MIN, UNCLE_RESPAWN_MAX);
          return;
        }
      }
      // プレイヤーに当たる → そのゾンビとハートが1つ消える
      if (player.iframes === 0 && dist(z.x, z.y, player.x, player.y) < CONTACT_RANGE) {
        z.dead = true;
        player.hearts -= 1;
        player.iframes = IFRAMES;
        spawnParticles(player.x, player.y, 10, "#ff4d6d", 2);
        if (player.hearts <= 0) gameOver();
      }
    });

    zombies = zombies.filter((z) => !z.dead);
    uncles = uncles.filter((u) => !u.dead);
  }

  /* ---------- 道具おじさん・アイテム ---------- */

  function updateUncles() {
    // 魔法陣 → おじさんが現れる
    circles.forEach((c) => {
      c.frames += 1;
      if (c.frames === SUMMON_FRAMES) {
        // 現れてから1つ目の道具ができるまでも、ふだんと同じ間隔（ゲージが空から満タンまでたまる）
        uncles.push({ type: c.type, x: c.x, y: c.y, itemTimer: ITEM_INTERVAL, dead: false, born: frameCount });
      }
    });
    circles = circles.filter((c) => c.frames < SUMMON_FRAMES + 24);

    // 出ていない種類のおじさんは、タイマーが0になると魔法陣で現れる
    UNCLE_TYPES.forEach((type) => {
      const present = uncles.some((u) => u.type === type) || circles.some((c) => c.type === type);
      if (present) return;
      uncleTimers[type] -= 1;
      if (uncleTimers[type] <= 0) {
        const pos = randomAreaPoint();
        circles.push({ type, x: pos.x, y: pos.y, frames: 0 });
      }
    });

    // おじさんは、一定時間ごとに自分の道具をまわりに作る
    uncles.forEach((u) => {
      u.itemTimer -= 1;
      if (u.itemTimer > 0) return;
      u.itemTimer = ITEM_INTERVAL;
      const count = pickups.filter((p) => p.kind === "tool" && p.type === u.type).length;
      if (count >= ITEMS_PER_UNCLE_MAX) return;
      const a = rand(0, Math.PI * 2);
      const r = rand(16, 30);
      pickups.push({
        kind: "tool",
        type: u.type,
        x: clamp(u.x + Math.cos(a) * r, 8, W - 8),
        y: clamp(u.y + Math.sin(a) * r, 24, H - 8),
        phase: rand(0, 6),
      });
    });

    // ときどき、ハートを全回復するアイテムが落ちる
    heartTimer -= 1;
    if (heartTimer <= 0) {
      const onField = pickups.some((p) => p.kind === "heart");
      if (!onField && player.hearts < HEARTS_MAX) {
        const pos = randomAreaPoint();
        pickups.push({ kind: "heart", x: pos.x, y: pos.y, phase: rand(0, 6) });
        heartTimer = rand(1500, 2400);
      } else {
        heartTimer = 600; // すでにある／ハートが満タンのときは、少し待ってもう一度
      }
    }
  }

  function collectPickups() {
    pickups = pickups.filter((p) => {
      if (dist(p.x, p.y, player.x, player.y) > PICKUP_RANGE) return true;
      if (p.kind === "heart") {
        player.hearts = HEARTS_MAX;
        addFloatText("FULL!", player.x, player.y - 14, "#ff4d6d");
        spawnParticles(player.x, player.y, 10, "#ff4d6d", 1.6);
      } else {
        const owned = tools.find((t) => t.type === p.type);
        if (owned) {
          owned.level += 1; // すでに持っている：ためる速さが少し上がる
          addFloatText("UP!", player.x, player.y - 14, TOOLS[p.type].color);
        } else {
          tools.push({ type: p.type, gauge: 0, level: 0 }); // 初めて取った：新しいゲージが増える
          addFloatText("NEW!", player.x, player.y - 14, TOOLS[p.type].color);
        }
        spawnParticles(player.x, player.y, 10, TOOLS[p.type].color, 1.6);
      }
      return false;
    });
  }

  /* ---------- プレイヤー ---------- */

  function updatePlayer() {
    const v = moveVector();
    const len = Math.hypot(v.x, v.y);
    player.moving = len > 0.01;
    if (player.moving) {
      player.x += v.x * PLAYER_SPEED;
      player.y += v.y * PLAYER_SPEED;
      player.face = Math.atan2(v.y, v.x); // 動いた向きを向く
    }
    // 画面の外には出られない
    player.x = clamp(player.x, 5, W - 5);
    player.y = clamp(player.y, 7, H - 7);
    if (player.iframes > 0) player.iframes -= 1;

    // 道具のゲージがたまっていく
    tools.forEach((t) => {
      t.gauge = Math.min(1, t.gauge + (1 / TOOLS[t.type].baseFrames) * Math.pow(UPGRADE_RATE, t.level));
    });

    if (attackQueued) {
      attackQueued = false;
      doAttack();
    }
  }

  function gameOver() {
    state = "over";
    overAt = performance.now();
    const sec = seconds();
    newBest = sec > best;
    if (newBest) {
      best = sec;
      saveBest(best);
    }
    resetInput();
  }

  function updatePlaying() {
    playFrames += 1;
    updatePlayer();
    updateProjectiles();
    updateEffects();
    updateZombies();
    if (state !== "playing") return; // 今のフレームでゲームオーバーになったら、ここまで
    updateUncles();
    collectPickups();
  }

  function update() {
    frameCount += 1;

    particles.forEach((p) => {
      p.x += p.vx;
      p.y += p.vy;
      p.life -= 1;
    });
    particles = particles.filter((p) => p.life > 0);
    floatTexts.forEach((t) => {
      t.y -= 0.3;
      t.life -= 1;
    });
    floatTexts = floatTexts.filter((t) => t.life > 0);

    if (state === "countdown") {
      countdownFrames -= 1;
      if (countdownFrames <= 0) {
        state = "playing";
        goFlash = 40;
      }
    } else if (state === "playing") {
      if (goFlash > 0) goFlash -= 1;
      updatePlaying();
    } else if (state === "over") {
      updateEffects();
    }
  }

  /* ==============================================================
     6. 描画（draw）
  ============================================================== */

  function facingDir() {
    const c = Math.cos(player.face);
    const s = Math.sin(player.face);
    if (Math.abs(c) >= Math.abs(s)) return c >= 0 ? "right" : "left";
    return s >= 0 ? "down" : "up";
  }

  function drawSpriteCentered(spr, x, y) {
    ctx.drawImage(spr, Math.round(x - spr.width / 2), Math.round(y - spr.height / 2));
  }

  // 魔法陣：回りながら、ふくらんで、消えていく
  function drawCircle(c) {
    const t = c.frames / SUMMON_FRAMES;
    const grow = Math.min(1, c.frames / 30);
    const fade = c.frames > SUMMON_FRAMES ? 1 - (c.frames - SUMMON_FRAMES) / 24 : 1;
    if (fade <= 0) return;
    const rx = 17 * grow;
    const ry = 10 * grow;
    ctx.globalAlpha = 0.9 * fade;
    for (let i = 0; i < 28; i++) {
      const a = (i / 28) * Math.PI * 2 + frameCount * 0.04;
      px(c.x + Math.cos(a) * rx, c.y + Math.sin(a) * ry, 1, 1, i % 2 ? "#b58cff" : "#5df2ff");
    }
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 - frameCount * 0.07;
      px(c.x + Math.cos(a) * rx * 0.55, c.y + Math.sin(a) * ry * 0.55, 2, 1, "#ffffff");
    }
    // 光の柱（現れる直前に強くなる）
    const h = Math.floor(22 * t * grow);
    ctx.globalAlpha = 0.35 * fade;
    px(c.x - 3, c.y - h, 7, h, "#b58cff");
    ctx.globalAlpha = 1;
  }

  function drawPickup(p) {
    const bob = Math.sin(frameCount / 12 + p.phase) * 2;
    const spr = p.kind === "heart" ? sprites.heart : sprites[p.type];
    // 影
    px(p.x - 3, p.y + 5, 7, 1, "rgba(0,0,0,0.35)");
    drawSpriteCentered(spr, p.x, p.y + bob);
  }

  function drawZombie(z) {
    const frame = Math.floor((frameCount + z.phase) / 10) % 2;
    const spr = getZombieSprite(frame, z.flash > 0);
    px(z.x - 4, z.y + 5, 9, 1, "rgba(0,0,0,0.35)");
    drawSpriteCentered(spr, z.x, z.y);
  }

  function drawUncle(u) {
    const spr = getUncleSprite(u.type);
    const pop = Math.min(1, (frameCount - u.born) / 10); // 現れたとき、下からぽんと出る
    const top = Math.round(u.y - spr.height / 2 + (1 - pop) * 8);
    px(u.x - 5, u.y + 7, 11, 1, "rgba(0,0,0,0.35)");
    ctx.drawImage(spr, Math.round(u.x - spr.width / 2), top);

    // 頭の上のゲージ：次の道具ができるまで。たまりきると道具が1つ作られて、また空に戻る
    const ratio = clamp(1 - u.itemTimer / ITEM_INTERVAL, 0, 1);
    const gx = Math.round(u.x) - 7;
    const gy = top - 5;
    px(gx, gy, 14, 3, "#05071a");
    const nearlyFull = ratio > 0.92;
    const fillColor = nearlyFull && Math.floor(frameCount / 4) % 2 ? "#ffffff" : UNCLE_ROBES[u.type][0];
    px(gx + 1, gy + 1, Math.round(12 * ratio), 1, fillColor);
  }

  function drawPlayer() {
    if (player.iframes > 0 && Math.floor(frameCount / 3) % 2 === 0) return; // ダメージ後の点滅
    const frame = player.moving ? Math.floor(frameCount / 7) % 2 : 0;
    const spr = getPlayerSprite(facingDir(), frame);
    px(player.x - 4, player.y + 6, 9, 1, "rgba(0,0,0,0.35)");
    drawSpriteCentered(spr, player.x, player.y);
  }

  function drawProjectile(p) {
    if (p.kind === "arrow") {
      const dx = Math.cos(p.angle);
      const dy = Math.sin(p.angle);
      for (let i = 0; i < 9; i++) px(p.x - dx * i, p.y - dy * i, 1, 1, i < 2 ? "#ffffff" : "#d8e2ff");
      px(p.x + dx, p.y + dy, 2, 2, "#ffffff");
    } else if (p.kind === "fire") {
      drawSpriteCentered(sprites.fireball, p.x, p.y);
    }
  }

  function drawEffect(ef) {
    const t = 1 - ef.life / ef.max; // 0 → 1
    if (ef.type === "punch") {
      const dx = Math.cos(ef.angle);
      const dy = Math.sin(ef.angle);
      drawSpriteCentered(sprites.fist, ef.x, ef.y);
      for (let i = 1; i <= 3; i++) px(ef.x - dx * (8 + i * 2), ef.y - dy * (8 + i * 2), 1, 1, "#ffffff");
    } else if (ef.type === "spin") {
      // 回し斬り：プレイヤーのまわりを、白い弧がぐるっと一周する
      const head = ef.start + t * Math.PI * 2;
      for (let i = 0; i < 16; i++) {
        const a = head - i * 0.11;
        const r = SWORD_RADIUS - 3;
        const color = i < 4 ? "#ffffff" : "#9fc2ff";
        px(player.x + Math.cos(a) * r, player.y + Math.sin(a) * r, 2, 2, color);
        if (i < 10) px(player.x + Math.cos(a) * (r - 4), player.y + Math.sin(a) * (r - 4), 1, 1, "#5d8bff");
      }
    } else if (ef.type === "boom") {
      const r = lerp(3, FIRE_BLAST_RADIUS, t);
      if (t < 0.4) RetroKit.fillCircle(ctx, ef.x, ef.y, Math.round(r * 0.7), "#ffd93d");
      RetroKit.ringCircle(ctx, ef.x, ef.y, r, "#ff9f1c");
      RetroKit.ringCircle(ctx, ef.x, ef.y, r * 0.7, "#ff4d6d");
    }
  }

  /* ---------- HUD：ハート・時間・道具ゲージ だけ ---------- */
  function drawHud() {
    for (let i = 0; i < HEARTS_MAX; i++) {
      ctx.drawImage(i < player.hearts ? sprites.heart : sprites.heartEmpty, 4 + i * 11, 4);
    }

    // 時間（生き残った秒数）。背後に何が来ても読めるよう、薄い下地を敷く
    const timeText = formatTime(seconds());
    const tw = RetroKit.textWidth(timeText, 1);
    ctx.fillStyle = "rgba(5,7,26,0.55)";
    ctx.fillRect(W - 4 - tw - 2, 3, tw + 4, 10);
    drawTextShadow(timeText, W - 4, 5, "#ffffff", 1, "right");

    // 道具ゲージ：アイコンの下に、たまり具合のバー。たまりきったら点滅して知らせる
    tools.forEach((t, i) => {
      const x = 4 + i * 20;
      const ready = t.gauge >= 1;
      const bob = ready && Math.floor(frameCount / 8) % 2 ? -1 : 0;
      ctx.drawImage(sprites[t.type], x, 17 + bob);
      px(x, 28, 16, 3, "#05071a");
      px(x + 1, 29, Math.round(14 * t.gauge), 1, ready ? (Math.floor(frameCount / 5) % 2 ? "#ffffff" : "#ffd93d") : TOOLS[t.type].color);
      if (t.level > 0) {
        // 強化した回数ぶん、小さな点を並べる
        for (let k = 0; k < Math.min(t.level, 6); k++) px(x + k * 3, 32, 2, 1, "#ffd93d");
      }
    });
  }

  /* ---------- スマホ用：スティックと攻撃ボタン ---------- */
  function drawControls() {
    const baseX = 38;
    const baseY = H - 42;
    ctx.globalAlpha = 0.5;
    RetroKit.fillCircle(ctx, baseX, baseY, 21, "#05071a");
    RetroKit.ringCircle(ctx, baseX, baseY, 21, "#ffffff", 70);
    ctx.globalAlpha = 0.85;
    RetroKit.fillCircle(ctx, baseX + stick.x * 10, baseY + stick.y * 10, 8, stick.id !== null ? "#ffffff" : "#9fb0ff");

    const bx = W - 38;
    const by = H - 42;
    const pressed = attackPointerId !== null;
    const anyReady = tools.some((t) => t.gauge >= 1);
    ctx.globalAlpha = 0.5;
    RetroKit.fillCircle(ctx, bx, by, 21, pressed ? "#ff4d6d" : "#05071a");
    ctx.globalAlpha = anyReady && Math.floor(frameCount / 8) % 2 ? 1 : 0.7;
    RetroKit.ringCircle(ctx, bx, by, 21, anyReady ? "#ffd93d" : "#ffffff", 70);
    ctx.globalAlpha = 0.95;
    ctx.drawImage(sprites.fist, bx - 9, by - 9, 18, 18); // こぶしのマーク（2倍に拡大）
    ctx.globalAlpha = 1;
  }

  function drawFloatTexts() {
    floatTexts.forEach((t) => drawTextShadow(t.text, t.x, t.y, t.color, 1, "center"));
  }

  function drawParticles() {
    particles.forEach((p) => px(p.x, p.y, 2, 2, p.color));
  }

  function drawWorld() {
    ctx.drawImage(bgCanvas, 0, 0);
    circles.forEach(drawCircle);
    pickups.forEach(drawPickup);

    // 奥にいるものから順に描く（下にいるほど手前に見える）
    const list = [];
    zombies.forEach((z) => list.push({ y: z.y, draw: () => drawZombie(z) }));
    uncles.forEach((u) => list.push({ y: u.y, draw: () => drawUncle(u) }));
    list.push({ y: player.y, draw: drawPlayer });
    list.sort((a, b) => a.y - b.y).forEach((item) => item.draw());

    projectiles.forEach(drawProjectile);
    effects.forEach(drawEffect);
    drawParticles();
    drawFloatTexts();
  }

  function drawCountdown() {
    const n = Math.ceil(countdownFrames / 60);
    RetroKit.drawText(ctx, String(n), W / 2 + 3, 123, "#05071a", 8, "center");
    RetroKit.drawText(ctx, String(n), W / 2, 120, "#ffffff", 8, "center");
  }

  function drawOver() {
    ctx.fillStyle = "rgba(5,7,26,0.7)";
    ctx.fillRect(0, 0, W, H);
    drawTextShadow("GAME", W / 2, 80, "#ff4d6d", 4, "center");
    drawTextShadow("OVER", W / 2, 114, "#ff4d6d", 4, "center");
    drawTextShadow(formatTime(seconds()), W / 2, 168, "#ffffff", 3, "center");
    if (newBest) {
      if (Math.floor(frameCount / 10) % 2 === 0) drawTextShadow("NEW BEST!", W / 2, 204, "#ffd93d", 2, "center");
    } else {
      drawTextShadow("BEST " + formatTime(best), W / 2, 204, "#8aa0ff", 1, "center");
    }
    if (performance.now() - overAt > 600 && Math.floor(frameCount / 30) % 2 === 0) {
      drawTextShadow("TAP TO HOME", W / 2, 258, "#ffffff", 1, "center");
    }
  }

  function draw() {
    ctx.imageSmoothingEnabled = false;
    drawWorld();
    drawHud();
    if (touchMode && state !== "over") drawControls();
    if (state === "countdown") drawCountdown();
    if (state === "playing" && goFlash > 0) drawTextShadow("GO!", W / 2, 110, "#c6ff3d", 6, "center");
    if (state === "over") drawOver();
  }

  /* ==============================================================
     7. 開く・閉じる・公開API
  ============================================================== */

  function startCountdown() {
    resetWorld();
    resetInput();
    state = "countdown";
    countdownFrames = 180; // 3秒
  }

  function open(targetCanvas, opts) {
    close(); // 二重起動の防止
    canvas = targetCanvas;
    options = opts || {};
    canvas.width = W; // ドット絵なので、実ピクセル数はそのまま。拡大は CSS が行う
    canvas.height = H;
    ctx = canvas.getContext("2d");
    ctx.imageSmoothingEnabled = false;
    buildSprites();
    buildBackground();

    best = loadBest();
    newBest = false;
    frameCount = 0;
    // スマホなど、指で操作する端末では最初から画面にスティックとボタンを出す
    touchMode = !!(window.matchMedia && window.matchMedia("(pointer: coarse)").matches);
    startCountdown(); // 開いたらすぐ、3秒カウントダウン

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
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
    if (canvas) {
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerup", onPointerUp);
      canvas.removeEventListener("pointercancel", onPointerUp);
      canvas.removeEventListener("contextmenu", onContextMenu);
    }
    resetInput();
  }

  loop = RetroKit.createLoop(update, draw);

  // ホーム画面を歩くゾンビが使う、ゾンビのドット絵（frame: 0 or 1）
  function zombieSprite(frame) {
    return getZombieSprite(frame, false);
  }

  /* ---------- テスト・デバッグ用（ゲームの動作には影響しない）---------- */
  function getState() {
    return {
      state,
      seconds: seconds(),
      best,
      touchMode,
      hearts: player.hearts,
      iframes: player.iframes,
      player: { x: player.x, y: player.y, face: player.face },
      stick: { x: stick.x, y: stick.y, id: stick.id },
      tools: tools.map((t) => ({ type: t.type, gauge: t.gauge, level: t.level })),
      zombies: zombies.map((z) => ({ x: z.x, y: z.y, hp: z.hp })),
      uncles: uncles.map((u) => ({ type: u.type, x: u.x, y: u.y, itemTimer: u.itemTimer })),
      circles: circles.map((c) => ({ type: c.type, x: c.x, y: c.y, frames: c.frames })),
      pickups: pickups.map((p) => ({ kind: p.kind, type: p.type, x: p.x, y: p.y })),
      projectiles: projectiles.map((p) => ({ kind: p.kind, x: p.x, y: p.y })),
      spawnIntervalNow: spawnInterval(seconds()),
      constants: { W, H, SWORD_RADIUS, FIST_REACH, FIST_RADIUS, ZOMBIE_HP, UPGRADE_RATE, ITEM_INTERVAL },
    };
  }
  const debug = {
    addZombie(x, y) {
      zombies.push({ x, y, hp: ZOMBIE_HP, speed: 0, flash: 0, dead: false, phase: 0 });
    },
    setPlayer(x, y, face) {
      player.x = x;
      player.y = y;
      if (face !== undefined) player.face = face;
    },
    fillGauges() {
      tools.forEach((t) => (t.gauge = 1));
    },
    giveTool(type) {
      if (!tools.some((t) => t.type === type)) tools.push({ type, gauge: 0, level: 0 });
    },
    summonUncle(type, x, y) {
      uncles.push({ type, x, y, itemTimer: 1, dead: false, born: frameCount - 20 });
    },
    addPickup(kind, type, x, y) {
      pickups.push({ kind, type, x, y, phase: 0 });
    },
    setTime(sec) {
      playFrames = sec * 60;
    },
    stopSpawning() {
      spawnTimer = 1e9;
    },
    freezeZombies() {
      zombies.forEach((z) => (z.speed = 0));
    },
    attack() {
      attackQueued = true;
    },
    setUncleTimer(type, frames) {
      uncleTimers[type] = frames;
    },
    setHearts(n) {
      player.hearts = n;
    },
  };

  return { open, close, zombieSprite, getState, debug };
})();
