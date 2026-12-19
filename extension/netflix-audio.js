"use strict";

/*
 * Runs in Netflix's own page (the MAIN world), where its player lives: reads the language of
 * the audio track being played and leaves it on <html data-immersionlog-audio> for content.js.
 * Reads only; sends nothing anywhere.
 */
(() => {
  if (window.__immersionlogAudio) return;
  window.__immersionlogAudio = true;

  function audioLanguage() {
    try {
      const videoPlayer = window.netflix?.appContext?.state?.playerApp?.getAPI?.()?.videoPlayer;
      const ids = videoPlayer?.getAllPlayerSessionIds?.() ?? [];
      const id = ids.find((s) => String(s).startsWith("watch")) ?? ids[ids.length - 1];
      const track = id == null ? null : videoPlayer.getVideoPlayerBySessionId(id)?.getAudioTrack?.();
      const lang = track?.bcp47 ?? track?.language;
      return typeof lang === "string" ? lang.slice(0, 35) : "";
    } catch {
      return "";
    }
  }

  function update() {
    const lang = audioLanguage();
    const root = document.documentElement;
    if (lang) root.dataset.immersionlogAudio = lang;
    else delete root.dataset.immersionlogAudio;
  }

  update();
  setInterval(update, 2000);
})();
