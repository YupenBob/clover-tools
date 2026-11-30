import type { Lang } from './i18n';
import { localizedEntries, type ReferenceText, type StatusText } from './http-status-localized.ts';
// @ts-ignore The existing chinese-s2t package has no type declarations.
import chineseS2t from 'chinese-s2t';

const zh = {
  showReference: "打开参考",
  hideReference: "收起参考",
  searchLabel: "搜索目录",
  confirmSelection: "确认首个结果",
  clearSearch: "清空查询",
  settings: "设置",
  closeSettings: "关闭设置",
  showEnglishNames: "列表附加英文名称",
  fullscreen: "全屏",
  exitFullscreen: "退出全屏",
  fullscreenFallback: "浏览器全屏不可用，已使用页内全屏。",
  noSelection: "未选择状态码",
  loading: "正在准备交互目录…",
  invalidQuery: "查询只能用文字、数字、空格或词内连字符。状态码可加 #，请使用整数形式。",
  queryTooLong: "查询最多 120 个 UTF-16 代码单元。",
  codeRange: "状态码须在 100–599 之间，数字前缀应以 1–5 开头。",
  unknownCode: "首版目录未收录此状态码。",
  invalidFragment: "链接中的状态码无效。请使用 #100 至 #599。",
  noMatches: "没有符合当前查询和筛选的条目。",
  copyExample: "复制响应片段",
  copyLink: "复制条目链接",
  copyName: "复制名称",
  copyValue: "复制值",
  copySuccess: "已复制。",
  manualCopy: "剪贴板不可用。可手动复制已选中的文本。",
  staticReference: "静态速查",
  staticScope: "此速查包含六个常用状态码、两种方法和三个头字段。",
  staticUnavailable: "交互目录不可用。下方仍可查阅常用条目。",
  status: "状态码",
  method: "请求方法",
  header: "头字段",
  all: "全部",
  filter: "按状态码分类",
  "1xx": "信息",
  "2xx": "成功",
  "3xx": "重定向",
  "4xx": "客户端错误",
  "5xx": "服务器错误",
  results: "匹配 {count} 项",
  statusPlaceholder: "例如 404 或未找到",
  methodPlaceholder: "例如 PATCH",
  headerPlaceholder: "例如 ETag",
  meaning: "含义",
  scenario: "常见场景",
  cause: "常见原因",
  advice: "排查建议",
  cache: "缓存",
  retry: "重试",
  source: "规范出处",
  example: "示例响应片段",
  values: "示例值",
  direction: "方向",
  request: "请求",
  response: "响应",
  both: "请求与响应",
  safe: "安全性",
  idempotent: "幂等性",
  yes: "是",
  no: "否",
  methodSemantics: "安全方法以只读为语义。幂等表示重复相同请求的预期效果相同，响应仍可能不同。",
  reserved: "保留或未使用",
  historical: "历史条目",
  heuristic: "允许启发式缓存。满足存储条件且没有显式新鲜度时，缓存可以估算新鲜期。",
  explicit: "需检查显式缓存条件。查看方法定义、Cache-Control 和 Expires。",
  forbidden: "规范禁止缓存存储此响应。",
  update: "此响应更新已有缓存。验证成功后沿用保存的表示正文。",
  inapplicable: "此条目不适用常规响应缓存。",
  cacheRules: "缓存还取决于方法及显式缓存指令。共享缓存通常不能复用带 Authorization 的请求响应，除非响应明确许可。no-cache 要求复用前验证，no-store 禁止存储。",
  none: "无需根据此状态自动重试。",
  correct: "修正对应条件后再试。",
  temporary: "可能是短暂故障。确认请求可安全重复后，再考虑延迟重试。",
  conditional: "按该条目的协议条件和当前操作状态处理。",
  wait: "若响应包含适用的 Retry-After，按非负整数秒数或 HTTP 日期等待。确认请求可安全重复后再试。",
  earlyData: "仅按 TLS early data 的条件重试。重试请求须在 early data 之外发送。",
  redirectPost: "客户端自动跟随重定向时，可能把 POST 改为 GET。",
  redirectPreserve: "自动重定向时必须保留请求方法。确认正文可再次发送。",
  retryRules: "非幂等请求应先核对应用约定或确认原请求的执行结果。",
};

