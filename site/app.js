const DEFAULT_TPL =
`السلام عليكم، أنا يوسف، مطور مواقع وبدرس في TU Darmstadt في ألمانيا 👋
حضرتك صاحب {name}؟ لاحظت إن مالكوش موقع إلكتروني، وده معناه إن ناس كتير بتدور على {type} في {area} على جوجل ومش بتوصلكم.
أقدر أعملكم موقع بسيط واحترافي بسعر مناسب جداً، وأعملكم نموذج مجاني تشوفوه الأول. تحب أبعتهولك؟`;

const PAGE = 60;
const $ = (id) => document.getElementById(id);
const store = {
  get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set: (k, v) => localStorage.setItem(k, JSON.stringify(v)),
};

let leads = [];
let filtered = [];
let shown = 0;
let crm = store.get("crm", {});          // id -> {s: status, n: note}
let tpl = store.get("tpl", DEFAULT_TPL);
const weekAgo = new Date(Date.now() - 7 * 864e5).toISOString().slice(0, 10);

const filterIds = ["q", "gov", "cat", "status", "sort", "wa"];
const state = Object.assign({ wa: true, sort: "score" }, store.get("filters", {}));

function mobile(l) { return l.phones.find((p) => p.mobile); }
function statusOf(l) { return crm[l.id]?.s || "new"; }

const TYPE_AR = {
  restaurant: "مطعم", cafe: "كافيه", "fast food": "أكل", "ice cream": "آيس كريم", bakery: "مخبز", pastry: "حلواني",
  confectionery: "حلويات", coffee: "قهوة", clinic: "عيادة", dentist: "دكتور أسنان", doctors: "دكتور", doctor: "دكتور",
  pharmacy: "صيدلية", veterinary: "دكتور بيطري", laboratory: "معمل تحاليل", optician: "نظارات", hairdresser: "كوافير",
  beauty: "بيوتي سنتر", cosmetics: "مستحضرات تجميل", perfumery: "برفانات", "fitness centre": "جيم", "sports centre": "نادي رياضي",
  spa: "سبا", school: "مدرسة", kindergarten: "حضانة", "language school": "كورسات لغة", "driving school": "مدرسة سواقة",
  training: "كورسات", clothes: "هدوم", shoes: "أحذية", jewelry: "مجوهرات", furniture: "أثاث", electronics: "إلكترونيات",
  "mobile phone": "موبايلات", computer: "كمبيوتر", florist: "ورد", pet: "مستلزمات حيوانات", "car repair": "صيانة عربيات",
  laundry: "مغسلة", "dry cleaning": "دراي كلين", tailor: "ترزي", photographer: "مصور", "travel agency": "شركة سياحة",
  lawyer: "محامي", accountant: "محاسب", "estate agent": "عقارات", hotel: "فندق", "guest house": "بيت ضيافة", "car wash": "غسيل عربيات",
};

const GOV_AR = {
  Cairo: "القاهرة", Giza: "الجيزة", Alexandria: "إسكندرية", Qalyubia: "القليوبية", Dakahlia: "الدقهلية",
  Sharqia: "الشرقية", Gharbia: "الغربية", "Port Said": "بورسعيد", Ismailia: "الإسماعيلية", Suez: "السويس",
  "Red Sea": "البحر الأحمر", "South Sinai": "جنوب سيناء", Luxor: "الأقصر", Aswan: "أسوان",
};

// Common English area names in the data → Arabic. Keys are lowercase letters/digits only.
const AREA_AR = {
  cairo: "القاهرة", giza: "الجيزة", alexandria: "إسكندرية", hurghada: "الغردقة", hurgada: "الغردقة",
  elgouna: "الجونة", fanadirmarina: "الفنادير", makadibay: "مكادي", sharmelsheikh: "شرم الشيخ",
  sharmashsheikh: "شرم الشيخ", sharmalsheikh: "شرم الشيخ", dahab: "دهب", luxor: "الأقصر", aswan: "أسوان",
  mansoura: "المنصورة", "6thofoctober": "6 أكتوبر", "6thpfoctober": "6 أكتوبر", "6october": "6 أكتوبر",
  sheikhzayed: "الشيخ زايد", ismailia: "الإسماعيلية", ismialia: "الإسماعيلية", portsaid: "بورسعيد",
  suez: "السويس", nasrcity: "مدينة نصر", dokki: "الدقي", banha: "بنها", haram: "الهرم",
  heliopolis: "مصر الجديدة", newcairo: "التجمع", fifthsettlementnewcairo: "التجمع الخامس",
  newcairo1cairogovernorate: "القاهرة الجديدة", sahlhashish: "سهل حشيش", maadi: "المعادي", zamalek: "الزمالك",
  mohandessin: "المهندسين", tanta: "طنطا", zagazig: "الزقازيق",
};

