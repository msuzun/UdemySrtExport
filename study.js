// ISOLATED dünyası. Oynatma ve kelime etkileşimleri yalnızca bağlı video için yaşar.
(() => {
  "use strict";

  // Başlangıç ve bitiş sıraları çakışan altyazılarda farklı olabilir.
  function createTimeline(cues) {
    const byStart = [...cues].sort((a, b) => a.start - b.start);
    const byEnd = [...cues].sort((a, b) => a.end - b.end);
    const maxEnd = [];
    for (const cue of byStart) maxEnd.push(Math.max(maxEnd.at(-1) ?? 0, cue.end));

    function after(list, key, time) {
      let low = 0;
      let high = list.length;
      while (low < high) {
        const mid = (low + high) >>> 1;
        if (list[mid][key] <= time) low = mid + 1;
        else high = mid;
      }
      return low;
    }

    return {
      at(time) {
        const last = after(byStart, "start", time) - 1;
        for (let i = last; i >= 0 && maxEnd[i] > time; i--) {
          if (byStart[i].end > time) return byStart[i];
        }
      },
      nextEnd(time) {
        return byEnd[after(byEnd, "end", time)];
      },
    };
  }

  function resume(video) {
    // Tarayıcı oynatmaya izin vermezse video kullanıcının devam ettirebileceği yerde kalır.
    if (video.readyState > 0) video.play().catch(() => {});
  }

  function bindPlayback(video, render, signal) {
    const path = location.pathname;
    let track, autoPause, pending, held, timer;
    let waiting = false;

    function reset() {
      clearTimeout(timer);
      pending = held = null;
    }

    function sync(event) {
      clearTimeout(timer);
      if (signal.aborted || !video.isConnected || path !== location.pathname) return;
      const type = event?.type;
      const seeking = video.seeking || type === "seeking";
      if (seeking || type === "seeked" || type === "emptied" || type === "ended") reset();
      if (type === "waiting") waiting = true;
      if (["playing", "play", "seeked", "emptied"].includes(type)) waiting = false;
      const time = video.currentTime;
      if (!video.paused) held = null;
      if (autoPause && track && !video.paused && !video.ended && !seeking && video.playbackRate > 0) {
        // Bitiş, sonraki timeupdate olayından önce gelebilir. Zamanlayıcı uyandığında
        // gerçek medya saatini kontrol et, tamponlama sırasında erken duraklatma.
        pending ??= track.nextEnd(time);
        if (pending && time >= pending.end) {
          held = pending;
          pending = null;
          video.pause();
        } else if (pending && !waiting) {
          const delay = 1000 * (pending.end - time) / video.playbackRate;
          timer = setTimeout(sync, Math.max(16, Math.min(delay, 60000)));
        }
      } else {
        pending = null;
      }
      // Bitişik cümlelerde son biten cümle, kullanıcı devam edene kadar ekranda kalır.
      const position = held ? Math.max(held.start, held.end - 0.001) : time;
      render(video.ended || type === "emptied" ? NaN : position);
    }

    for (const type of ["timeupdate", "loadedmetadata", "play", "playing", "pause", "waiting",
      "seeking", "seeked", "ratechange", "ended", "emptied"]) {
      video.addEventListener(type, sync, { signal });
    }
    signal.addEventListener("abort", reset, { once: true });

    return {
      configure(timeline, enabled) {
        if (timeline !== track || enabled !== autoPause) reset();
        track = timeline;
        autoPause = enabled;
        sync();
      },
      replay() {
        const cue = held || track?.at(video.currentTime);
        if (!cue) return false;
        reset();
        video.currentTime = cue.start;
        sync();
        if (video.paused) resume(video);
        return true;
      },
    };
  }

  function bindWords(video, primary, tip, signal) {
    let selected, wasPlaying, language, segmenter;

    function clear(continuePlayback = false) {
      if (!selected) return;
      selected.classList.remove("uds-selected");
      selected = null;
      tip.hidden = true;
      tip.textContent = "";
      if (continuePlayback && wasPlaying && video.paused && video.isConnected) resume(video);
    }

    function choose(word) {
      if (selected === word) return clear(true);
      const playing = selected ? wasPlaying : !video.paused;
      clear();
      wasPlaying = playing;
      video.pause();
      selected = word;
      word.classList.add("uds-selected");
      tip.textContent = word.textContent;
      tip.hidden = false;
      const box = word.getBoundingClientRect();
      const parent = tip.offsetParent.getBoundingClientRect();
      const center = box.left + box.width / 2 - parent.left;
      const half = tip.offsetWidth / 2;
      tip.style.left = Math.max(half, Math.min(center, parent.width - half)) + "px";
    }

    // Tek bir dinleyici grubu, değişen cümlelerdeki tüm kelimeleri yönetir.
    for (const type of ["pointerdown", "mousedown", "dblclick", "click", "keydown"]) {
      primary.addEventListener(type, event => {
        if (!event.target.matches(".uds-word")) return;
        if (type === "keydown" && !["Enter", " "].includes(event.key)) return;
        event.stopPropagation();
        if (type === "click" || type === "keydown" && !event.repeat) {
          event.preventDefault();
          choose(event.target);
        }
      }, { signal });
    }
    primary.addEventListener("pointerleave", () => clear(true), { signal });
    // Aynı cümlede başka bir kelimeye geçilirken oynatmayı arada başlatma.
    primary.addEventListener("focusout", event => {
      if (!primary.contains(event.relatedTarget)) clear(true);
    }, { signal });
    video.addEventListener("play", () => {
      if (!video.paused) clear();
    }, { signal });
    for (const type of ["seeking", "emptied"]) {
      video.addEventListener(type, () => clear(), { signal });
    }
    signal.addEventListener("abort", () => clear(), { once: true });

    return text => {
      if (language === primary.lang && primary.textContent === text) return;
      clear();
      if (language !== primary.lang) {
        language = primary.lang;
        try {
          segmenter = new Intl.Segmenter(language, { granularity: "word" });
        } catch {
          segmenter = new Intl.Segmenter(undefined, { granularity: "word" });
        }
      }
      const fragment = document.createDocumentFragment();
      for (const { segment, isWordLike } of segmenter.segment(text)) {
        if (!isWordLike) {
          fragment.append(segment);
          continue;
        }
        const word = document.createElement("span");
        word.className = "uds-word";
        word.tabIndex = 0;
        word.setAttribute("role", "button");
        word.textContent = segment;
        fragment.append(word);
      }
      primary.replaceChildren(fragment);
    };
  }

  globalThis.UdemyStudy = Object.freeze({ createTimeline, bindPlayback, bindWords });
})();
