"use strict";

/* ================================================================
   ドイツ語学習クイズアプリ

   構成:
     1. DOM参照 / 画面切り替え
     2. サンプルデータ
     3. 問題データのパース処理（単独問題 + 長文読解セクション）
     4. 問題形式ごとの描画関数（拡張ポイント）
     5. クイズの進行管理（状態・採点・画面遷移）
     5.5. クリップボード操作（コピー・貼り付け）
     5.6. 読み込み履歴（localStorage）
     5.7. 長文読解プロンプト用ピッカー（モーダル）
     6. イベント登録
================================================================ */


/* ================================================================
   1. DOM参照 / 画面切り替え
================================================================ */

// 画面（screen）の要素をまとめておく。新しい画面を増やす場合はここに追加する。
const screens = {
  input: document.getElementById("screen-input"),
  quiz: document.getElementById("screen-quiz"),
  list: document.getElementById("screen-list"),
  result: document.getElementById("screen-result"),
};

const el = {
  // 入力画面
  inputData: document.getElementById("input-data"),
  inputError: document.getElementById("input-error"),
  selectOrder: document.getElementById("select-order"),
  btnLoad: document.getElementById("btn-load"),
  btnLoadSample: document.getElementById("btn-load-sample"),

  // ① AIへの依頼文コピー
  promptTemplate: document.getElementById("prompt-template"),
  btnCopyPrompt: document.getElementById("btn-copy-prompt"),

  // ①-b 長文読解モードの依頼文コピー
  promptTemplateReading: document.getElementById("prompt-template-reading"),
  btnOpenReadingPicker: document.getElementById("btn-open-reading-picker"),

  // 長文プロンプト用ピッカー（モーダル）
  readingPickerModal: document.getElementById("reading-picker-modal"),
  pickerSections: document.getElementById("picker-sections"),
  pickerLength: document.getElementById("picker-length"),
  pickerQuestions: document.getElementById("picker-questions"),
  pickerPreview: document.getElementById("picker-preview"),
  btnCancelReadingPicker: document.getElementById("btn-cancel-reading-picker"),
  btnCopyReadingPrompt: document.getElementById("btn-copy-reading-prompt"),

  // ② 貼り付け
  btnPasteData: document.getElementById("btn-paste-data"),

  // ③ 読み込み履歴
  historyList: document.getElementById("history-list"),
  historyEmpty: document.getElementById("history-empty"),
  btnClearHistory: document.getElementById("btn-clear-history"),

  // ヘッダー（クイズ中のみ表示）
  headerQuizControls: document.getElementById("header-quiz-controls"),
  progressLabel: document.getElementById("progress-label"),
  btnOpenList: document.getElementById("btn-open-list"),
  btnFinishEarly: document.getElementById("btn-finish-early"),

  // クイズ画面
  questionLevel: document.getElementById("question-level"),
  questionType: document.getElementById("question-type"),
  questionText: document.getElementById("question-text"),
  answerArea: document.getElementById("answer-area"),
  feedbackArea: document.getElementById("feedback-area"),
  feedbackResult: document.getElementById("feedback-result"),
  feedbackCorrectAnswer: document.getElementById("feedback-correct-answer"),
  feedbackExplanation: document.getElementById("feedback-explanation"),
  btnPrev: document.getElementById("btn-prev"),
  btnNext: document.getElementById("btn-next"),

  // 一覧画面
  btnCloseList: document.getElementById("btn-close-list"),
  questionList: document.getElementById("question-list"),

  // 結果画面
  resultCorrectCount: document.getElementById("result-correct-count"),
  resultTotalCount: document.getElementById("result-total-count"),
  resultRate: document.getElementById("result-rate"),
  btnRetrySame: document.getElementById("btn-retry-same"),
  btnBackToInput: document.getElementById("btn-back-to-input"),
};

// 指定した画面だけを表示し、他は隠す。
function showScreen(name) {
  Object.keys(screens).forEach((key) => {
    screens[key].classList.toggle("is-hidden", key !== name);
  });
  // クイズ中（quiz / list 画面）だけヘッダーの進捗・操作ボタンを出す
  const isQuizMode = name === "quiz" || name === "list";
  el.headerQuizControls.classList.toggle("is-hidden", !isQuizMode);
}


/* ================================================================
   2. サンプルデータ
   「サンプルデータを読み込む」ボタンで textarea に挿入される。
   4つの問題形式 + 長文読解（reading_comprehension）の見本を兼ねる。
================================================================ */

const SAMPLE_DATA = `TYPE: multiple_choice
LEVEL: A1
QUESTION: 「私は学生です」を正しいドイツ語にすると？
CHOICE1: Ich bin Student.
CHOICE2: Du bist Student.
CHOICE3: Er ist Student.
CHOICE4: Wir sind Studenten.
ANSWER: 1
EXPLANATION: 主語が ich（私）の場合、sein動詞は bin になります。
END

TYPE: fill_blank
LEVEL: A1
QUESTION: Ich ___ Lehrerin. （私は先生です）
ANSWER: bin
EXPLANATION: ich に対応する sein動詞の活用は bin です。
END

TYPE: word_order
LEVEL: A2
QUESTION: 単語を正しい順番に並べて「私は毎日学校に行きます」という文を作ってください。
CHOICE1: Ich
CHOICE2: gehe
CHOICE3: jeden Tag
CHOICE4: zur Schule.
ANSWER: Ich gehe jeden Tag zur Schule.
EXPLANATION: 主語 + 動詞 + 時を表す語句 + 場所の順番になります。
END

TYPE: error_correction
LEVEL: A2
QUESTION: Er sind mein Bruder.
ANSWER: Er ist mein Bruder.
EXPLANATION: 主語が er（彼）の場合、sein動詞は ist を使います。
END

TYPE: reading_comprehension
LEVEL: A2
PASSAGE: Anna wohnt in Berlin.
PASSAGE: Sie studiert Medizin an der Humboldt-Universität.
PASSAGE: Jeden Morgen fährt sie mit dem Fahrrad zur Uni, weil es nicht weit ist.
QUESTION: Was studiert Anna?
CHOICE1: Medizin
CHOICE2: Deutsch
CHOICE3: Musik
CHOICE4: Kunst
ANSWER: 1
EXPLANATION: 「Sie studiert Medizin」とあるので、医学を専攻しています。
QUESTION: Wie fährt Anna jeden Morgen zur Universität?
CHOICE1: Mit dem Bus
CHOICE2: Mit dem Fahrrad
CHOICE3: Mit dem Zug
CHOICE4: Zu Fuß
ANSWER: 2
EXPLANATION: 「mit dem Fahrrad」と書かれています。
END
`;

