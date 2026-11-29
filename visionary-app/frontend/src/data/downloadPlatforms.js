import { Apple, Chrome, Laptop, Monitor, Smartphone, TabletSmartphone } from "lucide-react";

export const DOWNLOAD_PLATFORMS = [
  { id: "web", Icon: Chrome, title: "Web", desc: "Open Visionary in your browser." },
  { id: "ios", Icon: Smartphone, title: "iOS", device: "iPhone and iPad", group: "mobile", desc: "Web available. iOS app in development.",
    guidance: "Open Visionary in a current browser such as Safari on your iPhone or iPad. The native iOS app is in development." },
  { id: "android", Icon: TabletSmartphone, title: "Android", device: "Android", group: "mobile", desc: "Web available. Android app in development.",
    guidance: "Open Visionary in a current browser such as Chrome on your Android phone or tablet. The native Android app is in development." },
  { id: "windows", Icon: Monitor, title: "Windows", device: "Windows", group: "desktop", desc: "Web available. Windows app in development.",
    guidance: "Open Visionary in a current browser such as Edge, Chrome or Firefox on your PC. A Windows installer is in development." },
  { id: "mac", Icon: Apple, title: "Mac", device: "Mac", group: "desktop", desc: "Web available. Mac app in development.",
    guidance: "Open Visionary in a current browser such as Safari, Chrome or Firefox on your Mac. A native Mac app is in development." },
  { id: "linux", Icon: Laptop, title: "Linux", device: "Linux", group: "desktop", desc: "Web available. Linux app in development.",
    guidance: "Open Visionary in a current browser such as Firefox or Chrome on Linux. A Linux package is in development." },
];

export const releaseEmail = "hello@visionary.org.in";
export const releaseDraft = `mailto:${releaseEmail}?subject=${encodeURIComponent("Visionary native app launch request")}&body=${encodeURIComponent("Please let me know when a native Visionary app is available for my device.\n\nDevice: \nPreferred reply address (if different): ")}`;
