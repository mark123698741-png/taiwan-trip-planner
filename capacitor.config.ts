import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "tw.tripplanner.app",
  appName: "全台活動行程",
  webDir: "out",
  android: {
    // 地圖圖磚、路線服務都走 https
    allowMixedContent: false,
  },
};

export default config;
