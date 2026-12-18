# 全台活動行程規劃（Android App）

選擇縣市與日期，查看當地活動與景點，加入「我的行程」後一鍵優化順序，並在行程空檔推薦順路景點。
也可以用「✨ 智慧排行程」：選上午／下午半日、傍晚或一日遊，再複選同行的人（親子、長者同行、情侶約會、朋友出遊、美食之旅）與費用條件（不限／免費＋未標示／只排免費）。每種同行者各自推薦適合的地點，勾選想去的之後自動排好時間，用餐時段可排入附近的推薦美食。
以 Next.js 寫成，透過 Capacitor 打包成 Android APK，資料內建在 App 裡，離線也能瀏覽。

所有串接都使用免費服務：

| 用途 | 服務 |
|---|---|
| 活動 | 交通部觀光署「觀光資訊資料庫：活動」、文化部「藝文活動」開放資料 |
| 景點 | 交通部觀光署「觀光資訊資料庫：景點」開放資料 |
| 美食 | 交通部觀光署「觀光資訊資料庫：餐飲」開放資料 |
| 網友小吃推薦 | 愛食記排行榜、部落客文章（Google 搜尋）、Instagram、YouTube 的公開網址，依縣市與鄉鎮區帶入關鍵字，免金鑰 |
| 人氣美食（選用） | Google Places API (New) Text Search：各縣市人氣小吃與餐廳的評分、評論數（設成 repo 的 `GOOGLE_PLACES_API_KEY` secret；每 7 天抓一次，約 290 次／月，在每月 1,000 次免費額度內） |
| 地圖 | Leaflet + OpenStreetMap |
| 交通時間 | OpenRouteService 免費金鑰（選填，設成 repo 的 `ORS_API_KEY` secret；沒填時用直線距離估算） |
| 行程優化 | 自寫演算法（8 點以內窮舉，超過用最近鄰 + 2-opt + or-opt），考慮開放時段 |
| 建置 | GitHub Actions：每日匯入資料 → 自動打包 APK → 發佈到 Releases |

## 開始使用

```bash
npm install
npm run import-data   # 下載真實資料到 public/data/places.json（沒執行時顯示範例資料）
npm run dev           # http://localhost:3000
```

## 取得 APK

每次推送到 main、或每日資料更新後，GitHub Actions 會自動打包 APK，放在 [Releases](../../releases)。
在功能分支上手動執行「建置 Android APK」workflow，會發佈成 pre-release 試用版（不會成為最新版）。
本機打包需要 Node 24、JDK 21 與 Android SDK：

```bash
npm run build && npx cap sync android
cd android && ./gradlew assembleRelease
```

簽章金鑰 `android/app/tripplanner.keystore` 放在 repo 中，讓每次建置都能覆蓋安裝；若要上架 Google Play，請改用另外保管的正式金鑰。

## 指令

- `npm test`：演算法與資料轉換的單元測試
- `npm run typecheck`：型別檢查
- `npm run build`：正式版建置

## 結構

```
app/                 Next.js 頁面（輸出成靜態檔案）
android/             Capacitor 產生的 Android 專案
lib/matrix.ts        交通時間矩陣（OpenRouteService 或估算）
components/          Planner（主畫面）、MapView（地圖）
lib/optimizer.ts     有時間窗的行程排序
lib/suggest.ts       順路景點與附近景點建議
lib/audience.ts      依名稱與簡介判斷景點特性（親子、無障礙、陡峭步道、夜景…）與客群適合度
lib/autoplan.ts      智慧排行程（挑點、排時間、插入用餐）
lib/popular.ts       Google 人氣美食（轉換、與觀光署餐飲合併、人氣排序）
components/SmartPlanner.tsx  智慧排行程畫面
lib/normalize.ts     各資料來源轉成統一格式、去重
lib/windows.ts       活動／景點的開放時段
scripts/import-data.ts  每日資料匯入
.github/workflows/   CI、每日資料匯入、APK 建置
```

## 已知限制

- 觀光署的活動與景點分類是數字代碼（AttractionClassEnum／EventClassEnum），代碼表尚未取得，目前先不顯示，所以分類篩選只對文化部藝文活動有效。
- 景點開放時間優先讀結構化的 ServiceTimes，沒有時用文字說明；無法解析時預設 08:00–18:00。
- 地圖上的路線目前畫直線連接，尚未畫出實際道路。
- 地圖圖磚使用 OSM 官方伺服器，不允許大量使用；使用者變多時改用 OpenFreeMap 等免費圖磚。
- 資料內建在 APK 中，要取得新資料需安裝新版 APK。
- 觀光署餐飲資料各縣市收錄數量差很多（例如臺北市目前 0 家、宜蘭縣 8 家），這些縣市的用餐會改推夜市與市場。
- 智慧排行程的客群適合度是用景點名稱與簡介的關鍵字判斷（觀光署沒有提供無障礙、親子設施欄位），「提到無障礙」只代表簡介有寫，出發前仍建議確認。
- 大眾運輸時間尚未支援（第二階段接 TDX）。

資料授權：政府資料開放授權條款第 1 版。地圖 © OpenStreetMap 貢獻者。