export type HttpStatusCopy = typeof zh;

const en: HttpStatusCopy = {
  showReference: "Open reference",
  hideReference: "Close reference",
  searchLabel: "Search the catalog",
  confirmSelection: "Select first result",
  clearSearch: "Clear search",
  settings: "Settings",
  closeSettings: "Close settings",
  showEnglishNames: "Show English names in the list",
  fullscreen: "Fullscreen",
  exitFullscreen: "Exit fullscreen",
  fullscreenFallback: "Browser fullscreen is unavailable. The reference fills the tab.",
  noSelection: "No status selected",
  loading: "Preparing the interactive catalog…",
  invalidQuery: "Use letters, digits, spaces or hyphens within words. Use integer status codes with an optional #.",
  queryTooLong: "Search is limited to 120 UTF-16 code units.",
  codeRange: "Status codes must be between 100 and 599. Start a numeric prefix with 1–5.",
  unknownCode: "This status code is outside the supported catalog.",
  invalidFragment: "The link has an invalid status fragment. Use #100 through #599.",
  noMatches: "No entries match the current search and filter.",
  copyExample: "Copy response snippet",
  copyLink: "Copy entry link",
  copyName: "Copy name",
  copyValue: "Copy value",
  copySuccess: "Copied.",
  manualCopy: "Clipboard unavailable. Copy the selected text manually.",
  staticReference: "Quick reference",
  staticScope: "This quick reference includes six common status codes, two methods and three header fields.",
  staticUnavailable: "The interactive catalog is unavailable. Common entries are listed below.",
  status: "Status codes",
  method: "Request methods",
  header: "Header fields",
  all: "All",
  filter: "Status code class",
  "1xx": "Informational",
  "2xx": "Success",
  "3xx": "Redirection",
  "4xx": "Client error",
  "5xx": "Server error",
  results: "{count} matching entries",
  statusPlaceholder: "e.g. 404 or not found",
  methodPlaceholder: "e.g. PATCH",
  headerPlaceholder: "e.g. ETag",
  meaning: "Meaning",
  scenario: "Typical scenario",
  cause: "Common causes",
  advice: "What to check",
  cache: "Caching",
  retry: "Retry",
  source: "Specification",
  example: "Example response snippet",
  values: "Example values",
  direction: "Direction",
  request: "Request",
  response: "Response",
  both: "Request and response",
  safe: "Safe",
  idempotent: "Idempotent",
  yes: "Yes",
  no: "No",
  methodSemantics: "Safe methods are defined as read-only. An idempotent request has the same intended effect when repeated, even if the response differs.",
  reserved: "Reserved or unused",
  historical: "Historical entry",
  heuristic: "Heuristic freshness is allowed. If storage is permitted and explicit freshness is absent, caches may estimate freshness.",
  explicit: "Check explicit cache conditions, including the method definition, Cache-Control and Expires.",
  forbidden: "The specification forbids caches from storing this response.",
  update: "Updates a stored response. Keep using the stored representation body after successful validation.",
  inapplicable: "Ordinary response caching does not apply to this entry.",
  cacheRules: "Caching also depends on the method and explicit directives. Shared caches normally need explicit permission to reuse responses to requests with Authorization. no-cache requires validation before reuse. no-store forbids storage.",
  none: "This status does not call for an automatic retry.",
  correct: "Try again after correcting the relevant condition.",
  temporary: "The failure may be transient. Verify that you can safely repeat the request before retrying after a delay.",
  conditional: "Follow the protocol conditions for this code and check the operation's current state.",
  wait: "If the response carries an applicable Retry-After, wait for the given whole seconds or until the HTTP date. Confirm the request can be repeated safely before retrying.",
  earlyData: "Retry under the TLS early data rules. Send the retry outside early data.",
  redirectPost: "When following a redirect automatically, the client may change POST to GET.",
  redirectPreserve: "An automatic redirect must keep the request method. Check that the request body can be sent again.",
  retryRules: "For non-idempotent requests, check the application contract or verify the outcome of the original request first.",
};