/* ================================================================
   AIへの依頼文（プロンプト）テンプレート
   ユーザーがコピーしてChatGPTなどに貼り付け、【　】部分を書き換えて使う。
   出力フォーマットは parseQuestionData() が読み取れる形式と一致させること。
================================================================ */

const PROMPT_TEMPLATE = `ドイツ語学習用のクイズ問題を作成してください。

【レベル】: A1
【問題数】: 10問
【使う問題形式】: multiple_choice, fill_blank, word_order, error_correction をバランスよく

以下のフォーマット「そのまま」で、問題数の分だけ繰り返し出力してください。
説明文や前置き、Markdownの装飾（\`\`\`など）は一切つけず、フォーマットの部分だけを出力してください。

--- フォーマット ---

TYPE: multiple_choice
LEVEL: (A1などのレベル)
QUESTION: (問題文)
CHOICE1: (選択肢1)
CHOICE2: (選択肢2)
CHOICE3: (選択肢3)
CHOICE4: (選択肢4)
ANSWER: (正解の番号。例: 2)
EXPLANATION: (日本語での簡単な解説)
END

TYPE: fill_blank
LEVEL: (レベル)
QUESTION: (___ を含む穴埋め問題文)
ANSWER: (___ に入る正しい語句。完全一致で採点するので余計な記号は付けない)
EXPLANATION: (日本語での簡単な解説)
END

TYPE: word_order
LEVEL: (レベル)
QUESTION: (何を作る文か日本語で説明)
CHOICE1: (単語や語句の断片1)
CHOICE2: (単語や語句の断片2)
CHOICE3: (単語や語句の断片3)
CHOICE4: (単語や語句の断片4)
ANSWER: (CHOICEを正しい順番でスペース区切りに並べた完成文。CHOICEの文字列と完全に一致させる)
EXPLANATION: (日本語での簡単な解説)
END

TYPE: error_correction
LEVEL: (レベル)
QUESTION: (文法的に誤りがあるドイツ語の文)
ANSWER: (正しく直した文。完全一致で採点する)
EXPLANATION: (日本語での簡単な解説)
END

--- フォーマットここまで ---

上記のフォーマットで【問題数】の分だけ、【使う問題形式】からバランスよく選んで出力してください。`;

/* ---------------- 長文読解モード用のプロンプト ----------------
   大門の数・長文の長さ・設問数をピッカーで選んで動的に生成する。 */
const READING_LENGTH_OPTIONS = {
  short: "短文（100〜150語程度）",
  medium: "標準（200〜300語程度）",
  long: "長文（400〜500語程度）",
};

/**
 * 長文読解モード用の依頼文を生成する。
 * @param {{ sectionCount: number, passageLength: string, questionCount: number }} options
 * @returns {string}
 */
function buildReadingPrompt({ sectionCount, passageLength, questionCount }) {
  const lengthText = READING_LENGTH_OPTIONS[passageLength] || READING_LENGTH_OPTIONS.medium;

  return `ドイツ語学習用の「長文読解」クイズ問題を作成してください。

【大門の数】: ${sectionCount}大門
【長文の長さ】: ${lengthText}
【1大門あたりの4択問題数】: ${questionCount}問
【レベル】: A2

以下のフォーマット「そのまま」で出力してください。
説明文や前置き、Markdownの装飾（\`\`\`など）は一切つけず、フォーマットの部分だけを出力してください。

--- フォーマット（1大門分。これを${sectionCount}回繰り返す） ---

TYPE: reading_comprehension
LEVEL: (A1などのレベル)
PASSAGE: (長文の1行目。1行につき1文ずつ書く)
PASSAGE: (長文の2行目)
PASSAGE: (長文の3行目。長さに応じて行数は増やしてよい)
QUESTION: (設問1の問題文)
CHOICE1: (選択肢1)
CHOICE2: (選択肢2)
CHOICE3: (選択肢3)
CHOICE4: (選択肢4)
ANSWER: (正解の番号。例: 2)
EXPLANATION: (日本語での簡単な解説)
QUESTION: (設問2の問題文)
CHOICE1: (選択肢1)
CHOICE2: (選択肢2)
CHOICE3: (選択肢3)
CHOICE4: (選択肢4)
ANSWER: (正解の番号)
EXPLANATION: (日本語での簡単な解説)
END

--- フォーマットここまで ---

ルール:
・1大門 = PASSAGE（長文1本）+ QUESTION（4択）を${questionCount}問 + END。
・PASSAGEの分量は「${lengthText}」に合わせる。
・大門ごとに話題やジャンルを変える（日常会話・学校・仕事・旅行・買い物など）。
・設問は本文の内容を確認する問題（本文に書かれていること、推測できること）にする。
・EXPLANATION では本文のどの部分が根拠になったかを簡潔に書く。
・設問は（設問1）（設問2）のような番号を本文中に書き込まず、本文をそのまま読める形にする。`;
}


/* ================================================================
   3. 問題データのパース処理

   単独問題のフォーマット:
     TYPE: / LEVEL: / QUESTION: / CHOICE1..n: / ANSWER: / EXPLANATION: / END

   長文読解（大門）のフォーマット:
     TYPE: reading_comprehension
     LEVEL: (レベル)
     PASSAGE: (長文。1行につき1文、複数行可)
     QUESTION: (設問1) / CHOICE1..4 / ANSWER / EXPLANATION
     QUESTION: (設問2) / ...
     END
   複数問題・複数大門は END で区切られる。
================================================================ */

/**
 * 貼り付けられたテキストを解析する。
 * @param {string} rawText
 * @returns {{ questions: Array<object>, passages: Array<object>, warnings: string[] }}
 *   questions: 単独問題の配列（4択・穴埋め・並べ替え・間違い探し）
 *   passages: 長文読解セクションの配列 { id, level, passage, questions[] }
 */
