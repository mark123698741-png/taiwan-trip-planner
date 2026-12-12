"use client";

import { useEffect } from "react";

export default function RegisterSW() {
  useEffect(() => {
    // App（Capacitor）內不需要 Service Worker，避免更新後還用到舊快取
    const inApp = "Capacitor" in window;
    if (!inApp && "serviceWorker" in navigator && process.env.NODE_ENV === "production") {
      navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    }
  }, []);
  return null;
}
