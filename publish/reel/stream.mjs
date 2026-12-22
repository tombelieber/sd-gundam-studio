// Unit films use native progressive MP4. Strike Freedom uses native HLS on
// iOS and the MSE bridge only where required. Both have a separate HD file.
export function stream(video, onError, film) {
  let active, hd
  function detach() {
    if (!active) return
    const old = active
    active = null
    old.abort.abort()
    old.engine?.destroy()
    video.removeAttribute('src')
    video.load()
  }
  function stop() {
    detach()
    if (hd) URL.revokeObjectURL(hd)
    hd = null
  }

  async function load(quality, at, resume) {
    detach()
    const job = { abort: new AbortController(), at, resume }
    active = job
    const { signal } = job.abort
    const failed = () => {
      if (active === job) onError(quality, video.currentTime || job.at)
    }
    video.addEventListener('error', failed, { once: true, signal })
    video.addEventListener('loadedmetadata', () => {
      if (job.at > 0) video.currentTime = job.at
    }, { once: true, signal })

    try {
      if (quality === 'hd') {
        // Some static hosts answer byte-range requests with the full MP4.
        // The short HD film remains seekable as a blob without 206 support.
        // Keep a single URL for this player. WebKit can still read from
        // it while the next quality is loading.
        if (!hd) {
          const response = await fetch(film?.hd ?? '/reel/fallback.mp4', { signal })
          if (!response.ok) return failed()
          const bytes = await response.blob()
          if (active !== job) return
          hd = URL.createObjectURL(bytes)
        }
        video.src = hd
      } else if (film) {
        video.src = film.uhd
      } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
        video.src = '/reel/film.m3u8'
      } else {
        const { default: Hls } = await import('./hls.mjs')
        if (active !== job) return
        if (!Hls.isSupported()) return failed()
        const hls = job.engine = new Hls({startPosition: at, maxBufferLength: 17})
        hls.on(Hls.Events.ERROR, (_, data) => { if (data.fatal) failed() })
        hls.loadSource('/reel/film.m3u8')
        hls.attachMedia(video)
      }
      if (active === job && job.resume) await video.play()
    } catch (error) {
      if (active !== job || error.name === 'AbortError') return
      if (error.name !== 'NotAllowedError') failed()
    }
  }
  function seek(time) {
    if (active) active.at = time
    if (video.readyState > 0) video.currentTime = time
  }
  function play() {
    if (active) active.resume = true
    return video.src ? video.play() : Promise.resolve()
  }
  return {load, stop, seek, play}
}
