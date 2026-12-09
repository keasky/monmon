"use strict";

/* ================================================================
   ミニゲーム「イカジャンプ風」（エンドレス）

   待ち時間（AIに問題を作ってもらっている間など）に遊ぶための、
   上へ上へと足場を登っていくジャンプゲーム。
   クイズ本体（script.js）とは独立していて、次の2つだけを公開する。

     SquidJumpGame.open(canvas, { onExit })  … ゲームを開始できる状態にする
     SquidJumpGame.close()                   … イベントやループを片付ける

   【遊び方】
     ← → / A D : 移動（画面の端は反対側につながっている）
     スペース / ↑ / W : ジャンプ
     Esc : ホームに戻る
   【アイテム】
     サカナ   … その場から大ジャンプ
     クラゲ   … 着地するまでに一度だけ空中でもう一度ジャンプできる
     ヒトデ   … 一定時間スピードアップ

   絵はすべて canvas で描いたオリジナルの図形。画像ファイルは使わない。

   構成:
     1. 定数
     2. 状態
     3. ワールド生成（足場・アイテム）
     4. 1フレームの更新（update）
     5. 描画（draw）
     6. 入力・ループ・公開API
================================================================ */

const SquidJumpGame = (function () {
  /* ==============================================================
     1. 定数
  ============================================================== */
  const W = 420;               // ゲーム内の論理サイズ（実際の表示サイズとは別）
  const H = 640;
  const STEP_MS = 1000 / 60;   // 物理演算は 60fps 固定（モニターのHzに依存させない）

  const GRAVITY = 0.55;
  const JUMP_V = 12.6;         // 通常ジャンプの初速
  const BIG_JUMP_V = 19.5;     // サカナの大ジャンプ
  const MAX_FALL_V = 16;
  const MOVE_SPEED = 4.2;
  const FAST_MOVE_SPEED = 6.8; // ヒトデ中の移動速度
  const FAST_FRAMES = 60 * 8;  // ヒトデの効果時間（8秒）
  const COYOTE_FRAMES = 6;     // 足場から歩いて落ちた直後でもジャンプできる猶予
  const JUMP_BUFFER_FRAMES = 7;// 着地の少し前にスペースを押しても反応する猶予

  const PLAYER_W = 28;
  const PLAYER_H = 30;
  const PLATFORM_H = 12;

  const BEST_KEY = "deutschKarten.squidJumpBest";
  const FONT = '"Hiragino Sans","Yu Gothic UI","Segoe UI",system-ui,sans-serif';

  // アイテムの種類と出やすさ
  const ITEM_TYPES = [
    { type: "fish", weight: 0.3 },
    { type: "jelly", weight: 0.4 },
    { type: "star", weight: 0.3 },
  ];

  /* ==============================================================
     2. 状態
  ============================================================== */
  let canvas = null;
  let ctx = null;
  let options = {};
  let isOpen = false;
  let rafId = null;
  let lastTs = null;
  let accumulator = 0;

  let state = "ready";          // "ready" | "playing" | "over"
  let keys = { left: false, right: false };
  let jumpBuffer = 0;           // ジャンプ入力の残りフレーム数
  let frameCount = 0;

  let player, platforms, items, particles, bubbles;
  let cameraY, startY, maxHeight, score, best, topY, lastCenterX, overAt;

  /* ==============================================================
     便利関数
  ============================================================== */
  function lerp(a, b, t) {
    return a + (b - a) * t;
  }
  function clamp(v, min, max) {
    return Math.max(min, Math.min(max, v));
  }
  function rand(min, max) {
    return min + Math.random() * (max - min);
  }

  // 角丸の四角を描く（古いブラウザでも動くよう roundRect を使わない）
  function roundedRectPath(x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }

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

  /* ==============================================================
     3. ワールド生成
  ============================================================== */

  // 高さに応じた難しさ（0〜1）。スコア1200あたりで最大。
  function difficulty() {
    return clamp(score / 1200, 0, 1);
  }

  function makePlatform(x, y, w, moving) {
    const d = difficulty();
    const colors = ["#ff5c8a", "#7c5cff", "#19d3c5"];
    return {
      x,
      y,
      w,
      moving: !!moving,
      vx: moving ? (Math.random() < 0.5 ? -1 : 1) * rand(0.8, 1.6) * (0.8 + d * 0.6) : 0,
      color: moving ? "#ffb23d" : colors[Math.floor(Math.random() * colors.length)],
    };
  }

  // 重み付きでアイテムの種類を選ぶ
  function pickItemType() {
    let r = Math.random();
    for (const t of ITEM_TYPES) {
      if (r < t.weight) return t.type;
      r -= t.weight;
    }
    return ITEM_TYPES[0].type;
  }

  /**
   * 画面の上（limitY より上）まで足場を作り足す。
   * 次の足場は「ジャンプで届く範囲」に必ず収まるように、
   * 縦の間隔から横方向に届く距離を計算して位置を決めている。
   */
  function spawnPlatformsUntil(limitY) {
    while (topY > limitY) {
      const d = difficulty();
      const gap = Math.min(lerp(66, 116, d) * rand(0.88, 1.12), 120);
      const width = lerp(120, 64, d) * rand(0.9, 1.1);

      // この縦の間隔のとき、ジャンプの落下中に足場の高さへ届くまでの時間 → 横に動ける距離
      const disc = Math.max(0, JUMP_V * JUMP_V - 2 * GRAVITY * gap);
      const timeToDescend = (JUMP_V + Math.sqrt(disc)) / GRAVITY;
      const reach = MOVE_SPEED * timeToDescend * 0.7; // 余裕を見て7割

      const centerX = clamp(lastCenterX + rand(-reach, reach), width / 2, W - width / 2);
      topY -= gap;

      const moving = score > 200 && Math.random() < lerp(0.08, 0.3, d);
      const platform = makePlatform(centerX - width / 2, topY, width, moving);
      platforms.push(platform);
      lastCenterX = centerX;

      // 一定の高さを超えたら、ときどきアイテムを置く
      if (startY - topY > 220 && Math.random() < 0.13) {
        items.push({
          type: pickItemType(),
          platform,
          x: centerX,
          y: topY - 26,
          r: 13,
        });
      }
    }
  }

  function resetWorld() {
    score = 0; // 足場の難しさ計算（difficulty）が最初から正しい値を使えるように
    platforms = [];
    items = [];
    particles = [];
    cameraY = 0; // 画面の上端が指すワールド座標（上へ登るほど小さく＝マイナスになる）
    const groundY = H - 70;

    platforms.push(makePlatform(W / 2 - 90, groundY, 180, false));
    platforms[0].color = "#7c5cff";
    topY = groundY;
    lastCenterX = W / 2;

    player = {
      x: W / 2 - PLAYER_W / 2,
      y: groundY - PLAYER_H,
      vx: 0,
      vy: 0,
      onGround: true,
      groundPlatform: platforms[0],
      coyote: COYOTE_FRAMES,
      face: 1,
      airJumps: 0, // クラゲで得た空中ジャンプの残り回数
      fastLeft: 0, // ヒトデの残りフレーム
    };

    startY = player.y;
    maxHeight = 0;
    score = 0;
    jumpBuffer = 0;
    spawnPlatformsUntil(cameraY - 300);
  }

  function resetBubbles() {
    bubbles = [];
    for (let i = 0; i < 26; i++) {
      bubbles.push({
        x: rand(0, W),
        y: rand(0, H),
        r: rand(2, 7),
        speed: rand(0.15, 0.5),
        parallax: rand(0.1, 0.4),
      });
    }
  }

  /* ==============================================================
     4. 1フレームの更新
  ============================================================== */

  function spawnParticles(x, y, count, color, power) {
    for (let i = 0; i < count; i++) {
      particles.push({
        x,
        y,
        vx: rand(-power, power),
        vy: rand(-power, 0),
        life: rand(18, 32),
        max: 32,
        r: rand(1.5, 3.2),
        color,
      });
    }
  }

  function updateParticles() {
    particles.forEach((p) => {
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.18;
      p.life -= 1;
    });
    particles = particles.filter((p) => p.life > 0);
  }

  function updateBubbles() {
    bubbles.forEach((b) => {
      b.y -= b.speed;
      if (b.y < -10) {
        b.y = H + 10;
        b.x = rand(0, W);
      }
    });
  }

  function doJump(velocity) {
    player.vy = -velocity;
    player.onGround = false;
    player.groundPlatform = null;
    player.coyote = 0;
    spawnParticles(player.x + PLAYER_W / 2, player.y + PLAYER_H, 6, "#c6ff3d", 1.8);
  }

  // ジャンプ入力の処理：地面（または歩いて落ちた直後）→ 通常ジャンプ、空中 → クラゲの空中ジャンプ
  function tryJump() {
    if (jumpBuffer <= 0) return;
    if (player.onGround || player.coyote > 0) {
      doJump(JUMP_V);
      jumpBuffer = 0;
    } else if (player.airJumps > 0) {
      doJump(JUMP_V * 0.95);
      player.airJumps -= 1;
      jumpBuffer = 0;
    }
  }

  function collectItem(item) {
    const cx = player.x + PLAYER_W / 2;
    const cy = player.y + PLAYER_H / 2;
    if (item.type === "fish") {
      // サカナ：その場から大ジャンプ
      player.vy = -BIG_JUMP_V;
      player.onGround = false;
      player.groundPlatform = null;
      player.coyote = 0;
      spawnParticles(cx, cy, 14, "#9fd8ff", 3);
    } else if (item.type === "jelly") {
      // クラゲ：着地するまでに一度だけ空中ジャンプできる
      player.airJumps = 1;
      spawnParticles(cx, cy, 12, "#7dfff0", 2.4);
    } else if (item.type === "star") {
      // ヒトデ：しばらくスピードアップ
      player.fastLeft = FAST_FRAMES;
      spawnParticles(cx, cy, 14, "#ffd93d", 3);
    }
  }

  function update() {
    frameCount += 1;
    updateBubbles();
    updateParticles();
    if (state !== "playing") return;

    // --- 動く足場 ---
    platforms.forEach((p) => {
      if (!p.moving) return;
      p.x += p.vx;
      if (p.x < 0) { p.x = 0; p.vx *= -1; }
      if (p.x + p.w > W) { p.x = W - p.w; p.vx *= -1; }
    });
    items.forEach((it) => {
      it.x = it.platform.x + it.platform.w / 2; // アイテムは足場と一緒に動く
    });

    // --- 左右の入力 ---
    const dir = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
    const speed = player.fastLeft > 0 ? FAST_MOVE_SPEED : MOVE_SPEED;
    player.vx += (dir * speed - player.vx) * (player.onGround ? 0.35 : 0.22);
    if (dir !== 0) player.face = dir;
    if (player.fastLeft > 0) player.fastLeft -= 1;

    // 動く足場に乗っているときは一緒に運ばれる
    if (player.onGround && player.groundPlatform && player.groundPlatform.moving) {
      player.x += player.groundPlatform.vx;
    }

    // --- ジャンプ ---
    if (jumpBuffer > 0) jumpBuffer -= 1;
    tryJump();

    // --- 移動 ---
    const prevBottom = player.y + PLAYER_H;
    player.x += player.vx;
    // 画面の左右の端は反対側につながっている
    const centerX = player.x + PLAYER_W / 2;
    if (centerX < 0) player.x += W;
    if (centerX > W) player.x -= W;

    player.vy = Math.min(player.vy + GRAVITY, MAX_FALL_V);
    player.y += player.vy;

    // --- 足場との当たり判定（落ちているときだけ、上から乗れる）---
    const wasOnGround = player.onGround;
    player.onGround = false;
    player.groundPlatform = null;

    if (player.vy >= 0) {
      const newBottom = player.y + PLAYER_H;
      for (const p of platforms) {
        const overlapsX = player.x + PLAYER_W - 5 > p.x && player.x + 5 < p.x + p.w;
        if (overlapsX && prevBottom <= p.y + 1 && newBottom >= p.y) {
          player.y = p.y - PLAYER_H;
          player.vy = 0;
          player.onGround = true;
          player.groundPlatform = p;
          if (!wasOnGround) {
            player.airJumps = 0; // クラゲの効果は着地すると消える
            spawnParticles(player.x + PLAYER_W / 2, p.y, 5, p.color, 1.6);
          }
          break;
        }
      }
    }

    if (player.onGround) {
      player.coyote = COYOTE_FRAMES;
    } else if (player.coyote > 0) {
      player.coyote -= 1;
    }

    // --- アイテム取得 ---
    for (let i = items.length - 1; i >= 0; i--) {
      const it = items[i];
      const dx = player.x + PLAYER_W / 2 - it.x;
      const dy = player.y + PLAYER_H / 2 - it.y;
      if (dx * dx + dy * dy < (it.r + 14) * (it.r + 14)) {
        collectItem(it);
        items.splice(i, 1);
      }
    }

    // --- スコアとカメラ ---
    maxHeight = Math.max(maxHeight, startY - player.y);
    score = Math.floor(maxHeight / 10);

    const targetCam = player.y - H * 0.4;
    if (targetCam < cameraY) cameraY += (targetCam - cameraY) * 0.18;

    spawnPlatformsUntil(cameraY - 300); // 大ジャンプでも足場が途切れないよう、画面の上に余裕を持って作る

    // 画面の下に消えた足場・アイテムは捨てる
    const cutoff = cameraY + H + 120;
    platforms = platforms.filter((p) => p.y < cutoff);
    items = items.filter((it) => it.y < cutoff);

    // --- ゲームオーバー（画面の下に落ちた）---
    if (player.y > cameraY + H + 20) {
      state = "over";
      overAt = performance.now();
      if (score > best) {
        best = score;
        saveBest(best);
      }
    }
  }

  /* ==============================================================
     5. 描画
  ============================================================== */

  function mixColor(c1, c2, t) {
    const a = c1.map((v, i) => Math.round(lerp(v, c2[i], t)));
    return `rgb(${a[0]},${a[1]},${a[2]})`;
  }

  function drawBackground() {
    // 高く登るほど、深い海 → 夜空のような紫へ少しずつ変わる
    const t = clamp(score / 1500, 0, 1);
    const top = mixColor([16, 22, 43], [40, 20, 78], t);
    const bottom = mixColor([29, 42, 82], [86, 38, 120], t);
    const grad = ctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, top);
    grad.addColorStop(1, bottom);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    // 泡（奥行きのあるゆっくりしたスクロール）
    ctx.fillStyle = "rgba(255,255,255,0.12)";
    bubbles.forEach((b) => {
      const sy = (((b.y - cameraY * b.parallax) % H) + H) % H;
      ctx.beginPath();
      ctx.arc(b.x, sy, b.r, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  function drawPlatform(p) {
    const sy = p.y - cameraY;
    if (sy < -20 || sy > H + 20) return;
    // 影になる下の層
    ctx.fillStyle = "rgba(0,0,0,0.28)";
    roundedRectPath(p.x, sy + 4, p.w, PLATFORM_H, 6);
    ctx.fill();
    // インクの足場
    ctx.fillStyle = p.color;
    roundedRectPath(p.x, sy, p.w, PLATFORM_H, 6);
    ctx.fill();
    // つや
    ctx.fillStyle = "rgba(255,255,255,0.32)";
    roundedRectPath(p.x + 6, sy + 2, p.w - 12, 3, 2);
    ctx.fill();
  }

  // アイテム1つを描く（cx, cy は中心。HUDの説明にも使うので座標は引数）
  function drawItemIcon(type, cx, cy, scale) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(scale, scale);

    if (type === "fish") {
      ctx.fillStyle = "#9fd8ff";
      ctx.beginPath();
      ctx.ellipse(-1, 0, 11, 6.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath(); // 尾びれ
      ctx.moveTo(8, 0);
      ctx.lineTo(15, -6);
      ctx.lineTo(15, 6);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = "#10162b";
      ctx.beginPath();
      ctx.arc(-6, -1.5, 1.6, 0, Math.PI * 2);
      ctx.fill();
    } else if (type === "jelly") {
      ctx.fillStyle = "rgba(125,255,240,0.9)";
      ctx.beginPath();
      ctx.arc(0, -1, 11, Math.PI, 0);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = "rgba(125,255,240,0.9)";
      ctx.lineWidth = 2;
      ctx.lineCap = "round";
      for (let i = -1; i <= 1; i++) {
        ctx.beginPath();
        ctx.moveTo(i * 5, -1);
        ctx.quadraticCurveTo(i * 5 + 3, 5, i * 5, 11);
        ctx.stroke();
      }
    } else if (type === "star") {
      ctx.fillStyle = "#ffd93d";
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const r = i % 2 === 0 ? 13 : 5.5;
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  function drawItem(it) {
    const sy = it.y - cameraY + Math.sin(frameCount / 15 + it.x) * 3; // ふわふわ上下する
    if (sy < -30 || sy > H + 30) return;
    drawItemIcon(it.type, it.x, sy, 1);
  }

  function drawPlayer() {
    const sx = player.x;
    const sy = player.y - cameraY;

    // スピードアップ中は残像を出す
    if (player.fastLeft > 0) {
      ctx.fillStyle = "rgba(255,217,61,0.28)";
      ctx.beginPath();
      ctx.ellipse(sx + PLAYER_W / 2 - player.vx * 2, sy + PLAYER_H / 2, 14, 16, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.save();
    ctx.translate(sx + PLAYER_W / 2, sy + PLAYER_H);
    // 上昇中は縦に伸び、落下中は少し縮む
    const stretch = clamp(-player.vy * 0.012, -0.1, 0.16);
    ctx.scale(1 - stretch * 0.5, 1 + stretch);
    ctx.translate(-PLAYER_W / 2, -PLAYER_H);

    // 足（ゲソ）
    ctx.strokeStyle = "#8fd61f";
    ctx.lineWidth = 4;
    ctx.lineCap = "round";
    for (let i = 0; i < 4; i++) {
      const x = 7 + i * 4.7;
      const sway = Math.sin(frameCount / 6 + i) * 1.6 + (player.onGround ? 0 : 1.5);
      ctx.beginPath();
      ctx.moveTo(x, 19);
      ctx.quadraticCurveTo(x + sway, 25, x + sway * 1.4, 29);
      ctx.stroke();
    }

    // ヒレ
    ctx.fillStyle = "#8fd61f";
    ctx.beginPath();
    ctx.moveTo(14, 4);
    ctx.lineTo(1, 13);
    ctx.lineTo(9, 15);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(14, 4);
    ctx.lineTo(27, 13);
    ctx.lineTo(19, 15);
    ctx.closePath();
    ctx.fill();

    // 胴体
    ctx.fillStyle = "#c6ff3d";
    ctx.beginPath();
    ctx.moveTo(14, 0);
    ctx.quadraticCurveTo(28, 9, 23, 21);
    ctx.lineTo(5, 21);
    ctx.quadraticCurveTo(0, 9, 14, 0);
    ctx.fill();

    // 目
    const look = player.face * 1.2;
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(9.5, 14, 3.8, 0, Math.PI * 2);
    ctx.arc(18.5, 14, 3.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#10162b";
    ctx.beginPath();
    ctx.arc(9.5 + look, 14.4, 1.9, 0, Math.PI * 2);
    ctx.arc(18.5 + look, 14.4, 1.9, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();

    // クラゲの空中ジャンプが残っているときは、頭の上に泡を出す
    if (player.airJumps > 0) {
      ctx.strokeStyle = "rgba(125,255,240,0.95)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(sx + PLAYER_W / 2, sy - 10, 6 + Math.sin(frameCount / 8), 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  function drawParticles() {
    particles.forEach((p) => {
      ctx.globalAlpha = clamp(p.life / p.max, 0, 1);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y - cameraY, p.r, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.globalAlpha = 1;
  }

  function drawText(text, x, y, size, color, align, weight) {
    ctx.font = `${weight || 700} ${size}px ${FONT}`;
    ctx.fillStyle = color;
    ctx.textAlign = align || "left";
    ctx.textBaseline = "middle";
    ctx.fillText(text, x, y);
  }

  function drawHud() {
    drawText(`SCORE ${score}`, 16, 22, 18, "#ffffff", "left", 800);
    drawText(`BEST ${Math.max(best, score)}`, W - 16, 22, 14, "rgba(255,255,255,0.75)", "right", 700);

    // 現在の効果
    let statusY = 48;
    if (player.airJumps > 0) {
      drawItemIcon("jelly", 24, statusY + 2, 0.7);
      drawText("空中ジャンプOK", 40, statusY, 12, "#7dfff0", "left", 700);
      statusY += 22;
    }
    if (player.fastLeft > 0) {
      drawItemIcon("star", 24, statusY, 0.6);
      ctx.fillStyle = "rgba(255,255,255,0.2)";
      roundedRectPath(40, statusY - 4, 90, 8, 4);
      ctx.fill();
      ctx.fillStyle = "#ffd93d";
      roundedRectPath(40, statusY - 4, 90 * (player.fastLeft / FAST_FRAMES), 8, 4);
      ctx.fill();
    }
  }

  function drawOverlayBase() {
    ctx.fillStyle = "rgba(10,13,28,0.86)";
    ctx.fillRect(0, 0, W, H);
  }

  function drawReadyOverlay() {
    drawOverlayBase();
    drawText("イカジャンプ風", W / 2, 150, 34, "#c6ff3d", "center", 800);
    drawText("上へ上へ、どこまで登れる？", W / 2, 190, 15, "rgba(255,255,255,0.85)", "center", 500);

    drawText("← →  移動", W / 2, 250, 18, "#ffffff", "center", 700);
    drawText("スペース  ジャンプ", W / 2, 282, 18, "#ffffff", "center", 700);

    const legend = [
      ["fish", "サカナ", "その場から大ジャンプ"],
      ["jelly", "クラゲ", "着地するまで空中でもう1回ジャンプ"],
      ["star", "ヒトデ", "しばらくスピードアップ"],
    ];
    legend.forEach(([type, name, desc], i) => {
      const y = 350 + i * 40;
      drawItemIcon(type, 44, y, 0.9);
      drawText(name, 72, y, 15, "#ffffff", "left", 800);
      drawText(desc, 138, y, 13, "rgba(255,255,255,0.8)", "left", 500);
    });

    const blink = 0.6 + 0.4 * Math.sin(frameCount / 14);
    ctx.globalAlpha = blink;
    drawText("スペースキーでスタート", W / 2, 540, 20, "#ffffff", "center", 800);
    ctx.globalAlpha = 1;
    drawText("Esc でホームに戻る", W / 2, 578, 12, "rgba(255,255,255,0.6)", "center", 500);
  }

  function drawOverOverlay() {
    drawOverlayBase();
    drawText("GAME OVER", W / 2, 210, 36, "#ff5c8a", "center", 800);
    drawText(`スコア  ${score}`, W / 2, 275, 26, "#ffffff", "center", 800);
    const isNewBest = score >= best && score > 0;
    drawText(
      isNewBest ? "ベスト更新！" : `ベスト  ${best}`,
      W / 2,
      316,
      isNewBest ? 20 : 16,
      isNewBest ? "#ffd93d" : "rgba(255,255,255,0.75)",
      "center",
      800
    );
    const blink = 0.6 + 0.4 * Math.sin(frameCount / 14);
    ctx.globalAlpha = blink;
    drawText("スペースキーでもう一度", W / 2, 420, 20, "#ffffff", "center", 800);
    ctx.globalAlpha = 1;
    drawText("Esc でホームに戻る", W / 2, 458, 12, "rgba(255,255,255,0.6)", "center", 500);
  }

  function draw() {
    drawBackground();
    platforms.forEach(drawPlatform);
    items.forEach(drawItem);
    drawParticles();
    drawPlayer();
    drawHud();

    if (state === "ready") drawReadyOverlay();
    else if (state === "over") drawOverOverlay();
  }

  /* ==============================================================
     6. 入力・ループ・公開API
  ============================================================== */

  function startGame() {
    resetWorld();
    state = "playing";
  }

  // ジャンプ（スペースなど）が押されたときの共通処理
  function handleJumpPress() {
    if (state === "ready") {
      startGame();
    } else if (state === "over") {
      // ゲームオーバー直後の連打で、すぐ再開してしまわないよう少し待つ
      if (performance.now() - overAt > 500) startGame();
    } else {
      jumpBuffer = JUMP_BUFFER_FRAMES;
    }
  }

  const GAME_KEYS = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Space"];

  function onKeyDown(e) {
    if (GAME_KEYS.includes(e.code)) e.preventDefault(); // ページがスクロールしないように

    if (e.code === "ArrowLeft" || e.code === "KeyA") {
      keys.left = true;
    } else if (e.code === "ArrowRight" || e.code === "KeyD") {
      keys.right = true;
    } else if (e.code === "Space" || e.code === "ArrowUp" || e.code === "KeyW") {
      if (!e.repeat) handleJumpPress();
    } else if (e.code === "Escape") {
      if (options.onExit) options.onExit();
    }
  }

  function onKeyUp(e) {
    if (GAME_KEYS.includes(e.code)) e.preventDefault(); // スペースでボタンが押されてしまうのを防ぐ
    if (e.code === "ArrowLeft" || e.code === "KeyA") keys.left = false;
    if (e.code === "ArrowRight" || e.code === "KeyD") keys.right = false;
  }

  function onBlur() {
    keys.left = false;
    keys.right = false;
  }

  function onCanvasPointerDown() {
    // マウスでも、スタート／リトライだけはできるようにする
    if (state !== "playing") handleJumpPress();
    canvas.focus({ preventScroll: true });
  }

  // 高解像度ディスプレイでもくっきり描けるよう、実ピクセル数を調整する
  function setupCanvas() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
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

    best = loadBest();
    state = "ready";
    keys = { left: false, right: false };
    frameCount = 0;
    overAt = 0;
    resetBubbles();
    resetWorld();

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    canvas.addEventListener("pointerdown", onCanvasPointerDown);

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
    if (canvas) canvas.removeEventListener("pointerdown", onCanvasPointerDown);
    keys = { left: false, right: false };
  }

  // テストやデバッグ用：現在の状態を返す（ゲームの動作には影響しない）
  function getState() {
    return {
      state,
      score,
      best,
      player: { x: player.x, y: player.y, onGround: player.onGround, airJumps: player.airJumps, fastLeft: player.fastLeft },
      cameraY,
      platforms: platforms.map((p) => ({ x: p.x, y: p.y, w: p.w, moving: p.moving })),
      itemCount: items.length,
    };
  }

  // テストやデバッグ用：アイテムの効果を直接発動する／プレイヤーの近くにアイテムを置く
  function debugCollect(type) {
    collectItem({ type });
  }
  function debugAddItem(type) {
    const above = platforms
      .filter((p) => p.y < player.y - 20)
      .sort((a, b) => b.y - a.y)[0];
    if (!above) return;
    items.push({ type, platform: above, x: above.x + above.w / 2, y: above.y - 26, r: 13 });
  }

  return { open, close, getState, debugCollect, debugAddItem };
})();
