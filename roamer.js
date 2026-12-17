"use strict";

/* ================================================================
   ホーム画面を動き回る生き物（HomeRoamer）

   ホーム画面（問題入力画面）の上を、ドット絵の生き物が動き回る。
   タップすると、その生き物のミニゲームが始まる。
   パソコンでもスマホでも動く。

     const squid = HomeRoamer.create({ ... });   … 生き物を1匹作る（設定は下を参照）
     squid.start(canvasElement, onTap);          … 動きはじめる。タップされたら onTap()
     squid.stop();                               … 止めて隠す

   create() の設定:
     box        … canvas の一辺（px）。絵が回転しても収まる大きさにする
     scale      … ドット絵の拡大率（1ドット = scale px）
     style      … "swim"：泳ぐ（ぐっと進んですっと減速、頭を進行方向へ向ける）
                  "walk"：歩く（ゆっくり歩いて、ときどき立ち止まる）
     getSprite  … (frame) => ドット絵の canvas。frame は 0 か 1（足の動き）

   新しい生き物（= 新しいミニゲームの入口）を足すときは、
   create() をもう1つ呼ぶだけでよい。
================================================================ */

const HomeRoamer = (function () {
  const rand = (min, max) => min + Math.random() * (max - min);
  const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
  // 角度を -π 〜 π にそろえる
  const normalizeAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));

  function create(config) {
    const BOX = config.box;
    const SCALE = config.scale;
    const STYLE = config.style || "swim";

    let canvas = null;
    let ctx = null;
    let onTap = null;
    let running = false;
    let rafId = null;
    let lastTs = null;

    let x = 0;               // canvas の左上の位置（px）
    let y = 0;
    let heading = 0;         // 進む向き（ラジアン。0=右、π/2=下）
    let drawAngle = 0;       // 絵を回す角度（泳ぐ生き物は90度刻み）
    const target = { x: 0, y: 0 };
    let frames = 0;
    let pulse = 0;           // 泳ぐ：速さの脈打ち
    let pauseFrames = 0;     // 歩く：立ち止まっている残り時間
    let moving = true;

    // 画面の中のどこかに、次の行き先を決める
    function pickTarget() {
      const margin = 40;
      const maxX = Math.max(margin + 1, window.innerWidth - BOX - margin);
      const maxY = Math.max(margin + 1, window.innerHeight - BOX - margin);
      target.x = rand(margin, maxX) + BOX / 2;
      target.y = rand(margin, maxY) + BOX / 2;
    }

    // ---- 泳ぐ：行き先へゆるやかに曲がりながら、ぐっと進んですっと減速する ----
    function stepSwim(dt) {
      pulse += 0.055 * dt;
      const cx = x + BOX / 2;
      const cy = y + BOX / 2;

      const desired = Math.atan2(target.y - cy, target.x - cx);
      const diff = normalizeAngle(desired - heading);
      const wobble = Math.sin(frames * 0.045) * 0.012 + Math.sin(frames * 0.0173 + 1.7) * 0.02;
      heading += clamp(diff, -0.035 * dt, 0.035 * dt) + wobble * dt;

      const jet = Math.pow(Math.max(0, Math.sin(pulse)), 2);
      const speed = 0.45 + 1.9 * jet; // 噴射の瞬間だけ速い
      x += Math.cos(heading) * speed * dt;
      y += Math.sin(heading) * speed * dt;

      if (Math.hypot(target.x - cx, target.y - cy) < 70) pickTarget();

      // 頭を進行方向へ。90度刻みで、60度以上ずれたときだけ切り替える（ちらつき防止）
      const raw = heading + Math.PI / 2; // 絵は「頭が上」が基準
      if (Math.abs(normalizeAngle(raw - drawAngle)) > Math.PI / 3) {
        drawAngle = Math.round(raw / (Math.PI / 2)) * (Math.PI / 2);
      }
    }

    // ---- 歩く：行き先へゆっくり歩き、着いたら少し立ち止まる ----
    function stepWalk(dt) {
      if (pauseFrames > 0) {
        pauseFrames -= dt;
        moving = false;
        return;
      }
      const cx = x + BOX / 2;
      const cy = y + BOX / 2;
      const dx = target.x - cx;
      const dy = target.y - cy;
      const dist = Math.hypot(dx, dy);
      if (dist < 8) {
        pauseFrames = rand(40, 140);
        pickTarget();
        return;
      }
      moving = true;
      const speed = 0.38 + 0.14 * Math.sin(frames * 0.07); // よろよろした歩き
      x += (dx / dist) * speed * dt;
      y += (dy / dist) * speed * dt;
    }

    function step(dt) {
      frames += dt;
      if (STYLE === "swim") stepSwim(dt);
      else stepWalk(dt);
      // 画面の外には出ない
      x = clamp(x, 0, Math.max(0, window.innerWidth - BOX));
      y = clamp(y, 0, Math.max(0, window.innerHeight - BOX));
    }

    function draw() {
      ctx.clearRect(0, 0, BOX, BOX);
      ctx.imageSmoothingEnabled = false;

      let animFrame;
      let bob;
      if (STYLE === "swim") {
        animFrame = Math.sin(pulse) > 0.3 ? 1 : 0; // 噴射の瞬間は足をそろえる
        bob = Math.sin(frames * 0.08) * 3;         // ゆらゆら上下
      } else {
        animFrame = moving ? Math.floor(frames / 12) % 2 : 0;
        bob = moving ? -animFrame * 2 : 0;         // 歩くたびに少し弾む
      }

      const sprite = config.getSprite(animFrame);
      const w = sprite.width * SCALE;
      const h = sprite.height * SCALE;

      ctx.save();
      ctx.translate(BOX / 2, BOX / 2);
      if (STYLE === "swim") ctx.rotate(drawAngle);
      ctx.drawImage(sprite, -Math.round(w / 2), -Math.round(h / 2), w, h);
      ctx.restore();

      canvas.style.transform = `translate(${Math.round(x)}px, ${Math.round(y + bob)}px)`;
    }

    function loop(ts) {
      if (!running) return;
      rafId = window.requestAnimationFrame(loop);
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
      if (running) return; // すでに動いているときは、位置をリセットしない
      canvas = targetCanvas;
      onTap = tapCallback;
      ctx = canvas.getContext("2d");
      canvas.width = BOX;
      canvas.height = BOX;

      // 画面のどこかから動きはじめる
      x = rand(0, Math.max(1, window.innerWidth - BOX));
      y = rand(0, Math.max(1, window.innerHeight - BOX));
      heading = rand(0, Math.PI * 2);
      drawAngle = Math.round((heading + Math.PI / 2) / (Math.PI / 2)) * (Math.PI / 2);
      frames = 0;
      pulse = rand(0, 6);
      pauseFrames = 0;
      moving = true;
      pickTarget();

      canvas.hidden = false;
      canvas.addEventListener("pointerdown", handleTap);
      canvas.addEventListener("keydown", handleKey);

      running = true;
      lastTs = null;
      rafId = window.requestAnimationFrame(loop);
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

    // テスト用：今の位置（画面の中心座標）
    function getPosition() {
      return { x: x + BOX / 2, y: y + BOX / 2, running };
    }

    return { start, stop, getPosition };
  }

  return { create };
})();