function parseQuestionData(rawText) {
  const lines = rawText.split(/\r\n|\r|\n/);
  const questions = [];  // 単独問題
  const passages = [];   // 長文読解セクション
  const warnings = [];

  let idCounter = 0;
  const nextId = () => `q${++idCounter}`;

  let current = null; // 現在パース中のブロック
  let blockNumber = 0;

  // reading_comprehension ブロック内の「現在の設問」を確定して questions に積む
  function commitSubQuestion(block) {
    if (!block.cur) return;
    const sub = block.cur;
    block.cur = null;

    const choices = sub.choices.filter((c) => c !== undefined && c !== "");
    if (!sub.question) {
      warnings.push(`問題${blockNumber}: 長文設問の QUESTION が空のため読み込めませんでした。`);
      return;
    }
    if (choices.length === 0) {
      warnings.push(`問題${blockNumber}: 長文設問「${sub.question.slice(0, 20)}...」に選択肢がありません。`);
      return;
    }

    sub.id = nextId();
    sub.level = block.level || "-";
    sub.choices = choices;
    block.questions.push(sub);
  }

  // ブロックを確定させて questions / passages に追加する共通処理
  function commitCurrentBlock() {
    if (!current) return;
    blockNumber += 1;

    /* --- 長文読解セクション --- */
    if (current.type === "reading_comprehension") {
      commitSubQuestion(current);

      const passageText = current.passageLines.join("\n").trim();
      if (!passageText) {
        warnings.push(`問題${blockNumber}: PASSAGE が空のため読み込めませんでした。`);
        current = null;
        return;
      }
      if (current.questions.length === 0) {
        warnings.push(`問題${blockNumber}: 設問が1問も無いため読み込めませんでした。`);
        current = null;
        return;
      }

      const passageId = nextId();
      current.questions.forEach((q) => {
        q.passageId = passageId;
      });

      passages.push({
        id: passageId,
        level: current.level || "-",
        passage: passageText,
        questions: current.questions,
      });
      current = null;
      return;
    }

    /* --- 単独問題 --- */
    // choices はスパース配列になりうるので、値が入っている要素だけを詰め直す
    const choices = current.choices.filter((c) => c !== undefined && c !== "");

    if (!current.type) {
      warnings.push(`問題${blockNumber}: TYPE が指定されていないため読み込めませんでした。`);
      current = null;
      return;
    }
    if (!QUESTION_HANDLERS[current.type]) {
      warnings.push(`問題${blockNumber}: 未対応の TYPE "${current.type}" です。`);
      current = null;
      return;
    }
    if (!current.question) {
      warnings.push(`問題${blockNumber}: QUESTION が空のため読み込めませんでした。`);
      current = null;
      return;
    }

    questions.push({
      id: nextId(),
      type: current.type,
      level: current.level || "-",
      question: current.question,
      choices: choices,
      answer: current.answer,
      explanation: current.explanation,
      passageId: null,
    });
    current = null;
  }

  lines.forEach((rawLine) => {
    const line = rawLine.trim();

    // END で1ブロック確定
    if (/^END$/i.test(line)) {
      commitCurrentBlock();
      return;
    }

    // 空行: 長文ブロック内では段落区切りとして保持する
    if (line === "") {
      if (current && current.type === "reading_comprehension" && !current.cur) {
        current.passageLines.push("");
      }
      return;
    }

    const colonIndex = line.indexOf(":");
    if (colonIndex === -1) {
      // 「KEY: VALUE」形式でない行:
      // 長文ブロックの本文途中なら、そのまま本文の1行として扱う
      if (current && current.type === "reading_comprehension" && !current.cur) {
        current.passageLines.push(line);
      }
      return;
    }

    const key = line.slice(0, colonIndex).trim().toUpperCase();
    const value = line.slice(colonIndex + 1).trim();

    if (key === "TYPE") {
      // 前のブロックが END なしで途切れていた場合は先に確定させる
      commitCurrentBlock();
      const type = value.toLowerCase();
      if (type === "reading_comprehension") {
        current = {
          type: type,
          level: "",
          passageLines: [],
          questions: [],
          cur: null, // 現在パース中の設問
        };
      } else {
        current = {
          type: type,
          level: "",
          question: "",
          choices: [],
          answer: "",
          explanation: "",
        };
      }
      return;
    }

    if (!current) return; // TYPE より前の行は無視

    /* --- 長文読解ブロック --- */
    if (current.type === "reading_comprehension") {
      if (key === "LEVEL") {
        current.level = value;
      } else if (key === "PASSAGE") {
        current.passageLines.push(value);
      } else if (key === "QUESTION") {
        // 新しい設問の開始。前の設問があれば確定させる
        commitSubQuestion(current);
        current.cur = {
          type: "multiple_choice",
          question: value,
          choices: [],
          answer: "",
          explanation: "",
        };
      } else if (current.cur) {
        if (key === "ANSWER") {
          current.cur.answer = value;
        } else if (key === "EXPLANATION") {
          current.cur.explanation = value;
        } else {
          const choiceMatch = key.match(/^CHOICE(\d+)$/);
          if (choiceMatch) {
            const choiceIndex = parseInt(choiceMatch[1], 10) - 1;
            current.cur.choices[choiceIndex] = value;
          }
        }
      }
      // QUESTION より前の ANSWER/EXPLANATION 等は無視する
      return;
    }

    /* --- 単独問題ブロック --- */
    if (key === "LEVEL") {
      current.level = value;
    } else if (key === "QUESTION") {
      current.question = value;
    } else if (key === "ANSWER") {
      current.answer = value;
    } else if (key === "EXPLANATION") {
      current.explanation = value;
    } else {
      // CHOICE1, CHOICE2, ... のような行を拾う（数は無制限に対応）
      const choiceMatch = key.match(/^CHOICE(\d+)$/);
      if (choiceMatch) {
        const choiceIndex = parseInt(choiceMatch[1], 10) - 1;
        current.choices[choiceIndex] = value;
      }
    }
  });

  // 最後のブロックが END で終わっていなかった場合も救済する
  commitCurrentBlock();

  return { questions, passages, warnings };
}


