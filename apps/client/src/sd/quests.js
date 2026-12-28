// 첫걸음 퀘스트: 처음 온 사람이 공원의 놀거리를 한 번씩 해 보게 안내한다.
// 안내는 게임 화면 속 노란 ! 표시(동물·트럭·벤치·놀이마당·대여소…)와 반짝이는 버튼으로 (main.js), 자세한 카드는 🌱 버튼으로 폈다 접었다.
// 기록은 이 브라우저(localStorage)에만 남는다 — 같은 브라우저로 다시 들어오면 이어서 한다.
// 완료 판정은 main.js 가 서버 상태·화면 동작을 보고 mark(id) 로 알려 준다 (여기는 목록·카드·저장만)

export const QUEST_CHAPTERS = [
  { n: 1, title: "공원에 오신 걸 환영해요" },
  { n: 2, title: "간식 트럭" },
  { n: 3, title: "공원 친구들" },
  { n: 4, title: "설원 놀이마당" },
  { n: 5, title: "얼음 호수" },
];

/** go: 카드의 📍 버튼이 하는 일 (main.js 가 처리), goLabel: 버튼 글자 */
export const QUESTS = [
  { id: "emote", ch: 1, icon: "👋", title: "이모티콘으로 인사하기", hint: "반짝이는 이모티콘 버튼을 눌러 아무거나 골라요", go: "emote", goLabel: "열기" },
  { id: "look", ch: 1, icon: "🗺️", title: "지도 열어 보기", hint: "반짝이는 작은 지도를 눌러 공원 전체를 봐요", go: "map", goLabel: "열기" },
  { id: "seatEat", ch: 2, icon: "🍢", title: "벤치에 앉아 간식 먹기", hint: "! 가 있는 트럭에서 간식을 사서 벤치에 앉아 먹어요", go: "seatEat", goLabel: "가기" },
  { id: "pet", ch: 3, icon: "🐾", title: "동물 친구 쓰다듬기", hint: "머리 위에 ! 가 있는 고양이나 강아지를 쓰다듬어요. 낯을 가리면 다시 천천히!", go: "animal", goLabel: "가기" },
  { id: "dex", ch: 3, icon: "📖", title: "도감 열어 보기", hint: "반짝이는 📖 도감에 쓰다듬은 친구가 모여요", go: "dex", goLabel: "열기" },
  { id: "treat", ch: 3, icon: "🍞", title: "동물에게 간식 나눠 주기", hint: "붕어빵·호떡처럼 먹을 간식을 든 채로 동물을 쓰다듬으면 한 조각 나눠 줘요", go: "treat", goLabel: "가기" },
  { id: "catdog", ch: 3, icon: "🐱", title: "고양이도, 강아지도 만나기", hint: "고양이 한 마리, 강아지 한 마리를 모두 쓰다듬어요", go: "catdog", goLabel: "가기" },
  { id: "scoop", ch: 4, icon: "❄️", title: "눈 뭉치기", hint: "! 가 있는 Play ground 에 들어가 빈손으로 ❄️ 눈 뭉치기", go: "snow", goLabel: "가기" },
  { id: "throw", ch: 4, icon: "☃️", title: "눈덩이 던지기", hint: "눈덩이를 들고 던지기 — 끌면 조준할 수 있어요", go: "snow", goLabel: "가기" },
  { id: "duck", ch: 4, icon: "🦆", title: "눈오리 찍기", hint: "! 가 있는 집게를 주워 🦆 눈오리 찍기", go: "tongs", goLabel: "가기" },
  { id: "snowman", ch: 4, icon: "⛄", title: "눈사람 만들기", hint: "눈덩이를 내려놓고 굴려 크게 → 들어서 다른 눈덩이 위에 올리기", go: "snow", goLabel: "가기" },
  { id: "sled", ch: 5, icon: "🛷", title: "썰매 타기", hint: "! 가 있는 썰매 대여소에서 빌려 얼음 위를 밀고 가요", go: "rental", goLabel: "가기" },
  { id: "race", ch: 5, icon: "🏁", title: "레이스 완주하기", hint: "대여소의 🏁 레이스로 호수를 한 바퀴!", go: "rental", goLabel: "가기" },
  { id: "rank", ch: 5, icon: "🏆", title: "랭킹 게시판 보기", hint: "대여소 앞 ! 가 있는 나무 게시판에서 🏆 랭킹", go: "rank", goLabel: "가기" },
];

