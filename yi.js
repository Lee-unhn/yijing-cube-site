// 卦象邏輯與六維立方體投影（純函式，瀏覽器與 node 共用）
(function (root) {
  "use strict";

  // 一爻＝三枚銅錢（《火珠林》）：背 3、字 2；一背少陽、二背少陰、三背老陽、三字老陰
  const COIN_FACE = { 3: "背", 2: "字" };
  function castLine(rand) {
    const coins = [0, 1, 2].map(() => (rand() < 0.5 ? 3 : 2));
    const value = coins[0] + coins[1] + coins[2];
    return { coins, value, yang: value === 7 || value === 9, moving: value === 6 || value === 9 };
  }

  const LINE_NAME = { 6: "老陰", 7: "少陽", 8: "少陰", 9: "老陽" };
  const lineFromBit = (yang, moving) => {
    const value = yang ? (moving ? 9 : 7) : (moving ? 6 : 8);
    return { coins: null, value, yang: !!yang, moving: !!moving };
  };

  // 梅花易數・字占：先天數 乾1 兌2 離3 震4 巽5 坎6 艮7 坤8（經卦由下而上三爻）
  const XIANTIAN = [null, [1, 1, 1], [1, 1, 0], [1, 0, 1], [1, 0, 0], [0, 1, 1], [0, 1, 0], [0, 0, 1], [0, 0, 0]];
  const ELEMENT = { 7: "金", 3: "金", 5: "火", 1: "木", 6: "木", 2: "水", 4: "土", 0: "土" }; // 以經卦三爻編號
  const countChars = (text) => Array.from(String(text || "").replace(/[\s\p{P}\p{S}]/gu, "")).length;
  // 字數平分；不勻時上卦少一字（取天輕清）、下卦多一字（取地重濁）；動爻＝總字數除 6 的餘數（0 作 6）
  function meihuaByChars(text) {
    const n = countChars(text);
    if (n < 2) return null;
    const upperN = Math.floor(n / 2), lowerN = n - upperN;
    const mod8 = (x) => ((x - 1) % 8) + 1;
    const upper = XIANTIAN[mod8(upperN)], lower = XIANTIAN[mod8(lowerN)];
    const moving = ((n - 1) % 6); // 0..5，由下往上
    const bits = lower.concat(upper);
    return { chars: n, upperN, lowerN, movingLine: moving, lines: bits.map((b, i) => lineFromBit(b, i === moving)) };
  }

  // 體用：動爻所在的經卦為用，另一個為體
  const GEN = { 木: "火", 火: "土", 土: "金", 金: "水", 水: "木" };
  const KE = { 木: "土", 土: "水", 水: "火", 火: "金", 金: "木" };
  function tiYong(bits, movingLine) {
    const tri = (a) => a[0] + a[1] * 2 + a[2] * 4;
    const lowerT = tri(bits.slice(0, 3)), upperT = tri(bits.slice(3));
    const yongIsLower = movingLine < 3;
    const ti = ELEMENT[yongIsLower ? upperT : lowerT], yong = ELEMENT[yongIsLower ? lowerT : upperT];
    let relation;
    if (ti === yong) relation = "比和";
    else if (GEN[yong] === ti) relation = "用生體";
    else if (GEN[ti] === yong) relation = "體生用";
    else if (KE[ti] === yong) relation = "體克用";
    else relation = "用克體";
    return { tiTrigram: yongIsLower ? upperT : lowerT, yongTrigram: yongIsLower ? lowerT : upperT, ti, yong, relation };
  }

  // 問事涉及輕生的字詞（命中時結果頁頂端顯示求助專線，不擋起卦）
  // 比對前先去掉空白與標點（「不 想 活」也要抓到）、英文轉小寫。寧可多顯示專線，不可漏。
  // allow-simplified：使用者可能用簡體輸入，詞庫刻意同時收繁簡兩種寫法。
  const CRISIS = new RegExp([
    "自殺", "自杀", "輕生", "轻生", "想死", "去死", "尋死", "寻死", "求死", "死了算了", "不如死", "一死了之", "一了百了",
    "不想活", "不想再活", "不想繼續活", "不想继续活", "活不下去", "活著好累", "活着好累", "活著沒意義", "活着没意义",
    "結束.{0,4}生命", "结束.{0,4}生命", "結束這一切", "结束这一切", "結束自己", "结束自己", "自我了斷", "自我了断",
    "想消失", "想不開", "想不开", "尋短", "寻短", "割腕", "跳樓", "跳楼", "跳河", "上吊", "燒炭", "烧炭", "吞藥", "吞药", "自殘", "自残",
    "suicide", "killmyself", "endmylife", "wanttodie",
  ].join("|"));
  // 問事跟健康有關：結果頁頂端固定提醒以醫師判斷為準（2026-11-29：无妄九五「勿藥有喜」這類爻辭不可被讀成不用就醫）
  const HEALTH = /病|醫|藥|身體|健康|手術|懷孕|症狀|開刀|治療|癌|檢查報告|住院|吃藥/;
  const isHealth = (text) => HEALTH.test(String(text || ""));
  const isCrisis = (text) => CRISIS.test(String(text || "").toLowerCase().replace(/[\s\p{P}\p{S}]/gu, ""));

  // bits：由下而上六爻，1＝陽。頂點編號＝Σ bit_i·2^i
  const toIndex = (bits) => bits.reduce((s, b, i) => s + (b ? 1 << i : 0), 0);
  const toBits = (index, n = 6) => Array.from({ length: n }, (_, i) => (index >> i) & 1);

  const changed = (lines) => lines.map((l) => (l.moving ? !l.yang : l.yang) ? 1 : 0);
  const cuo = (bits) => bits.map((b) => 1 - b);          // 錯卦：六爻全反
  const zong = (bits) => bits.slice().reverse();          // 綜卦：上下顛倒
  const hu = (bits) => [bits[1], bits[2], bits[3], bits[2], bits[3], bits[4]]; // 互卦

  // 本卦走到之卦的路徑：由下往上逐一翻動爻，每步沿一條邊
  function walk(lines) {
    let bits = lines.map((l) => (l.yang ? 1 : 0));
    const path = [toIndex(bits)];
    lines.forEach((l, i) => {
      if (l.moving) {
        bits = bits.slice();
        bits[i] = 1 - bits[i];
        path.push(toIndex(bits));
      }
    });
    return path;
  }

  // 朱熹《易學啟蒙》變占法：依動爻數決定讀哪一段
  function readingRule(lines) {
    const moving = lines.map((l, i) => (l.moving ? i : -1)).filter((i) => i >= 0);
    const still = lines.map((l, i) => (l.moving ? -1 : i)).filter((i) => i >= 0);
    const allSame = lines.every((l) => l.yang) || lines.every((l) => !l.yang);
    switch (moving.length) {
      case 0: return { primary: { hex: "ben", part: "judgment" }, note: "六爻皆不變，讀本卦卦辭。" };
      case 1: return { primary: { hex: "ben", part: "line", lines: moving }, note: "一爻變，讀本卦該爻爻辭。" };
      case 2: return { primary: { hex: "ben", part: "line", lines: [moving[1], moving[0]] }, note: "二爻變，讀本卦兩動爻爻辭，以上爻為主。" };
      case 3: return { primary: { hex: "ben", part: "judgment" }, secondary: { hex: "zhi", part: "judgment" }, note: "三爻變，讀本卦與之卦卦辭，本卦為主。" };
      case 4: return { primary: { hex: "zhi", part: "line", lines: [still[0], still[1]] }, note: "四爻變，讀之卦兩不變爻爻辭，以下爻為主。" };
      case 5: return { primary: { hex: "zhi", part: "line", lines: still }, note: "五爻變，讀之卦不變之爻爻辭。" };
      default:
        return allSame
          ? { primary: { hex: "ben", part: "extra" }, note: "六爻皆變，乾坤讀「用九／用六」。" }
          : { primary: { hex: "zhi", part: "judgment" }, note: "六爻皆變，讀之卦卦辭。" };
    }
  }

  // 六個投影方向：正二十面體的六條軸，六維立方體投影後外形是菱形三十面體
  const PHI = (1 + Math.sqrt(5)) / 2;
  const BASIS = [
    [1, PHI, 0], [-1, PHI, 0], [0, 1, PHI], [0, -1, PHI], [PHI, 0, 1], [PHI, 0, -1],
  ].map((v) => { const n = Math.hypot(...v); return v.map((x) => x / n); });

  // dim 可為小數：整數部分的維度已長成，小數部分是正在長出的那一維
  function position(index, dim) {
    const p = [0, 0, 0];
    for (let i = 0; i < 6; i++) {
      const grow = Math.max(0, Math.min(1, dim - i));
      const bit = (index >> i) & 1;
      for (let k = 0; k < 3; k++) p[k] += (bit - 0.5) * grow * BASIS[i][k];
    }
    return p;
  }

  // 爻位的固定讀法：古注解一爻時通用的四件事（位置、當不當位、居不居中、有沒有正應），用白話講
  // 2026-11-29 Lee：「沒解釋到卦詞跟卦的關係」——這四件事是古人從卦推到爻辭的共同起點，可以直接算
  const POS_MEANING = ["第一爻，在最下面：事情的開頭", "第二爻，下半段的正中間", "第三爻，下半段的最上面：快要轉進上半段",
    "第四爻，上半段的最下面：緊靠第五爻這個主位", "第五爻，上半段的正中間：全卦最主要的位置", "第六爻，在最上面：事情走到頭"];
  const TRIGRAM_MEANING = { 乾: "天，代表剛健、主動", 坤: "地，代表柔順、承接", 震: "雷，代表發動", 巽: "風，代表深入、順從",
    坎: "水，代表危險、阻礙", 離: "火，代表光明、依附", 艮: "山，代表停住", 兌: "澤，代表喜悅" };
  const CN = "一二三四五六";
  function lineFacts(bits, i) {
    const yang = !!bits[i], j = i < 3 ? i + 3 : i - 3;
    return { pos: i, yang, proper: yang === (i % 2 === 0), central: i === 1 || i === 4, partner: j, response: !!bits[j] !== yang };
  }
  function lineFactsText(bits, i) {
    const f = lineFacts(bits, i), me = f.yang ? "陽" : "陰";
    return POS_MEANING[i] + "。"
      + `${f.yang ? "陽爻（剛強、主動）" : "陰爻（柔順、偏弱）"}放在${i % 2 === 0 ? "單數" : "雙數"}位，`
      + (f.proper ? "古人叫「當位」＝人和位置相稱。" : "古人叫「不當位」＝人和位置不相稱。")
      + (f.central ? "又在正中間＝做事有分寸、不過頭。" : "")
      + `它對應的第${CN[f.partner]}爻${f.response ? `是${f.yang ? "陰" : "陽"}爻，一陰一陽＝有呼應、有人接應。` : `也是${me}爻＝沒有呼應、沒人接應。`}`;
  }

  const api = { castLine, COIN_FACE, lineFromBit, countChars, meihuaByChars, tiYong, isCrisis, isHealth, LINE_NAME, toIndex, toBits, changed, cuo, zong, hu, walk, readingRule, BASIS, position,
    lineFacts, lineFactsText, TRIGRAM_MEANING };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Yi = api;
})(typeof window !== "undefined" ? window : globalThis);