/* ================================================================
   4. 問題形式ごとの描画関数（拡張ポイント）

   新しい問題形式を追加する手順:
     1. render〇〇(question, savedRecord, onSubmit) 関数を作る
     2. QUESTION_HANDLERS に { type名: { render, label } } を登録する
     3. パース処理・採点処理は共通のまま新形式が使えるようになる

   各 render 関数の役割:
     - question:    パース済みの問題オブジェクト
     - savedRecord: この問題が回答済みなら { answered, correct, userAnswer }、
                    未回答なら null
     - onSubmit(isCorrect, userAnswerText):
                    回答が確定した瞬間に一度だけ呼び出すコールバック
   answerArea（#answer-area）の中身を作るのが責務。
================================================================ */

// 文字列の完全一致判定用の正規化（前後の空白のみ除去し、大文字小文字はそのまま扱う）
function normalizeExactAnswer(str) {
  return (str || "").trim();
}

// 配列をシャッフルする（Fisher-Yates）
function shuffleArray(array) {
  const result = array.slice();
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

// multiple_choice の ANSWER から正解の選択肢インデックス(0始まり)を求める
function resolveCorrectChoiceIndex(question) {
  const ans = normalizeExactAnswer(question.answer);

  // "1" や "CHOICE2" のように数字が含まれていれば、それを選択肢番号とみなす
  const numMatch = ans.match(/(\d+)/);
  if (numMatch) {
    const idx = parseInt(numMatch[1], 10) - 1;
    if (idx >= 0 && idx < question.choices.length) return idx;
  }

  // 数字で判別できない場合は、選択肢の文章そのものと比較する
  const foundIndex = question.choices.findIndex(
    (choice) => normalizeExactAnswer(choice) === ans
  );
  return foundIndex;
}

/* ---------------- 4-1. multiple_choice（4択）
   長文読解の設問もこの形式（question.passageId を持つ） ---------------- */
function renderMultipleChoice(question, savedRecord, onSubmit) {
  el.answerArea.innerHTML = "";

  if (question.choices.length === 0) {
    el.answerArea.textContent = "選択肢データがありません。";
    return;
  }

  const correctIndex = resolveCorrectChoiceIndex(question);
  const alreadyAnswered = !!(savedRecord && savedRecord.answered);
  const selectedIndex = alreadyAnswered
    ? question.choices.findIndex(
        (c) => normalizeExactAnswer(c) === normalizeExactAnswer(savedRecord.userAnswer)
      )
    : -1;

  question.choices.forEach((choiceText, idx) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "choice-btn";
    btn.textContent = choiceText;

    if (alreadyAnswered) {
      // 回答済みの問題を再表示する場合：結果をそのまま表示し、操作は不可にする
      btn.disabled = true;
      if (idx === correctIndex) btn.classList.add("is-correct");
      else if (idx === selectedIndex) btn.classList.add("is-incorrect");
    } else {
      btn.addEventListener("click", () => {
        const isCorrect = idx === correctIndex;

        // 全ボタンを操作不可にし、正解・不正解を色で表示する
        Array.from(el.answerArea.querySelectorAll(".choice-btn")).forEach((child, childIdx) => {
          child.disabled = true;
          if (childIdx === correctIndex) child.classList.add("is-correct");
          else if (childIdx === idx) child.classList.add("is-incorrect");
        });

        onSubmit(isCorrect, choiceText);
      });
    }

    el.answerArea.appendChild(btn);
  });
}

/* ---------------- 4-2. fill_blank（穴埋め） ---------------- */
function renderFillBlank(question, savedRecord, onSubmit) {
  el.answerArea.innerHTML = "";

  const input = document.createElement("input");
  input.type = "text";
  input.className = "text-answer-input";
  input.placeholder = "ここに答えを入力";
  input.autocomplete = "off";

  const submitBtn = document.createElement("button");
  submitBtn.type = "button";
  submitBtn.className = "btn btn--primary btn--block btn-submit-answer";
  submitBtn.textContent = "答え合わせ";

  const alreadyAnswered = !!(savedRecord && savedRecord.answered);

  if (alreadyAnswered) {
    input.value = savedRecord.userAnswer;
    input.disabled = true;
    input.classList.add(savedRecord.correct ? "is-correct" : "is-incorrect");
    el.answerArea.appendChild(input);
    // 回答済みなので答え合わせボタンは不要
    return;
  }

  function submit() {
    const value = input.value;
    const isCorrect = normalizeExactAnswer(value) === normalizeExactAnswer(question.answer);
    input.disabled = true;
    submitBtn.disabled = true;
    input.classList.add(isCorrect ? "is-correct" : "is-incorrect");
    onSubmit(isCorrect, value);
  }

  submitBtn.addEventListener("click", submit);
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") submit();
  });

  el.answerArea.appendChild(input);
  el.answerArea.appendChild(submitBtn);
}

