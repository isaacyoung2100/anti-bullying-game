// 「這週的你」的檢查：每個角色隨便怎麼選，程式組的總結都完整；
// 送給 AI 的事實只有劇本裡的句子，沒有學生自己打的字，長度也在後端的限制內

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STORIES, CHARACTERS } from '../../frontend/js/story.js';
import { setLang, tr, t } from '../../frontend/js/i18n.js?v=dev';
import { readFileSync } from 'node:fs';
import { STORY_EN } from '../../frontend/js/lang/story_en.js';
import { weekFacts, localSummary, checkSummary, BANNED } from '../../frontend/js/summary.js';

// 和 backend/app.py 的欄位上限一致
const MAX = { role: 24, day: 16, weather: 16, feel: 24, text: 200, who: 24 };

// 用固定的亂數玩一週：每個選擇隨便選一個，記下和遊戲一樣的 picks、日記、每天的能量
function playWeek(st, seed) {
  let r = seed;
  const rand = (n) => { r = (r * 1103515245 + 12345) % 2147483648; return r % n; };
  const state = { story: st, days: [], picks: [], diary: [] };
  let day = null;
  let courage = 50;
  const quads = ['red', 'yellow', 'blue', 'green'];
  const endDay = () => {
    if (!day) return;
    state.days.push({ day, courage });
    const q = quads[rand(4)];
    // 一半的日記用自己取的情緒詞：不能出現在事實裡
    const word = rand(2) ? t('quads')[q].words[rand(8)] : '我自己的祕密詞';
    state.diary.push({ day, quad: q, word, prompts: [], answers: ['日記內容不能送出去'] });
  };
  const walk = (steps) => {
    for (const s of steps) {
      if (s.k === 'day') { endDay(); day = s.day; continue; }
      if (s.k === 'if') { if (rand(2)) walk(s.then); continue; }
      if (s.k === 'choice') {
        // 和遊戲一樣：每個選項都能選；勇氣不夠還是選了，就是 scared
        const o = s.options[rand(s.options.length)];
        state.picks.push({ day, prompt: s.prompt, text: o.text, need: o.need || 0, scared: (o.need || 0) > courage && !!o.fear, protect: !!o.protect });
        courage = Math.max(0, Math.min(100, courage + (o.effect?.courage || 0)));
        walk(o.then);
        continue;
      }
      if (s.react) {
        const o = s.react[rand(s.react.length)];
        state.picks.push({ day, who: s.glimpse, text: o.text, none: !!o.none });
      }
      courage = Math.max(0, Math.min(100, courage + (s.effect?.courage || 0)));
    }
  };
  walk(st.story);
  walk(st.ending);
  endDay();
  return state;
}

const nameOf = (st) => (id) => tr(id === st.id ? st.name : (CHARACTERS[id] || CHARACTERS.narrator).name);
const weatherWord = (c) => t('weather')[c >= 75 ? 'sun' : c >= 55 ? 'cloud' : c >= 35 ? 'overcast' : 'rain'];

for (const lang of ['zh', 'en']) {
  test(`這週的你（${lang}）：每個角色、各種選法都有完整的總結，而且通過 AI 輸出的同一套檢查`, () => {
    setLang(lang);
    for (const st of STORIES) {
      for (let seed = 1; seed <= 40; seed++) {
        const facts = weekFacts(playWeek(st, seed), nameOf(st), weatherWord);
        const s = localSummary(facts);
        assert.ok(s.text.length > 20, `${st.id} 的總結太短`);
        assert.ok(!/undefined|null|NaN/.test(s.text + s.share), `${st.id} 的總結有漏掉的值：${s.text}`);
        assert.ok(checkSummary({ summary: s.text, share: s.share }, lang), `${st.id} 的總結沒通過檢查：${s.text}｜${s.share}`);
      }
    }
  });

  test(`這週的你（${lang}）：送給 AI 的事實沒有學生打的字，長度在後端的限制內`, () => {
    setLang(lang);
    for (const st of STORIES) {
      for (let seed = 1; seed <= 40; seed++) {
        const facts = weekFacts(playWeek(st, seed), nameOf(st), weatherWord);
        const json = JSON.stringify(facts);
        assert.ok(!json.includes('祕密詞') && !json.includes('日記內容'), `${st.id} 的事實裡有學生打的字`);
        assert.ok(facts.role.length <= MAX.role);
        assert.ok(facts.days.length <= 7);
        for (const d of facts.days) {
          assert.ok(d.day.length <= MAX.day && d.weather.length <= MAX.weather && (d.feel || '').length <= MAX.feel);
          assert.ok(d.chose.length <= 6 && d.noticed.length <= 3, `${st.id} ${d.day} 的選擇太多`);
          for (const c of d.chose) {
            assert.ok(c.text.length <= MAX.text, `太長（${c.text.length}）：${c.text}`);
          }
          for (const n of d.noticed) assert.ok(n.who.length <= MAX.who && n.text.length <= MAX.text, `太長：${n.text}`);
        }
      }
    }
  });
}

