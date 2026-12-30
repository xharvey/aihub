// 音频管理：仅播放包内预制 44.1kHz MP3，不阻塞首屏，切后台自动暂停。
export function createAudio(tracks) {
  let bgm = null;
  let visible = false;
  let muted = false;
  const sfxPool = {};

  function ensureBgm() {
    if (bgm || !tracks.bgm) return bgm;
    try {
      bgm = new Audio(tracks.bgm);
      bgm.loop = true;
      bgm.volume = 0.42;
    } catch (_) {
      bgm = null;
    }
    return bgm;
  }

  function tryPlayBgm() {
    if (!visible || muted) return;
    const a = ensureBgm();
    if (!a) return;
    try {
      const p = a.play();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch (_) {}
  }

  function pauseBgm() {
    if (!bgm) return;
    try { bgm.pause(); } catch (_) {}
  }

  function playSfx(key, volume = 0.72) {
    if (!visible || muted || !tracks[key]) return;
    try {
      let a = sfxPool[key];
      if (!a) {
        a = new Audio(tracks[key]);
        sfxPool[key] = a;
      }
      a.volume = volume;
      a.currentTime = 0;
      const p = a.play();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch (_) {}
  }

  function setVisible(nextVisible) {
    visible = Boolean(nextVisible);
    if (visible) tryPlayBgm();
    else pauseBgm();
  }

  function unlock() {
    tryPlayBgm();
  }

  function toggleMute() {
    muted = !muted;
    if (muted) pauseBgm();
    else tryPlayBgm();
    return muted;
  }

  return {
    playSfx,
    setVisible,
    unlock,
    toggleMute,
    get muted() { return muted; },
  };
}