const KEY = "parkQuests";

/**
 * @param {object} o
 * @param {(id: string) => HTMLElement} o.$
 * @param {(text: string, ms?: number) => void} o.toast
 * @param {() => void} o.sound 완료 효과음
 * @param {(go: string) => void} o.go 📍 버튼
 * @param {(id: string) => void} o.fx 완료 효과 (그 자리에서)
 * @param {() => boolean} o.ticketReady 보상(1일 단짝권)을 아직 안 썼는지 (서버가 알려 준 값)
 * @param {() => void} o.openTicket 단짝권 쓰기 창
 * @param {(q: object) => string} [o.hintOf] 그때그때 달라지는 안내 (없으면 q.hint)
 */
export function createQuests(o) {
  const { $ } = o;
  // folded: 카드를 접음 (화면에는 ! 표시와 반짝이는 버튼만). 저장된 값이 없으면 좁은 화면(휴대폰)은 접어서 시작
  const st = { done: new Set(), folded: matchMedia("(max-width: 560px)").matches, graduated: false };
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || "null");
    if (s && Array.isArray(s.done)) for (const id of s.done) if (QUESTS.some((q) => q.id === id)) st.done.add(id);
    if (s) { st.graduated = !!s.graduated; if (typeof s.folded === "boolean") st.folded = s.folded; }
  } catch {}
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify({ done: [...st.done], folded: st.folded, graduated: st.graduated })); } catch {} };
  const current = () => QUESTS.find((q) => !st.done.has(q.id)) ?? null;
  const allDone = () => st.done.size >= QUESTS.length;
  let active = false, shownId = "", shownHint = "", gradPending = false, btnSig = "";

  const card = $("quest"), list = $("questList"), btn = $("questBtn");
  function renderBtn() {
    // 졸업 전: 🌱 n/14 (누르면 카드 폈다 접기). 졸업 뒤: 단짝권을 아직 안 썼으면 💝 (누르면 쓰기), 썼으면 숨김
    const ticket = st.graduated && o.ticketReady();
    const sig = `${active}|${st.graduated}|${ticket}|${st.done.size}|${st.folded}`;
    if (sig === btnSig) return; btnSig = sig;
    btn.classList.toggle("hidden", !active || (st.graduated && !ticket));
    btn.classList.toggle("open", !st.graduated && !st.folded);
    btn.classList.toggle("ticket", ticket);
    btn.querySelector(".qlbl").textContent = ticket ? "단짝권" : `${st.done.size}/${QUESTS.length}`;
    btn.firstChild.textContent = ticket ? "💝 " : "🌱 ";
    btn.setAttribute("aria-label", ticket ? "1일 단짝권 쓰기" : st.folded ? "퀘스트 자세히 보기" : "퀘스트 접기");
  }
  function render() {
    renderBtn();
    const q = current();
    card.classList.toggle("hidden", !active || st.folded || st.graduated || !q || !list.classList.contains("hidden"));
    if (!q) return;
    const hint = (o.hintOf?.(q) ?? q.hint) || q.hint;
    if (q.id === shownId && hint === shownHint) return;
    shownId = q.id; shownHint = hint;
    const ch = QUEST_CHAPTERS.find((c) => c.n === q.ch);
    card.querySelector(".qh").textContent = `🌱 첫걸음 ${st.done.size}/${QUESTS.length} · ${ch.n}장 ${ch.title}`;
    card.querySelector(".qt").textContent = `${q.icon} ${q.title}`;
    card.querySelector(".qd").textContent = hint;
    card.querySelector(".qgo").textContent = `📍 ${q.goLabel}`;
  }
  function renderList() {
    const body = list.querySelector(".qlist"); body.replaceChildren();
    for (const ch of QUEST_CHAPTERS) {
      const qs = QUESTS.filter((q) => q.ch === ch.n), n = qs.filter((q) => st.done.has(q.id)).length;
      const h = document.createElement("h4"); h.textContent = `${n === qs.length ? "🏅" : "📜"} ${ch.n}장 ${ch.title} (${n}/${qs.length})`; body.append(h);
      const ul = document.createElement("ul");
      for (const q of qs) {
        const li = document.createElement("li"), done = st.done.has(q.id);
        li.className = done ? "done" : q === current() ? "now" : "";
        li.innerHTML = `<span>${done ? "✅" : q.icon}</span><span><b></b><small></small></span>`;
        li.querySelector("b").textContent = q.title; li.querySelector("small").textContent = done ? "완료!" : q.hint;
        ul.append(li);
      }
      body.append(ul);
    }
    $("questCount").textContent = `${st.done.size}/${QUESTS.length}`;
  }
  // 전체 목록을 보는 동안은 간단한 카드(접기 버튼 포함)를 숨긴다
  function openList() { renderList(); list.classList.remove("hidden"); render(); }
  function closeList() { list.classList.add("hidden"); render(); }
  function graduate() {
    st.graduated = true; save(); render();
    $("toast").classList.add("off");
    $("questDone").classList.remove("hidden");
  }
  const fold = (on) => { st.folded = on; save(); shownId = ""; render(); };

  card.querySelector(".qgo").onclick = (e) => { e.stopPropagation(); const q = current(); if (q) o.go(q.go); };
  card.querySelector(".qfold").onclick = (e) => { e.stopPropagation(); fold(true); };
  card.onclick = openList;
  btn.onclick = () => { if (st.graduated) { if (o.ticketReady()) o.openTicket(); return; } fold(!st.folded); };
  $("questListClose").onclick = closeList;
  list.addEventListener("click", (e) => { if (e.target === list) closeList(); });
  $("questDoneLater").onclick = () => $("questDone").classList.add("hidden");
  $("questDoneUse").onclick = () => { $("questDone").classList.add("hidden"); o.openTicket(); };

  return {
    /** 공원에 들어와 있고 다른 안내 창이 없을 때만 카드·! 표시를 보인다 */
    setActive(on) { if (on === active) return; active = on; shownId = ""; btnSig = ""; render(); },
    get active() { return active && !st.graduated; },
    has: (id) => st.done.has(id),
    /** 아직 안 한 퀘스트 id (! 표시·반짝임용) */
    pending: () => (st.graduated ? [] : QUESTS.filter((q) => !st.done.has(q.id)).map((q) => q.id)),
    /** 안내가 그때그때 바뀌는 퀘스트(간식 먹기)·단짝권 상태를 위해 매 프레임 불러도 된다 (바뀔 때만 다시 그림) */
    refresh: render,
    mark(id) {
      if (st.done.has(id) || !QUESTS.some((q) => q.id === id) || st.graduated) return;
      const q = QUESTS.find((x) => x.id === id);
      st.done.add(id); save(); shownId = "";
      if (!active) return;
      o.sound(); o.fx(id); o.toast(`✅ 퀘스트 완료! ${q.icon} ${q.title}`, 2600);
      const chDone = QUESTS.filter((x) => x.ch === q.ch).every((x) => st.done.has(x.id));
      if (allDone()) { gradPending = true; setTimeout(graduate, 1800); }
      else if (chDone) setTimeout(() => o.toast(`🏅 ${q.ch}장 「${QUEST_CHAPTERS[q.ch - 1].title}」 완료!`, 2600), 2700);
      render(); if (!list.classList.contains("hidden")) renderList();
    },
    /** 들어올 때 이미 다 했는데 졸업 화면을 못 본 경우 */
    checkGraduate() { if (active && allDone() && !st.graduated && !gradPending) graduate(); },
    /** 개발용: 처음부터 */
    reset() { st.done.clear(); st.graduated = false; gradPending = false; save(); shownId = ""; btnSig = ""; render(); },
  };
}
