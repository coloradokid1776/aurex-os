"use strict";

const one = (selector, parent = document) => parent.querySelector(selector);
const all = (selector, parent = document) => [...parent.querySelectorAll(selector)];
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

const latestEndpoint = "https://api.github.com/repos/coloradokid1776/aurex-os-releases/releases/latest";
const releaseRoot = "https://github.com/coloradokid1776/aurex-os-releases/";
const installerName = "Install-Aurex-OS.exe";
const cacheKey = "aurex.latest.v1";
const cacheTTL = 15 * 60 * 1000;

function validAsset(url) {
  if (typeof url !== "string" || !url.startsWith(releaseRoot)) return false;
  try {
    return new URL(url).href.startsWith(releaseRoot);
  } catch {
    return false;
  }
}

function validRelease(data) {
  return data && validAsset(data.url) &&
    typeof data.version === "string" && data.version.trim() &&
    Number.isSafeInteger(data.bytes) && data.bytes > 0 &&
    typeof data.published === "string" && Number.isFinite(Date.parse(data.published)) &&
    typeof data.digest === "string" && /^(?:[a-f0-9]{64})?$/i.test(data.digest);
}

function readCache() {
  try {
    const entry = JSON.parse(localStorage.getItem(cacheKey));
    const age = Date.now() - entry.time;
    return age >= 0 && age < cacheTTL && validRelease(entry.data) ? entry.data : null;
  } catch {
    return null;
  }
}

function writeCache(data) {
  try {
    localStorage.setItem(cacheKey, JSON.stringify({ time: Date.now(), data }));
  } catch {
    // The current page can still use the in-memory release.
  }
}

async function request(url, headers, type) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8500);
  try {
    const response = await fetch(url, { headers, signal: controller.signal });
    if (!response.ok) return null;
    return type === "json" ? await response.json() : await response.text();
  } finally {
    clearTimeout(timer);
  }
}