const ko: HttpStatusCopy = {
  showReference: "참고 열기",
  hideReference: "참고 닫기",
  searchLabel: "목록 검색",
  confirmSelection: "첫 결과 선택",
  clearSearch: "검색 지우기",
  settings: "설정",
  closeSettings: "설정 닫기",
  showEnglishNames: "목록에 영문 이름 표시",
  fullscreen: "전체 화면",
  exitFullscreen: "전체 화면 닫기",
  fullscreenFallback: "브라우저 전체 화면을 사용할 수 없어 탭 화면을 채웁니다.",
  noSelection: "선택한 상태 코드 없음",
  loading: "대화형 목록을 준비하는 중…",
  invalidQuery: "글자, 숫자, 공백 또는 단어 안의 하이픈을 사용하세요. 상태 코드는 정수로 입력하고 앞에 #을 붙일 수 있습니다.",
  queryTooLong: "검색어는 UTF-16 코드 단위 120개까지 입력할 수 있습니다.",
  codeRange: "상태 코드는 100–599 범위여야 합니다. 숫자 접두사는 1–5로 시작해야 합니다.",
  unknownCode: "지원 목록에 이 상태 코드가 없습니다.",
  invalidFragment: "링크의 상태 코드가 잘못되었습니다. #100부터 #599까지 사용할 수 있습니다.",
  noMatches: "현재 검색 조건과 필터에 맞는 항목이 없습니다.",
  copyExample: "응답 예시 복사",
  copyLink: "항목 링크 복사",
  copyName: "이름 복사",
  copyValue: "값 복사",
  copySuccess: "복사했습니다.",
  manualCopy: "클립보드를 사용할 수 없습니다. 선택된 텍스트를 직접 복사하세요.",
  staticReference: "빠른 참고",
  staticScope: "빠른 참고에는 자주 쓰는 상태 코드 6개, 메서드 2개, 헤더 필드 3개가 있습니다.",
  staticUnavailable: "대화형 목록을 사용할 수 없습니다. 아래의 자주 쓰는 항목을 참고하세요.",
  status: "상태 코드",
  method: "요청 메서드",
  header: "헤더 필드",
  all: "전체",
  filter: "상태 코드 분류",
  "1xx": "정보",
  "2xx": "성공",
  "3xx": "리디렉션",
  "4xx": "클라이언트 오류",
  "5xx": "서버 오류",
  results: "일치하는 항목 {count}개",
  statusPlaceholder: "예: 404 또는 찾을 수 없음",
  methodPlaceholder: "예: PATCH",
  headerPlaceholder: "예: ETag",
  meaning: "의미",
  scenario: "사용 사례",
  cause: "일반적인 원인",
  advice: "확인할 사항",
  cache: "캐시",
  retry: "재시도",
  source: "관련 규격",
  example: "응답 예시",
  values: "예시 값",
  direction: "방향",
  request: "요청",
  response: "응답",
  both: "요청 및 응답",
  safe: "안전성",
  idempotent: "멱등성",
  yes: "예",
  no: "아니요",
  methodSemantics: "안전한 메서드는 읽기 전용으로 정의됩니다. 멱등 요청은 반복해도 의도한 효과가 같으며 응답은 달라질 수 있습니다.",
  reserved: "예약 또는 미사용",
  historical: "이전 규격 항목",
  heuristic: "휴리스틱 캐시가 허용됩니다. 저장이 허용되고 명시적 신선도가 없으면 캐시가 신선도를 추정할 수 있습니다.",
  explicit: "명시적 캐시 조건을 확인하세요. 메서드 정의, Cache-Control과 Expires를 점검하세요.",
  forbidden: "규격에서는 캐시가 이 응답을 저장하는 것을 금지합니다.",
  update: "기존 캐시를 갱신합니다. 검증 성공 후 저장된 표현 본문을 계속 사용합니다.",
  inapplicable: "이 항목에는 일반적인 응답 캐시 규칙이 적용되지 않습니다.",
  cacheRules: "캐시는 메서드와 명시적 지시어에도 따라 달라집니다. 공유 캐시는 보통 명시적 허용이 있어야 Authorization이 붙은 요청의 응답을 재사용할 수 있습니다. no-cache는 재사용 전에 검증하며 no-store는 저장을 금지합니다.",
  none: "이 상태를 이유로 자동 재시도할 필요는 없습니다.",
  correct: "해당 조건을 바로잡은 뒤 다시 시도하세요.",
  temporary: "일시적인 오류일 수 있습니다. 안전하게 반복할 수 있는지 확인한 뒤 간격을 두고 재시도를 고려하세요.",
  conditional: "이 코드의 프로토콜 조건과 작업의 현재 상태를 확인하세요.",
  wait: "적용 가능한 Retry-After가 있다면 정수 초만큼 또는 HTTP 날짜까지 기다리세요. 안전하게 반복할 수 있는 요청인지 먼저 확인하세요.",
  earlyData: "TLS 초기 데이터 조건에 따라 재시도하세요. 재시도 요청은 초기 데이터로 보내면 안 됩니다.",
  redirectPost: "클라이언트가 자동으로 이동할 때 POST를 GET으로 바꿀 수 있습니다.",
  redirectPreserve: "자동 이동 시 요청 메서드를 유지해야 합니다. 본문을 다시 전송할 수 있는지 확인하세요.",
  retryRules: "비멱등 요청은 먼저 앱의 계약을 확인하거나 원래 요청의 실행 결과를 검증하세요.",
};

