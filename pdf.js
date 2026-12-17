"use strict";

/* ================================================================
   長文読解の問題を、A4印刷用のPDFにする（PrintPdf）

   ライブラリは使わない。次の流れで作る。
     1. 1ページぶんの紙面を canvas に高解像度（240dpi）で描く
        （日本語もドイツ語も、ブラウザの文字描画にまかせる＝フォントの埋め込みが不要）
     2. 各ページを JPEG にして、PDF の形式を自前で書き出す
   なので、PDF 内の文字は画像になる（選択・検索はできない）。印刷して勉強する用途向け。

   【紙面の構成】 1大問 = 1ページ
     ┌──────────────────────┐
     │ 大問1　タイトル　　　　　　A2 │
     │ ┌ 長文 ─────────┐ │
     │ └──────────────┘ │
     │ 問1 …… ①②③④              │
     │ 問2 …… ①②③④              │
     │ - - - - 折り線 - - - - - - - -│ ← ここで折ると、下が隠れる
     │ 答えと解説                    │
     │ 問1 答え：② …                │
     └──────────────────────┘
   ・1ページに収まるよう、文字を少しずつ小さくして試す（最小は約7割）
   ・それでも収まらない長い大問は、「問題のページ」→「答えと解説のページ」の順に分ける

   公開API:
     PrintPdf.build(groups)           … PDF の Blob を作る（Promise）
     PrintPdf.download(blob, name)    … ブラウザでダウンロードさせる

   groups の形（script.js が作る。1大問ごと）:
     {
       no: 1,                 … 大問の番号
       title: "Ein Treffen",  … 長文のタイトル（なくてもよい）
       level: "A2",           … レベル（なくてもよい）
       passageText: "…",      … 本文（改行・空行あり）
       items: [               … 設問
         { text, type, choices: [], answerLabel: "2", answerText: "…", explanation: "…" }
       ]
     }
================================================================ */

