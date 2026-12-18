export function describeBootError(error,t){
  const message=error?.message||''
  if(error?.code==='WEBGL2_UNAVAILABLE'||/webgl|context/i.test(message))return {
    code:'WEBGL2_UNAVAILABLE',
    title:t('WebGL 2 is unavailable in this browser.','瀏覽器未能啟用 WebGL 2。'),
    detail:t('Enable Graphics Acceleration in browser settings, then relaunch your browser.','請喺瀏覽器設定開啟「圖像加速」，再重新啟動瀏覽器。')
  }
  if(error?.code==='ASSET_LOAD_FAILED'||(error instanceof TypeError&&/fetch|network|load/i.test(message))||
    /unavailable|incomplete|network/i.test(message))return {
    code:'ASSET_LOAD_FAILED',
    title:t('Could not download game assets.','未能下載遊戲檔案。'),
    detail:t('Check your connection and tap Reload.','請檢查網絡連線，再按重新載入。')
  }
  return {
    code:'INIT_FAILED',
    title:t('Could not start 3D graphics.','未能啟動 3D 畫面。'),
    detail:t('Reload the page or update your browser.','請重新載入頁面或更新瀏覽器。')
  }
}