const ja: HttpStatusCopy = {
  showReference: "リファレンスを開く",
  hideReference: "リファレンスを閉じる",
  searchLabel: "一覧を検索",
  confirmSelection: "最初の結果を選択",
  clearSearch: "検索をクリア",
  settings: "設定",
  closeSettings: "設定を閉じる",
  showEnglishNames: "一覧に英語名を表示",
  fullscreen: "全画面",
  exitFullscreen: "全画面を終了",
  fullscreenFallback: "ブラウザーの全画面を利用できないため、タブ全体に表示しています。",
  noSelection: "ステータスコード未選択",
  loading: "操作できる一覧を準備中…",
  invalidQuery: "文字、数字、空白、単語内のハイフンを使えます。コードは整数で、先頭に # を付けられます。",
  queryTooLong: "検索語は UTF-16 コード単位で 120 個までです。",
  codeRange: "コードは 100～599 の範囲です。前方一致の数字は 1～5 から始めます。",
  unknownCode: "このステータスコードは収録対象外です。",
  invalidFragment: "リンクのステータスコードが無効です。#100～#599 を使ってください。",
  noMatches: "現在の検索条件と絞り込みに一致する項目がありません。",
  copyExample: "レスポンス例をコピー",
  copyLink: "項目へのリンクをコピー",
  copyName: "名前をコピー",
  copyValue: "値をコピー",
  copySuccess: "コピーしました。",
  manualCopy: "クリップボードを使えません。選択されているテキストを手動でコピーしてください。",
  staticReference: "クイックリファレンス",
  staticScope: "よく使うステータスコード 6 件、メソッド 2 件、ヘッダーフィールド 3 件を確認できます。",
  staticUnavailable: "操作できる一覧を読み込めません。下のよく使う項目を参照できます。",
  status: "ステータスコード",
  method: "リクエストメソッド",
  header: "ヘッダーフィールド",
  all: "すべて",
  filter: "ステータスコードの分類",
  "1xx": "情報",
  "2xx": "成功",
  "3xx": "リダイレクト",
  "4xx": "クライアントエラー",
  "5xx": "サーバーエラー",
  results: "一致する項目 {count} 件",
  statusPlaceholder: "例 404、見つかりません",
  methodPlaceholder: "例 PATCH",
  headerPlaceholder: "例 ETag",
  meaning: "意味",
  scenario: "よくある場面",
  cause: "主な原因",
  advice: "確認すること",
  cache: "キャッシュ",
  retry: "再試行",
  source: "参照仕様",
  example: "レスポンス例",
  values: "値の例",
  direction: "方向",
  request: "リクエスト",
  response: "レスポンス",
  both: "リクエストとレスポンス",
  safe: "安全性",
  idempotent: "冪等性",
  yes: "はい",
  no: "いいえ",
  methodSemantics: "安全なメソッドは読み取り専用の意味を持ちます。冪等なリクエストは繰り返しても意図された効果が同じで、応答は異なる場合があります。",
  reserved: "予約または未使用",
  historical: "過去の項目",
  heuristic: "ヒューリスティックキャッシュを利用できます。保存が許可され、明示的な鮮度情報がなければ、キャッシュが鮮度を推定できます。",
  explicit: "メソッドの定義、Cache-Control、Expires など、明示的なキャッシュ条件を確認します。",
  forbidden: "仕様により、この応答のキャッシュへの保存は禁止されています。",
  update: "保存済み応答を更新します。検証に成功した後は保存済み表現の本文を使います。",
  inapplicable: "この項目には通常の応答キャッシュは適用されません。",
  cacheRules: "キャッシュはメソッドや明示的な指示にも従います。共有キャッシュが Authorization 付き要求への応答を再利用するには、通常は明示的な許可が必要です。no-cache は再利用前の検証を求め、no-store は保存を禁じます。",
  none: "このステータスを理由とする自動再試行は不要です。",
  correct: "該当する条件を修正してから再試行します。",
  temporary: "一時的な障害の可能性があります。リクエストを安全に繰り返せることを確認してから、間を置いて再試行します。",
  conditional: "このコードの条件と、現在の操作の状態を確認します。",
  wait: "該当する Retry-After があれば、指定の整数秒だけ、または HTTP 日付まで待ちます。安全に再送できることを確認してから再試行します。",
  earlyData: "TLS 早期データの条件に従って再試行します。再試行は早期データの外で送信します。",
  redirectPost: "自動リダイレクトで POST が GET に変わる場合があります。",
  redirectPreserve: "自動リダイレクトではリクエストメソッドを維持します。本文を再送できるか確認します。",
  retryRules: "非冪等なリクエストでは、先にアプリの契約や元のリクエストの実行結果を確認します。",
};