test('這週的你：一路都選保護自己的選項，總結會提到那個選擇', () => {
  for (const lang of ['zh', 'en']) {
    setLang(lang);
    for (const st of STORIES) {
      const state = playWeek(st, 1);
      const first = state.picks.find((p) => p.protect);
      if (!first) continue;
      // 其他需要勇氣的選擇都拿掉，只留下保護自己的
      state.picks = state.picks.filter((p) => p.who || !p.need);
      const s = localSummary(weekFacts(state, nameOf(st), weatherWord));
      assert.ok(s.text.includes(tr(first.text).replace(/[。.]$/, '').slice(0, 6)), `${st.id}（${lang}）沒提到保護自己：${s.text}`);
    }
  }
  setLang('zh');
});

test('AI 輸出的檢查：擋掉太長、貼標籤、不是中文的內容', () => {
  const ok = { summary: '這週你心裡的天氣，從週一的「下雨」，走到週六的「晴天」。你注意到了小晴。', share: '這週我學會替自己的心情取名字。' };
  assert.ok(checkSummary(ok, 'zh'));
  assert.ok(!checkSummary({ ...ok, summary: ok.summary + '你有點冷漠。' }, 'zh'));
  assert.ok(!checkSummary({ ...ok, summary: '字'.repeat(300) }, 'zh'));
  assert.ok(!checkSummary({ ...ok, summary: 'This is not Chinese at all, but long enough.' }, 'zh'));
  assert.ok(!checkSummary({ summary: ok.summary }, 'zh'));
  assert.ok(!checkSummary(ok, 'fr'));
  assert.ok(!checkSummary({ ...ok, summary: ok.summary + '他們罵你白痴。' }, 'zh'));
  assert.ok(!checkSummary({ ...ok, share: '我不想再當怪胎。' }, 'zh'));
  const en = { summary: 'This week the weather in your heart went from rain to sun. You noticed Lily.', share: 'I learned to name my feelings.' };
  assert.ok(checkSummary(en, 'en'));
  assert.ok(!checkSummary({ ...en, summary: en.summary + ' They called you stupid.' }, 'en'));
  // 「這不是你的錯」是遊戲最重要的一句話，不能被擋
  assert.ok(checkSummary({ ...ok, summary: ok.summary + '這不是你的錯。' }, 'zh'));
  assert.ok(checkSummary({ ...en, summary: en.summary + ' It is not your fault.' }, 'en'));
  assert.ok(!checkSummary({ ...ok, summary: ok.summary + '他也有他的苦衷。' }, 'zh'));
  assert.ok(!checkSummary({ ...ok, summary: ok.summary + '可以加我的 LINE。' }, 'zh'));
});

// AI 常會引用劇本裡的句子：劇本本身不能有禁用字，不然正常的總結會被誤擋
test('禁用字不會擋到劇本裡的句子', () => {
  const texts = [];
  const collect = (v) => {
    if (typeof v === 'string') texts.push(v);
    else if (Array.isArray(v)) v.forEach(collect);
    else if (v && typeof v === 'object') Object.values(v).forEach(collect);
  };
  collect(STORIES);
  const zh = texts.join('\n');
  const en = Object.values(STORY_EN).join('\n').toLowerCase();
  // 例外：劇本裡欺負人的台詞（freak、weak）、自貶的選項（dumb）、心裡怕的話（沒用、useless）、求助專線的說明（hurt yourself）
  // AI 照抄這些話被擋掉是對的，改用程式組的總結就好
  const allowed = ['<', '沒用', 'weak', 'useless', 'dumb', 'freak', 'hurt yourself'];
  const hits = [...BANNED.zh.filter((w) => zh.includes(w)), ...BANNED.en.filter((w) => en.includes(w))]
    .filter((w) => !allowed.includes(w));
  assert.deepEqual(hits, []);
});

// 後端也檢查一次，兩份清單要一樣
test('禁用字：前端和後端的清單一樣', () => {
  const py = readFileSync(new URL('../../backend/app.py', import.meta.url), 'utf8');
  const block = py.slice(py.indexOf('BANNED = {'), py.indexOf('}', py.indexOf('BANNED = {')));
  const list = (lang) => {
    const part = block.slice(block.indexOf(`"${lang}":`)).split(']')[0];
    return [...part.matchAll(/"([^"]+)"/g)].map((m) => m[1]).slice(1);
  };
  assert.deepEqual(list('zh'), BANNED.zh);
  assert.deepEqual(list('en'), BANNED.en);
});
