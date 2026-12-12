/** 全台 22 縣市與中心座標（地圖預設視角用） */
export const COUNTIES: { name: string; center: [number, number] }[] = [
  { name: "臺北市", center: [25.0375, 121.5637] },
  { name: "新北市", center: [25.012, 121.4657] },
  { name: "基隆市", center: [25.1276, 121.7392] },
  { name: "桃園市", center: [24.9937, 121.301] },
  { name: "新竹市", center: [24.8138, 120.9675] },
  { name: "新竹縣", center: [24.8387, 121.0177] },
  { name: "苗栗縣", center: [24.5602, 120.8214] },
  { name: "臺中市", center: [24.1477, 120.6736] },
  { name: "彰化縣", center: [24.0518, 120.5161] },
  { name: "南投縣", center: [23.961, 120.9719] },
  { name: "雲林縣", center: [23.7092, 120.4313] },
  { name: "嘉義市", center: [23.4801, 120.4491] },
  { name: "嘉義縣", center: [23.4518, 120.2555] },
  { name: "臺南市", center: [22.9999, 120.227] },
  { name: "高雄市", center: [22.6273, 120.3014] },
  { name: "屏東縣", center: [22.5519, 120.5487] },
  { name: "宜蘭縣", center: [24.7021, 121.7378] },
  { name: "花蓮縣", center: [23.9872, 121.6016] },
  { name: "臺東縣", center: [22.7583, 121.1444] },
  { name: "澎湖縣", center: [23.5711, 119.5793] },
  { name: "金門縣", center: [24.4493, 118.3767] },
  { name: "連江縣", center: [26.1605, 119.9499] },
];

/** 「台」統一成「臺」，並從地址中抓出縣市名 */
export function normalizeCounty(text?: string): string {
  if (!text) return "";
  const t = text.replace(/台/g, "臺");
  return COUNTIES.find((c) => t.includes(c.name))?.name ?? "";
}
