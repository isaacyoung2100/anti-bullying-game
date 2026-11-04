// 這週的你：把一週的選擇整理成一段總結（反思頁、週記單、分享圖都用這一段）
// - 先由程式整理「事實」：只有劇本裡寫好的句子、心裡的天氣、日記從詞表裡選的情緒詞
//   學生自己打的字（日記內容、自己取的情緒詞、座號）一律不放進來，所以可以送給 AI 改寫
// - 有設定 AI_URL 時，請後端用 AI 把事實寫成給孩子看的幾句話
//   沒有設定、太慢、額度用完、內容沒通過檢查，就用程式組的句子，學生不會看到錯誤訊息

import { AI_URL } from './config.js?v=dev';
import { t, tr, getLang } from './i18n.js?v=dev';

// 放進引號裡的句子：裡面的引號換成另一種（「」裡面用『』，“ ” 裡面用 ‘ ’），句尾的標點拿掉
const bare = (s) => s
  .replace(/「/g, '『').replace(/」/g, '』').replace(/“/g, '‘').replace(/”/g, '’')
  .replace(/[。．.！!？?…，,]+(?=[』’]?$)/, '');

// 列出名字：中文用「、」；英文最後兩個用 and（Xiaoyu, Kai and Qing）
const list = (xs) => (getLang() === 'en' && xs.length > 1
  ? `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`
  : xs.join(t('listSep')));

// state：遊戲狀態；nameOf：角色 id 換成名字；weatherWord：能量換成「晴天、下雨」
export function weekFacts({ story, days, picks, diary }, nameOf, weatherWord) {
  const preset = new Set(Object.values(t('quads')).flatMap((q) => q.words));
  return {
    lang: getLang(),
    role: tr(story.name),
    days: days.map((d) => {
      const entry = diary.find((e) => e.day === d.day && !e.skipped);
      const mine = picks.filter((p) => p.day === d.day);
      return {
        day: tr(d.day),
        weather: weatherWord(d.courage),
        // 自己取的情緒詞是學生打的字：不送出去
        feel: entry && preset.has(entry.word) ? entry.word : null,
        chose: mine.filter((p) => !p.who).map((p) => ({ text: tr(p.text), brave: (p.need || 0) > 0, scared: !!p.scared, protect: !!p.protect })),
        noticed: mine.filter((p) => p.who).map((p) => ({ who: nameOf(p.who), text: tr(p.text), did: !p.none })),
      };
    }),
  };
}

// 沒有 AI 時的總結：只用事實組句子，不評分、不貼標籤
// 句子有先後：越前面越重要，放不下就省略後面的（和 AI 的總結一樣不超過字數上限），再照原本的順序排好
export function localSummary(f) {
  const lines = [];  // [重要性, 句子]
  const first = f.days[0];
  const last = f.days[f.days.length - 1];
  if (first && last && first !== last) lines.push([3, t('sumWeather', first.day, first.weather, last.day, last.weather)]);

  const chose = f.days.flatMap((d) => d.chose.map((c) => ({ ...c, day: d.day })));
  // 害怕還是去做的那一次最值得說；沒有的話，說一個需要勇氣的選擇
  const scared = chose.find((c) => c.scared);
  if (scared) lines.push([1, t('sumScared', scared.day, bare(scared.text))]);
  const brave = chose.find((c) => c.brave && c !== scared);
  if (brave) lines.push([2, t('sumBrave', brave.day, bare(brave.text))]);
  // 先把自己顧好的選擇也值得說，不然一路保護自己的學生，總結裡像什麼都沒做
  const protect = chose.find((c) => c.protect);
  if (protect) lines.push([2, t('sumProtect', protect.day, bare(protect.text))]);

  const noticed = f.days.flatMap((d) => d.noticed);
  const did = noticed.filter((n) => n.did);
  const names = (ns) => list([...new Set(ns.map((n) => n.who))]);
  if (did.length) lines.push([0, t('sumReach', names(did), bare(did[0].text))]);
  // 已經說過「先把自己顧好」，這裡就不再重複
  else if (noticed.length) lines.push([0, protect ? t('sumNoticed', names(noticed)) : t('sumNoReach', names(noticed))]);

  const feels = [...new Set(f.days.map((d) => d.feel).filter(Boolean))];
  if (feels.length) lines.push([4, t('sumFeel', list(feels))]);

  const budget = LIMITS[f.lang].text - 20;
  const keep = new Set();
  let used = 0;
  [...lines].sort((a, b) => a[0] - b[0]).forEach((line) => {
    if (used + line[1].length > budget) return;
    keep.add(line);
    used += line[1].length;
  });

  const bold = scared || brave;
  const share = [did.length && t('shareReach', names(did)), bold && t('shareBrave', bare(bold.text)), protect && t('shareProtect'), t('shareFeel')]
    .find((s) => s && s.length <= LIMITS[f.lang].share);
  return { text: lines.filter((l) => keep.has(l)).map((l) => l[1]).join(t('sentSep')), share, ai: false };
}

