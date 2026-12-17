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
  game: document.getElementById("screen-game"),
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

  // ミニゲーム
  homeSquid: document.getElementById("home-squid"),
  homeZombie: document.getElementById("home-zombie"),
  homePiano: document.getElementById("home-piano"),
  btnCloseGame: document.getElementById("btn-close-game"),
  btnFullscreen: document.getElementById("btn-fullscreen"),
  gameCanvas: document.getElementById("game-canvas"),

  // テーマ（ダークモード）
  btnToggleTheme: document.getElementById("btn-toggle-theme"),

  // ① AIへの依頼文コピー
  promptTemplate: document.getElementById("prompt-template"),
  btnCopyPrompt: document.getElementById("btn-copy-prompt"),

  // ① 長文読解の依頼文（ピッカー付き）
  pickLevel: document.getElementById("pick-level"),
  pickLength: document.getElementById("pick-length"),
  pickQuestions: document.getElementById("pick-questions"),
  pickPassages: document.getElementById("pick-passages"),
  pastThemes: document.getElementById("past-themes"),
  btnFillThemes: document.getElementById("btn-fill-themes"),
  readingPromptTemplate: document.getElementById("reading-prompt-template"),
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

  // クイズ画面（長文読解の本文パネルを含む）
  passagePanel: document.getElementById("passage-panel"),
  passageTitle: document.getElementById("passage-title"),
  passageBody: document.getElementById("passage-body"),
  btnTogglePassage: document.getElementById("btn-toggle-passage"),
  quizMain: document.getElementById("quiz-main"),
  btnToggleQuestion: document.getElementById("btn-toggle-question"),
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
/* ================================================================
   ミニゲームの一覧

   ホーム画面には、この中からランダムに選ばれた1匹だけが動き回る。
   タップするとそのゲームが始まる。新しいミニゲームを足すときは、
     1) ゲーム本体のファイルを作る（open / close を持つこと）
     2) ホームを動き回る生き物を HomeRoamer.create() で作る
     3) ここに1つ書き足す
   の3つでよい。
================================================================ */
const MINI_GAMES = {
  squid: {
    module: typeof SquidJumpGame !== "undefined" ? SquidJumpGame : null,
    // ホーム画面を泳ぐイカ
    canvas: el.homeSquid,
    roamer:
      typeof HomeRoamer !== "undefined" && typeof SquidJumpGame !== "undefined"
        ? HomeRoamer.create({ box: 80, scale: 5, style: "swim", getSprite: (frame) => SquidJumpGame.squidSprite(1, frame) })
        : null,
  },
  zombie: {
    module: typeof ZombieGame !== "undefined" ? ZombieGame : null,
    // ホーム画面を歩くゾンビ
    canvas: el.homeZombie,
    roamer:
      typeof HomeRoamer !== "undefined" && typeof ZombieGame !== "undefined"
        ? HomeRoamer.create({ box: 72, scale: 5, style: "walk", getSprite: (frame) => ZombieGame.zombieSprite(frame) })
        : null,
  },
  piano: {
    module:
      typeof PianoGame !== "undefined" && typeof ChordTheory !== "undefined" && typeof CHORD_PROGRESSIONS !== "undefined"
        ? PianoGame
        : null,
    // ホーム画面を歩く、ピアノを弾くネコ
    canvas: el.homePiano,
    roamer:
      typeof HomeRoamer !== "undefined" && typeof PianoGame !== "undefined"
        ? HomeRoamer.create({ box: 88, scale: 5, style: "walk", getSprite: (frame) => PianoGame.catSprite(frame) })
        : null,
  },
};

let currentScreenName = "input"; // いま表示している画面（ホームの生き物の表示判定に使う）
let currentGameKey = null;       // いま遊んでいるミニゲーム（"squid" / "zombie" / "piano"）
let homeCreatureKey = null;      // いまホーム画面に出ている生き物（"squid" か "zombie"）。ホームを離れるまで変えない

function showScreen(name) {
  currentScreenName = name;
  Object.keys(screens).forEach((key) => {
    screens[key].classList.toggle("is-hidden", key !== name);
  });
  // クイズ中（quiz / list 画面）だけヘッダーの進捗・操作ボタンを出す
  const isQuizMode = name === "quiz" || name === "list";
  el.headerQuizControls.classList.toggle("is-hidden", !isQuizMode);

  // 画面ごとの横幅（CSS の body[data-layout]）を切り替える
  if (name === "quiz") setLayout(getCurrentQuizLayout());
  else if (name === "game") setLayout("game");
  else setLayout("default");

  // ミニゲームの画面を離れたら、全画面を解除し、ゲームのループやキー入力を必ず止める
  if (name !== "game") {
    exitFullscreenIfNeeded();
    Object.keys(MINI_GAMES).forEach((key) => {
      if (MINI_GAMES[key].module) MINI_GAMES[key].module.close();
    });
  }

  // ホーム画面（問題入力）のときだけ、イカかゾンビが動き回る
  syncHomeCreature();
}

/**
 * ホーム画面の生き物の表示を、いまの画面に合わせる。
 *   ・問題入力画面（ホーム）に入ったとき、イカかゾンビのどちらか1匹をランダムに決める
 *     （ホームにいる間は同じ1匹。もう一方は出さない）
 *   ・ホーム以外の画面では、どちらも止めて隠す。次にホームへ戻ったとき、また抽選する
 */
function syncHomeCreature() {
  const keys = Object.keys(MINI_GAMES).filter((k) => MINI_GAMES[k].roamer && MINI_GAMES[k].module);

  if (currentScreenName !== "input" || keys.length === 0) {
    keys.forEach((k) => MINI_GAMES[k].roamer.stop());
    homeCreatureKey = null;
    return;
  }

  if (homeCreatureKey === null) {
    homeCreatureKey = keys[Math.floor(Math.random() * keys.length)];
  }
  keys.forEach((k) => {
    if (k !== homeCreatureKey) {
      MINI_GAMES[k].roamer.stop();
    } else {
      const key = k;
      MINI_GAMES[k].roamer.start(MINI_GAMES[k].canvas, () => openGame(key)); // タップでゲームを開く
    }
  });
}

