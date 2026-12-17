"use strict";

/* ================================================================
   ChordTheory：度数で書かれたコード進行を、キーごとの「音」と「名前」にする

   このファイルは画面に依存しない（ブラウザなしの Node でもテストできる）。

     ChordTheory.KEYS                            … 12のメジャーキー
     ChordTheory.parseProgression("Ⅰ - Ⅳ - Ⅴ") … 度数のコードの配列にする
     ChordTheory.chordInKey(parsedChord, key)    … そのキーでの { name, pcs, root, bass }

   【度数の書き方（chord_data.js）】
     Ⅰ〜Ⅶ        … そのキーのメジャースケールの何番目か（Ⅰ = 主音）
     ♭ / #        … 度数の前に付けると、半音下げる / 上げる（例: ♭Ⅶ, #Ⅳ）
     そのあとの文字 … コードの種類。何も付けなければメジャー（長三和音）
                      （「Ⅲ」はキーの3度のメジャーコード。ダイアトニックのⅢm ではない）
     / 度数       … ベース音（オンコード）。例) Ⅴ/Ⅶ、Ⅰsus4/♭Ⅱ

   【音の数え方】 pcs（ピッチクラス）= 0〜11（ド=0）の音の集合
     ・オクターブは区別しない（低いドも高いドも同じ「ド」）
     ・ベース音は、コードの構成音でなくても「弾く音」に含める
================================================================ */