export interface ReferenceFields {
  label: string;
  description: string;
}

export interface StatusFields {
  label: string;
  meaning: string;
  scenario: string;
  cause: string;
  advice: string;
  aliases: readonly string[];
}

export interface HttpStatusLocale {
  copy: HttpStatusCopy;
  status: Record<string, StatusFields>;
  method: Record<string, ReferenceFields>;
  header: Record<string, ReferenceFields>;
}

function taiwanese(text: string): string {
  return chineseS2t.s2t(text)
    .replaceAll(/(?:標)?頭(?:字段|欄位)/gu, '標頭欄位')
    .replaceAll('請求頭', '請求標頭')
    .replaceAll('響應頭', '回應標頭')
    .replaceAll('響應', '回應')
    .replaceAll('字段', '欄位')
    .replaceAll('緩存', '快取')
    .replaceAll('服務器', '伺服器')
    .replaceAll('字節', '位元組')
    .replaceAll('文檔', '文件')
    .replaceAll('令牌', '權杖')
    .replaceAll('網關', '閘道')
    .replaceAll('鏈接', '連結')
    .replaceAll('日誌', '記錄')
    .replaceAll('軟件', '軟體')
    .replaceAll('內存', '記憶體')
    .replaceAll('數據', '資料')
    .replaceAll('信息', '資訊');
}

export function httpStatusLocale(lang: Lang): HttpStatusLocale {
  const language = lang === 'tw' ? 'zh' : lang;
  const useTraditional = lang === 'tw';
  const ui = { zh, en, ko, ja }[language];
  const records = localizedEntries[language];
  const translate = useTraditional ? taiwanese : (value: string) => value;
  const copy = useTraditional ? {
    ...Object.fromEntries(Object.entries(ui).map(([key, text]) => [key, translate(text)])) as HttpStatusCopy,
    noSelection: '未選取狀態碼',
  } : ui;
  const status = Object.fromEntries(Object.entries(records.status).map(([id, values]) => {
    const [label, meaning, scenario, cause, advice, aliases = []]: StatusText = values;
    return [id, {
      label: translate(label), meaning: translate(meaning), scenario: translate(scenario),
      cause: translate(cause), advice: translate(advice), aliases: aliases.map(translate),
    }];
  }));
  const localizeReferences = (source: Record<string, ReferenceText>) => Object.fromEntries(
    Object.entries(source).map(([id, [label, description]]) => [
      id, { label: translate(label), description: translate(description) },
    ]),
  );
  return { copy, status, method: localizeReferences(records.method), header: localizeReferences(records.header) };
}
