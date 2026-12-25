import type { Place } from "./types.ts";

/**
 * 依名稱與簡介判斷景點特性，給「智慧排行程」挑選適合不同客群的地點。
 * 觀光署景點沒有可用的分類代碼，所以用關鍵字判斷；名稱命中比簡介命中更可信。
 */

export type Audience = "family" | "elder" | "couple" | "friends" | "foodie";

export const AUDIENCES: { value: Audience; label: string; icon: string; hint: string }[] = [
  { value: "family", label: "親子", icon: "👨‍👩‍👧", hint: "親子設施、動物農場、科學館，避開難走的步道" },
  { value: "elder", label: "長者同行", icon: "👴", hint: "步行量少、多休息，避開登山與階梯多的景點" },
  { value: "couple", label: "情侶約會", icon: "💑", hint: "夕陽夜景、拍照打卡、文創咖啡" },
  { value: "friends", label: "朋友出遊", icon: "🧑‍🤝‍🧑", hint: "熱門景點、老街美食、自然步道都可以" },
  { value: "foodie", label: "美食之旅", icon: "🍜", hint: "在地美食、小吃、夜市老街與伴手禮名店" },
];

export type Trait =
  | "kids"
  | "indoor"
  | "accessible"
  | "hiking"
  | "steep"
  | "romantic"
  | "night"
  | "relax"
  | "food"
  | "photo"
  | "temple"
  | "park"
  | "nature"
  | "farm"
  | "amusement"
  | "souvenir";

const RULES: { trait: Trait; name: RegExp; desc?: RegExp }[] = [
  { trait: "kids", name: /親子|兒童|童玩|遊戲場|共融|特色公園|探索館|觀光工廠|故事館|玩具/, desc: /親子|兒童|小朋友|孩童|溜滑梯|沙坑|共融|遊戲場|DIY|童趣|寓教於樂/ },
  { trait: "amusement", name: /樂園|遊樂|動物園|水族|海洋館|海生館|海洋生物/ },
  { trait: "farm", name: /農場|牧場|休閒農|農園|果園|觀光工廠|酒莊|茶園/ },
  { trait: "indoor", name: /博物館|美術館|紀念館|文化館|藝術館|展示館|科學|故事館|探索館|圖書館|文學館|史料館|藝術中心|展覽館|生活館|主題館|文物館|觀光工廠|水族|海生館/, desc: /室內展|館內展/ },
  { trait: "accessible", name: /無障礙/, desc: /無障礙|輪椅|電梯|嬰兒車|推車/ },
  { trait: "hiking", name: /步道|古道|登山|健行|山徑|森林遊樂區|國家森林/, desc: /登山|健行|古道/ },
  { trait: "steep", name: /古道|登山|峰$|岳$|山頂|峭壁|岩壁|稜線|天梯|階梯|瀑布|峽谷/, desc: /石階|階梯|陡|攀爬|攀登|爬升|海拔\s*\d{3,}|登頂|拉繩|溯溪/ },
  { trait: "romantic", name: /情人|愛情|戀|月老|浪漫|夜景|觀景|景觀台|眺望|燈塔|碼頭|漁人|星空|花海|天空步道|海景|夕陽/, desc: /夕陽|夜景|浪漫|情侶|約會|月老|星空|燈光|燈海|海景|落日|晚霞|夢幻|美景/ },
  { trait: "night", name: /夜市|夜景|觀星|燈/, desc: /夜景|夜晚|晚上|夜間|燈光|星空|點燈|燈海/ },
  { trait: "relax", name: /溫泉|老街|茶|花園|植物園|湖|眷村|古厝|紀念館|文化園區|藝文|文創|園區|公園|寺|宮|廟|教堂|古蹟/, desc: /悠閒|休憩|散步|漫步|泡湯|放鬆|平坦/ },
  { trait: "food", name: /夜市|老街|商圈|市場|美食|小吃|酒莊|咖啡|茶/, desc: /小吃|美食|夜市|咖啡/ },
  { trait: "photo", name: /彩繪|藝術村|文創|天空步道|地景|鐵道|車站|燈塔|海灘|沙灘|花海/, desc: /拍照|打卡|網美|IG|取景|攝影/ },
  { trait: "souvenir", name: /伴手禮|禮盒|餅|酥|糕|蛋糕|烘焙|麵包|食品/, desc: /^.{0,20}伴手禮/ },
  { trait: "temple", name: /寺|宮$|宮[^殿]|廟|殿$|堂$|祠|岩$|天后|媽祖|關帝|土地公/ },
  { trait: "park", name: /公園|綠地|廣場|河濱|水岸/ },
  { trait: "nature", name: /[^中]山$|山區|國家公園|峰|嶺|湖|潭|溪|海|灘|岬|島|瀑布|濕地|森林|峽谷|海岸|步道/ },
];

export function traitsOf(p: Place): Set<Trait> {
  const out = new Set<Trait>();
  const name = p.name;
  const desc = p.description;
  for (const r of RULES) if (r.name.test(name) || (r.desc && r.desc.test(desc))) out.add(r.trait);
  if (p.kind === "food") out.add("food");
  // 文化部藝文活動的分類
  for (const c of p.categories) {
    if (c === "親子") out.add("kids");
    if (c === "展覽" || c === "講座" || c === "電影" || c === "研習課程") out.add("indoor");
    if (c === "音樂" || c === "戲劇" || c === "舞蹈" || c === "演唱會" || c === "獨立音樂") out.add("romantic");
  }
  // 無障礙步道、親山步道的無障礙路段，就不算陡峭
  if (/無障礙/.test(name) || /無障礙步道|無障礙(坡道|路線)/.test(desc)) out.delete("steep");
  return out;
}