const ChordTheory = (function () {
  /* ---------------- キー ---------------- */
  // letter: 音名の英字, acc: ♭(-1) / ♯(+1) / なし(0)
  const KEYS = [
    { name: "C", pc: 0, letter: "C", acc: 0 },
    { name: "D♭", pc: 1, letter: "D", acc: -1 },
    { name: "D", pc: 2, letter: "D", acc: 0 },
    { name: "E♭", pc: 3, letter: "E", acc: -1 },
    { name: "E", pc: 4, letter: "E", acc: 0 },
    { name: "F", pc: 5, letter: "F", acc: 0 },
    { name: "F♯", pc: 6, letter: "F", acc: 1 },
    { name: "G", pc: 7, letter: "G", acc: 0 },
    { name: "A♭", pc: 8, letter: "A", acc: -1 },
    { name: "A", pc: 9, letter: "A", acc: 0 },
    { name: "B♭", pc: 10, letter: "B", acc: -1 },
    { name: "B", pc: 11, letter: "B", acc: 0 },
  ];

  const LETTERS = ["C", "D", "E", "F", "G", "A", "B"];
  const LETTER_PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  const MAJOR_SCALE = [0, 2, 4, 5, 7, 9, 11]; // 度数 1〜7 が主音から何半音上か

  // 度数の記号 → 数字
  const ROMAN = { "Ⅰ": 1, "Ⅱ": 2, "Ⅲ": 3, "Ⅳ": 4, "Ⅴ": 5, "Ⅵ": 6, "Ⅶ": 7 };
  const ROMAN_CHARS = "ⅠⅡⅢⅣⅤⅥⅦ";

  // 異名同音の名前（二重のシャープ・フラットを避けるときの、予備の表）
  const FLAT_NAMES = ["C", "D♭", "D", "E♭", "E", "F", "G♭", "G", "A♭", "A", "B♭", "B"];
  const SHARP_NAMES = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];
  const FLAT_KEYS = ["F", "B♭", "E♭", "A♭", "D♭"]; // ♭系のキー（予備の表で♭を使う）
  const SIMPLE_NAMES = { "F♭": "E", "C♭": "B", "E♯": "F", "B♯": "C" };

  /* ---------------- コードの種類 ----------------
     tones = 主音（ルート）から何半音上の音か。9th は 14 → 2 のように、1オクターブ内にたたむ。 */
  const QUALITIES = {
    "": [0, 4, 7],              // メジャー
    m: [0, 3, 7],               // マイナー
    aug: [0, 4, 8],
    "m(♭5)": [0, 3, 6],
    sus4: [0, 5, 7],
    add9: [0, 4, 7, 2],
    "5add9": [0, 7, 2],
    "6": [0, 4, 7, 9],
    m6: [0, 3, 7, 9],
    "7": [0, 4, 7, 10],
    "△7": [0, 4, 7, 11],
    m7: [0, 3, 7, 10],
    "m△7": [0, 3, 7, 11],
    "m7(♭5)": [0, 3, 6, 10],
    "m7(#5)": [0, 3, 8, 10],
    "7(♭5)": [0, 4, 6, 10],
    dim7: [0, 3, 6, 9],
    m9: [0, 3, 7, 10, 2],
    "7sus4": [0, 5, 7, 10],
    "sus4add♭9": [0, 5, 7, 1],
  };

  /* ---------------- 読み取り ---------------- */

  // 「Maj7」「M7」などの書き方のゆれを、「△7」にそろえる
  function normalizeQuality(q) {
    return q
      .replace(/\s+/g, "")
      .replace(/Maj7|maj7|M7/g, "△7")
      .replace(/♯/g, "#")
      .replace(/b5/g, "♭5")
      .replace(/b9/g, "♭9");
  }

  // 度数 1つ（例: "♭Ⅶ"）を { accidental: -1|0|1, degree: 1〜7 } にする
  function parseDegree(text) {
    const m = text.match(new RegExp("^([♭#♯b]?)([" + ROMAN_CHARS + "])$"));
    if (!m) throw new Error("度数を読み取れません: " + text);
    const accidental = m[1] === "♭" || m[1] === "b" ? -1 : m[1] === "" ? 0 : 1;
    return { accidental, degree: ROMAN[m[2]] };
  }

  /**
   * コード1つ（例: "Ⅱm7(♭5)/Ⅳ"）を読み取る。
   * @returns {{raw, accidental, degree, quality, bass}} bass は { accidental, degree } または null
   */
  function parseChord(token) {
    const raw = token.trim();
    const slash = raw.lastIndexOf("/");
    const main = slash >= 0 ? raw.slice(0, slash) : raw;
    const bass = slash >= 0 ? parseDegree(raw.slice(slash + 1).trim()) : null;

    const m = main.match(new RegExp("^([♭#♯b]?)([" + ROMAN_CHARS + "])(.*)$"));
    if (!m) throw new Error("コードを読み取れません: " + raw);
    const quality = normalizeQuality(m[3]);
    if (!(quality in QUALITIES)) throw new Error("未対応のコードの種類です: " + raw + "（" + quality + "）");
    const accidental = m[1] === "♭" || m[1] === "b" ? -1 : m[1] === "" ? 0 : 1;
    return { raw, accidental, degree: ROMAN[m[2]], quality, bass };
  }

  // "Ⅰ - Ⅳ - Ⅴ" → コードの配列（区切りは「 - 」）
  function parseProgression(text) {
    return String(text)
      .split(/\s+-\s+/)
      .map((t) => parseChord(t));
  }

  /* ---------------- キーに当てはめる ---------------- */

  // 度数 → 音（ピッチクラス 0〜11）
  function degreePc(key, d) {
    return (((key.pc + MAJOR_SCALE[d.degree - 1] + d.accidental) % 12) + 12) % 12;
  }

  /**
   * 度数 → 音名（例: "E♭"）。音名の英字は度数どおりに数える（例: Cメジャーの♭Ⅲ は E♭）。
   * ♭♭・♯♯ になってしまうときは、キーに合わせた簡単な名前にする。
   */
  function degreeName(key, d) {
    const pc = degreePc(key, d);
    const keyLetterIndex = LETTERS.indexOf(key.letter);
    const letter = LETTERS[(keyLetterIndex + d.degree - 1) % 7];
    const diff = ((pc - LETTER_PC[letter] + 18) % 12) - 6; // 英字の音からのずれ（-6〜5）
    let name;
    if (diff === 0) name = letter;
    else if (diff === -1) name = letter + "♭";
    else if (diff === 1) name = letter + "♯";
    else return (FLAT_KEYS.includes(key.name) ? FLAT_NAMES : SHARP_NAMES)[pc];
    // 「F♭」「C♭」「E♯」「B♯」は読みにくいので、ふつうの音名で書く
    return SIMPLE_NAMES[name] || name;
  }

  // 表示用のコードの種類（「#」は「♯」で表示）
  function displayQuality(q) {
    return q.replace(/#/g, "♯");
  }

  /**
   * パースしたコードを、あるキーに当てはめる。
   * @returns {{name: string, pcs: number[], rootPc: number, bassPc: number|null}}
   *   name … 画面に出すコード名（例: "A△7/G♯"）
   *   pcs  … 弾く音（ピッチクラス。構成音 + ベース音。昇順、重複なし）
   */
  function chordInKey(chord, key) {
    const rootPc = degreePc(key, chord);
    const pcs = new Set(QUALITIES[chord.quality].map((t) => (rootPc + t) % 12));
    let name = degreeName(key, chord) + displayQuality(chord.quality);
    let bassPc = null;
    if (chord.bass) {
      bassPc = degreePc(key, chord.bass);
      pcs.add(bassPc); // ベース音も弾く音に入れる
      name += "/" + degreeName(key, chord.bass);
    }
    return { name, pcs: Array.from(pcs).sort((a, b) => a - b), rootPc, bassPc };
  }

  return { KEYS, parseChord, parseProgression, chordInKey, degreeName };
})();

if (typeof module !== "undefined") module.exports = ChordTheory; // テスト用（Node）