function areaAr(l) {
  const a = (l.area || "").trim();
  if (/[؀-ۿ]/.test(a)) return a;                        // already Arabic
  const key = a.toLowerCase().replace(/[^a-z0-9]/g, "");
  return AREA_AR[key] || GOV_AR[l.gov] || l.gov;                  // else fall back to governorate
}

function message(l) {
  const area = areaAr(l);
  const type = TYPE_AR[l.type] || l.type || "خدمات زيكم";
  return tpl.replaceAll("{name}", l.name).replaceAll("{area}", area).replaceAll("{type}", type);
}

function fillSelect(sel, counts) {
  Object.entries(counts).sort((a, b) => b[1] - a[1]).forEach(([k, n]) => {
    sel.append(new Option(`${k} (${n})`, k));
  });
}

function stat(n, label) {
  return `<div class="stat"><b>${n.toLocaleString()}</b><span>${label}</span></div>`;
}

async function init() {
  const [data, meta] = await Promise.all([
    fetch("data/leads.json", { cache: "no-cache" }).then((r) => r.json()),
    fetch("data/meta.json", { cache: "no-cache" }).then((r) => r.json()).catch(() => ({})),
  ]);
  leads = data;
  const contacted = Object.values(crm).filter((c) => c.s && c.s !== "new").length;
  const updated = meta.updated ? new Date(meta.updated).toLocaleDateString(undefined, { day: "numeric", month: "short" }) : "–";
  $("stats").innerHTML =
    stat(leads.length, "leads") +
    stat(leads.filter(mobile).length, "on WhatsApp") +
    stat(leads.filter((l) => l.first_seen >= weekAgo).length, "new this week") +
    stat(contacted, "you contacted") +
    `<div class="stat"><b>${updated}</b><span>last update</span></div>`;

  const count = (key) => leads.reduce((m, l) => ((m[l[key]] = (m[l[key]] || 0) + 1), m), {});
  fillSelect($("gov"), count("gov"));
  fillSelect($("cat"), count("category"));

  for (const id of filterIds) {
    const el = $(id);
    if (el.type === "checkbox") el.checked = !!state[id]; else el.value = state[id] ?? "";
    el.addEventListener("input", () => {
      state[id] = el.type === "checkbox" ? el.checked : el.value;
      store.set("filters", { ...state, q: "" });
      apply();
    });
  }

  $("tpl").value = tpl;
  $("tpl").addEventListener("input", (e) => { tpl = e.target.value; store.set("tpl", tpl); refreshLinks(); });
  $("tplBtn").onclick = () => { $("tplPanel").hidden = !$("tplPanel").hidden; };
  $("tplReset").onclick = () => { tpl = DEFAULT_TPL; $("tpl").value = tpl; store.set("tpl", tpl); refreshLinks(); };
  $("csvBtn").onclick = exportCsv;
  $("moreBtn").onclick = renderMore;
  apply();
}

function apply() {
  const q = (state.q || "").trim().toLowerCase();
  filtered = leads.filter((l) =>
    (!state.gov || l.gov === state.gov) &&
    (!state.cat || l.category === state.cat) &&
    (state.status ? statusOf(l) === state.status : statusOf(l) !== "website") &&
    (!state.wa || mobile(l)) &&
    (!q || [l.name, l.name_en, l.name_ar, l.area, l.address, l.type].join(" ").toLowerCase().includes(q))
  );
  const sorters = {
    score: (a, b) => b.score - a.score,
    new: (a, b) => b.first_seen.localeCompare(a.first_seen) || b.score - a.score,
    name: (a, b) => a.name.localeCompare(b.name),
  };
  filtered.sort(sorters[state.sort] || sorters.score);
  $("list").innerHTML = "";
  shown = 0;
  $("count").textContent = `${filtered.length.toLocaleString()} of ${leads.length.toLocaleString()} leads`;
  $("empty").hidden = filtered.length > 0;
  renderMore();
}

function link(href, text, cls = "") {
  const a = document.createElement("a");
  a.href = href; a.textContent = text; a.target = "_blank"; a.rel = "noopener";
  if (cls) a.className = cls;
  return a;
}

function waHref(l) {
  const m = mobile(l);
  return `https://wa.me/${m.e164.replace("+", "")}?text=${encodeURIComponent(message(l))}`;
}