/* ---------------- 4-3. word_order（並べ替え） ---------------- */
function renderWordOrder(question, savedRecord, onSubmit) {
  el.answerArea.innerHTML = "";

  const alreadyAnswered = !!(savedRecord && savedRecord.answered);

  if (alreadyAnswered) {
    // 回答済み：自分が組み立てた文をそのまま（操作不可で）表示するだけにする
    const built = document.createElement("div");
    built.className = "word-order-built";
    normalizeExactAnswer(savedRecord.userAnswer)
      .split(/\s+/)
      .filter(Boolean)
      .forEach((word) => {
        const chip = document.createElement("span");
        chip.className = "word-chip word-chip--built";
        chip.textContent = word;
        built.appendChild(chip);
      });
    el.answerArea.appendChild(built);
    return;
  }

  // 単語データが無ければ ANSWER を単語分割してフォールバックとして使う
  const sourceWords =
    question.choices.length > 0
      ? question.choices
      : normalizeExactAnswer(question.answer).split(/\s+/).filter(Boolean);

  // 表示用にシャッフルしつつ、同じ単語が複数あっても区別できるよう ID を振る
  const bank = shuffleArray(
    sourceWords.map((word, i) => ({ uid: `w${i}_${Math.random().toString(36).slice(2)}`, text: word }))
  );

  const builtArea = document.createElement("div");
  builtArea.className = "word-order-built";

  const bankArea = document.createElement("div");
  bankArea.className = "word-order-bank";

  const resetBtn = document.createElement("button");
  resetBtn.type = "button";
  resetBtn.className = "btn btn--ghost";
  resetBtn.textContent = "リセット";

  const submitBtn = document.createElement("button");
  submitBtn.type = "button";
  submitBtn.className = "btn btn--primary";
  submitBtn.textContent = "答え合わせ";
  submitBtn.disabled = true;

  const actions = document.createElement("div");
  actions.className = "word-order-actions";
  actions.appendChild(resetBtn);
  actions.appendChild(submitBtn);

  let builtOrder = []; // クリックした順に uid を積んでいく

  // 組み立てエリアを現在の builtOrder に合わせて再描画する
  function renderBuilt() {
    builtArea.innerHTML = "";
    builtOrder.forEach((uid) => {
      const word = bank.find((w) => w.uid === uid);
      const chip = document.createElement("span");
      chip.className = "word-chip word-chip--built";
      chip.textContent = word.text;
      builtArea.appendChild(chip);
    });
    submitBtn.disabled = builtOrder.length !== bank.length;
  }

  // 単語バンク（選択元）のボタンを描画する
  function renderBank() {
    bankArea.innerHTML = "";
    bank.forEach((word) => {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = "word-chip";
      chip.textContent = word.text;

      const isUsed = builtOrder.includes(word.uid);
      chip.disabled = isUsed;
      if (isUsed) chip.classList.add("is-used");

      chip.addEventListener("click", () => {
        builtOrder.push(word.uid);
        renderBank();
        renderBuilt();
      });

      bankArea.appendChild(chip);
    });
  }

  resetBtn.addEventListener("click", () => {
    builtOrder = [];
    renderBank();
    renderBuilt();
  });

  submitBtn.addEventListener("click", () => {
    const sentence = builtOrder
      .map((uid) => bank.find((w) => w.uid === uid).text)
      .join(" ");
    const isCorrect = normalizeExactAnswer(sentence) === normalizeExactAnswer(question.answer);

    // 操作不可にする
    Array.from(bankArea.children).forEach((c) => (c.disabled = true));
    resetBtn.disabled = true;
    submitBtn.disabled = true;

    onSubmit(isCorrect, sentence);
  });

  renderBank();
  renderBuilt();

  el.answerArea.appendChild(builtArea);
  el.answerArea.appendChild(bankArea);
  el.answerArea.appendChild(actions);
}

/* ---------------- 4-4. error_correction（間違い探し） ---------------- */
function renderErrorCorrection(question, savedRecord, onSubmit) {
  el.answerArea.innerHTML = "";

  // 間違った文を提示する（QUESTION 自体が誤文）
  const sentenceBox = document.createElement("div");
  sentenceBox.className = "error-sentence";
  sentenceBox.textContent = question.question;
  el.answerArea.appendChild(sentenceBox);

  const input = document.createElement("input");
  input.type = "text";
  input.className = "text-answer-input";
  input.placeholder = "正しい文を入力";
  input.autocomplete = "off";

  const submitBtn = document.createElement("button");
  submitBtn.type = "button";
  submitBtn.className = "btn btn--primary btn--block btn-submit-answer";
  submitBtn.textContent = "答え合わせ";

  const alreadyAnswered = !!(savedRecord && savedRecord.answered);

  if (alreadyAnswered) {
    input.value = savedRecord.userAnswer;
    input.disabled = true;
    input.classList.add(savedRecord.correct ? "is-correct" : "is-incorrect");
    el.answerArea.appendChild(input);
    return;
  }

  function submit() {
    const value = input.value;
    const isCorrect = normalizeExactAnswer(value) === normalizeExactAnswer(question.answer);
    input.disabled = true;
    submitBtn.disabled = true;
    input.classList.add(isCorrect ? "is-correct" : "is-incorrect");
    onSubmit(isCorrect, value);
  }

  submitBtn.addEventListener("click", submit);
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") submit();
  });

  el.answerArea.appendChild(input);
  el.answerArea.appendChild(submitBtn);
}

/* ---------------- 問題形式レジストリ ----------------
   新しい形式を追加するときは、ここに1行足すだけでよい。 */
const QUESTION_HANDLERS = {
  multiple_choice: { render: renderMultipleChoice, label: "4択" },
  fill_blank: { render: renderFillBlank, label: "穴埋め" },
  word_order: { render: renderWordOrder, label: "並べ替え" },
  error_correction: { render: renderErrorCorrection, label: "間違い探し" },
};

// 問題形式ごとの「正解の表示テキスト」を求める（フィードバック欄用）
function getCorrectAnswerDisplay(question) {
  if (question.type === "multiple_choice") {
    const idx = resolveCorrectChoiceIndex(question);
    return idx >= 0 ? question.choices[idx] : question.answer;
  }
  return question.answer;
}


/* ================================================================
   5. クイズの進行管理（状態・採点・画面遷移）

   出題単位は「アイテム」:
     - kind: "q"        … 単独問題1問
     - kind: "passage"  … 長文読解の「大門」（本文画面 → その設問たち）
   出題順はアイテム単位で並べ替える（大門は設問をまとめたまま移動する）。
   採点記録は問題ID単位で持つ。
================================================================ */

// アプリ全体の状態
const state = {
  questions: [],  // 単独問題（元の順番）
  passages: [],   // 長文読解セクション（元の順番）
  items: [],      // 出題アイテム [{kind:"q", q} | {kind:"passage", passage, questions}]
  order: [],      // 出題順（items のインデックスの並び）
  pos: 0,         // order の中での現在位置
  orderMode: "sequential", // "sequential" | "random"
  records: {},    // { questionId: { answered, correct, userAnswer } }
};

// 出題順の配列を作る
function buildOrder(itemCount, mode) {
  const indices = Array.from({ length: itemCount }, (_, i) => i);
  return mode === "random" ? shuffleArray(indices) : indices;
}

// アイテムに含まれる問題数を数える
function countQuestionsInItem(item) {
  return item.kind === "q" ? 1 : item.questions.length;
}

// クイズ全体の問題数（単独問題 + 長文の設問）
function countAllQuestions() {
  return state.items.reduce((sum, item) => sum + countQuestionsInItem(item), 0);
}