function findDigest(body, name) {
  if (typeof body !== "string") return "";
  const lines = body.split(/\r?\n/);
  const filename = name.toLowerCase();
  const sha = /\bsha[-_ ]?256\b/i;
  let best = "";
  let rank = -1;
  for (const [i, line] of lines.entries()) {
    const matches = [...line.matchAll(/\b[a-f\d]{64}\b/gi)];
    if (!matches.length) continue;
    const before = lines.slice(Math.max(0, i - 3), i).reverse()
      .find(value => value.trim() && !/^\s*```/.test(value)) || "";
    const nameAt = line.toLowerCase().indexOf(filename);
    const shaAt = line.search(sha);
    const precedingName = before.toLowerCase().includes(filename) && !/[a-f\d]{64}/i.test(before);
    const score = nameAt >= 0 ? 5 : precedingName ? 4 : shaAt >= 0 ? 3 : sha.test(before) ? 2 : 1;
    if (score > rank) {
      const marker = nameAt >= 0 ? nameAt : shaAt;
      const distance = match => Math.max(marker - match.index - 64, match.index - marker, 0);
      best = matches.reduce((a, b) => distance(a) <= distance(b) ? a : b)[0];
      rank = score;
    }
  }
  return best;
}

function bindRelease(data) {
  const fields = {
    version: data.version,
    size: (data.bytes / 1048576).toFixed(1) + " MB",
    date: new Intl.DateTimeFormat("en-US", {
      month: "short", day: "numeric", year: "numeric", timeZone: "UTC"
    }).format(new Date(data.published)),
    sha256: data.digest
  };
  for (const [key, value] of Object.entries(fields)) {
    all("[data-release-" + key + "]").forEach(slot => { slot.textContent = value; });
  }
  all("[data-download-link]").forEach(link => { link.href = data.url; });
  one("#notes").hidden = Boolean(data.digest);
  one("#checksum").hidden = one("#copy-sum").hidden = !data.digest;
}

async function loadRelease() {
  try {
    const cached = readCache();
    if (cached) {
      bindRelease(cached);
      return;
    }
    const release = await request(latestEndpoint, { Accept: "application/vnd.github+json" }, "json");
    if (!Array.isArray(release?.assets)) return;
    const asset = release.assets.find(item => item.name === installerName)
      || release.assets.find(item => /\.exe$/i.test(item.name));
    if (!asset) return;
    const rawDigest = typeof asset.digest === "string"
      ? asset.digest.replace(/^sha256:/i, "").trim().toLowerCase()
      : "";
    const digest = /^[a-f0-9]{64}$/.test(rawDigest)
      ? rawDigest
      : findDigest(release.body, asset.name);
    const data = {
      version: release.tag_name,
      bytes: asset.size,
      published: release.published_at,
      url: asset.browser_download_url,
      digest
    };
    if (!validRelease(data)) return;
    bindRelease(data);
    writeCache(data);
  } catch {
    // Keep the permanent installer links and release notes.
  }
}

let copyTimer;
one("#copy-sum").addEventListener("click", async event => {
  const label = one("span", event.currentTarget);
  const output = one("#checksum");
  clearTimeout(copyTimer);
  try {
    await navigator.clipboard.writeText(output.textContent);
    label.textContent = "Copied";
  } catch {
    const range = document.createRange();
    range.selectNodeContents(output);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    label.textContent = "Selected — copy manually";
  }
  copyTimer = setTimeout(() => { label.textContent = "Copy SHA-256"; }, 3000);
});
loadRelease();

const menu = one("#menu");
const toggleMenu = one(".menu-toggle");
function setMenu(open) {
  menu.classList.toggle("open", open);
  toggleMenu.setAttribute("aria-expanded", String(open));
  toggleMenu.setAttribute("aria-label", open ? "Close navigation" : "Open navigation");
  if (open) one("a", menu).focus({ preventScroll: true });
}
toggleMenu.addEventListener("click", () => setMenu(!menu.classList.contains("open")));
document.addEventListener("keydown", event => {
  if (event.key === "Escape" && menu.classList.contains("open")) {
    setMenu(false);
    toggleMenu.focus();
  }
});
document.addEventListener("click", event => {
  if (!toggleMenu.contains(event.target) && menu.classList.contains("open")) setMenu(false);
});
document.addEventListener("focusin", event => {
  if (!one(".bar").contains(event.target) && menu.classList.contains("open")) setMenu(false);
});
matchMedia("(max-width: 960px)").addEventListener("change", () => setMenu(false));

const scenarios = [
  {
    prompt: "Help me open a neighborhood bakery.",
    tasks: [["Map startup costs", "Local model"], ["Compare nearby bakeries", "Free online"], ["Design a launch menu", "Creative AI"]],
    result: "Opening plan, budget & first menu"
  },
  {
    prompt: "Plan dinners around practice and two late shifts.",
    tasks: [["Find shared dinner times", "Local model"], ["Compare seasonal produce", "Free online"], ["Build a seven-day menu", "Personal Chef"]],
    result: "Family calendar, recipes & shopping list"
  },
  {
    prompt: "Build a booking app and get it ready to ship.",
    tasks: [["Read the project notes", "Local model"], ["Check calendar APIs", "Free online"], ["Write and test the app", "Coding AI"]],
    result: "Working build, test report & release checklist"
  },
  {
    prompt: "How could our town use less water?",
    tasks: [["Summarize usage records", "Local model"], ["Find comparable towns", "Free online"], ["Evaluate the evidence", "Research AI"]],
    result: "Cited brief with ranked recommendations"
  }
];
const goals = all(".goals button");
goals.forEach((button, index) => {
  button.addEventListener("click", () => {
    const scenario = scenarios[index];
    goals.forEach(item => item.setAttribute("aria-pressed", String(item === button)));
    const flow = one(".flow");
    flow.classList.remove("routing");
    one(".prompt").textContent = "“" + scenario.prompt + "”";
    all(".routes li").forEach((row, i) => {
      one("span", row).textContent = scenario.tasks[i][0];
      one("small", row).textContent = scenario.tasks[i][1];
    });
    one(".result").textContent = scenario.result;
    requestAnimationFrame(() => requestAnimationFrame(() => flow.classList.add("routing")));
  });
});

const tabs = all('[role="tab"]');
function selectMode(active) {
  tabs.forEach(tab => {
    const selected = tab === active;
    tab.tabIndex = selected ? 0 : -1;
    tab.setAttribute("aria-selected", String(selected));
    document.getElementById(tab.getAttribute("aria-controls")).hidden = !selected;
  });
}
tabs.forEach((tab, i) => {
  tab.addEventListener("click", () => selectMode(tab));
  tab.addEventListener("keydown", event => {
    const actions = {
      ArrowRight: (i + 1) % tabs.length,
      ArrowLeft: (i + tabs.length - 1) % tabs.length,
      Home: 0, End: tabs.length - 1
    };
    const next = tabs[actions[event.key]];
    if (!next) return;
    event.preventDefault();
    selectMode(next);
    next.focus();
  });
});

if ("IntersectionObserver" in window && !reducedMotion.matches) {
  const showElement = element => {
    if (!element.classList.contains("waiting")) return;
    element.classList.replace("waiting", "visible");
    reveal.unobserve(element);
  };
  const reveal = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      showElement(entry.target);
    }
  }, { threshold: 0.01, rootMargin: "0px 0px 80px" });
  const waiting = [];
  all(".reveal").forEach(element => {
    if (element.getBoundingClientRect().top < innerHeight + 40) return;
    element.classList.add("waiting");
    waiting.push(element);
    reveal.observe(element);
  });
  const sweepReveals = () => {
    for (let i = waiting.length - 1; i >= 0; i--) {
      if (waiting[i].getBoundingClientRect().top < innerHeight + 80) {
        showElement(waiting[i]);
        waiting.splice(i, 1);
      }
    }
    if (!waiting.length) removeEventListener("scroll", sweepReveals);
  };
  addEventListener("scroll", sweepReveals, { passive: true });
}
if (matchMedia("(hover:hover)").matches) {
  all(".sheen").forEach(card => {
    card.addEventListener("pointermove", event => {
      if (reducedMotion.matches) return;
      const bounds = card.getBoundingClientRect();
      card.style.setProperty("--x", event.clientX - bounds.left + "px");
      card.style.setProperty("--y", event.clientY - bounds.top + "px");
    });
  });
}

const hero = one(".hero");
const video = one("#intro");
const toggle = one("#toggle");
const scene = one(".scene");
const mobile = matchMedia("(max-width: 740px)");
let inView = hero.getBoundingClientRect().bottom > 0;
let wantsPlay = !reducedMotion.matches;
let useArtwork = Boolean(video.error);
let playRequest = 0;
const poster = new Image();
poster.addEventListener("load", () => {
  if (!useArtwork) hero.classList.add("has-frame");
});
poster.src = video.poster;

function syncIntro() {
  const requestId = ++playRequest;
  const running = wantsPlay && inView && !document.hidden;
  const action = wantsPlay ? "Pause intro" : "Play intro";
  toggle.title = action;
  toggle.setAttribute("aria-label", action);
  one("use", toggle).setAttribute("href", wantsPlay ? "#pause" : "#play");
  hero.classList.toggle("paused", !running);
  if (!running || useArtwork) {
    video.pause();
  } else {
    video.play().catch(() => {
      if (requestId !== playRequest || video.error) return;
      wantsPlay = false;
      syncIntro();
    });
  }
}
video.addEventListener("playing", () => {
  if (!wantsPlay || !inView || document.hidden) {
    video.pause();
    return;
  }
  hero.classList.add("has-frame");
});
video.addEventListener("error", () => {
  useArtwork = true;
  hero.classList.remove("has-frame");
  syncIntro();
  paintScene();
});
toggle.addEventListener("click", () => {
  wantsPlay = !wantsPlay;
  hero.classList.toggle("user-play", wantsPlay);
  syncIntro();
});
one("#restart").addEventListener("click", () => {
  wantsPlay = true;
  hero.classList.add("user-play");
  if (!useArtwork) video.currentTime = 0;
  one(".artifact svg").getAnimations().forEach(animation => { animation.currentTime = 0; });
  syncIntro();
});
if ("IntersectionObserver" in window) {
  const visibility = new IntersectionObserver(([entry]) => {
    inView = entry.isIntersecting;
    syncIntro();
  });
  visibility.observe(hero);
}
document.addEventListener("visibilitychange", syncIntro);
reducedMotion.addEventListener("change", () => {
  wantsPlay = !reducedMotion.matches;
  hero.classList.remove("user-play");
  syncIntro();
});
syncIntro();

// Draw a static landscape once per size. Only the floating emblem moves.
function paintScene() {
  if (hero.classList.contains("has-frame")) return;
  const canvas = one("#alpine");
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const scale = Math.min(devicePixelRatio || 1, 2, 2200 / scene.clientWidth);
  const w = Math.round(scene.clientWidth * scale);
  const h = Math.round(scene.clientHeight * scale);
  if (!w || !h) return;
  if (canvas.width === w && canvas.height === h && canvas.dataset.drawn) return;
  canvas.width = w;
  canvas.height = h;
  canvas.dataset.drawn = "true";
  const focus = w * (mobile.matches ? .5 : innerWidth <= 960 ? .76 : .74);
  const shore = Math.floor(h * (mobile.matches ? .8 : .755));
  let seed = 3927;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  function glow(x, y, rx, ry, color) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(rx, ry);
    const fill = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    fill.addColorStop(0, color);
    fill.addColorStop(1, "transparent");
    ctx.fillStyle = fill;
    ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();
  }
  const sky = ctx.createLinearGradient(0, 0, 0, shore);
  sky.addColorStop(0, "#030d16");
  sky.addColorStop(.43, "#0c2533");
  sky.addColorStop(.76, "#29606b");
  sky.addColorStop(1, "#87bfbd");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);
  glow(focus, h * .45, w * .49, h * .82, "#1e9a8970");
  glow(focus, h * .56, w * .28, h * .53, "#76ffdf77");
  for (let i = 0; i < w * h / 1900; i++) {
    const x = random() * w;
    const y = random() * shore;
    const r = (.15 + random() ** 5 * 1.1) * scale;
    ctx.fillStyle = "rgba(204,255,248," + random() * .68 + ")";
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    if (r > scale) glow(x, y, r * 6, r * 6, "#69efd840");
  }

  // Layer stretched noise into bands of low cloud and drifting alpine mist.
  const fog = document.createElement("canvas");
  fog.width = 256;
  fog.height = 128;
  const haze = fog.getContext("2d");
  const pixels = haze.createImageData(fog.width, fog.height);
  for (let i = 0; i < pixels.data.length; i += 4) {
    pixels.data.set([165, 225, 227, Math.floor(255 * random() ** 4)], i);
  }
  haze.putImageData(pixels, 0, 0);
  function mist(y, depth, opacity) {
    ctx.save();
    for (let i = 1; i <= 8; i *= 2) {
      ctx.globalAlpha = opacity / Math.sqrt(i);
      const width = w * 4 / i;
      for (let x = 0; x < w; x += width) {
        ctx.drawImage(fog, x, y - depth, width, depth * 2);
      }
    }
    ctx.restore();
  }
  mist(shore * .5, shore * .5, .09);
  function ridge(anchors, roughness, color, light, trees) {
    const heights = new Float32Array(w);
    const phases = Array.from({ length: 9 }, () => random() * 10);
    for (let x = 0; x < w; x++) {
      const at = x / w * (anchors.length - 1);
      const n = Math.floor(at);
      let elevation = anchors[n] + (at - n) * (anchors[n + 1] - anchors[n]);
      for (let j = 0; j < phases.length; j++) {
        elevation += Math.sin(x / w * 81 * 2.13 ** j + phases[j]) * roughness * .59 ** j;
      }
      heights[x] = shore - elevation * h;
    }
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, shore);
    for (let x = 0; x < w; x++) ctx.lineTo(x, heights[x]);
    ctx.lineTo(w, shore);
    ctx.fill();

    for (let x = 1; x < w; x++) {
      const y = heights[x];
      const slope = heights[Math.max(0, x - 6)] - y;
      const lit = slope * Math.sign(x - focus) > 0;
      const length = Math.min(shore - y, h * roughness * (1 + 4 * random()));
      ctx.fillStyle = light;
      ctx.globalAlpha = random() * (lit ? .42 : .07);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + 2, y);
      ctx.lineTo(x + length * (.15 + random() * .4) * Math.sign(focus - x), y + length);
      ctx.fill();
      ctx.globalAlpha = 1;
      if (trees && random() < .55) {
        const size = h * trees * (.12 + random() ** 2);
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.moveTo(x, y - size);
        ctx.lineTo(x - size * .17, y + 4);
        ctx.lineTo(x + size * .17, y + 4);
        ctx.fill();
      }
    }
  }
  ridge([.24,.22,.18,.25,.19,.22,.29,.21,.27,.35,.22,.19,.1,.13,.2,.29,.37], .023, "#345664", "#b4d6d9", 0);
  glow(focus, shore, w * .43, h * .35, "#acfff1b5");
  ridge([.2,.18,.11,.21,.15,.19,.14,.22,.18,.11,.09,.055,.04,.09,.13,.22,.27], .014, "#173946", "#7fadb1", .009);
  mist(shore * .72, shore * .28, .1);
  glow(focus, shore, w * .45, h * .19, "#7bcbc7b0");
  ridge([.12,.15,.1,.12,.08,.16,.17,.14,.1,.07,.04,.018,.015,.035,.08,.15,.19], .006, "#0b232e", "#41636b", .022);
  glow(focus, shore, w * .36, h * .12, "#82f4da9c");
  ridge([.12,.13,.12,.07,.08,.12,.09,.08,.06,.035,.018,.006,.005,.009,.03,.065,.105], .003, "#06181e", "#1d383d", .013);

  // Reflect the ridgeline in irregular scanlines, then light the water under the cube.
  const lake = h - shore;
  const reflection = document.createElement("canvas");
  reflection.width = w;
  reflection.height = lake;
  reflection.getContext("2d").drawImage(canvas, 0, shore - lake, w, lake, 0, 0, w, lake);
  ctx.fillStyle = "#03131d";
  ctx.fillRect(0, shore, w, lake);
  for (let y = 0; y < lake; y++) {
    const depth = y / lake;
    const offset = (random() - .5) * depth * w * .07;
    ctx.globalAlpha = (.55 - depth * .45) * (.55 + random() * .45);
    ctx.drawImage(reflection, 0, lake - 1 - Math.floor(y * .85), w, 1, offset, shore + y, w, 1);
  }
  ctx.globalAlpha = 1;
  glow(focus, shore + lake * .08, w * .19, lake * .66, "#18e7c479");
  glow(focus, shore + lake * .08, w * .115, lake * .11, "#92ffe9a3");
  for (let i = 0; i < w * 2; i++) {
    const x = random() * w;
    const z = random();
    const beam = Math.exp(-(((x - focus) / (w * (.11 - z * .065))) ** 2));
    ctx.globalAlpha = random() * (.11 + beam * .8) * (1 - z);
    ctx.fillStyle = beam > .3 ? "#83ffe8" : "#9cdae8";
    ctx.fillRect(x, shore + z * lake, (random() ** 2 * 55 + 1) * scale, .7 * scale);
  }
  ctx.globalAlpha = 1;
}
let resizeTimer;
window.addEventListener("resize", () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(paintScene, 180);
});
paintScene();
