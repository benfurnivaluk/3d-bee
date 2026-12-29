// Google Analytics for the Grenadier teardown.
// Paste the Measurement ID between the quotes. While it is empty, nothing loads and no cookie notice shows.
const MEASUREMENT_ID = "G-0ZH9TDLLNJ";

// the page and its cookie box cannot be selected: on touch screens a long press would tint everything blue
for (const p of ["-webkit-user-select", "user-select", "-webkit-touch-callout"]) document.documentElement.style.setProperty(p, "none");

(() => {
  const id = (window.TEARDOWN_GA_ID || MEASUREMENT_ID).trim();
  if (!/^G-[A-Z0-9]+$/.test(id)) return;
  const KEY = "analytics-consent";
  const store = {
    get: () => { try { return localStorage.getItem(KEY); } catch { return null; } },
    set: (v) => { try { localStorage.setItem(KEY, v); } catch { /* private window: ask again next time */ } },
  };
  let on = false;

  // nothing from Google is requested until this runs, and it runs only after Accept
  function start() {
    if (on) return;
    on = true;
    window.dataLayer = window.dataLayer || [];
    window.gtag = function () { window.dataLayer.push(arguments); };
    window.gtag("consent", "default", { analytics_storage: "granted", ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied" });
    window.gtag("js", new Date());
    window.gtag("config", id, { allow_google_signals: false, allow_ad_personalization_signals: false });
    const s = document.createElement("script");
    s.async = true;
    s.src = "https://www.googletagmanager.com/gtag/js?id=" + id;
    document.head.append(s);
  }

  function stop() {
    const was = on;
    on = false;
    window["ga-disable-" + id] = true;
    const parts = location.hostname.split(".");
    for (const c of document.cookie.split(";")) {
      const name = c.split("=")[0].trim();
      if (!/^_ga/.test(name)) continue;
      document.cookie = `${name}=; Max-Age=0; path=/`;
      for (let i = 0; i < parts.length - 1; i++) document.cookie = `${name}=; Max-Age=0; path=/; domain=.${parts.slice(i).join(".")}`;
    }
    if (was) location.reload();
  }

  const slug = (t) => t.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
  const send = (name) => { if (on) window.gtag("event", name.slice(0, 40)); };

  let box = null;
  function ask() {
    if (box) return;
    box = document.createElement("section");
    box.setAttribute("aria-label", "Cookie choice");
    const dark = matchMedia("(prefers-color-scheme:dark)").matches; // plain colours: older browsers do not know light-dark()
    box.style.cssText = `position:fixed;z-index:50;left:50%;top:50%;transform:translate(-50%,-50%);width:min(400px,calc(100% - 32px));box-sizing:border-box;padding:18px 20px;border-radius:8px;background:${dark ? "#1c1f22" : "#fff"};color:${dark ? "#f1f1ee" : "#17191b"};border:1px solid ${dark ? "#34383c" : "#d9dbdc"};box-shadow:0 8px 30px #0003;font:16px/1.45 Barlow,system-ui,sans-serif;color-scheme:light dark`;
    box.innerHTML = '<p style="margin:0 0 14px">Can we use Google Analytics cookies to count visits and see which features get used? The 3D model works either way.</p><div style="display:flex;gap:8px"></div>';
    for (const [text, value] of [["Decline", "no"], ["Accept", "yes"]]) {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = text;
      b.style.cssText = "flex:1;min-height:44px;font:inherit;cursor:pointer;border-radius:6px;border:1px solid currentColor;background:transparent;color:inherit";
      b.onclick = () => { store.set(value); box.remove(); box = null; if (value === "yes") start(); else stop(); };
      box.lastChild.append(b);
    }
    // wide screens have free space at the top right, clear of the car
    if (innerWidth >= 1280) Object.assign(box.style, { left: "auto", right: "16px", top: "16px", transform: "none", width: "330px" });
    document.body.append(box);
  }

  // the 3D app is a same-origin frame; listen to its controls without changing its files
  function listen(doc) {
    if (doc.documentElement.dataset.counted) return;
    doc.documentElement.dataset.counted = "1";
    const NAMES = { run: "run_engine", hm: "helmsman_edition", fr: "red_chassis", xr: "see_through_body", fast: "show_fasteners", pbtn: "parts_list", iso: "isolate_part", zoom: "zoom_to_part", hide: "hide_part", reset: "reset" };
    const GROUPS = { model: "body_", roof: "roof_", paint: "paint_", views: "view_", spots: "inside_" };
    doc.addEventListener("click", (e) => {
      const b = e.target.closest?.("button");
      if (!b) return;
      if (b.getAttribute("popovertarget") === "about") return send("about");
      // only count switching something on, not off
      if (NAMES[b.id]) { setTimeout(() => { if (b.getAttribute("aria-pressed") !== "false") send(NAMES[b.id]); }); return; }
      const g = Object.keys(GROUPS).find((k) => b.closest("#" + k));
      if (g) send(GROUPS[g] + slug(b.getAttribute("aria-label") || b.textContent).replace(/_roof$/, ""));
    }, true);
    doc.addEventListener("change", (e) => {
      const t = e.target, n = { ex: "explode", cut: "cutaway", art: "axle_twist" }[t.id];
      if (n && +t.value !== 0) send(n);
      if (t.id === "wh") send("wheels_" + slug(t.selectedOptions[0].textContent));
    }, true);
    const about = doc.getElementById("about");
    if (about) {
      const b = doc.createElement("button");
      b.type = "button";
      b.textContent = "Cookie settings";
      b.onclick = () => { about.hidePopover?.(); ask(); };
      about.append(b);
    }
  }

  function begin() {
    const choice = store.get();
    if (choice === "yes") start(); else if (choice !== "no") {
      // ask once the model has finished building, so the question never sits on the loading screen
      const t0 = Date.now(), wait = () => {
        const d = document.querySelector('iframe[src^="/teardown/"]')?.contentDocument;
        if (Date.now() - t0 < 120000 && !(d?.getElementById("dock") && !d.getElementById("load"))) return setTimeout(wait, 500);
        ask();
      };
      wait();
    }
    const hook = () => {
      const f = document.querySelector('iframe[src^="/teardown/"]');
      if (!f) return setTimeout(hook, 300);
      const go = () => { const d = f.contentDocument; if (d?.getElementById("dock")) listen(d); };
      f.addEventListener("load", go);
      if (f.contentDocument?.readyState === "complete") go();
    };
    hook();
  }
  if (document.readyState === "complete") setTimeout(begin); else addEventListener("load", () => setTimeout(begin));
})();