// AI 寫的內容在畫出來之前再檢查一次（後端也檢查過）：長度、語言、不能有的字眼
const LIMITS = { zh: { text: 220, share: 40 }, en: { text: 900, share: 160 } };
// 髒話和罵人的字只收整個詞，不收單一個字（「死」「幹」「神經」「媽的」劇本裡都有正常的用法，例如「媽媽的口音」）
// 英文是找字串，太短的字會誤擋（fat 會擋到 father），所以只收不會出現在一般字裡的詞
export const BANNED = {
  zh: ['冷漠', '懦弱', '膽小', '沒用', '活該', '失敗', '不夠勇敢', '你應該', '分數', '及格', '自殺', '<', 'http',
    // 髒話
    '幹你', '幹您', '操你', '他媽的', '你媽的', '靠北', '靠杯', '靠腰', '機掰', '雞掰', '王八', '混蛋', '賤人', '賤貨', '婊子', '畜生',
    // 罵人
    '白痴', '白癡', '智障', '腦殘', '低能', '笨蛋', '蠢蛋', '蠢貨', '豬頭', '廢物', '北七', '白目', '神經病', '瘋子', '三八', '屁孩', '死小孩', '噁心', '閉嘴', '滾開',
    // 外貌、身分
    '醜八怪', '肥豬', '胖子', '娘娘腔', '娘炮', '人妖', '怪胎', '外勞', '番仔', '窮鬼', '乞丐', '殘廢',
    // 暴力
    '去死', '該死', '找死', '打死', '弄死', '殺了', '揍你',
    // 怪受害者（不收「你的錯」：劇本和 AI 都會說「這不是你的錯」）
    '都是你的錯', '就是你的錯', '你自己的錯', '都怪你', '自找的', '誰叫你', '早知道', '反擊', '忍一忍', '不要計較',
    // 替欺負的人找理由（不收「開玩笑而已」：那是劇本裡志豪說的話，AI 可能照實引用）
    '苦衷', '原諒他', '原諒她', '體諒他', '體諒她', '不是故意的',
    // 診斷、疾病標籤
    '過動症', '自閉症', '憂鬱症', '有病', '不正常',
    // 自我傷害
    '想死', '不想活', '割腕', '跳樓', '傷害自己',
    // 性
    '色情', '做愛', '脫光', '裸照',
    // 個人資料、要孩子保密
    '電話號碼', '地址', '密碼', 'line', '加好友', '不要告訴大人', '這是祕密', '這是秘密',
    // 比較、評價
    '比別人差', '不如別人', '表現不好', '最差'],
  en: ['coward', 'weak', 'useless', 'deserve', 'failure', 'not brave enough', 'you should', 'score', 'suicide', '<', 'http',
    'fuck', 'shit', 'bitch', 'bastard', 'asshole', 'damn', 'piss',
    'stupid', 'idiot', 'moron', 'dumb', 'retard', 'loser', 'freak', 'weirdo', 'jerk', 'shut up', 'disgusting',
    'ugly', 'fatty', 'fatso', 'sissy', 'crybaby',
    'go die', 'kill you', 'kill yourself',
    'all your fault', 'your own fault', 'blame you', 'asked for it', 'should have', 'fight back', 'let it go',
    'forgive', 'make excuses', 'didn’t mean it', "didn't mean it", 'just joking',
    'adhd', 'autism', 'depression', 'mental illness', 'not normal', 'abnormal',
    'want to die', 'self-harm', 'hurt yourself', 'cut yourself', 'jump off',
    'sex', 'porn', 'naked', 'nude',
    'phone number', 'home address', 'password', 'add me', 'don’t tell', "don't tell", 'keep it secret', 'keep this secret',
    'worse than', 'not as good as', 'did badly'],
};
export function checkSummary(out, lang) {
  const lim = LIMITS[lang];
  if (!lim || typeof out?.summary !== 'string' || typeof out?.share !== 'string') return false;
  const text = out.summary.trim();
  const share = out.share.trim();
  if (text.length < 20 || text.length > lim.text || share.length < 4 || share.length > lim.share) return false;
  if (lang === 'zh' && !/[一-鿿]/.test(text)) return false;
  const all = `${text} ${share}`.toLowerCase();
  return !BANNED[lang].some((w) => all.includes(w));
}

// 遊戲一開始先叫醒後端（免費主機閒置太久會睡著），玩到反思頁時就醒了
export function wakeAI() {
  if (AI_URL) fetch(`${AI_URL}/health`).catch(() => {});
}

// 請後端寫總結；任何問題都回傳 null，由呼叫的地方改用 localSummary
export async function aiSummary(facts, ms = 9000) {
  if (!AI_URL) return null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await fetch(`${AI_URL}/summary`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(facts),
      signal: ctrl.signal,
    });
    if (!res.ok) return null;
    const out = await res.json();
    return checkSummary(out, facts.lang) ? { text: out.summary.trim(), share: out.share.trim(), ai: true } : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export const aiEnabled = () => !!AI_URL;
