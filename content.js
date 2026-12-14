// ISOLATED dünyası. Her sekmede yalnızca etkin dersin altyazılarını sakla.
(() => {
  "use strict";

  const { parseVTT, convertToSRT } = globalThis.UdemyVttParser;
  const { createTimeline, bindPlayback, bindWords } = globalThis.UdemyStudy;
  const subtitles = new Map();
  let lesson = location.pathname;
  let captureLesson;
  let player;

  function checkLesson() {
    // /course/<kurs>/learn/lecture/<id> yolu dersi belirler.
    // Konum parametreleri ve #overview gibi sekmeler dersi değiştirmez.
    if (lesson === location.pathname) return;
    lesson = location.pathname;
    subtitles.clear();
    player?.reset();
    console.info("[UdemyDualSub] Ders değişti, altyazı önbelleği temizlendi.");
  }

  function onMessage(event) {
    if (event.source !== window || event.origin !== location.origin) return;
    if (event.data?.type === "UDEMY_VTT_LESSON" && typeof event.data.path === "string") {
      captureLesson = event.data.path;
      return;
    }
    if (event.data?.type !== "UDEMY_VTT_CAPTURED") return;

    const payload = event.data.payload;
    if (!payload || typeof payload.url !== "string" || !/\.vtt/i.test(payload.url)
      || typeof payload.lang !== "string" || !/^[\w-]{2,20}$/.test(payload.lang)
      || typeof payload.content !== "string") return;

    // pushState sonrasında ilk yanıt, zamanlayıcıdan önce gelebilir.
    checkLesson();
    if (captureLesson && captureLesson !== lesson) return;
    const { lang, content } = payload;
    if (subtitles.get(lang)?.content === content) return;

    const cues = parseVTT(content);
    if (!cues.length) return;
    subtitles.set(lang, { lang, content, cues, timeline: createTimeline(cues) });
    player?.refresh();
    console.info("[UdemyDualSub] Yakalanan dil: " + lang + " (" + cues.length + " altyazı kaydı)");
  }

  // Konsol ve sonraki fazlar için salt okunur erişim. Map sayfaya açılmaz.
  globalThis.UdemyDualSub = Object.freeze({
    getLanguages() {
      checkLesson();
      return [...subtitles.keys()];
    },
    getSRT(lang) {
      checkLesson();
      return convertToSRT(subtitles.get(lang)?.cues ?? []);
    },
  });

  window.addEventListener("popstate", checkLesson);
  window.navigation?.addEventListener("currententrychange", checkLesson);
  window.setInterval(checkLesson, 500);
  window.addEventListener("message", onMessage);
  window.postMessage({ type: "UDEMY_VTT_READY" }, location.origin);

  const storageKey = "udemyDualSubSettings";
  const defaults = { enabled: true, primary: "", secondary: "tr", size: 24, hideNative: true, autoPause: false };
  const minSize = 14;
  const maxSize = 48;

  async function loadSettings() {
    const settings = { ...defaults };
    try {
      const saved = (await chrome.storage.local.get(storageKey))[storageKey];
      if (saved) {
        for (const key of Object.keys(defaults)) {
          if (typeof saved[key] === typeof defaults[key]) settings[key] = saved[key];
        }
        settings.size = Math.min(maxSize, Math.max(minSize, settings.size));
      }
    } catch {
      console.warn("[UdemyDualSub] Kayıtlı ayarlar okunamadı.");
    }
    return settings;
  }

  function baseCode(code) {
    return code.split(/[-_]/)[0].toLowerCase();
  }

  // Bölge kodu dersler arasında değişirse aynı dilin yakalanan sürümünü kullan.
  function resolveLanguages(settings, video) {
    const codes = [...subtitles.keys()];
    const match = code => codes.includes(code) ? code : codes.find(c => baseCode(c) === baseCode(code));
    const original = video.querySelector("track[default][srclang]")?.srclang || "";
    // Otomatik seçim, sadece ikinci satıra ait dili üst satırda tekrarlamaz.
    let secondary = match(settings.secondary);
    const primary = settings.primary ? match(settings.primary)
      : [match("en"), match(original), ...codes].find(code => code && code !== secondary);
    if (primary === secondary) secondary = undefined;
    return { primary, secondary };
  }

  function setText(node, value) {
    if (node.textContent !== value) node.textContent = value;
  }

  // Arayüz yalnızca bir kez oluşturulur. Altyazı içeriği HTML olarak yorumlanmaz.
  function createOverlay(change, saveSrt) {
    function element(tag, className, text = "") {
      const node = document.createElement(tag);
      node.className = "uds-" + className;
      if (text) node.textContent = text;
      return node;
    }
    function button(name, label, text) {
      const node = element("button", name, text);
      node.type = "button";
      node.setAttribute("aria-label", label);
      return node;
    }

    const root = document.createElement("div");
    root.id = "udemy-dual-sub-overlay";
    root.lang = "tr";
    root.dir = "ltr";
    const captions = element("div", "captions");
    const primary = element("div", "primary");
    const secondary = element("div", "secondary");
    const tip = element("span", "word-tip");
    tip.setAttribute("role", "status");
    tip.hidden = true;
    primary.dir = secondary.dir = "auto";
    captions.append(primary, secondary, tip);

    const controls = element("div", "controls");
    const menu = button("menu-button", "Çift altyazı ayarları");
    const badge = element("span", "badge");
    menu.append(element("span", "icon"), badge, element("span", "arrow"));
    const panel = element("div", "panel");
    panel.id = "uds-settings";
    panel.setAttribute("role", "group");
    panel.setAttribute("aria-label", "Çift altyazı ayarları");
    menu.setAttribute("aria-controls", panel.id);
    const header = element("div", "header", "Çift altyazı");
    const toggle = button("toggle", "Çift altyazı");
    header.append(toggle);
    panel.append(header);

    function languageRow(key, name) {
      const row = element("label", "language");
      const select = element("select", key + "-select");
      select.addEventListener("change", () => change(key, select.value));
      row.append(element("span", key + "-label", name), select);
      panel.append(row);
      return select;
    }
    const selects = {
      primary: languageRow("primary", "Birincil dil"),
      secondary: languageRow("secondary", "İkincil dil"),
    };
    const sizes = element("div", "sizes", "Yazı boyutu");
    const stepper = element("div", "stepper");
    const decrease = button("decrease", "Yazıyı küçült", "A−");
    const increase = button("increase", "Yazıyı büyüt", "A+");
    const size = element("output", "size");
    stepper.append(decrease, size, increase);
    sizes.append(stepper);
    const nativeRow = element("label", "native", "Udemy altyazısını gizle");
    const hideNative = element("input", "hide-native");
    hideNative.type = "checkbox";
    nativeRow.append(hideNative);
    const pauseRow = element("div", "pause-row", "Cümle sonunda duraklat");
    const autoPause = button("auto-pause", "Cümle sonunda duraklat");
    autoPause.addEventListener("click", () => change("autoPause", autoPause.getAttribute("aria-pressed") !== "true"));
    pauseRow.append(autoPause);

    const exports = element("section", "exports");
    exports.append(element("span", "export-title", "SRT İndir"));
    const actions = element("div", "actions");
    const downloads = {};
    for (const [key, label] of [["primary", "Birincil dil"], ["secondary", "İkincil dil"], ["dual", "Çift dil"]]) {
      const action = button("download-" + key, label + " SRT indir");
      action.title = label + " SRT indir";
      action.addEventListener("click", () => saveSrt(key));
      downloads[key] = action;
      actions.append(action);
    }
    exports.append(actions);
    const hint = element("div", "hint");
    hint.setAttribute("role", "status");
    panel.append(sizes, nativeRow, pauseRow, exports, hint);
    const notice = element("span", "notice");
    notice.setAttribute("role", "status");
    notice.hidden = true;
    controls.append(menu, panel);
    root.append(captions, controls, notice);

    function open(show) {
      panel.hidden = !show;
      if (show) notice.hidden = true;
      menu.setAttribute("aria-expanded", String(show));
    }
    open(false);
    menu.addEventListener("click", () => open(panel.hidden));
    toggle.addEventListener("click", () => change("enabled", toggle.getAttribute("aria-pressed") !== "true"));
    hideNative.addEventListener("change", () => change("hideNative", hideNative.checked));
    decrease.addEventListener("click", () => change("size", Number(size.value) - 2));
    increase.addEventListener("click", () => change("size", Number(size.value) + 2));

    // Panel tıklamaları ve klavye kısayolları oynatmayı tetiklemesin.
    for (const type of ["pointerdown", "mousedown", "click", "dblclick", "keyup"]) {
      controls.addEventListener(type, event => event.stopPropagation());
    }
    controls.addEventListener("keydown", event => {
      event.stopPropagation();
      if (event.key === "Escape" && !panel.hidden) {
        event.preventDefault();
        open(false);
        menu.focus({ preventScroll: true });
      }
    });
    document.addEventListener("pointerdown", event => {
      if (!panel.hidden && !controls.contains(event.target)) open(false);
    }, true);
    controls.addEventListener("focusout", event => {
      if (event.relatedTarget && !controls.contains(event.relatedTarget)) open(false);
    });

    return { root, primary, secondary, tip, menu, badge, toggle, selects, size, decrease, increase,
      hideNative, autoPause, downloads, hint, notice, open };
  }

  function languageName(code) {
    if (code === "unknown") return "Bilinmeyen dil";
    try {
      return languageNames.of(baseCode(code));
    } catch {
      return code;
    }
  }

  const languageNames = new Intl.DisplayNames(["tr"], { type: "language" });

  function updatePanel(ui, settings, selected) {
    const codes = [...subtitles.keys()];
    const wanted = { primary: settings.primary || "en", secondary: settings.secondary };
    for (const key of ["primary", "secondary"]) {
      const select = ui.selects[key];
      const options = codes.map(code => {
        const duplicate = codes.some(other => other !== code && baseCode(other) === baseCode(code));
        return new Option(languageName(code) + (duplicate ? " (" + code + ")" : ""), code);
      });
      if (!selected[key]) {
        const waiting = new Option(languageName(wanted[key]) + " …", "");
        waiting.disabled = true;
        options.unshift(waiting);
      }
      select.replaceChildren(...options);
      select.value = selected[key] || "";
      select.disabled = !codes.length;
      ui[key].lang = (selected[key] || wanted[key]).replaceAll("_", "-");
    }

    const missing = !selected.primary ? "primary" : !selected.secondary ? "secondary" : null;
    const hint = !missing ? "" : !codes.length
      ? "CC menüsünden dili bir kez seçin. Çift altyazı için iki dili sırayla seçin."
      : "CC menüsünden " + languageName(wanted[missing]) + " dilini bir kez seçin.";
    setText(ui.hint, hint);
    ui.menu.title = hint || "Çift altyazı ayarları";
    ui.menu.classList.toggle("uds-waiting", Boolean(hint));
    const labels = [selected.primary || wanted.primary, selected.secondary || wanted.secondary]
      .map(code => code === "unknown" ? "?" : baseCode(code).toUpperCase());
    setText(ui.badge, settings.enabled ? labels.join(" / ") : "Kapalı");
    ui.toggle.setAttribute("aria-pressed", String(settings.enabled));
    ui.autoPause.setAttribute("aria-pressed", String(settings.autoPause));
    ui.autoPause.disabled = !settings.enabled;
    setText(ui.downloads.primary, labels[0]);
    setText(ui.downloads.secondary, labels[1]);
    setText(ui.downloads.dual, "Çift");
    ui.downloads.primary.disabled = !selected.primary;
    ui.downloads.secondary.disabled = !selected.secondary;
    ui.downloads.dual.disabled = !selected.primary || !selected.secondary;
    ui.hideNative.checked = settings.hideNative;
    ui.size.value = settings.size;
    ui.decrease.disabled = settings.size <= minSize;
    ui.increase.disabled = settings.size >= maxSize;
    ui.root.style.setProperty("--uds-size", settings.size + "px");
  }

  // Önizleme ve gizli videolar arasından görünür, oynayan ders videosunu seç.
  function findVideo() {
    if (!location.pathname.startsWith("/course/")) return null;
    const scope = document.fullscreenElement || document;
    if (scope instanceof HTMLVideoElement) return scope;
    let best = null;
    let bestScore = -1;
    for (const video of scope.querySelectorAll("video")) {
      if (!video.checkVisibility({ checkVisibilityCSS: true, checkOpacity: true })) continue;
      const rect = video.getBoundingClientRect();
      if (!rect.width || !rect.height) continue;
      const visibleWidth = Math.max(0, Math.min(innerWidth, rect.right) - Math.max(0, rect.left));
      const visibleHeight = Math.max(0, Math.min(innerHeight, rect.bottom) - Math.max(0, rect.top));
      const area = visibleWidth * visibleHeight;
      const score = area * (video.paused || video.ended ? 1 : 4) || rect.width * rect.height / 1e6;
      if (score > bestScore) {
        best = video;
        bestScore = score;
      }
    }
    return best;
  }

  function findHost(video) {
    const full = document.fullscreenElement;
    const container = video.parentElement.closest(
      '[data-purpose="video-player"], [data-purpose="video-player-container"], [class*="video-player--container"], .video-js'
    );
    if (full && full !== video && (!container || !full.contains(container))) return full;
    return container || video.parentElement;
  }

  function startPlayer(settings) {
    let video;
    let host;
    let selected = {};
    let frame;
    let session, playback, renderWords, noticeTimer;
    const ui = createOverlay(change, saveSrt);
    const { root } = ui;
    const resize = new ResizeObserver(schedule);

    function notify(text) {
      clearTimeout(noticeTimer);
      setText(ui.notice, text);
      ui.notice.hidden = false;
      noticeTimer = setTimeout(() => { ui.notice.hidden = true; }, 4200);
    }

    function saveSrt(key) {
      checkLesson();
      if (!video?.isConnected) return;
      const keys = key === "dual" ? ["primary", "secondary"] : [key];
      const tracks = keys.map(name => subtitles.get(selected[name]));
      ui.open(false);
      try {
        const filename = globalThis.UdemySrtExporter.download(tracks);
        notify("İndirme başlatıldı · " + filename);
      } catch {
        notify("SRT oluşturulamadı. CC menüsünden dili bir kez seçin.");
      }
    }

    function change(key, value) {
      if (key === "primary" || key === "secondary") {
        // Diğer satırdaki dili seçmek iki dili yer değiştirir.
        const other = key === "primary" ? "secondary" : "primary";
        if (selected[other] === value) settings[other] = selected[key] || settings[key] || "en";
      }
      settings[key] = value;
      refresh();
      chrome.storage.local.set({ [storageKey]: settings }).catch(() => {
        console.warn("[UdemyDualSub] Ayarlar bu sekme için uygulandı ancak kaydedilemedi.");
      });
    }

    function shortcut(event) {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey
        || event.shiftKey || event.isComposing || event.repeat) return;
      const key = event.key.toLowerCase();
      if (!["a", "s", "arrowleft"].includes(key)) return;
      if (event.composedPath().some(node => node.isContentEditable
        || node.matches?.('input, textarea, select, [role="textbox"], [role="slider"], [role="combobox"]'))) return;

      checkLesson();
      if (!video?.isConnected) return;
      if (key === "s") change("enabled", !settings.enabled);
      else if (!settings.enabled || !playback.replay()) return;
      // Etkin cümle yokken sol ok oynatıcının kendi sarma işlevine bırakılır.
      event.preventDefault();
      event.stopImmediatePropagation();
    }

    function render(time) {
      const textAt = key => settings.enabled ? subtitles.get(selected[key])?.timeline.at(time)?.text ?? "" : "";
      renderWords(textAt("primary"));
      setText(ui.secondary, textAt("secondary"));
    }

    function refresh() {
      if (!video) return;
      selected = resolveLanguages(settings, video);
      updatePanel(ui, settings, selected);
      // Yakalanmış bir dil yokken oynatıcının altyazısını devre dışı bırakma.
      const hide = Boolean(settings.enabled && settings.hideNative && (selected.primary || selected.secondary));
      host.toggleAttribute("data-uds-hide-native", hide && host !== document.body);
      video.toggleAttribute("data-uds-hide-native", hide);
      if (subtitles.size && ui.notice.dataset.missing) {
        ui.notice.hidden = true;
        delete ui.notice.dataset.missing;
      }
      const main = subtitles.get(selected.primary || selected.secondary);
      playback.configure(main?.timeline, settings.enabled && settings.autoPause);
    }

    function detach() {
      if (!video) return;
      // Udemy aynı video öğesini yeniden kullansa bile önceki dersin dinleyicileri
      // ve bekleyen duraklatma zamanlayıcısı bu noktada sonlandırılır.
      session.abort();
      session = playback = renderWords = null;
      clearTimeout(noticeTimer);
      ui.notice.hidden = true;
      delete ui.notice.dataset.missing;
      resize.disconnect();
      host.removeAttribute("data-uds-anchor");
      host.removeAttribute("data-uds-hide-native");
      video.removeAttribute("data-uds-hide-native");
      ui.open(false);
      root.remove();
      root.removeAttribute("popover");
      ui.primary.replaceChildren();
      setText(ui.secondary, "");
      selected = {};
      video = host = null;
    }

    function attach(active, parent) {
      video = active;
      host = parent;
      if (getComputedStyle(host).position === "static") host.setAttribute("data-uds-anchor", "");
      session = new AbortController();
      const { signal } = session;
      renderWords = bindWords(video, ui.primary, ui.tip, signal);
      playback = bindPlayback(video, render, signal);
      window.addEventListener("keydown", shortcut, { capture: true, signal });
      resize.observe(video);
      resize.observe(host);
      refresh();

      // Önbellekteki dosya ağ yakalayıcısına ulaşmamış olabilir.
      if (!subtitles.size) {
        noticeTimer = setTimeout(() => {
          if (!subtitles.size && settings.enabled && ui.menu.getAttribute("aria-expanded") === "false") {
            ui.notice.dataset.missing = "true";
            notify("CC menüsünden dili bir kez seçin.");
          }
        }, 1500);
      }
    }

    function position() {
      // Tek başına tam ekran olan <video> çocuk DOM çizmez. Manuel popover,
      // satırları videonun üzerinde tarayıcının üst katmanına taşır.
      if (document.fullscreenElement === video) {
        ui.open(false);
        root.popover = "manual";
        if (!root.matches(":popover-open")) root.showPopover();
        return;
      }
      if (root.hasAttribute("popover")) {
        if (root.matches(":popover-open")) root.hidePopover();
        root.removeAttribute("popover");
      }

      // Kapsayıcı başlık veya ayrı kontrol çubuğu da içeriyorsa videonun sınırlarını izle.
      const rect = video.getBoundingClientRect();
      const parent = root.offsetParent || host;
      const bounds = parent.getBoundingClientRect();
      const sx = bounds.width / parent.offsetWidth || 1;
      const sy = bounds.height / parent.offsetHeight || 1;
      const left = (rect.left - bounds.left) / sx + parent.scrollLeft - parent.clientLeft;
      const top = (rect.top - bounds.top) / sy + parent.scrollTop - parent.clientTop;
      Object.assign(root.style, {
        left: left + "px", top: top + "px", width: rect.width / sx + "px", height: rect.height / sy + "px",
      });
    }

    function reconcile() {
      frame = null;
      checkLesson();
      const active = findVideo();
      const parent = active && findHost(active);
      if (active !== video || parent !== host) {
        detach();
        if (!active) return;
        attach(active, parent);
      }
      if (!video) return;
      if (root.parentElement !== host) host.append(root);
      position();
    }

    function schedule() {
      if (!frame) frame = requestAnimationFrame(reconcile);
    }

    function hasVideo(node) {
      return node instanceof HTMLVideoElement || Boolean(node.querySelector?.("video"));
    }

    // Menü ve altyazı metninin kendi değişiklikleri taramayı yeniden tetiklemez.
    const observer = new MutationObserver(records => {
      for (const record of records) {
        if (root.contains(record.target)) continue;
        if (record.type === "attributes" ? hasVideo(record.target)
          : [...record.addedNodes, ...record.removedNodes].some(node => node === root || hasVideo(node))) {
          schedule();
          return;
        }
      }
    });
    observer.observe(document.documentElement, {
      childList: true, subtree: true, attributes: true, attributeFilter: ["class", "style", "hidden", "src"],
    });
    for (const type of ["play", "pause", "loadedmetadata", "fullscreenchange"]) {
      document.addEventListener(type, schedule, true);
    }
    window.addEventListener("resize", schedule);
    schedule();
    return { refresh, reset() { detach(); schedule(); } };
  }

  // Mesaj dinleyicisi, depolama işlemi bitmeden gelen VTT'leri de alır.
  if (typeof document !== "undefined") {
    loadSettings().then(settings => { player = startPlayer(settings); });
  }
})();
