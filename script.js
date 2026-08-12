"use strict";

/* ================================================================
   ドイツ語学習クイズアプリ

   構成:
     1. DOM参照 / 画面切り替え
     2. サンプルデータ
     3. 問題データのパース処理
     4. 問題形式ごとの描画関数（拡張ポイント）
     5. クイズの進行管理（状態・採点・画面遷移）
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
   4つの問題形式すべての書き方の見本を兼ねる。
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


/* ================================================================
   3. 問題データのパース処理

   フォーマット:
     TYPE:
     LEVEL:
     QUESTION:
     CHOICE1: ... CHOICEn:  （形式によっては使わない）
     ANSWER:
     EXPLANATION:
     END
   複数問題は END で区切られる。
================================================================ */

/**
 * 貼り付けられたテキストを解析し、問題オブジェクトの配列にする。
 * @param {string} rawText
 * @returns {{ questions: Array<object>, warnings: string[] }}
 */
function parseQuestionData(rawText) {
  const lines = rawText.split(/\r\n|\r|\n/);
  const questions = [];
  const warnings = [];

  let current = null; // 現在パース中の問題ブロック
  let blockNumber = 0;

  // ブロックを確定させて questions に追加する共通処理
  function commitCurrentBlock() {
    if (!current) return;
    blockNumber += 1;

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
      type: current.type,
      level: current.level || "-",
      question: current.question,
      choices: choices,
      answer: current.answer,
      explanation: current.explanation,
    });
    current = null;
  }

  lines.forEach((rawLine) => {
    const line = rawLine.trim();
    if (line === "") return;

    // END で1問確定
    if (/^END$/i.test(line)) {
      commitCurrentBlock();
      return;
    }

    const colonIndex = line.indexOf(":");
    if (colonIndex === -1) return; // "KEY: VALUE" 形式でない行は無視

    const key = line.slice(0, colonIndex).trim().toUpperCase();
    const value = line.slice(colonIndex + 1).trim();

    if (key === "TYPE") {
      // 前のブロックが END なしで途切れていた場合は先に確定させる
      commitCurrentBlock();
      current = {
        type: value.toLowerCase(),
        level: "",
        question: "",
        choices: [],
        answer: "",
        explanation: "",
      };
      return;
    }

    if (!current) return; // TYPE より前の行は無視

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

  // 最後の問題が END で終わっていなかった場合も救済する
  commitCurrentBlock();

  return { questions, warnings };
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

/* ---------------- 4-1. multiple_choice（4択） ---------------- */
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
        Array.from(el.answerArea.children).forEach((child, childIdx) => {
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
================================================================ */

// アプリ全体の状態
const state = {
  questions: [],   // パース済みの全問題（元の順番）
  order: [],       // 出題順（questions のインデックスの並び）
  pos: 0,          // order の中での現在位置
  orderMode: "sequential", // "sequential" | "random"
  records: {},     // { questionIndex: { answered, correct, userAnswer } }
};

// 出題順の配列を作る
function buildOrder(questionCount, mode) {
  const indices = Array.from({ length: questionCount }, (_, i) => i);
  return mode === "random" ? shuffleArray(indices) : indices;
}

// クイズを開始する
function startQuiz(questions, orderMode) {
  state.questions = questions;
  state.orderMode = orderMode;
  state.order = buildOrder(questions.length, orderMode);
  state.pos = 0;
  state.records = {};

  showScreen("quiz");
  renderCurrentQuestion();
}

// 現在の問題を画面に描画する
function renderCurrentQuestion() {
  const qIndex = state.order[state.pos];
  const question = state.questions[qIndex];
  const savedRecord = state.records[qIndex] || null;
  const handler = QUESTION_HANDLERS[question.type];

  el.questionLevel.textContent = question.level;
  el.questionType.textContent = handler ? handler.label : question.type;
  el.questionText.textContent = question.question;

  if (handler) {
    handler.render(question, savedRecord, (isCorrect, userAnswerText) =>
      handleAnswerSubmitted(qIndex, isCorrect, userAnswerText)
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

// 回答確定時のコールバック（各 render〇〇 関数から呼ばれる）
function handleAnswerSubmitted(qIndex, isCorrect, userAnswerText) {
  state.records[qIndex] = {
    answered: true,
    correct: isCorrect,
    userAnswer: userAnswerText,
  };
  showFeedback(state.questions[qIndex], isCorrect, userAnswerText);
  updateNavButtons();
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

function updateProgressLabel() {
  el.progressLabel.textContent = `${state.pos + 1} / ${state.order.length}`;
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

  state.order.forEach((qIndex, orderPos) => {
    const question = state.questions[qIndex];
    const record = state.records[qIndex];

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
      status.textContent = String(orderPos + 1);
    }

    const text = document.createElement("span");
    text.className = "question-list__text";
    text.textContent = question.question;

    item.appendChild(status);
    item.appendChild(text);
    item.addEventListener("click", () => jumpToOrderPos(orderPos));

    el.questionList.appendChild(item);
  });

  showScreen("list");
}

/* ---------------- 結果画面 ---------------- */

function finishQuiz() {
  const total = state.questions.length;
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
function addHistoryEntry(rawText, questions) {
  const trimmed = rawText.trim();
  if (!trimmed) return;

  let history = loadHistory();
  history = history.filter((entry) => entry.rawText.trim() !== trimmed);

  history.unshift({
    id: `h_${Date.now()}_${Math.random().toString(36).slice(2)}`,
    savedAt: new Date().toISOString(),
    rawText: rawText,
    questionCount: questions.length,
    preview: questions[0] ? questions[0].question : "",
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
  const { questions, warnings } = parseQuestionData(rawText);

  if (questions.length === 0) {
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

  addHistoryEntry(rawText, questions);
  startQuiz(questions, orderMode);
  return true;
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
  startQuiz(state.questions, state.orderMode);
});

el.btnBackToInput.addEventListener("click", () => {
  showScreen("input");
});


/* ================================================================
   7. 初期化
================================================================ */

// ①のボックスに依頼文テンプレートを表示しておく
el.promptTemplate.value = PROMPT_TEMPLATE;

// 保存されている読み込み履歴を最初に表示しておく
renderHistoryList();
