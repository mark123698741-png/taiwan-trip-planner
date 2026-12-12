# 全台活動行程規劃（網頁原型）

選擇縣市與日期，查看當地活動與景點，加入「我的行程」後一鍵優化順序，並在行程空檔推薦順路景點。
做成 PWA，手機和電腦用瀏覽器就能開，也能加到主畫面。

所有串接都使用免費服務：

| 用途 | 服務 |
|---|---|
| 活動 | 交通部觀光署「觀光資訊資料庫：活動」、文化部「藝文活動」開放資料 |
| 景點 | 交通部觀光署「觀光資訊資料庫：景點」開放資料 |
| 地圖 | Leaflet + OpenStreetMap |
| 交通時間 | OpenRouteService 免費金鑰（選填，沒填時用直線距離估算） |
| 行程優化 | 自寫演算法（8 點以內窮舉，超過用最近鄰 + 2-opt + or-opt），考慮開放時段 |
| 部署 | Vercel 免費方案；GitHub Actions 每日匯入資料 |

## 開始使用

```bash
npm install
npm run import-data   # 下載真實資料到 public/data/places.json（沒執行時顯示範例資料）
npm run dev           # http://localhost:3000
```

選填：複製 `.env.example` 成 `.env.local`，填入 OpenRouteService 免費金鑰，交通時間會改用實際路線。

## 指令

- `npm test`：演算法與資料轉換的單元測試
- `npm run typecheck`：型別檢查
- `npm run build`：正式版建置

## 結構

```
app/                 Next.js 頁面、PWA manifest、/api/matrix（交通時間矩陣）
components/          Planner（主畫面）、MapView（地圖）
lib/optimizer.ts     有時間窗的行程排序
lib/suggest.ts       順路景點與附近景點建議
lib/normalize.ts     各資料來源轉成統一格式、去重
lib/windows.ts       活動／景點的開放時段
scripts/import-data.ts  每日資料匯入
.github/workflows/   CI 與每日資料匯入排程
```

## 已知限制

- 觀光署的活動與景點分類是數字代碼（AttractionClassEnum／EventClassEnum），代碼表尚未取得，目前先不顯示，所以分類篩選只對文化部藝文活動有效。
- 景點開放時間優先讀結構化的 ServiceTimes，沒有時用文字說明；無法解析時預設 08:00–18:00。
- 地圖上的路線目前畫直線連接，尚未畫出實際道路。
- 開發用 OSM 官方圖磚不允許大量使用，正式上線前改用 OpenFreeMap 等免費圖磚。
- 大眾運輸時間尚未支援（第二階段接 TDX）。

資料授權：政府資料開放授權條款第 1 版。地圖 © OpenStreetMap 貢獻者。