// クイズを開始する
function startQuiz(questions, passages, orderMode) {
  state.questions = questions;
  state.passages = passages;

  // 出題アイテムを組み立てる（大門はまとめて1アイテム）
  const items = questions.map((q) => ({ kind: "q", q }));
  passages.forEach((p) => {
    items.push({ kind: "passage", passage: p, questions: p.questions });
  });

  state.items = items;
  state.orderMode = orderMode;
  state.order = buildOrder(items.length, orderMode);
  state.pos = 0;
  state.records = {};

  showScreen("quiz");
  renderCurrentQuestion();
}

// 現在のアイテムを画面に描画する
function renderCurrentQuestion() {
  const item = state.items[state.order[state.pos]];

  // --- 長文読解の「大門」本文画面 ---
  if (item.kind === "passage") {
    renderPassageIntro(item);
    hideFeedback();
    updateProgressLabel();
    updateNavButtons();
    return;
  }

  // --- 通常の問題 ---
  const question = item.q;
  const savedRecord = state.records[question.id] || null;
  const handler = QUESTION_HANDLERS[question.type];

  el.questionLevel.textContent = question.level;
  el.questionType.textContent = handler ? handler.label : question.type;
  el.questionText.textContent = question.question;

  if (handler) {
    handler.render(question, savedRecord, (isCorrect, userAnswerText) =>
      handleAnswerSubmitted(question.id, isCorrect, userAnswerText)
    );
  } else {
    el.answerArea.innerHTML = "";
    el.answerArea.textContent = `未対応の問題形式です: ${question.type}`;
  }

  if (savedRecord && savedRecord.answered) {
    showFeedback(question, savedRecord.correct, savedRecord.userAnswer);
  } else {
    hideFeedback();
  }

  updateProgressLabel();
  updateNavButtons();
}

// 長文読解の大門: 本文を表示して「設問に進む」ボタンを出す
function renderPassageIntro(item) {
  const passage = item.passage;

  el.questionLevel.textContent = passage.level;
  el.questionType.textContent = "長文読解";
  el.questionText.textContent = "長文を読んで、続く4択の設問に答えましょう。";

  el.answerArea.innerHTML = "";

  const box = document.createElement("div");
  box.className = "passage-box";
  passage.passage
    .split(/\n/)
    .forEach((paragraph) => {
      const p = document.createElement("p");
      p.className = "passage-box__paragraph";
      p.textContent = paragraph;
      box.appendChild(p);
    });
  el.answerArea.appendChild(box);

  const startBtn = document.createElement("button");
  startBtn.type = "button";
  startBtn.className = "btn btn--primary btn--block";
  startBtn.textContent = `設問に進む（全${item.questions.length}問）`;
  startBtn.addEventListener("click", goNext);
  el.answerArea.appendChild(startBtn);
}

// 回答確定時のコールバック（各 render〇〇 関数から呼ばれる）
function handleAnswerSubmitted(questionId, isCorrect, userAnswerText) {
  state.records[questionId] = {
    answered: true,
    correct: isCorrect,
    userAnswer: userAnswerText,
  };

  // どの問題オブジェクトかを探してフィードバックを出す
  const question = findQuestionById(questionId);
  if (question) {
    showFeedback(question, isCorrect, userAnswerText);
  }
  updateNavButtons();
}

// 単独問題・長文設問を問わず questionId から問題オブジェクトを探す
function findQuestionById(questionId) {
  const standalone = state.questions.find((q) => q.id === questionId);
  if (standalone) return standalone;
  for (const p of state.passages) {
    const found = p.questions.find((q) => q.id === questionId);
    if (found) return found;
  }
  return null;
}

// ○×・正解・解説を表示する
function showFeedback(question, isCorrect, userAnswerText) {
  el.feedbackArea.classList.remove("is-hidden");

  el.feedbackResult.textContent = isCorrect ? "○ 正解！" : "× 不正解";
  el.feedbackResult.className =
    "feedback-result " + (isCorrect ? "is-correct" : "is-incorrect");

  if (isCorrect) {
    el.feedbackCorrectAnswer.textContent = "";
  } else {
    el.feedbackCorrectAnswer.innerHTML =
      '<span class="label">正解: </span>' + escapeHtml(getCorrectAnswerDisplay(question));
  }

  el.feedbackExplanation.textContent = question.explanation || "";
}

function hideFeedback() {
  el.feedbackArea.classList.add("is-hidden");
  el.feedbackResult.textContent = "";
  el.feedbackCorrectAnswer.textContent = "";
  el.feedbackExplanation.textContent = "";
}

// 前へ／次へボタンの有効・無効・ラベルを更新する
function updateNavButtons() {
  el.btnPrev.disabled = state.pos === 0;

  const isLast = state.pos === state.order.length - 1;
  el.btnNext.textContent = isLast ? "結果を見る" : "次の問題 →";
}

// 現在位置までに含まれる問題数で進捗を表示する（長文の本文画面は大門全体をカウント）
function updateProgressLabel() {
  let count = 0;
  for (let i = 0; i <= state.pos; i++) {
    count += countQuestionsInItem(state.items[state.order[i]]);
  }
  el.progressLabel.textContent = `${count} / ${countAllQuestions()}`;
}

// HTML エスケープ（ユーザーの入力やデータをそのまま innerHTML に出す際の保険）
function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = str;
  return div.innerHTML;
}

/* ---------------- ナビゲーション ---------------- */

function goNext() {
  if (state.pos === state.order.length - 1) {
    finishQuiz();
    return;
  }
  state.pos += 1;
  renderCurrentQuestion();
}

function goPrev() {
  if (state.pos === 0) return;
  state.pos -= 1;
  renderCurrentQuestion();
}

function jumpToOrderPos(orderPos) {
  state.pos = orderPos;
  showScreen("quiz");
  renderCurrentQuestion();
}

/* ---------------- 問題一覧画面 ---------------- */

function openList() {
  el.questionList.innerHTML = "";

  let listNumber = 0; // 一覧の行番号（設問単位で連番）

  state.order.forEach((itemIndex, orderPos) => {
    const item = state.items[itemIndex];

    if (item.kind === "passage") {
      // 大門の設問は1行ずつ（設問から直接飛べるようにする）
      item.questions.forEach((question) => {
        listNumber += 1;
        createQuestionListEntry(question, orderPos, listNumber, `【長文】${question.question}`);
      });
    } else {
      listNumber += 1;
      createQuestionListEntry(item.q, orderPos, listNumber, item.q.question);
    }
  });

  showScreen("list");
}

