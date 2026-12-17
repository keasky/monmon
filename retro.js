"use strict";

/* ================================================================
   RetroKit：ドット絵ミニゲーム共通の部品

   IKA JUMP（game.js）とゾンビゲーム（zombie.js）で共通して使う、
   小さな道具箱。ゲームごとに同じコードを書かないために、ここへまとめている。
   新しいミニゲームを作るときも、これを読み込めば同じ見た目になる。

     RetroKit.makeSprite(rows, palette)        … 文字の絵 → 小さな canvas（ドット絵）
     RetroKit.drawText(ctx, text, x, y, color, scale, align)
                                               … ドット文字を描く
     RetroKit.drawTextShadow(...)              … 影つきのドット文字
     RetroKit.textWidth(text, scale)           … ドット文字の横幅
     RetroKit.createLoop(update, draw)         … 60fps固定の更新 + 描画ループ
     RetroKit.px(ctx, x, y, w, h, color)       … ドット（四角）を描く
     RetroKit.fillCircle(ctx, cx, cy, r, color)… ドットの円
     RetroKit.lerp / clamp / rand              … 計算の小道具
================================================================ */

const RetroKit = (function () {
  const STEP_MS = 1000 / 60; // 物理演算・ゲームの更新は 60fps 固定

  /* ---------------- 計算の小道具 ---------------- */
  const lerp = (a, b, t) => a + (b - a) * t;
  const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
  const rand = (min, max) => min + Math.random() * (max - min);

  /* ---------------- ドット絵（スプライト） ----------------
     文字列の1文字が1ドット。"." は透明。色は palette（文字 → 色）で決める。 */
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

  /* ---------------- ドット文字（5x7）。"#" がドット。---------------- */
  const FONT_SRC = {
    A: ".###.|#...#|#...#|#####|#...#|#...#|#...#",
    B: "####.|#...#|#...#|####.|#...#|#...#|####.",
    C: ".###.|#...#|#....|#....|#....|#...#|.###.",
    D: "####.|#...#|#...#|#...#|#...#|#...#|####.",
    E: "#####|#....|#....|####.|#....|#....|#####",
    F: "#####|#....|#....|####.|#....|#....|#....",
    G: ".###.|#...#|#....|#.###|#...#|#...#|.###.",
    H: "#...#|#...#|#...#|#####|#...#|#...#|#...#",
    I: ".###.|..#..|..#..|..#..|..#..|..#..|.###.",
    J: "..###|...#.|...#.|...#.|...#.|#..#.|.##..",
    K: "#...#|#..#.|#.#..|##...|#.#..|#..#.|#...#",
    L: "#....|#....|#....|#....|#....|#....|#####",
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
    X: ".....|.....|#...#|.#.#.|..#..|.#.#.|#...#", // 小さな「×」（"x3" のような個数表示用）
    Y: "#...#|#...#|.#.#.|..#..|..#..|..#..|..#..",
    Z: "#####|....#|...#.|..#..|.#...|#....|#####",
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

    // --- コード名（C♯m7(♭5)/G など）を出すための文字 ---
    "♭": "#....|#....|###..|#..#.|#..#.|###..|.....",
    "♯": ".#.#.|#####|.#.#.|#####|.#.#.|.....|.....",
    "△": "..#..|.#.#.|.#.#.|#...#|#####|.....|.....",
    "(": "..#..|.#...|#....|#....|#....|.#...|..#..",
    ")": "..#..|...#.|....#|....#|....#|...#.|..#..",
    "/": "....#|....#|...#.|..#..|.#...|#....|#....",
    // 小文字（コードの種類 m, aug, dim, sus, add に使う）。大文字と区別して描く
    a: ".....|.....|.###.|....#|.####|#...#|.####",
    d: "....#|....#|.####|#...#|#...#|#...#|.####",
    g: ".....|.....|.####|#...#|.####|....#|.###.",
    i: "..#..|.....|.##..|..#..|..#..|..#..|.###.",
    m: ".....|.....|##.#.|#.#.#|#.#.#|#.#.#|#.#.#",
    s: ".....|.....|.####|#....|.###.|....#|####.",
    u: ".....|.....|#...#|#...#|#...#|#..##|.##.#",
    ":": ".....|..#..|..#..|.....|..#..|..#..|.....",
    "-": ".....|.....|.....|#####|.....|.....|.....",
    " ": ".....|.....|.....|.....|.....|.....|.....",
  };
  const FONT = {};
  Object.keys(FONT_SRC).forEach((ch) => {
    FONT[ch] = FONT_SRC[ch].split("|");
  });

  // 文字は大文字にそろえて描くので、横幅は「1文字=6ドット（5+すき間1）」で計算できる
  function textWidth(text, scale) {
    return text.length * 6 * (scale || 1) - (scale || 1);
  }

  /**
   * ドット文字を描く。scale は整数（1,2,3...）。align は "left" | "center" | "right"。
   * 未対応の文字は空白として扱う。
   */
  function drawText(ctx, text, x, y, color, scale, align) {
    scale = scale || 1;
    let cx = x;
    if (align === "center") cx = x - textWidth(text, scale) / 2;
    if (align === "right") cx = x - textWidth(text, scale);
    cx = Math.round(cx);
    const top = Math.round(y);
    ctx.fillStyle = color;
    for (const raw of String(text)) {
      const glyph = FONT[raw] || FONT[raw.toUpperCase()] || FONT[" "];
      for (let gy = 0; gy < 7; gy++) {
        for (let gx = 0; gx < 5; gx++) {
          if (glyph[gy][gx] === "#") {
            ctx.fillRect(cx + gx * scale, top + gy * scale, scale, scale);
          }
        }
      }
      cx += 6 * scale;
    }
  }

  // 影つきの文字（背景が何色でも読めるように）
  function drawTextShadow(ctx, text, x, y, color, scale, align) {
    scale = scale || 1;
    drawText(ctx, text, x + scale, y + scale, "#05071a", scale, align);
    drawText(ctx, text, x, y, color, scale, align);
  }

  /* ---------------- 図形 ---------------- */

  // 1ドット = 1px の四角を描く（座標は整数にそろえて、ドットをくっきり見せる）
  function px(ctx, x, y, w, h, color) {
    ctx.fillStyle = color;
    ctx.fillRect(Math.round(x), Math.round(y), w, h);
  }

  // ドットの円（塗りつぶし）。1行ずつ横線を引いて作る
  function fillCircle(ctx, cx, cy, r, color) {
    ctx.fillStyle = color;
    const x0 = Math.round(cx);
    const y0 = Math.round(cy);
    for (let dy = -r; dy <= r; dy++) {
      const half = Math.floor(Math.sqrt(r * r - dy * dy));
      ctx.fillRect(x0 - half, y0 + dy, half * 2 + 1, 1);
    }
  }

  // ドットの円（ふち）。ちらちらした点線のような見た目になる
  function ringCircle(ctx, cx, cy, r, color, steps) {
    ctx.fillStyle = color;
    const n = steps || Math.max(12, Math.round(r * 4));
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      ctx.fillRect(Math.round(cx + Math.cos(a) * r), Math.round(cy + Math.sin(a) * r), 1, 1);
    }
  }

  /* ---------------- ゲームループ ----------------
     update は 60fps 固定で呼ばれる（モニターが144Hzでも速さが変わらない）。
     draw は画面の更新ごとに呼ばれる。 */
  function createLoop(update, draw) {
    let rafId = null;
    let running = false;
    let lastTs = null;
    let accumulator = 0;

    function frame(ts) {
      if (!running) return;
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

    return {
      start() {
        if (running) return;
        running = true;
        lastTs = null;
        accumulator = 0;
        rafId = window.requestAnimationFrame(frame);
      },
      stop() {
        running = false;
        if (rafId !== null) window.cancelAnimationFrame(rafId);
        rafId = null;
      },
    };
  }

  return {
    lerp,
    clamp,
    rand,
    makeSprite,
    textWidth,
    drawText,
    drawTextShadow,
    px,
    fillCircle,
    ringCircle,
    createLoop,
  };
})();