/** 同類型景點不要排太多（例如一天跑三間廟），用來計算重複扣分 */
export function groupOf(t: Set<Trait>): string {
  if (t.has("amusement")) return "amusement";
  if (t.has("farm")) return "farm";
  if (t.has("indoor")) return "indoor";
  if (t.has("temple")) return "temple";
  if (t.has("hiking")) return "hiking";
  if (t.has("food")) return "food";
  if (t.has("park")) return "park";
  if (t.has("nature")) return "nature";
  return "other";
}

const WEIGHTS: Record<Audience, Partial<Record<Trait, number>>> = {
  family: { kids: 4, amusement: 4, farm: 3, indoor: 2, park: 1.5, photo: 0.5, food: 0.5, nature: 0.5, steep: -3, temple: -1, night: -0.5 },
  elder: { accessible: 3, relax: 2, indoor: 1.5, temple: 1, food: 1, farm: 0.5, steep: -6, hiking: -2.5, amusement: -1.5, kids: -1, night: -0.5 },
  couple: { romantic: 4, photo: 2, night: 1.5, food: 1.5, relax: 1, nature: 1, indoor: 0.5, kids: -2, amusement: -0.5, temple: -1 },
  foodie: { food: 4, souvenir: 0.5, night: 1, relax: 0.5, photo: 0.5, steep: -2, hiking: -1, temple: -0.5 },
  friends: { photo: 2, food: 2, nature: 1.5, hiking: 1, romantic: 1, amusement: 1, indoor: 1, night: 1, temple: -0.5, kids: -1 },
};

/** 適合度分數：越高越適合。回傳 null 代表這個客群不建議去（例如長者遇到登山古道） */
export function fitScore(p: Place, t: Set<Trait>, audience: Audience): number | null {
  // 餐廳、小吃店只排進「美食之旅」，其他客群的用餐另外安排
  if (p.kind === "food" && audience !== "foodie") return null;
  if (audience === "elder" && t.has("steep")) return null;
  if (audience === "family" && t.has("steep") && t.has("hiking")) return null;
  const w = WEIGHTS[audience];
  let s = 1;
  for (const k of t) s += w[k] ?? 0;
  // 資料完整度：有圖、有像樣的簡介、有開放時間，通常是比較成熟的景點
  if (p.image) s += 0.5;
  if (p.description.length > 80) s += 0.3;
  if (p.openHours) s += 0.3;
  if (p.free) s += 0.2;
  // 美食之旅：Google 評分高、評論多的人氣店優先
  if (audience === "foodie" && p.rating && p.ratingCount) s += Math.max(0, (p.rating - 3.5) * Math.log10(p.ratingCount));
  return s;
}

/** 顯示在行程上的「為什麼推薦」標籤 */
export function reasonsFor(p: Place, t: Set<Trait>, audience: Audience): string[] {
  const r: string[] = [];
  const add = (cond: boolean, label: string) => cond && !r.includes(label) && r.push(label);
  if (audience === "family") {
    add(t.has("kids"), "親子友善");
    add(t.has("amusement"), "動物／遊樂");
    add(t.has("farm"), "農場體驗");
    add(t.has("indoor"), "室內展館");
    add(t.has("park"), "可以放電");
  }
  if (audience === "elder") {
    add(t.has("accessible"), "提到無障礙");
    add(t.has("indoor"), "室內不曬");
    add(t.has("relax"), "步調悠閒");
    add(!t.has("hiking"), "步行量少");
  }
  if (audience === "couple") {
    add(t.has("romantic"), "浪漫氛圍");
    add(t.has("night"), "夜景燈光");
    add(t.has("photo"), "拍照打卡");
    add(t.has("food"), "美食咖啡");
  }
  if (audience === "friends") {
    add(t.has("photo"), "拍照打卡");
    add(t.has("food"), "美食小吃");
    add(t.has("hiking"), "走走步道");
    add(t.has("nature"), "自然風景");
  }
  add(!!p.rating && (p.rating >= 4.3 || (p.ratingCount ?? 0) >= 1000), `人氣 ⭐${p.rating?.toFixed(1)}`);
  if (audience === "foodie") {
    add(p.kind === "food" && !t.has("souvenir"), "在地美食");
    add(t.has("souvenir"), "伴手禮名店");
    add(/夜市/.test(p.name), "夜市小吃");
    add(/老街|市場|商圈/.test(p.name), "邊走邊吃");
  }
  add(p.kind === "event", "當天活動");
  add(!!p.free, "免費");
  return r.slice(0, 3);
}

/** 依類型估計停留時間（分鐘），資料有建議停留時間就用資料的 */
export function stayFor(p: Place, t: Set<Trait>, audience: Audience): number {
  let m = p.visitMinutes;
  if (!m && p.kind === "food") m = t.has("souvenir") ? 30 : 50;
  if (!m) {
    if (t.has("amusement")) m = 150;
    else if (t.has("farm")) m = 120;
    else if (t.has("hiking")) m = 90;
    else if (t.has("indoor")) m = 80;
    else if (t.has("food")) m = 75;
    else if (t.has("temple")) m = 40;
    else if (t.has("park")) m = 50;
    else m = 60;
  }
  m = Math.min(Math.max(m, 30), 240);
  if (audience === "elder") m *= 1.25;
  if (audience === "family" && (t.has("kids") || t.has("park"))) m *= 1.15;
  return Math.round(m / 10) * 10;
}