// 一覧の1行分を作って questionList に追加する
function createQuestionListEntry(question, orderPos, listNumber, displayText) {
  const record = state.records[question.id];

  const item = document.createElement("button");
  item.type = "button";
  item.className = "question-list__item";
  if (orderPos === state.pos) item.classList.add("is-current");

  const status = document.createElement("span");
  status.className = "question-list__status";
  if (record && record.answered) {
    status.classList.add(record.correct ? "is-correct" : "is-incorrect");
    status.textContent = record.correct ? "○" : "×";
  } else {
    status.textContent = String(listNumber);
  }

  const text = document.createElement("span");
  text.className = "question-list__text";
  text.textContent = displayText;

  item.appendChild(status);
  item.appendChild(text);
  item.addEventListener("click", () => jumpToOrderPos(orderPos));

  el.questionList.appendChild(item);
}

/* ---------------- 結果画面 ---------------- */

function finishQuiz() {
  const total = countAllQuestions();
  const records = Object.values(state.records);
  const correctCount = records.filter((r) => r.correct).length;
  const answeredCount = records.filter((r) => r.answered).length;
  const rate = total > 0 ? Math.round((correctCount / total) * 100) : 0;

  el.resultCorrectCount.textContent = String(correctCount);
  el.resultTotalCount.textContent = String(total);
  el.resultRate.textContent =
    answeredCount < total
      ? `正答率 ${rate}%（未回答 ${total - answeredCount}問を含む）`
      : `正答率 ${rate}%`;

  showScreen("result");
}


/* ================================================================
   5.5. クリップボード操作（コピー・貼り付け）
================================================================ */

/**
 * テキストをクリップボードにコピーする。
 * navigator.clipboard が使えない環境（非対応ブラウザ・非HTTPS等）向けに
 * textarea + execCommand によるフォールバックも用意する。
 */
async function copyTextToClipboard(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (e) {
    // フォールバックへ続行
  }
  try {
    const tempTextarea = document.createElement("textarea");
    tempTextarea.value = text;
    tempTextarea.style.position = "fixed";
    tempTextarea.style.opacity = "0";
    document.body.appendChild(tempTextarea);
    tempTextarea.focus();
    tempTextarea.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(tempTextarea);
    return ok;
  } catch (e) {
    return false;
  }
}

/**
 * クリップボードからテキストを読み取る。
 * 権限が無い・非対応ブラウザの場合は null を返す（呼び出し側でエラー表示する）。
 */
async function readTextFromClipboard() {
  try {
    if (navigator.clipboard && navigator.clipboard.readText && window.isSecureContext) {
      return await navigator.clipboard.readText();
    }
  } catch (e) {
    // 権限が無い等の場合はここに来る
  }
  return null;
}

// ボタンのラベルを一時的に変えて「コピーしました」等のフィードバックを出す
function flashButtonLabel(button, tempLabel, duration = 1600) {
  const original = button.dataset.originalLabel || button.textContent;
  button.dataset.originalLabel = original;
  button.textContent = tempLabel;
  window.clearTimeout(button._flashTimer);
  button._flashTimer = window.setTimeout(() => {
    button.textContent = original;
  }, duration);
}


/* ================================================================
   5.6. 読み込み履歴（localStorage）

   これまで読み込んだ問題データを保存しておき、後でもう一度
   ワンタップで読み込めるようにする。
================================================================ */

const HISTORY_STORAGE_KEY = "deutschKarten.history";
const HISTORY_MAX_ITEMS = 20;

// localStorage から履歴配列を読み込む（壊れている/使えない場合は空配列）
function loadHistory() {
  try {
    const raw = window.localStorage.getItem(HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    return [];
  }
}

// 履歴配列を localStorage に保存する
function saveHistory(list) {
  try {
    window.localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(list));
  } catch (e) {
    // 保存できなくてもアプリの動作自体は継続させる
  }
}

/**
 * 読み込みに成功した問題データを履歴に追加する。
 * すでに同じ内容がある場合は重複させず、先頭（最新）に移動するだけにする。
 */
function addHistoryEntry(rawText, questionCount, preview) {
  const trimmed = rawText.trim();
  if (!trimmed) return;

  let history = loadHistory();
  history = history.filter((entry) => entry.rawText.trim() !== trimmed);

  history.unshift({
    id: `h_${Date.now()}_${Math.random().toString(36).slice(2)}`,
    savedAt: new Date().toISOString(),
    rawText: rawText,
    questionCount: questionCount,
    preview: preview || "",
  });

  if (history.length > HISTORY_MAX_ITEMS) {
    history = history.slice(0, HISTORY_MAX_ITEMS);
  }

  saveHistory(history);
  renderHistoryList();
}

function deleteHistoryEntry(id) {
  const history = loadHistory().filter((entry) => entry.id !== id);
  saveHistory(history);
  renderHistoryList();
}

function clearHistory() {
  saveHistory([]);
  renderHistoryList();
}

// 日時を「8/12 17:30」のような短い表記にする
function formatHistoryDate(isoString) {
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("ja-JP", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

// 履歴一覧のUIを再描画する
function renderHistoryList() {
  const history = loadHistory();

  el.historyList.innerHTML = "";
  el.historyEmpty.classList.toggle("is-hidden", history.length > 0);
  el.btnClearHistory.classList.toggle("is-hidden", history.length === 0);

  history.forEach((entry) => {
    const item = document.createElement("li");
    item.className = "history-item";

    const mainBtn = document.createElement("button");
    mainBtn.type = "button";
    mainBtn.className = "history-item__main";
    mainBtn.title = "この問題データを読み込む";

    const meta = document.createElement("div");
    meta.className = "history-item__meta";
    meta.textContent = `${formatHistoryDate(entry.savedAt)} ・ 全${entry.questionCount}問`;

    const preview = document.createElement("div");
    preview.className = "history-item__preview";
    preview.textContent = entry.preview || "(内容なし)";

    mainBtn.appendChild(meta);
    mainBtn.appendChild(preview);
    mainBtn.addEventListener("click", () => {
      el.inputData.value = entry.rawText;
      attemptLoad(entry.rawText, el.selectOrder.value);
    });

    const deleteBtn = document.createElement("button");
    deleteBtn.type = "button";
    deleteBtn.className = "history-item__delete";
    deleteBtn.title = "この履歴を削除";
    deleteBtn.textContent = "✕";
    deleteBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      deleteHistoryEntry(entry.id);
    });

    item.appendChild(mainBtn);
    item.appendChild(deleteBtn);
    el.historyList.appendChild(item);
  });
}

