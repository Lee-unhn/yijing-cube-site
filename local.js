// 免費版（2026-11-30 Lee：「這一版還不夠成熟可以用免費的方式」）：不需要伺服器，全部在瀏覽器裡做。
// - 處境判斷：照問句裡的字判斷（取代本機 AI）；準確度用 Lee 標過的題目量（tests/local.test.js）。
// - 組解讀：跟 server/reading.py 的 plan()＋compose() 同一套（單元測試逐一比對伺服器輸出）。
// - 問事不離開瀏覽器；沒有語音。
(function (root) {
  "use strict";
  const Yi = root.Yi || (typeof require !== "undefined" ? require("./yi.js") : null);

  // ---------- 處境判斷（規則）：依 server/reading.py STATE_SYSTEM 的定義，用問句裡的字判斷 ----------
  // 調規則只用第一組題目（tests/p3_questions.json），第二組（p3_questions_v2.json）只拿來量，不看著改
  const STAGE_RULES = [
    ["closing", /只剩|收尾|善後|快結束|快完成|結束了|做完了|口試完|已經完成|最後一步/, "事情快結束了，在收尾"],
    ["choice", /還是|哪個|哪一個|選哪|或者|二選一|兩個.{0,6}(機會|選擇|方案|工作|人)/, "眼前有兩條以上的路要選"],
    ["stuck", /一直|都沒|還沒有|沒消息|做不出|延畢|卡住|卡在|推不動|沒辦法|套牢|不管|拖了|好久|沒進展|沒回/, "做了或等了一段時間，推不動"],
    ["idea", /想|打算|準備|要不要|該不該|可不可以|適不適合|能不能/, "還沒開始，只是有這個想法"],
    ["progress", /目前|正在|最近|已經|開始了|上個月|進行|同居|這陣子|念得|做得/, "已經在做，還在走"],
  ];
  const OTHER = /他|她|對方|老闆|主管|公司|人資|朋友|男友|女友|老公|老婆|先生|太太|婆婆|公公|同事|家人|媽|爸|前任|客戶|室友|伴侶|另一半|孩子|小孩/;
  const ENV = /景氣|颱風|天氣|時機|政策|市場|疫情|環境|城市|專案|數據|實驗|收成|房價|利率|考試|制度/;
  const DECIDE = /要不要|該不該|想|還是|選|我該|我要|可不可以|適不適合/;
  function judgeLocal(question) {
    const q = String(question || "");
    const hit = STAGE_RULES.find(([, re]) => re.test(q));
    const stage = hit ? hit[0] : "idea";
    const stageWhy = hit ? `從「${q.match(hit[1])[0]}」判斷：${hit[2]}` : "沒有明顯線索，先當成剛起念";
    // 主導權：自己在做決定時看自己；否則有提到別人看對方；有提到大環境看環境
    const control = DECIDE.test(q) ? "self" : OTHER.test(q) ? "other" : ENV.test(q) ? "env" : "self";
    const topic = q.replace(/[\s？?！!。．…]+$/u, "").slice(0, 24) || null;
    return { stage, control, why: stageWhy.slice(0, 40), topic };
  }

  // ---------- 組解讀：與 server/reading.py 的 plan()、compose() 相同 ----------
  const CONTROL_LINE = { self: "這件事主要看你自己怎麼做。", other: "這件事有很大一部分要看對方。", env: "這件事有很大一部分要看外在的條件和時機。" };
  function plan(values, D, LIB) {
    const lines = values.map((v) => ({ value: v, yang: v === 7 || v === 9, moving: v === 6 || v === 9 }));
    const H = {}; D.hexagrams.forEach((h) => (H[Yi.toIndex(h.bits)] = h));
    const benBits = lines.map((l) => (l.yang ? 1 : 0)), zhiBits = benBits.map((b, i) => (lines[i].moving ? 1 - b : b));
    const ben = H[Yi.toIndex(benBits)], zhi = H[Yi.toIndex(zhiBits)];
    const p = Yi.readingRule(lines).primary;
    const slots = [["現況", ben, 0]];
    if (p.part === "line") { const src = p.hex === "ben" ? ben : zhi; p.lines.forEach((i) => slots.push(["轉折", src, i + 1])); }
    else if (p.part === "extra") slots.push(["轉折", ben, 7]);
    if (zhi.number !== ben.number) slots.push(["走向", zhi, 0]);
    const parts = slots.map(([role, h, pos]) => {
      const [label, original] = pos === 0 ? ["卦辭", h.judgment] : pos === 7 ? [h.extra.label, h.extra.text] : [h.lines[pos - 1].label, h.lines[pos - 1].text];
      const lib = LIB[String(h.number)], sec = lib ? lib.sections.find((s) => s.id === `${h.number}-${pos}`) || null : null;
      const head = lib ? lib.sections.find((s) => s.id === `${h.number}-0`) : null;
      return { role, hex: h.number, name: h.name, label, original, in_library: !!sec, section: sec, structure: head && head.structure,
        missing_note: sec ? null : `內容庫尚未收錄（第 ${h.number} 卦 ${h.name}），這部分只顯示原文。` };
    });
    const order = parts.filter((x) => x.role === "轉折");
    if (p.part === "judgment" && p.hex === "zhi") order.push(...parts.filter((x) => x.role === "走向"));
    order.push(...parts.filter((x) => x.role === "現況"), ...parts);
    const main = order.find((x) => x.in_library) || null;
    return { ben: ben.number, zhi: zhi.number, parts, main, coverage: !main ? "none" : parts.every((x) => x.in_library) ? "full" : "partial" };
  }
  function compose(pl, stage, control, category, topic) {
    const main = pl.main;
    topic = topic || `${category || "這件"}的事`;
    const headline = `針對你想問的「${topic}」這類問題，這卦顯示的是：${main.section.theme}。`;
    const parts = pl.parts.map((x) => {
      const o = { role: x.role, hex: x.hex, name: x.name, label: x.label, original: x.original, in_library: x.in_library, missing_note: x.missing_note,
        text: x.in_library ? x.section.stages[stage] : null, main: x === main };
      if (x.in_library) for (const k of ["verdict", "why", "image"]) if (x.section[k]) o[k] = x.section[k];
      if (x.structure) o.structure = x.structure;
      return o;
    });
    return { headline, control_line: CONTROL_LINE[control], link: null, parts, stage, control, ben: pl.ben, zhi: pl.zhi, coverage: pl.coverage };
  }
  // 跟伺服器 /api/reading 回傳一樣的形狀，畫面不用分兩套
  function readingLocal(values, stage, control, category, topic, D, LIB) {
    const pl = plan(values, D, LIB);
    if (pl.coverage === "none") return { ok: true, ai: "skip", coverage: "none", message: "這一卦內容庫尚未收錄，所以只顯示原文，不做解讀。" };
    return { ok: true, ai: "yes", coverage: pl.coverage, reading: compose(pl, stage, control, category, topic),
      voice: { available: false, message: "免費版沒有語音，只顯示文字。" } };
  }

  const api = { judgeLocal, readingLocal, plan, compose, STAGE_RULES };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.YiLocal = api;
})(typeof window !== "undefined" ? window : globalThis);
