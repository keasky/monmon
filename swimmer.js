"use strict";

/* ================================================================
   ホーム画面を泳ぐイカ

   ホーム画面（問題入力画面）の上を、イカが縦横無尽に泳ぎ回る。
   これをタップすると、ミニゲーム（game.js）が始まる。
   パソコン（広い画面 + マウス）のときだけ動く。

   公開API:
     HomeSquid.start(canvas, onTap) … 泳ぎはじめる。タップされたら onTap() を呼ぶ
     HomeSquid.stop()               … 止めて隠す
     HomeSquid.isAvailable()        … この環境（パソコン）で使えるか

   動き方:
     ・画面のあちこちに「行き先」を決め、そこへ向かってゆるやかに曲がりながら進む
     ・イカらしく、ぐっと進んで、すっと減速する（スピードが脈打つ）
     ・頭が進む向きを向く（90度ずつ回すので、ドット絵がくっきり見える）

   絵は game.js のイカのドット絵を、そのまま拡大して使う。
================================================================ */

const HomeSquid = (function () {
  const SCALE = 5;   // ドット絵の拡大率（1ドット = 5px）
  const BOX = 80;    // canvas の一辺。回転しても絵が収まる大きさ
  const PC_QUERY = "(min-width: 900px) and (hover: hover) and (pointer: fine)";

  let canvas = null;
  let ctx = null;
  let onTap = null;
  let running = false;
  let rafId = null;
  let lastTs = null;

  let x = 0;               // canvas の左上の位置（px）
  let y = 0;
  let heading = 0;         // 進む向き（ラジアン。0=右、π/2=下）
  let drawAngle = 0;       // 絵を回す角度（90度刻み）
  let target = { x: 0, y: 0 };
  let frames = 0;
  let pulse = 0;           // 速さの脈打ち（イカの噴射）

  const rand = (min, max) => min + Math.random() * (max - min);
  const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
  // 角度を -π 〜 π にそろえる
  const normalizeAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));

  function isAvailable() {
    return !!(window.matchMedia && window.matchMedia(PC_QUERY).matches);
  }

  // 画面の中のどこかに、次の行き先を決める
  function pickTarget() {
    const margin = 40;
    const maxX = Math.max(margin + 1, window.innerWidth - BOX - margin);
    const maxY = Math.max(margin + 1, window.innerHeight - BOX - margin);
    target.x = rand(margin, maxX) + BOX / 2;
    target.y = rand(margin, maxY) + BOX / 2;
  }

  // 1フレーム分の動き。dt は「60fpsなら1」になる経過時間
  function step(dt) {
    frames += dt;
    pulse += 0.055 * dt;

    const cx = x + BOX / 2;
    const cy = y + BOX / 2;

    // 行き先の方へ、ゆるやかに向きを変える（+ ふらふらした揺れ）
    const desired = Math.atan2(target.y - cy, target.x - cx);
    const diff = normalizeAngle(desired - heading);
    const wobble = Math.sin(frames * 0.045) * 0.012 + Math.sin(frames * 0.0173 + 1.7) * 0.02;
    heading += clamp(diff, -0.035 * dt, 0.035 * dt) + wobble * dt;

    // ぐっと進んで、すっと減速する（イカの噴射）
    const jet = Math.pow(Math.max(0, Math.sin(pulse)), 2);
    const speed = 0.45 + 1.9 * jet;
    x += Math.cos(heading) * speed * dt;
    y += Math.sin(heading) * speed * dt;

    // 画面の外には出ない
    x = clamp(x, 0, Math.max(0, window.innerWidth - BOX));
    y = clamp(y, 0, Math.max(0, window.innerHeight - BOX));

    // 行き先の近くまで来たら、次の行き先を決める
    if (Math.hypot(target.x - cx, target.y - cy) < 70) pickTarget();

    // 頭を進行方向へ向ける。90度刻みで、60度以上ずれたときだけ切り替える（ちらつき防止）
    const raw = heading + Math.PI / 2; // 絵は「頭が上」が基準
    if (Math.abs(normalizeAngle(raw - drawAngle)) > Math.PI / 3) {
      drawAngle = Math.round(raw / (Math.PI / 2)) * (Math.PI / 2);
    }
  }

  function draw() {
    ctx.clearRect(0, 0, BOX, BOX);
    ctx.imageSmoothingEnabled = false;

    // 噴射の瞬間は足をそろえる
    const frame = Math.sin(pulse) > 0.3 ? 1 : 0;
    const sprite = SquidJumpGame.squidSprite(1, frame);
    const w = sprite.width * SCALE;
    const h = sprite.height * SCALE;

    ctx.save();
    ctx.translate(BOX / 2, BOX / 2);
    ctx.rotate(drawAngle);
    ctx.drawImage(sprite, -Math.round(w / 2), -Math.round(h / 2), w, h);
    ctx.restore();

    // ゆらゆら上下に揺れる
    const bob = Math.sin(frames * 0.08) * 3;
    canvas.style.transform = `translate(${Math.round(x)}px, ${Math.round(y + bob)}px)`;
  }

  function frameLoop(ts) {
    if (!running) return;
    rafId = window.requestAnimationFrame(frameLoop);
    if (lastTs === null) lastTs = ts;
    const dt = clamp((ts - lastTs) / (1000 / 60), 0, 3); // タブを切り替えた直後などで飛びすぎないように
    lastTs = ts;
    step(dt);
    draw();
  }

  function handleTap(e) {
    e.preventDefault();
    const callback = onTap;
    stop();
    if (callback) callback();
  }

  function handleKey(e) {
    // キーボードでも開けるように（Tabで選んで Enter / Space）
    if (e.code === "Enter" || e.code === "Space") handleTap(e);
  }

  function start(targetCanvas, tapCallback) {
    if (running) return; // すでに泳いでいるときは、位置をリセットしない
    canvas = targetCanvas;
    onTap = tapCallback;
    ctx = canvas.getContext("2d");
    canvas.width = BOX;
    canvas.height = BOX;

    // 画面のどこかから泳ぎはじめる
    x = rand(0, Math.max(1, window.innerWidth - BOX));
    y = rand(0, Math.max(1, window.innerHeight - BOX));
    heading = rand(0, Math.PI * 2);
    drawAngle = Math.round((heading + Math.PI / 2) / (Math.PI / 2)) * (Math.PI / 2);
    frames = 0;
    pulse = rand(0, 6);
    pickTarget();

    canvas.hidden = false;
    canvas.addEventListener("pointerdown", handleTap);
    canvas.addEventListener("keydown", handleKey);

    running = true;
    lastTs = null;
    rafId = window.requestAnimationFrame(frameLoop);
  }

  function stop() {
    if (!running && (!canvas || canvas.hidden)) return;
    running = false;
    if (rafId !== null) window.cancelAnimationFrame(rafId);
    rafId = null;
    if (canvas) {
      canvas.hidden = true;
      canvas.removeEventListener("pointerdown", handleTap);
      canvas.removeEventListener("keydown", handleKey);
    }
  }

  // テスト用：今の位置（画面の中心座標）を返す
  function getPosition() {
    return { x: x + BOX / 2, y: y + BOX / 2, running };
  }

  return { start, stop, isAvailable, getPosition };
})();
