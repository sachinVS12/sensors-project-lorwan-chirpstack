// Which kind of device made a request: "desktop" (laptop / desktop computer), "mobile" or "tablet", plus a short label like
// "Windows · Chrome". Read from the User-Agent (and the Client Hints the browser sends); nothing else about the browser is kept.
//   detect(req, hints?)  ->  { type: "desktop" | "mobile" | "tablet" | "", name: "Windows · Chrome" }
// hints = { touchPoints, screenW } sent by the login page. An iPad asks for the desktop site and calls itself a Mac:
// only a touch screen on a "Mac" tells it apart.
const TYPES = ["desktop", "mobile", "tablet"];

const OS = [
  [/Windows Phone/i, "Windows Phone"], [/Windows NT/i, "Windows"], [/Android/i, "Android"], [/iPhone|iPad|iPod/i, "iOS"],
  [/CrOS/i, "ChromeOS"], [/Mac OS X|Macintosh/i, "macOS"], [/Linux|X11/i, "Linux"],
];
const BROWSER = [
  [/Edg(e|A|iOS)?\//i, "Edge"], [/OPR\/|Opera/i, "Opera"], [/SamsungBrowser/i, "Samsung Internet"], [/Firefox\/|FxiOS/i, "Firefox"],
  [/Chrome\/|CriOS/i, "Chrome"], [/Safari\//i, "Safari"],
];
const first = (table, ua) => { const hit = table.find(([re]) => re.test(ua)); return hit ? hit[1] : ""; };
const num = (v, max) => (Number.isFinite(Number(v)) ? Math.min(max, Math.max(0, Math.floor(Number(v)))) : 0);

function detect(req, hints) {
  const headers = (req && req.headers) || {};
  const ua = String(headers["user-agent"] || "").slice(0, 400);
  if (!ua) return { type: "", name: "" };
  const h = hints && typeof hints === "object" ? hints : {};
  const touch = num(h.touchPoints, 20);
  let os = first(OS, ua);
  const platform = String(headers["sec-ch-ua-platform"] || "").replace(/"/g, "").trim();
  if (!os && platform) os = platform.slice(0, 20);

  let type = "desktop";
  if (/iPad|Tablet|PlayBook|Silk|Kindle/i.test(ua) || (/Android/i.test(ua) && !/Mobile/i.test(ua)) || (/Macintosh/i.test(ua) && touch > 1)) type = "tablet";
  else if (/iPhone|iPod|Windows Phone|Mobile|Opera Mini/i.test(ua) || headers["sec-ch-ua-mobile"] === "?1") type = "mobile";
  if (type === "tablet" && os === "macOS") os = "iPadOS";
  return { type, name: [os, first(BROWSER, ua)].filter(Boolean).join(" · ") };
}

module.exports = { detect, TYPES };