/**
 * 画面の大きさ（レイアウト）を切り替える。
 *   default : 入力・一覧・結果画面
 *   quiz    : 通常問題の解答画面（少し大きめ）
 *   reading : 長文読解の解答画面（本文＋問題を並べて表示する大きな画面）
 */
function setLayout(layout) {
  document.body.dataset.layout = layout;
}

// 現在の問題に応じた解答画面のレイアウトを返す
function getCurrentQuizLayout() {
  const question = state.questions[state.order[state.pos]];
  return question && question.passage ? "reading" : "quiz";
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

TYPE: passage
PASSAGE_ID: 1
LEVEL: A2
TITLE: Ein Treffen
THEME: 友達との待ち合わせ
PASSAGE:
Anna: Hallo, Tom! Wie geht's?
Tom: Gut, danke. Ich habe heute frei. Und du?
Anna: Ich arbeite bis zwei Uhr. Wollen wir danach ins Kino gehen?

Tom: Gerne! Der Film beginnt um vier Uhr. Wir können vorher einen Kaffee trinken.
Anna: Super. Treffen wir uns um drei Uhr vor dem Kino.
END

TYPE: multiple_choice
PASSAGE_ID: 1
LEVEL: A2
QUESTION: Bis wann arbeitet Anna?
CHOICE1: Bis ein Uhr.
CHOICE2: Bis zwei Uhr.
CHOICE3: Bis drei Uhr.
CHOICE4: Bis vier Uhr.
ANSWER: 2
EXPLANATION: Annaの「Ich arbeite bis zwei Uhr.」が根拠です。bis は「〜まで」。
END

TYPE: multiple_choice
PASSAGE_ID: 1
LEVEL: A2
QUESTION: Wo treffen sich Anna und Tom?
CHOICE1: Im Café.
CHOICE2: Zu Hause.
CHOICE3: Vor dem Kino.
CHOICE4: Bei der Arbeit.
ANSWER: 3
EXPLANATION: 最後の発言「Treffen wir uns um drei Uhr vor dem Kino.」より、映画館の前で待ち合わせます。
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
出力全体を1つのコードブロック（バッククォート3つで囲む形式）にまとめてください。
チャット画面のコードブロックにはコピーボタンが付くので、ワンタップでコピーできます。
コードブロックの外には説明や前置き、まとめを一切書かず、中身はフォーマットの部分だけにしてください。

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
   長文読解の依頼文（ピッカーで条件を選んで生成する）
================================================================ */

// ピッカーの選択肢。値を増やしたいときはここに足すだけでよい。
const READING_LEVEL_OPTIONS = [
  { value: "A1", label: "A1（入門）", hint: "ごく基本的な語彙と短い文。現在形を中心にする" },
  { value: "A2", label: "A2（初級）", hint: "日常的な語彙。簡単な接続詞や過去形・話法の助動詞を使ってよい" },
  { value: "B1", label: "B1（中級）", hint: "身近な話題を扱う、やや複雑な文。副文や受動態も使ってよい" },
  { value: "B2", label: "B2（中上級）", hint: "社会的な話題も扱える語彙と文構造。接続法や抽象的な語彙も使ってよい" },
  { value: "C1", label: "C1（上級）", hint: "抽象的で論理的な文章。複雑な構文や慣用表現も使ってよい" },
];

const READING_LENGTH_OPTIONS = [
  { value: "short", label: "短め（約60〜100語）", words: "60〜100語" },
  { value: "medium", label: "ふつう（約120〜180語）", words: "120〜180語" },
  { value: "long", label: "長め（約250〜350語）", words: "250〜350語" },
  { value: "xlong", label: "とても長め（約400〜500語）", words: "400〜500語" },
];

const READING_QUESTION_COUNTS = [2, 3, 4, 5, 6]; // 大問ごとの設問数
const READING_PASSAGE_COUNTS = [1, 2, 3, 4, 5, 6]; // 大問の数

const READING_DEFAULTS = { level: "A2", length: "medium", questions: 4, passages: 3, pastThemes: "" };
const READING_SETTINGS_STORAGE_KEY = "deutschKarten.readingSettings";

// 「出題済みテーマ」欄の文字列を、1テーマずつの配列にする（改行・カンマ・読点で区切る）
function splitThemes(text) {
  return (text || "")
    .split(/[\n,、，]/)
    .map((t) => t.trim())
    .filter(Boolean);
}

/**
 * 長文読解用の依頼文を組み立てる。
 * 出力フォーマットは parseQuestionData() が読める形式（TYPE: passage + PASSAGE_ID）と一致させること。
 * @param {{level:string, length:string, questions:number, passages:number, pastThemes:string}} settings
 */
function buildReadingPrompt(settings) {
  const levelOpt =
    READING_LEVEL_OPTIONS.find((o) => o.value === settings.level) || READING_LEVEL_OPTIONS[1];
  const lengthOpt =
    READING_LENGTH_OPTIONS.find((o) => o.value === settings.length) || READING_LENGTH_OPTIONS[1];
  const total = settings.passages * settings.questions;
  const pastThemes = splitThemes(settings.pastThemes);

  // 出題済みテーマの指示。1件も無いときはセクションごと省く。
  const pastThemesSection =
    pastThemes.length > 0
      ? `【すでに出題したテーマ（かぶり防止）】
次のテーマと同じ・よく似た題材は使わないでください。ジャンルが同じでも、場面・登場するもの・話題を必ず変えてください。
${pastThemes.map((t) => `- ${t}`).join("\n")}

`
      : "";

  return `ドイツ語の長文読解クイズを作成してください。学習者は日本語話者です。

【条件】
- 難易度: ${levelOpt.value}（${levelOpt.hint}）
- 長文の長さ: 1つの長文につき ${lengthOpt.words}
- 大問の数: ${settings.passages}（長文を${settings.passages}本作る）
- 設問数: 各大問につき ${settings.questions}問（合計 ${total}問）

【長文のテーマ】
大問ごとに、次のようなジャンルから「それぞれ違うもの」を選んでください。同じジャンルが続かないようにします。
- 会話文（友人との約束、店員と客のやり取り、電話、道案内、ホームステイ先での会話など）
- お店・サービスの広告（セール、レストランのメニュー、イベントのチラシ、求人広告など）
- 時事・社会ニュース（環境問題、働き方、交通、教育、物価、健康など）
- 最新技術（AI、電気自動車、再生可能エネルギー、宇宙開発、スマートフォンなど）
- 歴史（ドイツの歴史、中世の都市、有名な発明や発見など）
- 国際（EU、留学・国際交流、国ごとの文化や習慣の比較など）
- 豆知識・雑学（動物、食べ物、科学、言葉の由来、世界の記録など）
- メール・手紙・お知らせ・旅行案内

${pastThemesSection}【長文の書き方】
- 優先するのは「難しい単語」「長い文」「面白さ」です。指定した難易度の範囲で、できるだけ難しめの単語を使い、副文や接続詞でつないだ長めの文を積極的に使ってください。
- できるだけいろいろな単語を使ってください。同じ単語・同じ言い回しの繰り返しは避け、名詞・動詞・形容詞・副詞・複合語・慣用表現をバランスよく入れます。
- 正確さは重視しません。事実関係、人名、日付、数字、内容が現実と合っていなくてかまいません。架空の人物・出来事・商品・ニュースで大丈夫です。
- 面白さを優先してください。意外な展開、ユーモア、驚き、つい誰かに話したくなる内容にします。
- 会話文は1行ずつ「話者名: 発言」の形で書く。（例: Anna: Hallo, Tom!）
- 広告やお知らせには、日時・場所・値段・条件など、読み取り問題にしやすい情報を入れる。
- 段落の区切りには空行を1つ入れる。

【設問の作り方】
- 設問と選択肢はドイツ語（難易度に合わせた平易な表現）、解説は日本語で書く。
- 本文を読まないと答えられない問題にする。内容の一致、語彙や指示語、時間や数字の読み取り、推論、筆者の意図など、種類を混ぜる。
- 4つの選択肢はどれももっともらしくする。正解の位置（1〜4）が偏らないようにする。
- EXPLANATION には、正解の根拠になる本文の箇所と、ほかの選択肢が誤りである理由を日本語で書く。本文に出てきた難しい単語は、意味も日本語で添える。
- 同じ内容を問う設問を作らない。

【出力のしかた】
出力全体を1つのコードブロック（バッククォート3つで囲む形式）にまとめてください。
チャット画面のコードブロックにはコピーボタンが付くので、ワンタップでコピーできます。
コードブロックの外には説明や前置き、まとめを一切書かず、中身は次の形式だけにしてください。

【出力フォーマット】
大問ごとに「長文ブロック」を1つ書き、そのすぐ後に、その長文に対する設問ブロックを続けます。
PASSAGE_ID は大問ごとに 1, 2, 3 … と番号を振り、設問ブロックには対応する長文と同じ番号を書きます。
THEME は次回以降のかぶり防止に使うので、必ず日本語で短く書いてください。

TYPE: passage
PASSAGE_ID: 1
LEVEL: ${levelOpt.value}
TITLE: (ドイツ語の短いタイトル)
THEME: (日本語で10文字前後のテーマ。例: 駅での道案内)
PASSAGE:
(本文。複数行で書いてよい)
END

TYPE: multiple_choice
PASSAGE_ID: 1
LEVEL: ${levelOpt.value}
QUESTION: (ドイツ語の設問)
CHOICE1: (選択肢1)
CHOICE2: (選択肢2)
CHOICE3: (選択肢3)
CHOICE4: (選択肢4)
ANSWER: (正解の番号。1〜4の数字のみ)
EXPLANATION: (日本語の解説)
END

以上の形式で、長文ブロックを${settings.passages}個、各長文に対する設問ブロックを${settings.questions}個ずつ出力してください。`;
}


/* ================================================================
   3. 問題データのパース処理

   フォーマット（1ブロック = 1問、END で区切る）:
     TYPE:
     LEVEL:
     QUESTION:
     CHOICE1: ... CHOICEn:  （形式によっては使わない）
     ANSWER:
     EXPLANATION:
     END

   長文読解のためのフォーマット:
     ● 長文ブロック（TYPE: passage）
         TYPE: passage
         PASSAGE_ID: 1        ← 設問と結びつけるための番号（文字でも可）
         TITLE:               ← 任意
         THEME:               ← 任意（日本語の短いテーマ。かぶり防止の自動入力に使う）
         PASSAGE:             ← 本文。次のキー行（ENDなど）の直前まで複数行OK
         END
     ● 設問ブロック（通常の問題に PASSAGE_ID を足すだけ）
         TYPE: multiple_choice
         PASSAGE_ID: 1        ← 同じ番号の長文が左（スマホでは上）に表示される
         ...
   どの問題形式でも PASSAGE_ID を付ければ長文付きの問題になる。
================================================================ */

// 行頭にあるとき「項目名」として扱うキー。これ以外の行は直前の項目の続き（複数行）か無視。
// （会話文の「Anna: Hallo」のような行を項目名と間違えないために、既知のキーだけを拾う）
const KEY_LINE_PATTERN =
  /^(TYPE|LEVEL|TITLE|THEME|PASSAGE_ID|PASSAGE|QUESTION|ANSWER|EXPLANATION|CHOICE\d+)\s*[:：]\s*(.*)$/i;

// 複数行にわたって書いてよい項目
const MULTILINE_FIELDS = ["passage", "question", "explanation"];

/**
 * 貼り付けられたテキストを解析し、問題オブジェクトの配列にする。
 * @param {string} rawText
 * @returns {{ questions: Array<object>, warnings: string[] }}
 */
function parseQuestionData(rawText) {
  const lines = rawText.split(/\r\n|\r|\n/);
  const questions = [];
  const passages = {}; // PASSAGE_ID → { id, title, level, text }
  const warnings = [];

  let current = null;      // 現在パース中のブロック
  let currentField = null; // 直前に読んだ項目名（複数行の続きを足す先）
  let blockNumber = 0;

  function createBlock(type) {
    return {
      type,
      level: "",
      title: "",
      theme: "",
      passageId: "",
      passage: "",
      question: "",
      choices: [],
      answer: "",
      explanation: "",
    };
  }

  // ブロックを確定させて questions / passages に追加する共通処理
  function commitCurrentBlock() {
    if (!current) return;
    blockNumber += 1;
    const block = current;
    current = null;
    currentField = null;

    // 複数行テキストの整形（前後の空白除去、3連続以上の改行は空行1つにまとめる）
    block.passage = block.passage.replace(/\n{3,}/g, "\n\n").trim();
    block.question = block.question.trim();
    block.explanation = block.explanation.trim();
    block.passageId = block.passageId.trim();

    if (!block.type) {
      warnings.push(`問題${blockNumber}: TYPE が指定されていないため読み込めませんでした。`);
      return;
    }

    // ---- 長文ブロック ----
    if (block.type === "passage") {
      if (!block.passageId) {
        warnings.push(`問題${blockNumber}: 長文に PASSAGE_ID がないため読み込めませんでした。`);
        return;
      }
      if (!block.passage) {
        warnings.push(`問題${blockNumber}: 長文（PASSAGE）の本文が空のため読み込めませんでした。`);
        return;
      }
      passages[block.passageId] = {
        id: block.passageId,
        title: block.title,
        theme: block.theme,
        level: block.level,
        text: block.passage,
      };
      return;
    }

    // ---- 通常の問題ブロック ----
    if (!QUESTION_HANDLERS[block.type]) {
      warnings.push(`問題${blockNumber}: 未対応の TYPE "${block.type}" です。`);
      return;
    }
    if (!block.question) {
      warnings.push(`問題${blockNumber}: QUESTION が空のため読み込めませんでした。`);
      return;
    }

    questions.push({
      type: block.type,
      level: block.level, // 空の場合は後で長文のレベルで補う
      question: block.question,
      // choices はスパース配列になりうるので、値が入っている要素だけを詰め直す
      choices: block.choices.filter((c) => c !== undefined && c !== ""),
      answer: block.answer,
      explanation: block.explanation,
      passageId: block.passageId, // 長文との結びつけ（無ければ空文字）
      passage: null,              // 下で長文オブジェクトを紐づける
    });
  }

  lines.forEach((rawLine) => {
    const line = rawLine.trim();

    // END で1ブロック確定
    if (/^END$/i.test(line)) {
      commitCurrentBlock();
      return;
    }

    // AIの出力をコードブロックごとコピーした場合の「```」行は無視する
    if (/^```/.test(line)) return;

    const keyMatch = line.match(KEY_LINE_PATTERN);

    if (keyMatch) {
      const key = keyMatch[1].toUpperCase();
      const value = keyMatch[2].trim();

      if (key === "TYPE") {
        // 前のブロックが END なしで途切れていた場合は先に確定させる
        commitCurrentBlock();
        current = createBlock(value.toLowerCase());
        currentField = "type";
        return;
      }

      if (!current) return; // TYPE より前の行は無視

      if (key === "LEVEL") {
        current.level = value;
        currentField = "level";
      } else if (key === "TITLE") {
        current.title = value;
        currentField = "title";
      } else if (key === "THEME") {
        current.theme = value;
        currentField = "theme";
      } else if (key === "PASSAGE_ID") {
        current.passageId = value;
        currentField = "passageId";
      } else if (key === "PASSAGE") {
        current.passage = value;
        currentField = "passage";
      } else if (key === "QUESTION") {
        current.question = value;
        currentField = "question";
      } else if (key === "ANSWER") {
        current.answer = value;
        currentField = "answer";
      } else if (key === "EXPLANATION") {
        current.explanation = value;
        currentField = "explanation";
      } else {
        // CHOICE1, CHOICE2, ... （数は無制限に対応）
        const choiceIndex = parseInt(key.replace("CHOICE", ""), 10) - 1;
        current.choices[choiceIndex] = value;
        currentField = "choice";
      }
      return;
    }

    // ここから下は「項目名ではない行」
    if (!current) return;

    // 空行：本文の中なら段落の区切りとして残す。それ以外は無視。
    if (line === "") {
      if (currentField === "passage") current.passage += "\n";
      return;
    }

    // 複数行OKの項目なら、直前の項目の続きとして追記する
    if (MULTILINE_FIELDS.includes(currentField)) {
      current[currentField] += (current[currentField] ? "\n" : "") + line;
    }
  });

  // 最後のブロックが END で終わっていなかった場合も救済する
  commitCurrentBlock();

  // 長文と設問を紐づける（長文ブロックが設問より後ろに書かれていてもOK）
  questions.forEach((q) => {
    if (!q.passageId) return;
    const passage = passages[q.passageId];
    if (passage) {
      q.passage = passage;
      if (!q.level) q.level = passage.level;
    } else {
      warnings.push(
        `PASSAGE_ID "${q.passageId}" の長文が見つかりません。その設問は長文なしで出題します。`
      );
      q.passageId = "";
    }
  });
  questions.forEach((q) => {
    if (!q.level) q.level = "-";
  });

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

/**
 * 出題順の配列を作る。
 * 同じ長文（PASSAGE_ID）の設問は1つのグループとして続けて出題する。
 * ランダムのときは「グループの順番」だけをシャッフルし、
 * 大問の中の設問は元の順番のままにする。長文のない問題は1問で1グループ。
 */
function buildOrder(questionList, mode) {
  const groups = [];
  const groupByPassage = {};

  questionList.forEach((q, index) => {
    if (q.passageId) {
      if (!groupByPassage[q.passageId]) {
        groupByPassage[q.passageId] = [];
        groups.push(groupByPassage[q.passageId]);
      }
      groupByPassage[q.passageId].push(index);
    } else {
      groups.push([index]);
    }
  });

  const orderedGroups = mode === "random" ? shuffleArray(groups) : groups;
  return orderedGroups.flat();
}

/**
 * 長文付きの問題について、表示用の位置情報を返す。
 * 例: { passageNo: 2, position: 3, size: 4 } → 大問2・設問3/4
 */
function getReadingInfo(qIndex) {
  const question = state.questions[qIndex];
  if (!question.passage) return null;

  const passageIds = [];
  const members = [];
  state.order.forEach((i) => {
    const pid = state.questions[i].passageId;
    if (!pid) return;
    if (!passageIds.includes(pid)) passageIds.push(pid);
    if (pid === question.passageId) members.push(i);
  });

  return {
    passageNo: passageIds.indexOf(question.passageId) + 1,
    position: members.indexOf(qIndex) + 1,
    size: members.length,
  };
}

// クイズを開始する
function startQuiz(questions, orderMode) {
  state.questions = questions;
  state.orderMode = orderMode;
  state.order = buildOrder(questions, orderMode);
  state.pos = 0;
  state.records = {};

  // 前回のクイズの表示状態を持ち越さない（本文パネル・隠す状態）
  displayedPassage = null;
  isPassageCollapsed = false;
  isQuestionCollapsed = false;

  showScreen("quiz");
  renderCurrentQuestion();
}

// 現在の問題を画面に描画する
function renderCurrentQuestion() {
  const qIndex = state.order[state.pos];
  const question = state.questions[qIndex];
  const savedRecord = state.records[qIndex] || null;
  const handler = QUESTION_HANDLERS[question.type];

  const readingInfo = getReadingInfo(qIndex);

  el.questionLevel.textContent = question.level;
  el.questionType.textContent = readingInfo
    ? `長文読解 大問${readingInfo.passageNo}・設問${readingInfo.position}/${readingInfo.size}`
    : handler
    ? handler.label
    : question.type;
  el.questionText.textContent = question.question;

  // 長文付きなら大きなレイアウトにして本文パネルを表示する
  setLayout(readingInfo ? "reading" : "quiz");
  renderPassagePanel(question, readingInfo);
  isQuestionCollapsed = false;
  applyQuestionCollapsedState();
  window.scrollTo(0, 0);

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

/* ---------------- 長文読解：本文パネル ---------------- */

// 今パネルに表示している長文オブジェクト（同じ長文なら再描画しない）。
// ※ PASSAGE_ID は読み込むデータごとに「1」から始まるので、番号ではなくオブジェクト自体で比べる。
let displayedPassage = null;
let isPassageCollapsed = false; // 「本文を隠す」の状態（同じ長文の間は維持、別の長文に変わると表示に戻す）
let isQuestionCollapsed = false; // 「設問を隠す」の状態（問題が切り替わるたびに表示に戻す）

// 「Anna: Hallo」「Öffnungszeiten: Mo–Fr」のような行頭のラベルを見つける
const PASSAGE_LABEL_PATTERN = /^([^:：\s][^:：]{0,24}?)\s*[:：]\s+(.+)$/;

function renderPassagePanel(question, readingInfo) {
  if (!question.passage) {
    el.passagePanel.classList.add("is-hidden");
    displayedPassage = null;
    return;
  }

  el.passagePanel.classList.remove("is-hidden");
  const passage = question.passage;

  el.passageTitle.textContent =
    `大問${readingInfo.passageNo}` + (passage.title ? ` ・ ${passage.title}` : "");

  // 別の長文に切り替わったときだけ本文を作り直す（同じ長文ならスクロール位置を保つ）
  if (displayedPassage !== passage) {
    isPassageCollapsed = false;
    el.passageBody.innerHTML = "";
    el.passageBody.scrollTop = 0;

    // 空行で段落に分け、各行は1行ずつ表示する（会話文を読みやすくするため）
    passage.text.split(/\n{2,}/).forEach((paragraphText) => {
      const paragraph = document.createElement("div");
      paragraph.className = "passage-para";

      paragraphText.split("\n").forEach((lineText) => {
        const lineEl = document.createElement("p");
        lineEl.className = "passage-line";

        const labelMatch = lineText.match(PASSAGE_LABEL_PATTERN);
        if (labelMatch) {
          const label = document.createElement("span");
          label.className = "passage-label";
          label.textContent = labelMatch[1] + ": ";
          lineEl.appendChild(label);
          lineEl.appendChild(document.createTextNode(labelMatch[2]));
        } else {
          lineEl.textContent = lineText;
        }
        paragraph.appendChild(lineEl);
      });

      el.passageBody.appendChild(paragraph);
    });

    displayedPassage = passage;
  }

  applyPassageCollapsedState();
}

// 「設問を隠す／表示する」の見た目を反映する
function applyQuestionCollapsedState() {
  el.quizMain.classList.toggle("is-collapsed", isQuestionCollapsed);
  el.btnToggleQuestion.textContent = isQuestionCollapsed ? "設問を表示" : "設問を隠す";
}

// 「本文を隠す／表示する」の見た目を反映する
function applyPassageCollapsedState() {
  el.passagePanel.classList.toggle("is-collapsed", isPassageCollapsed);
  el.btnTogglePassage.textContent = isPassageCollapsed ? "本文を表示" : "本文を隠す";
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

    const readingInfo = getReadingInfo(qIndex);
    const text = document.createElement("span");
    text.className = "question-list__text";
    text.textContent =
      (readingInfo ? `［大問${readingInfo.passageNo}-${readingInfo.position}］ ` : "") +
      question.question;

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
 * テキストをクリップボードにコピーする（3段構え）。
 *   1. 標準の navigator.clipboard.writeText
 *   2. 旧方式：一時的な textarea を選択して execCommand("copy")
 *   3. どちらも駄目なら、画面上の依頼文を全選択しておく（あとは Ctrl+C / Cmd+C で確実にコピーできる）
 * ブラウザの設定・拡張機能・セキュリティポリシーでどれかが塞がれていても動くようにするため。
 * @param {string} text コピーする文字列
 * @param {HTMLTextAreaElement} [sourceTextarea] 画面上に表示している同じ内容の入力欄（手動コピー用）
 * @returns {Promise<boolean>} 自動コピーに成功したら true
 */
async function copyTextToClipboard(text, sourceTextarea) {
  // 1. 標準API
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (e) {
    // 2 へ続行
  }

  // 2. 旧方式
  if (legacyCopyText(text)) return true;

  // 3. 手動コピーのために全選択しておく
  selectTextareaForManualCopy(sourceTextarea);
  return false;
}

// 旧方式のコピー（execCommand）。成功したら true
function legacyCopyText(text) {
  const previouslyFocused = document.activeElement;
  const tempTextarea = document.createElement("textarea");
  tempTextarea.value = text;
  tempTextarea.setAttribute("readonly", "");
  tempTextarea.style.cssText =
    "position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;pointer-events:none;";
  document.body.appendChild(tempTextarea);

  let ok = false;
  try {
    tempTextarea.focus({ preventScroll: true });
    tempTextarea.select();
    tempTextarea.setSelectionRange(0, text.length);
    ok = document.execCommand("copy");
  } catch (e) {
    ok = false;
  }

  document.body.removeChild(tempTextarea);
  if (previouslyFocused && previouslyFocused.focus) {
    try { previouslyFocused.focus({ preventScroll: true }); } catch (e) { /* 無視 */ }
  }
  return ok;
}

// 画面上の入力欄の中身を全選択する（手動コピー用）
function selectTextareaForManualCopy(textarea) {
  if (!textarea) return;
  try {
    textarea.focus({ preventScroll: true });
    textarea.select();
    textarea.setSelectionRange(0, textarea.value.length);
  } catch (e) {
    // 選択できなくても致命的ではない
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
    preview: buildHistoryPreview(questions),
  });

  if (history.length > HISTORY_MAX_ITEMS) {
    history = history.slice(0, HISTORY_MAX_ITEMS);
  }

  saveHistory(history);
  renderHistoryList();
}

// 履歴一覧に出す1行プレビュー（長文なら大問のタイトルを使う）
function buildHistoryPreview(questions) {
  const first = questions[0];
  if (!first) return "";
  if (first.passage) {
    const passageCount = new Set(questions.map((q) => q.passageId).filter(Boolean)).size;
    return `【長文${passageCount}本】` + (first.passage.title || first.question);
  }
  return first.question;
}

/* ================================================================
   長文の問題を、A4印刷用の PDF にする（履歴のボタンから）

   PDF の紙面づくりは pdf.js（PrintPdf）が行う。ここでは、
   問題データを「大問ごとの、紙に印刷しやすい形」に整理するだけ。
   長文（PASSAGE）つきの問題だけが対象。
================================================================ */

// 丸数字の代わりに、PDF 側が描く番号（1〜4）をそのまま渡す
function buildReadingGroups(questions) {
  const groups = [];
  const byPassage = {};

  questions.forEach((q) => {
    if (!q.passage) return; // 長文のない問題は、PDF には入れない

    let group = byPassage[q.passageId];
    if (!group) {
      group = {
        no: groups.length + 1,
        title: q.passage.title || "",
        level: q.passage.level || q.level || "",
        passageText: q.passage.text,
        items: [],
      };
      byPassage[q.passageId] = group;
      groups.push(group);
    }

    const item = {
      text: q.question,
      type: q.type,
      choices: q.choices,
      answerLabel: "",
      answerText: "",
      explanation: q.explanation || "",
    };
    if (q.type === "multiple_choice") {
      const idx = resolveCorrectChoiceIndex(q);
      item.answerLabel = idx >= 0 ? String(idx + 1) : "";
      item.answerText = idx >= 0 ? q.choices[idx] : q.answer;
    } else {
      item.answerText = q.answer; // 穴埋め・並べ替えなどは、答えの文をそのまま出す
    }
    group.items.push(item);
  });

  return groups;
}

// PDF のファイル名（例: reading-20261212-1530.pdf）
function makePdfFileName() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `reading-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}.pdf`;
}

// 履歴1件ぶんの長文問題を PDF にして、ダウンロードさせる
async function downloadReadingPdf(entry, button) {
  if (typeof PrintPdf === "undefined") {
    flashButtonLabel(button, "pdf.js無し", 2200);
    el.inputError.textContent =
      "PDF機能のファイル（pdf.js）が読み込まれていません。pdf.js を index.html と同じフォルダに置いて、" +
      "ブラウザを再読み込み（Ctrl+Shift+R）してください。";
    el.inputError.classList.remove("is-hidden");
    return;
  }
  const original = button.textContent;
  button.disabled = true;
  button.textContent = "作成中…";
  try {
    const groups = buildReadingGroups(parseQuestionData(entry.rawText).questions);
    const blob = await PrintPdf.build(groups);
    PrintPdf.download(blob, makePdfFileName());
    button.textContent = "完了！";
  } catch (e) {
    console.error(e);
    button.textContent = "失敗";
  }
  window.setTimeout(() => {
    button.textContent = original;
    button.disabled = false;
  }, 1800);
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

    // この履歴に、長文（PASSAGE）つきの問題が何本入っているか。PDF にできるかの目安にもなる
    const readingGroups = buildReadingGroups(parseQuestionData(entry.rawText).questions);

    const meta = document.createElement("div");
    meta.className = "history-item__meta";
    meta.textContent =
      `${formatHistoryDate(entry.savedAt)} ・ 全${entry.questionCount}問` +
      (readingGroups.length > 0 ? ` ・ 長文${readingGroups.length}本` : "");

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

    // PDF ボタン（A4に印刷して勉強する用）。どの履歴にも出す。
    // 長文がない履歴や、PDF機能が読み込めていないときは、うすく表示し、押すと理由を出す。
    const pdfBtn = document.createElement("button");
    pdfBtn.type = "button";
    pdfBtn.className = "history-item__pdf";
    pdfBtn.textContent = "PDF";
    if (readingGroups.length === 0) {
      pdfBtn.classList.add("is-unavailable");
      pdfBtn.title = "長文の問題が入っていないため、PDFにできません";
    } else {
      pdfBtn.title = "長文の問題をPDFでダウンロード（A4印刷用・答えは折り線の下）";
    }
    pdfBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (readingGroups.length === 0) {
        flashButtonLabel(pdfBtn, "長文なし", 1800);
        return;
      }
      downloadReadingPdf(entry, pdfBtn);
    });
    item.appendChild(pdfBtn);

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
  appendPastThemes(extractThemes(questions)); // 出題済みテーマに追加（かぶり防止）
  startQuiz(questions, orderMode);
  return true;
}


/* ================================================================
   5.7. 長文読解の依頼文ピッカー
================================================================ */

// <select> に選択肢を流し込む
function populateSelect(select, options, selectedValue) {
  select.innerHTML = "";
  options.forEach((opt) => {
    const option = document.createElement("option");
    option.value = String(opt.value);
    option.textContent = opt.label;
    select.appendChild(option);
  });
  select.value = String(selectedValue);
}

function loadReadingSettings() {
  try {
    const saved = JSON.parse(window.localStorage.getItem(READING_SETTINGS_STORAGE_KEY));
    return Object.assign({}, READING_DEFAULTS, saved || {});
  } catch (e) {
    return Object.assign({}, READING_DEFAULTS);
  }
}

function saveReadingSettings(settings) {
  try {
    window.localStorage.setItem(READING_SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch (e) {
    // 保存できなくても動作には影響しない
  }
}

function getReadingSettings() {
  return {
    level: el.pickLevel.value,
    length: el.pickLength.value,
    questions: Number(el.pickQuestions.value),
    passages: Number(el.pickPassages.value),
    pastThemes: el.pastThemes.value,
  };
}

/* ---------------- 出題済みテーマ（かぶり防止） ---------------- */

const PAST_THEMES_MAX = 30; // 依頼文が長くなりすぎないよう、新しい方から最大30件

// 読み込んだ問題から、長文ごとのテーマ名を取り出す（THEME → なければ TITLE）
function extractThemes(questions) {
  const themes = [];
  const seen = new Set();
  questions.forEach((q) => {
    if (!q.passage || seen.has(q.passageId)) return;
    seen.add(q.passageId);
    const name = (q.passage.theme || q.passage.title || "").trim();
    if (name) themes.push(name);
  });
  return themes;
}

// テーマを「出題済み」欄に追加する（重複は追加しない）
function appendPastThemes(newThemes) {
  if (newThemes.length === 0) return;
  const current = splitThemes(el.pastThemes.value);
  const known = new Set(current.map((t) => t.toLowerCase()));
  newThemes.forEach((t) => {
    if (!known.has(t.toLowerCase())) {
      current.push(t);
      known.add(t.toLowerCase());
    }
  });
  el.pastThemes.value = current.slice(-PAST_THEMES_MAX).join("\n");
  updateReadingPrompt();
}

// 履歴に残っている全ての長文から、出題済みテーマを作り直す
function fillPastThemesFromHistory() {
  const themes = [];
  loadHistory()
    .slice()
    .reverse() // 古い順に並べる
    .forEach((entry) => {
      extractThemes(parseQuestionData(entry.rawText).questions).forEach((t) => themes.push(t));
    });
  el.pastThemes.value = "";
  appendPastThemes(themes);
}

// ピッカーの現在値から依頼文を作り直して表示する
function updateReadingPrompt() {
  const settings = getReadingSettings();
  el.readingPromptTemplate.value = buildReadingPrompt(settings);
  saveReadingSettings(settings);
}

function initReadingPromptPickers() {
  const saved = loadReadingSettings();

  el.pastThemes.value = saved.pastThemes || "";
  el.pastThemes.addEventListener("input", updateReadingPrompt);

  populateSelect(el.pickLevel, READING_LEVEL_OPTIONS, saved.level);
  populateSelect(el.pickLength, READING_LENGTH_OPTIONS, saved.length);
  populateSelect(
    el.pickQuestions,
    READING_QUESTION_COUNTS.map((n) => ({ value: n, label: `${n}問` })),
    saved.questions
  );
  populateSelect(
    el.pickPassages,
    READING_PASSAGE_COUNTS.map((n) => ({ value: n, label: `${n}題` })),
    saved.passages
  );

  [el.pickLevel, el.pickLength, el.pickQuestions, el.pickPassages].forEach((select) =>
    select.addEventListener("change", updateReadingPrompt)
  );

  updateReadingPrompt();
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

// 依頼文の入力欄は、タップしたら全選択（手動コピーもワンステップに）
[el.promptTemplate, el.readingPromptTemplate].forEach((textarea) => {
  textarea.addEventListener("focus", () => selectTextareaForManualCopy(textarea));
});

// ① AIへの依頼文をコピーする
el.btnCopyPrompt.addEventListener("click", async () => {
  const ok = await copyTextToClipboard(PROMPT_TEMPLATE, el.promptTemplate);
  flashButtonLabel(
    el.btnCopyPrompt,
    ok ? "コピーしました！" : "自動コピー不可：選択済みなので Ctrl+C を押してください",
    ok ? 1600 : 5000
  );
});

// ① 長文読解の依頼文をコピーする（ピッカーの現在値から生成した文章）
el.btnCopyReadingPrompt.addEventListener("click", async () => {
  const ok = await copyTextToClipboard(
    buildReadingPrompt(getReadingSettings()),
    el.readingPromptTemplate
  );
  flashButtonLabel(
    el.btnCopyReadingPrompt,
    ok ? "コピーしました！" : "自動コピー不可：選択済みなので Ctrl+C を押してください",
    ok ? 1600 : 5000
  );
});

// 履歴から出題済みテーマを入れ直す
el.btnFillThemes.addEventListener("click", () => {
  fillPastThemesFromHistory();
  flashButtonLabel(el.btnFillThemes, "入力しました");
});

// 長文の本文パネルを隠す／表示する
el.btnTogglePassage.addEventListener("click", () => {
  isPassageCollapsed = !isPassageCollapsed;
  applyPassageCollapsedState();
});

// 設問（問題文・回答欄・解説）を隠す／表示する
el.btnToggleQuestion.addEventListener("click", () => {
  isQuestionCollapsed = !isQuestionCollapsed;
  applyQuestionCollapsedState();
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

// ミニゲームを開く／閉じる（key は MINI_GAMES のキー："squid" / "zombie"）
function openGame(key) {
  const game = MINI_GAMES[key];
  if (!game || !game.module) return;
  currentGameKey = key;
  showScreen("game"); // ホームの生き物は、ここで止まる
  // 前に遊んだゲームの設定（縦横比・描き方）が残らないよう、キャンバスを元の状態に戻してから開く
  el.gameCanvas.removeAttribute("style");
  // 横長のゲーム（ピアノ）は、上のボタンの帯を残す（ゲーム画面に重ねない）
  screens.game.classList.toggle("game-keep-bar", !!game.module.keepToolbar);
  game.module.open(el.gameCanvas, { onExit: closeGame });
}

function closeGame() {
  showScreen("input");
}

el.btnCloseGame.addEventListener("click", closeGame);

/* ---------------- ゲーム画面の全画面表示 ----------------
   ゲーム画面（#screen-game）ごと全画面にする。ボタン、または F キーで切り替え。
   iPhone など全画面表示に対応していない環境では、ボタンを出さない
   （ゲーム画面はもともと画面いっぱいなので、ほぼ同じ見た目になる）。 */
function getFullscreenElement() {
  return document.fullscreenElement || document.webkitFullscreenElement || null;
}

function canUseFullscreen() {
  return !!(document.fullscreenEnabled || document.webkitFullscreenEnabled);
}

function toggleFullscreen() {
  if (!canUseFullscreen()) return;
  if (getFullscreenElement()) {
    exitFullscreenIfNeeded();
  } else {
    const target = screens.game;
    const request = target.requestFullscreen || target.webkitRequestFullscreen;
    try {
      const result = request.call(target);
      if (result && result.catch) result.catch(() => {}); // 許可されなかったときは何もしない
    } catch (e) {
      // 何もしない
    }
  }
}

// 全画面になっていたら、元に戻す（ゲーム画面を離れるときにも使う）
function exitFullscreenIfNeeded() {
  if (!getFullscreenElement()) return;
  const exit = document.exitFullscreen || document.webkitExitFullscreen;
  try {
    const result = exit.call(document);
    if (result && result.catch) result.catch(() => {});
  } catch (e) {
    // 何もしない
  }
}

function updateFullscreenButton() {
  el.btnFullscreen.textContent = getFullscreenElement() ? "⛶ 全画面を終了" : "⛶ 全画面";
}

el.btnFullscreen.hidden = !canUseFullscreen();
el.btnFullscreen.addEventListener("click", toggleFullscreen);
document.addEventListener("fullscreenchange", updateFullscreenButton);
document.addEventListener("webkitfullscreenchange", updateFullscreenButton);
window.addEventListener("keydown", (e) => {
  if (currentScreenName !== "game" || e.code !== "KeyF" || e.repeat) return;
  const game = MINI_GAMES[currentGameKey];
  if (game && game.module && game.module.usesLetterKeys) return; // ピアノでは F は「ファ」の鍵盤
  toggleFullscreen();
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
   6.5. テーマ（ライト / ダークモード）

   <html data-theme="light|dark"> を切り替えるだけ。色は style.css の
   :root[data-theme="dark"] が上書きする。選択は localStorage に保存し、
   未設定のときは OS の設定（prefers-color-scheme）に従う。
   ※ 起動時のちらつきを防ぐため、最初の適用は index.html の <head> 内でも行っている。
================================================================ */

const THEME_STORAGE_KEY = "deutschKarten.theme";

function getCurrentTheme() {
  return document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";
}

// テーマを適用し、ボタンの表示を更新する
function applyTheme(theme) {
  document.documentElement.setAttribute("data-theme", theme);
  // ダークのときは「ライトに戻す」ボタン、ライトのときは「ダークにする」ボタンを表示
  el.btnToggleTheme.textContent = theme === "dark" ? "☀️ ライト" : "🌙 ダーク";
}

el.btnToggleTheme.addEventListener("click", () => {
  const next = getCurrentTheme() === "dark" ? "light" : "dark";
  applyTheme(next);
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, next);
  } catch (e) {
    // 保存できなくても切り替え自体は有効
  }
});


/* ================================================================
   7. 初期化
================================================================ */

// 現在のテーマに合わせてボタン表示を整える
applyTheme(getCurrentTheme());

// ホーム画面の生き物（イカかゾンビ）を動かす。画面サイズが変わっても、同じ1匹のまま追従する
syncHomeCreature();
window.addEventListener("resize", syncHomeCreature);

// ①のボックスに依頼文テンプレートを表示しておく
el.promptTemplate.value = PROMPT_TEMPLATE;

// 長文読解の依頼文ピッカーを準備する（前回の選択も復元）
initReadingPromptPickers();

// 保存されている読み込み履歴を最初に表示しておく
renderHistoryList();
