import type { NextConfig } from "next";

// 輸出成純靜態檔案（out/），給 Capacitor 打包成 Android App
const nextConfig: NextConfig = {
  output: "export",
  images: { unoptimized: true },
};

export default nextConfig;