const PrintPdf = (function () {
  /* ==============================================================
     1. 紙面の大きさ・文字のスタイル
  ============================================================== */
  const DPI = 240;                 // 印刷用の解像度
  const MM = DPI / 25.4;           // 1mm が何ピクセルか
  const PT = DPI / 72;             // 1pt が何ピクセルか
  const PAGE_W = Math.round(210 * MM); // A4 = 210 x 297 mm
  const PAGE_H = Math.round(297 * MM);
  const MARGIN = { left: 15 * MM, right: 15 * MM, top: 13 * MM, bottom: 14 * MM };
  const FOOTER_H = 7 * MM;         // ページ番号を入れる、いちばん下の余白
  const CONTENT_W = PAGE_W - MARGIN.left - MARGIN.right;
  const PAGE_LIMIT = PAGE_H - MARGIN.bottom - FOOTER_H; // 本文を置ける下端

  // 1ページに収めるための文字の縮小率（大きい順に試す）
  const SCALES = [1, 0.94, 0.88, 0.82, 0.76, 0.7];

  const FONT_FAMILY =
    '"Hiragino Sans","Hiragino Kaku Gothic ProN","Yu Gothic","Meiryo","Noto Sans CJK JP","Noto Sans JP",sans-serif';

  // 会話文の話者名や「営業時間:」のような、行頭のラベル（画面の本文表示と同じ判定）
  const LABEL_RE = /^([^:：\s][^:：]{0,24}?)\s*[:：]\s+(.+)$/;

  /* ==============================================================
     2. 文字の折り返し
  ============================================================== */

  // 日本語は1文字ずつ、ドイツ語は単語ごとに折り返せるように分ける
  const UNIT_RE = /[\u3000-\u30ff\u3400-\u9fff\uff00-\uffef]|[^\s\u3000-\u30ff\u3400-\u9fff\uff00-\uffef]+|\s+/g;
  // 行の先頭に来てはいけない文字（句読点・閉じかっこなど）。はみ出してでも前の行に付ける
  const NO_LINE_START = "、。，．・：；？！）」』】〕〉》ー,.:;?!)]}%";

  /**
   * いま ctx に設定されているフォントで、maxWidth に収まるように折り返す。
   * @returns {string[]} 行の配列（改行 \\n は段落として残し、空行も空文字で返す）
   */
  function wrapText(ctx, text, maxWidth) {
    const lines = [];
    String(text == null ? "" : text)
      .split("\n")
      .forEach((paragraph) => {
        let line = "";
        const units = paragraph.match(UNIT_RE) || [];
        units.forEach((unit) => {
          const isSpace = /^\s+$/.test(unit);
          if (isSpace && line === "") return; // 行頭の空白は捨てる
          if (ctx.measureText(line + unit).width <= maxWidth) {
            line += unit;
            return;
          }
          if (NO_LINE_START.includes(unit)) {
            line += unit; // 句読点が行頭に来ないよう、少しはみ出してでも付ける
            return;
          }
          if (isSpace) return; // 折り返す位置の空白は捨てる
          if (line !== "") lines.push(line.replace(/\s+$/, ""));
          line = "";
          // 1つの単語が1行より長いときは、文字単位で割る
          for (const ch of unit) {
            if (line !== "" && ctx.measureText(line + ch).width > maxWidth) {
              lines.push(line);
              line = "";
            }
            line += ch;
          }
        });
        lines.push(line.replace(/\s+$/, ""));
      });
    return lines;
  }

  /* ==============================================================
     3. 紙面の部品（ブロック）を作る
     ブロック = { h: 高さ(px), draw(y): その高さ y に描く }。
     先に高さをはかっておき、あとでページに並べる。
  ============================================================== */
  function makeBlocks(ctx, group, s) {
    const L = MARGIN.left;
    const W = CONTENT_W;
    const font = (pt, weight) => {
      ctx.font = `${weight || 400} ${Math.round(pt * s * PT)}px ${FONT_FAMILY}`;
    };
    const px = (pt) => pt * s * PT;                  // pt → ピクセル
    const lineH = (pt, ratio) => pt * s * PT * ratio; // 行の高さ
    const mm = (v) => v * s * MM;                     // 縮小率に合わせた mm
    // 行の中の文字のベースライン（行の上端 y から）
    const baseline = (y, pt, ratio) => y + (lineH(pt, ratio) - px(pt)) / 2 + px(pt) * 0.86;

    ctx.textBaseline = "alphabetic";
    ctx.textAlign = "left";

    // 丸数字（①②③④）：フォントによっては出ないので、円と数字を自分で描く
    function drawCircledNumber(n, x, y, pt) {
      const size = px(pt);
      const r = size * 0.52;
      const cx = x + r;
      const cy = y + size * 0.4;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.lineWidth = Math.max(1, size * 0.07);
      ctx.strokeStyle = "#222";
      ctx.stroke();
      font(pt * 0.82, 700);
      ctx.fillStyle = "#222";
      ctx.textAlign = "center";
      ctx.fillText(String(n), cx, cy + size * 0.3);
      ctx.textAlign = "left";
    }
    const markerW = () => px(10) * 1.6; // 丸数字の分の横幅（文字との間に少しすき間をあける）

    /* ---------- 見出し：大問番号・タイトル・レベル ---------- */
    function headerBlock(suffix) {
      return {
        h: mm(11),
        draw(y) {
          const base = y + mm(7);
          font(15, 700);
          ctx.fillStyle = "#111";
          const label = "大問" + group.no + (suffix || "");
          ctx.fillText(label, L, base);
          let x = L + ctx.measureText(label).width + mm(4);
          if (group.title) {
            font(12.5, 700);
            ctx.fillStyle = "#333";
            ctx.fillText(group.title, x, base);
          }
          if (group.level) {
            font(9, 700);
            const tw = ctx.measureText(group.level).width;
            const bw = tw + mm(5);
            const bx = L + W - bw;
            ctx.fillStyle = "#222";
            ctx.fillRect(bx, base - px(9) - mm(1.2), bw, px(9) + mm(2.6));
            ctx.fillStyle = "#fff";
            ctx.fillText(group.level, bx + mm(2.5), base - mm(0.2));
          }
          ctx.fillStyle = "#111";
          ctx.fillRect(L, y + mm(9.2), W, Math.max(2, 0.5 * MM));
        },
      };
    }

    /* ---------- 長文（うすいグレーの枠の中）---------- */
    function passageBlock() {
      const pad = mm(3.4);
      const innerW = W - pad * 2;
      const pt = 10.5;
      const items = [];
      font(pt, 400);
      const paragraphs = String(group.passageText || "").split(/\n{2,}/);
      paragraphs.forEach((para, pi) => {
        para.split("\n").forEach((line) => {
          const m = line.match(LABEL_RE);
          if (m) {
            font(pt, 700);
            const label = m[1] + ": ";
            const lw = ctx.measureText(label).width;
            font(pt, 400);
            items.push({ label, labelW: lw, lines: wrapText(ctx, m[2], innerW - lw), gap: 0 });
          } else {
            font(pt, 400);
            items.push({ label: "", labelW: 0, lines: wrapText(ctx, line, innerW), gap: 0 });
          }
        });
        if (pi < paragraphs.length - 1) items[items.length - 1].gap = mm(2.2); // 段落の区切り
      });
      const lh = lineH(pt, 1.62);
      let inner = 0;
      items.forEach((it) => (inner += it.lines.length * lh + it.gap));
      const boxH = inner + pad * 2;
      return {
        h: boxH + mm(4),
        draw(y) {
          ctx.fillStyle = "#f3f3f3";
          ctx.fillRect(L, y, W, boxH);
          ctx.lineWidth = Math.max(1, 0.25 * MM);
          ctx.strokeStyle = "#999";
          ctx.strokeRect(L, y, W, boxH);
          let cy = y + pad;
          items.forEach((it) => {
            it.lines.forEach((text, i) => {
              const base = baseline(cy, pt, 1.62);
              if (i === 0 && it.label) {
                font(pt, 700);
                ctx.fillStyle = "#111";
                ctx.fillText(it.label, L + pad, base);
              }
              font(pt, 400);
              ctx.fillStyle = "#111";
              ctx.fillText(text, L + pad + it.labelW, base);
              cy += lh;
            });
            cy += it.gap;
          });
        },
      };
    }

    /* ---------- 設問（問題文 + 選択肢）---------- */
    function questionBlock(index, item) {
      const qpt = 10.5;
      const cpt = 10;
      const indent = mm(9);
      const isChoice = item.choices && item.choices.length > 0 && item.type === "multiple_choice";
      font(qpt, 400);
      const qLines = wrapText(ctx, item.text, W - indent);
      const qlh = lineH(qpt, 1.5);
      const clh = lineH(cpt, 1.5);

      font(cpt, 400);
      const cIndent = indent + markerW();
      const choiceLines = isChoice ? item.choices.map((c) => wrapText(ctx, c, W - cIndent)) : [];
      // 選択肢がない形式（穴埋めなど）は、書きこむ線を出す
      let extraH = 0;
      let hintLines = [];
      if (!isChoice) {
        if (item.type === "word_order" && item.choices && item.choices.length) {
          font(cpt, 400);
          hintLines = wrapText(ctx, "語句： " + item.choices.join(" / "), W - indent);
        }
        extraH = hintLines.length * clh + mm(8);
      }
      let h = qLines.length * qlh + extraH + mm(3.2);
      choiceLines.forEach((ls) => (h += ls.length * clh));

      return {
        h,
        draw(y) {
          let cy = y;
          font(qpt, 700);
          ctx.fillStyle = "#111";
          ctx.fillText("問" + index, L, baseline(cy, qpt, 1.5));
          font(qpt, 400);
          qLines.forEach((t) => {
            ctx.fillText(t, L + indent, baseline(cy, qpt, 1.5));
            cy += qlh;
          });
          if (isChoice) {
            choiceLines.forEach((ls, k) => {
              drawCircledNumber(k + 1, L + indent, cy + (clh - px(cpt)) / 2, cpt);
              font(cpt, 400);
              ctx.fillStyle = "#111";
              ls.forEach((t) => {
                ctx.fillText(t, L + cIndent, baseline(cy, cpt, 1.5));
                cy += clh;
              });
            });
          } else {
            font(cpt, 400);
            ctx.fillStyle = "#444";
            hintLines.forEach((t) => {
              ctx.fillText(t, L + indent, baseline(cy, cpt, 1.5));
              cy += clh;
            });
            ctx.fillStyle = "#555";
            ctx.fillRect(L + indent, cy + mm(5.2), W - indent, Math.max(1, 0.2 * MM)); // 書きこみ線
          }
        },
      };
    }

    /* ---------- 折り線（点線）：ここで折ると、下の答えが隠れる ---------- */
    function foldBlock() {
      return {
        h: mm(11),
        draw(y) {
          const lineY = y + mm(7);
          font(7.5, 400);
          ctx.fillStyle = "#666";
          ctx.textAlign = "center";
          ctx.fillText("折り線　この線で折って、下の「答えと解説」を隠してから解きましょう", PAGE_W / 2, y + mm(4));
          ctx.textAlign = "left";
          const x0 = 7 * MM; // 家庭用プリンターは紙のふちまで印刷できないので、少し内側から
          const x1 = PAGE_W - 7 * MM;
          ctx.save();
          ctx.setLineDash([2.2 * MM, 1.6 * MM]);
          ctx.lineWidth = Math.max(2, 0.35 * MM);
          ctx.strokeStyle = "#333";
          ctx.beginPath();
          ctx.moveTo(x0 + 3 * MM, lineY);
          ctx.lineTo(x1 - 3 * MM, lineY);
          ctx.stroke();
          ctx.restore();
          // 両はしの三角（折る位置の目印）
          ctx.fillStyle = "#333";
          ctx.beginPath();
          ctx.moveTo(x0, lineY - 1.5 * MM);
          ctx.lineTo(x0 + 2.6 * MM, lineY);
          ctx.lineTo(x0, lineY + 1.5 * MM);
          ctx.closePath();
          ctx.fill();
          ctx.beginPath();
          ctx.moveTo(x1, lineY - 1.5 * MM);
          ctx.lineTo(x1 - 2.6 * MM, lineY);
          ctx.lineTo(x1, lineY + 1.5 * MM);
          ctx.closePath();
          ctx.fill();
        },
      };
    }

    /* ---------- 問題と答えを別ページにしたときの案内 ---------- */
    function nextNoteBlock() {
      return {
        h: mm(9),
        draw(y) {
          font(8.5, 400);
          ctx.fillStyle = "#777";
          ctx.textAlign = "center";
          ctx.fillText("答えと解説は、次のページにあります（ページをめくるまで見えません）", PAGE_W / 2, y + mm(6));
          ctx.textAlign = "left";
        },
      };
    }

    /* ---------- 答えと解説 ---------- */
    function answerHeadBlock() {
      return {
        h: mm(8),
        draw(y) {
          font(11, 700);
          ctx.fillStyle = "#111";
          ctx.fillText("答えと解説", L, y + mm(5.2));
          ctx.fillRect(L, y + mm(6.6), W, Math.max(1, 0.2 * MM));
        },
      };
    }

    function answerBlock(index, item) {
      const hpt = 10;
      const ept = 9.5;
      const indent = mm(9);
      const hlh = lineH(hpt, 1.5);
      const elh = lineH(ept, 1.55);
      const head = "答え：" + (item.answerLabel ? item.answerLabel + "　" : "") + (item.answerText || "");
      font(hpt, 700);
      const headLines = wrapText(ctx, head, W - indent);
      font(ept, 400);
      const expLines = item.explanation ? wrapText(ctx, item.explanation, W - indent) : [];
      const h = headLines.length * hlh + expLines.length * elh + mm(2.6);
      return {
        h,
        draw(y) {
          let cy = y;
          font(hpt, 700);
          ctx.fillStyle = "#111";
          ctx.fillText("問" + index, L, baseline(cy, hpt, 1.5));
          headLines.forEach((t) => {
            ctx.fillText(t, L + indent, baseline(cy, hpt, 1.5));
            cy += hlh;
          });
          font(ept, 400);
          ctx.fillStyle = "#333";
          expLines.forEach((t) => {
            ctx.fillText(t, L + indent, baseline(cy, ept, 1.55));
            cy += elh;
          });
        },
      };
    }

    return {
      header: headerBlock(""),
      headerCont: headerBlock("（つづき）"),
      headerAnswer: headerBlock("（答え）"),
      nextNote: nextNoteBlock(),
      passage: passageBlock(),
      questions: group.items.map((item, i) => questionBlock(i + 1, item)),
      fold: foldBlock(),
      answerHead: answerHeadBlock(),
      answers: group.items.map((item, i) => answerBlock(i + 1, item)),
    };
  }

  /* ==============================================================
     4. ページに並べる
  ============================================================== */

  // ブロックの並びが1ページに収まる、いちばん大きな縮小率を探す（なければ null）
  function findScale(ctx, group, pick) {
    for (const s of SCALES) {
      const blocks = pick(makeBlocks(ctx, group, s));
      const total = blocks.reduce((sum, blk) => sum + blk.h, 0);
      if (MARGIN.top + total <= PAGE_LIMIT) return s;
    }
    return null;
  }

  // ブロックを、あふれたら次のページへ、と流し込む。headBlocks は最初のページの先頭に置く
  function flowInto(pages, headBlocks, blocks, contHeader) {
    let page = { blocks: headBlocks.slice() };
    let y = MARGIN.top + headBlocks.reduce((sum, blk) => sum + blk.h, 0);
    let placed = 0; // このページに置いた本文ブロックの数
    blocks.forEach((blk) => {
      if (y + blk.h > PAGE_LIMIT && placed > 0) {
        pages.push(page);
        page = { blocks: [contHeader] };
        y = MARGIN.top + contHeader.h;
        placed = 0;
      }
      page.blocks.push(blk);
      y += blk.h;
      placed += 1;
    });
    pages.push(page);
  }

  /**
   * 1つの大問を、何ページにどう並べるか決める。
   *   1) 文字を少しずつ小さくしながら、「問題 → 折り線 → 答えと解説」が1ページに収まる大きさを探す
   *   2) どうしても収まらないときは、「問題のページ」→「答えと解説のページ」に分ける
   *      （それぞれ、収まるいちばん大きな文字で。答えは、ページをめくるまで見えない）
   * @returns {Array<{blocks: Array}>} ページごとのブロックの並び
   */
  function planGroup(ctx, group) {
    // 1) 1ページに全部
    const onePage = findScale(ctx, group, (b) => [b.header, b.passage, ...b.questions, b.fold, b.answerHead, ...b.answers]);
    if (onePage !== null) {
      const b = makeBlocks(ctx, group, onePage);
      return [{ blocks: [b.header, b.passage, ...b.questions, b.fold, b.answerHead, ...b.answers] }];
    }

    const pages = [];

    // 2-a) 問題のページ
    const qScale = findScale(ctx, group, (b) => [b.header, b.passage, ...b.questions, b.nextNote]);
    if (qScale !== null) {
      const b = makeBlocks(ctx, group, qScale);
      pages.push({ blocks: [b.header, b.passage, ...b.questions, b.nextNote] });
    } else {
      const b = makeBlocks(ctx, group, SCALES[SCALES.length - 1]); // 問題だけでも1ページに入らない：最小の文字で流し込む
      flowInto(pages, [b.header], [b.passage, ...b.questions, b.nextNote], b.headerCont);
    }

    // 2-b) 答えと解説のページ
    const aScale = findScale(ctx, group, (b) => [b.headerAnswer, b.answerHead, ...b.answers]);
    if (aScale !== null) {
      const b = makeBlocks(ctx, group, aScale);
      pages.push({ blocks: [b.headerAnswer, b.answerHead, ...b.answers] });
    } else {
      const b = makeBlocks(ctx, group, SCALES[2]);
      flowInto(pages, [b.headerAnswer, b.answerHead], b.answers, b.headerCont);
    }
    return pages;
  }

  function drawPage(ctx, page, pageNo, pageTotal) {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, PAGE_W, PAGE_H); // JPEG は透明が使えないので、白で塗る
    let y = MARGIN.top;
    page.blocks.forEach((blk) => {
      blk.draw(y);
      y += blk.h;
    });
    // いちばん下：ページ番号
    ctx.font = `400 ${Math.round(7.5 * PT)}px ${FONT_FAMILY}`;
    ctx.fillStyle = "#888";
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    ctx.fillText(`Deutsch Karten　${pageNo} / ${pageTotal}`, PAGE_W / 2, PAGE_H - 8 * MM);
    ctx.textAlign = "left";
  }

  /* ==============================================================
     5. PDF ファイルを書き出す（自前）
  ============================================================== */

  /**
   * JPEG 画像のページ（A4）を並べた PDF を作る。
   * @param {Array<{bytes: Uint8Array, width: number, height: number}>} jpegPages
   * @returns {Blob}
   */
  function makePdf(jpegPages) {
    const encoder = new TextEncoder();
    const chunks = [];
    const offsets = [];
    let offset = 0;

    function push(data) {
      const bytes = typeof data === "string" ? encoder.encode(data) : data;
      chunks.push(bytes);
      offset += bytes.length;
    }
    function beginObject(n) {
      offsets[n] = offset;
      push(`${n} 0 obj\n`);
    }

    const A4_W = 595.28; // PDF の単位は pt
    const A4_H = 841.89;
    const n = jpegPages.length;
    // 番号の割り当て：1=カタログ 2=ページ一覧 3.. = (ページ, 内容, 画像) の3つ組
    const pageObj = (i) => 3 + i * 3;
    const contentObj = (i) => 4 + i * 3;
    const imageObj = (i) => 5 + i * 3;
    const lastObj = 2 + n * 3;

    push(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a, 0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a])); // %PDF-1.4 + バイナリ印

    beginObject(1);
    push("<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");

    beginObject(2);
    const kids = jpegPages.map((_, i) => `${pageObj(i)} 0 R`).join(" ");
    push(`<< /Type /Pages /Kids [${kids}] /Count ${n} >>\nendobj\n`);

    jpegPages.forEach((img, i) => {
      beginObject(pageObj(i));
      push(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${A4_W} ${A4_H}] ` +
          `/Resources << /XObject << /Im0 ${imageObj(i)} 0 R >> >> /Contents ${contentObj(i)} 0 R >>\nendobj\n`
      );

      // 画像を、ページいっぱいに貼る
      const content = `q ${A4_W} 0 0 ${A4_H} 0 0 cm /Im0 Do Q\n`;
      beginObject(contentObj(i));
      push(`<< /Length ${content.length} >>\nstream\n${content}endstream\nendobj\n`);

      beginObject(imageObj(i));
      push(
        `<< /Type /XObject /Subtype /Image /Width ${img.width} /Height ${img.height} ` +
          `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${img.bytes.length} >>\nstream\n`
      );
      push(img.bytes);
      push("\nendstream\nendobj\n");
    });

    // 相互参照表（どのオブジェクトが何バイト目にあるか）
    const xrefOffset = offset;
    let xref = `xref\n0 ${lastObj + 1}\n0000000000 65535 f \n`;
    for (let k = 1; k <= lastObj; k++) {
      xref += `${String(offsets[k]).padStart(10, "0")} 00000 n \n`;
    }
    push(xref);
    push(`trailer\n<< /Size ${lastObj + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);

    return new Blob(chunks, { type: "application/pdf" });
  }

  /* ==============================================================
     6. 公開API
  ============================================================== */

  // canvas を JPEG のバイト列にする
  function canvasToJpeg(canvas) {
    return new Promise((resolve, reject) => {
      canvas.toBlob(
        (blob) => {
          if (!blob) {
            reject(new Error("JPEG への変換に失敗しました"));
            return;
          }
          blob.arrayBuffer().then((buf) => resolve(new Uint8Array(buf)), reject);
        },
        "image/jpeg",
        0.92
      );
    });
  }

  /**
   * 長文の大問のリストから、PDF を作る。
   * @param {Array<object>} groups  冒頭の説明の形
   * @param {{onPageImage?: Function}} [options] テスト用：ページ画像を受け取る
   * @returns {Promise<Blob>}
   */
  async function build(groups, options) {
    const canvas = document.createElement("canvas");
    canvas.width = PAGE_W;
    canvas.height = PAGE_H;
    const ctx = canvas.getContext("2d");

    // 先に全ページの並びを決める（ページ番号「n / 全体」を入れるため）
    const pages = [];
    groups.forEach((group) => planGroup(ctx, group).forEach((p) => pages.push(p)));

    const jpegPages = [];
    for (let i = 0; i < pages.length; i++) {
      drawPage(ctx, pages[i], i + 1, pages.length);
      if (options && options.onPageImage) options.onPageImage(canvas, i);
      jpegPages.push({ bytes: await canvasToJpeg(canvas), width: PAGE_W, height: PAGE_H });
    }
    return makePdf(jpegPages);
  }

  // ブラウザにファイルとしてダウンロードさせる
  function download(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  return { build, download };
})();