/**
 * テキストをパースしてクイズを開始する共通処理。
 * 「読み込んでクイズを始める」ボタンと履歴からの再読み込みの両方から使う。
 * @returns {boolean} 読み込みに成功したら true
 */
function attemptLoad(rawText, orderMode) {
  const { questions, passages, warnings } = parseQuestionData(rawText);
  const totalCount =
    questions.length + passages.reduce((sum, p) => sum + p.questions.length, 0);

  if (totalCount === 0) {
    el.inputError.textContent =
      "問題を読み込めませんでした。データの形式を確認してください。" +
      (warnings.length ? " " + warnings.join(" ") : "");
    el.inputError.classList.remove("is-hidden");
    return false;
  }

  if (warnings.length > 0) {
    el.inputError.textContent =
      `一部の問題を読み込めませんでした（${warnings.length}件）。他の問題でクイズを開始します。`;
    el.inputError.classList.remove("is-hidden");
  } else {
    el.inputError.classList.add("is-hidden");
  }

  // 履歴のプレビューは最初の問題文（長文なら最初の設問）を使う
  const firstQuestion =
    questions[0] || (passages[0] && passages[0].questions[0]) || null;
  const preview = firstQuestion
    ? firstQuestion.question
    : (passages[0] ? passages[0].passage.slice(0, 30) : "");

  addHistoryEntry(rawText, totalCount, preview);
  startQuiz(questions, passages, orderMode);
  return true;
}


/* ================================================================
   5.7. 長文読解プロンプト用ピッカー（モーダル）

   コピーする前に大門の数・長文の長さ・設問数を選べるようにする。
   ピッカーの値が変わるたびに依頼文プレビューを作り直す。
================================================================ */

// ピッカーの現在値を読み取る
function getReadingPickerOptions() {
  return {
    sectionCount: parseInt(el.pickerSections.value, 10),
    passageLength: el.pickerLength.value,
    questionCount: parseInt(el.pickerQuestions.value, 10),
  };
}

// ピッカーの値から依頼文を生成し、①-b のボックスとモーダル内プレビューに反映する
function updateReadingPromptPreview() {
  const prompt = buildReadingPrompt(getReadingPickerOptions());
  el.promptTemplateReading.value = prompt;
  el.pickerPreview.value = prompt;
}

function openReadingPicker() {
  updateReadingPromptPreview();
  el.readingPickerModal.classList.remove("is-hidden");
}

function closeReadingPicker() {
  el.readingPickerModal.classList.add("is-hidden");
}


/* ================================================================
   6. イベント登録
================================================================ */

el.btnLoadSample.addEventListener("click", () => {
  el.inputData.value = SAMPLE_DATA;
});

el.btnLoad.addEventListener("click", () => {
  attemptLoad(el.inputData.value, el.selectOrder.value);
});

// ① AIへの依頼文をコピーする
el.btnCopyPrompt.addEventListener("click", async () => {
  const ok = await copyTextToClipboard(PROMPT_TEMPLATE);
  flashButtonLabel(
    el.btnCopyPrompt,
    ok ? "コピーしました！" : "コピーできませんでした。手動で選択してコピーしてください"
  );
});

// ①-b 長文読解モード: ピッカーを開く
el.btnOpenReadingPicker.addEventListener("click", openReadingPicker);

// ピッカーの値が変わったらプレビューを更新する
[el.pickerSections, el.pickerLength, el.pickerQuestions].forEach((picker) => {
  picker.addEventListener("change", updateReadingPromptPreview);
});

// モーダルを閉じる（キャンセル・背景クリック・Esc）
el.btnCancelReadingPicker.addEventListener("click", closeReadingPicker);
el.readingPickerModal.addEventListener("click", (e) => {
  if (e.target === el.readingPickerModal) closeReadingPicker();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !el.readingPickerModal.classList.contains("is-hidden")) {
    closeReadingPicker();
  }
});

// ①-b ピッカーで選んだ条件の依頼文をコピーする
el.btnCopyReadingPrompt.addEventListener("click", async () => {
  const ok = await copyTextToClipboard(el.pickerPreview.value);
  flashButtonLabel(
    el.btnCopyReadingPrompt,
    ok ? "コピーしました！" : "コピーできませんでした。手動で選択してコピーしてください"
  );
  if (ok) {
    // 「コピーしました」の表示をちょっと見せてから閉じる
    window.setTimeout(closeReadingPicker, 700);
  }
});

// ② クリップボードから問題データを貼り付ける
el.btnPasteData.addEventListener("click", async () => {
  const text = await readTextFromClipboard();
  if (text === null) {
    flashButtonLabel(el.btnPasteData, "貼り付けできません（Ctrl+Vで貼り付けてください）");
    return;
  }
  el.inputData.value = text;
  flashButtonLabel(el.btnPasteData, "貼り付けました！");
});

// ③ 履歴をすべて削除する
el.btnClearHistory.addEventListener("click", () => {
  if (window.confirm("読み込み履歴をすべて削除します。よろしいですか？")) {
    clearHistory();
  }
});

el.btnPrev.addEventListener("click", goPrev);
el.btnNext.addEventListener("click", goNext);

el.btnOpenList.addEventListener("click", openList);
el.btnCloseList.addEventListener("click", () => showScreen("quiz"));
el.btnFinishEarly.addEventListener("click", finishQuiz);

el.btnRetrySame.addEventListener("click", () => {
  // 同じ問題データ・同じ出題モードで最初からやり直す
  startQuiz(state.questions, state.passages, state.orderMode);
});

el.btnBackToInput.addEventListener("click", () => {
  showScreen("input");
});


/* ================================================================
   7. 初期化
================================================================ */

// ①のボックスに依頼文テンプレートを表示しておく
el.promptTemplate.value = PROMPT_TEMPLATE;

// ①-b のボックスにも長文読解モードの依頼文（初期条件）を表示しておく
updateReadingPromptPreview();

// 保存されている読み込み履歴を最初に表示しておく
renderHistoryList();