function card(l) {
  const node = $("cardTpl").content.firstElementChild.cloneNode(true);
  node.dataset.id = l.id;
  node.dataset.status = statusOf(l);
  node.querySelector(".name").textContent = l.name;
  const alt = [l.name_en, l.name_ar].find((n) => n && n !== l.name) || "";
  node.querySelector(".alt").textContent = alt;
  node.querySelector(".score").textContent = l.score;

  const meta = node.querySelector(".meta");
  meta.innerHTML = "";
  for (const t of [l.category, l.type, l.area || l.gov]) {
    if (!t) continue;
    const s = document.createElement("span"); s.className = "pill"; s.textContent = t; meta.append(s);
  }
  if (l.first_seen >= weekAgo) {
    const s = document.createElement("span"); s.className = "pill new"; s.textContent = "new"; meta.append(s);
  }
  node.querySelector(".addr").textContent = l.address;
  node.querySelector(".phones").textContent = l.phones.map((p) => (p.mobile ? "📱 " : "☎️ ") + p.display).join("   ");

  const btns = node.querySelector(".btns");
  if (mobile(l)) btns.append(link(waHref(l), "WhatsApp", "wa"));
  if (l.phones[0]) btns.append(link(`tel:${l.phones[0].e164 || l.phones[0].display}`, "Call"));
  if (l.email) btns.append(link(`mailto:${l.email}`, "Email"));
  if (l.facebook) btns.append(link(l.facebook.startsWith("http") ? l.facebook : `https://facebook.com/${l.facebook}`, "Facebook"));
  if (l.instagram) btns.append(link(l.instagram.startsWith("http") ? l.instagram : `https://instagram.com/${l.instagram.replace("@", "")}`, "Instagram"));
  if (l.lat) btns.append(link(`https://www.google.com/maps/search/?api=1&query=${l.lat},${l.lon}`, "Map"));

  const st = node.querySelector(".st");
  const note = node.querySelector(".note");
  st.value = statusOf(l);
  note.value = crm[l.id]?.n || "";
  const save = () => {
    crm[l.id] = { s: st.value, n: note.value };
    store.set("crm", crm);
    node.dataset.status = st.value;
  };
  const hideBtn = node.querySelector(".hide");
  const syncHideBtn = () => { hideBtn.textContent = st.value === "website" ? "↩ Restore" : "✕ Has website"; };
  syncHideBtn();
  st.onchange = () => {
    const prev = crm[l.id]?.s || "new";
    save(); syncHideBtn();
    if ((st.value === "website") !== (prev === "website")) removeCard(node, l, prev);
  };
  note.onchange = save;
  hideBtn.onclick = () => {
    const prev = st.value;
    st.value = prev === "website" ? "new" : "website";
    save(); syncHideBtn();
    removeCard(node, l, prev);
  };
  // Clicking WhatsApp marks the lead as contacted automatically.
  btns.querySelector(".wa")?.addEventListener("click", () => {
    if (st.value === "new") { st.value = "contacted"; save(); }
  });
  return node;
}

let toastTimer;
// Take a card out of the current list (it no longer matches the filter) and offer undo.
function removeCard(node, l, prevStatus) {
  const hidden = statusOf(l) === "website";
  node.classList.add("gone");
  setTimeout(() => node.remove(), 250);
  filtered = filtered.filter((x) => x.id !== l.id);
  shown = Math.max(0, shown - 1);
  $("count").textContent = `${filtered.length.toLocaleString()} of ${leads.length.toLocaleString()} leads`;
  $("empty").hidden = filtered.length > 0;
  $("toastMsg").textContent = hidden ? `Hidden “${l.name}” (has a website)` : `Restored “${l.name}”`;
  $("toast").hidden = false;
  $("toastUndo").onclick = () => {
    crm[l.id] = { ...(crm[l.id] || {}), s: prevStatus };
    store.set("crm", crm);
    $("toast").hidden = true;
    apply();
  };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $("toast").hidden = true; }, 6000);
}

function renderMore() {
  const frag = document.createDocumentFragment();
  filtered.slice(shown, shown + PAGE).forEach((l) => frag.append(card(l)));
  $("list").append(frag);
  shown = Math.min(shown + PAGE, filtered.length);
  $("moreBtn").hidden = shown >= filtered.length;
  $("moreBtn").textContent = `Show more (${(filtered.length - shown).toLocaleString()} left)`;
}

function refreshLinks() {
  const byId = Object.fromEntries(leads.map((l) => [l.id, l]));
  document.querySelectorAll(".card").forEach((c) => {
    const a = c.querySelector("a.wa");
    if (a) a.href = waHref(byId[c.dataset.id]);
  });
}

function exportCsv() {
  const cols = ["name", "name_ar", "category", "type", "gov", "area", "address", "phone", "whatsapp", "email", "facebook", "instagram", "score", "status", "note"];
  const esc = (v) => `"${String(v ?? "").replaceAll('"', '""')}"`;
  const rows = filtered.map((l) => [
    l.name, l.name_ar, l.category, l.type, l.gov, l.area, l.address,
    l.phones.map((p) => p.display).join(" / "), mobile(l)?.e164 || "", l.email, l.facebook, l.instagram,
    l.score, statusOf(l), crm[l.id]?.n || "",
  ].map(esc).join(","));
  const blob = new Blob(["﻿" + [cols.join(","), ...rows].join("\n")], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `leads-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
}

init().catch((e) => {
  $("list").innerHTML = `<p class="empty">Couldn't load the data (${e.message}). Run the scraper first.</p>`;
});
