import {Color,DataTexture,LinearFilter} from 'three'

// Parallel Traditional Chinese and English trading names. The final
// columns describe the hot gas, border, enamel and shop-window light.
export const shops=[
  ['金燕酒家','GOLDEN SWALLOW','蝦餃 • 燒賣 • 叉燒包','ff4729','ffcd69','501919','ffb45f'],
  ['樂船琴行','LITTLE FERRY MUSIC','結他 • 鋼琴 • 配件','50d2ff','ff5773','103757','deedf7'],
  ['南洋冰室','NANYANG CAFE','奶茶 • 紅豆冰 • 多士','f98047','50f9c9','10413c','ffa755'],
  ['鳳鳴唱片','FIREBIRD RECORDS','本地 • 黑膠 • 影碟','ff5387','77b8ff','3a2034','fe8749'],
  ['玉雲茶莊','JADE CLOUD TEA','普洱 • 龍井 • 香片','a5f15a','ffe6a8','243c26','ffab61'],
  ['霽月餅家','CLEAR MOON BAKERY','蛋撻 • 菠蘿包 • 雞批','ffaf3c','ff4641','530f18','ffc568'],
  ['好景戲院','GOODVIEW CINEMA','即日上映 • 戲票預售','ff5e41','ffd679','1b1e27','ffb250'],
  ['碧波旅店','BLUE WAVE HOTEL','客房 • 套房 • 夜宿','57e4fa','ff5785','173547','a2daff'],
  ['雙環鐘錶','TWIN DIAL','名錶 • 維修 • 鑲嵌','ffcc72','e9edff','20252c','ffe0ac'],
  ['虹光相館','RAINBOW PHOTO','菲林 • 沖曬 • 影印','ff4355','75e1ff','531724','e7f8ff'],
  ['白鷗藥房','GULL PHARMACY','配藥 • 護理 • 保健','88ffa6','dbeeff','144337','cbecff'],
  ['長樂大押','EVERJOY PAWN','典當 • 金飾 • 珠寶','ff3525','78fea0','232d26','ffc45d'],
  ['海麟酒樓','SEA KIRIN','海鮮 • 點心 • 小菜','46ffc2','ff9237','10352e','ffc473'],
  ['彗星桌球','COMET BILLIARDS','英式 • 美式 • 私人場','60fecd','ffca51','0b322c','9bd7e2'],
  ['海棠裁縫','BEGONIA TAILOR','西裝 • 裙褂 • 恤衫','fe748f','ffeaa7','4b1830','ffe4aa'],
  ['鳴鳳金行','PHOENIX GOLD','足金 • 鑽飾 • 玉器','ffcc54','ff3c22','500c10','ffcc88'],
  ['萬象書屋','INFINITY BOOKS','書報 • 雜誌 • 文具','ebb380','e6edfe','40332b','ffe5a8'],
  ['牛記粉麵','OX NOODLES','牛腩 • 魚蛋 • 雲吞','ff5e3f','ffea79','49141a','fff3ca'],
  ['東霓舞廳','EASTERN NEON','駐場樂隊 • 現場演奏','ff4aa9','53d1ff','271732','e087aa'],
  ['杏林藥行','APRICOT HERBS','參茸 • 海味 • 藥材','ff3635','ffe6a2','48181a','f6d39c'],
  ['花時花店','THE FLOWER HOUR','鮮花 • 花束 • 禮品','ff9fd3','b6ffa6','30453a','fde2af'],
  ['明鏡眼鏡','LUMEN OPTICAL','驗眼 • 配鏡 • 太陽鏡','62caff','f1f8ff','142940','c6ebff'],
  ['利星理髮','STAR BARBER','剪髮 • 修面 • 燙髮','ff6d59','77befe','27283e','ffeabf'],
  ['青石茶座','BLUESTONE','手沖咖啡 • 輕食 • 茶','63d5ec','f3ffd1','142b34','f6b76b']
].map(([name,english,note,gas,rim,paint,inside])=>({
  name,english,note,gas:'#'+gas,rim:'#'+rim,paint:'#'+paint,inside:'#'+inside,
  light:new Color('#'+inside),sign:new Color('#'+gas).lerp(new Color('#'+rim),.14)
}))

// The facade and asphalt shaders sample this common world-space irradiance
// field. Each contribution is a cosine falloff from the shop opening or the
// projecting tube bank, accumulated in linear light. Black at the texture rim.
export function streetLighting(stores) {
  const size=1024,rect=[-396,-448,792,808]
  const pixels=new Uint8Array(size*size*4)
  const sx=size/rect[2],sz=size/rect[3]
  let left=0,right=size-1,top=0,bottom=size-1
  function source(x,z,radius,c,intensity) {
    const px=(x-rect[0])*sx-.5, py=(z-rect[1])*sz-.5
    const r=radius*sx, scale=1/(r*r)
    if(px+r<left||py+r<top||px-r>right||py-r>bottom)return
    for(let y=Math.max(top,Math.ceil(py-r));y<=Math.min(py+r,bottom);y++) {
      const k=(y-py)*(y-py)
      for(let u=Math.max(left,Math.ceil(px-r));u<=Math.min(px+r,right);u++) {
        const a=1-((u-px)*(u-px)+k)*scale
        if(a<=0)continue
        const e=255*intensity*a*a*a
        const i=(y*size+u)*4
        pixels[i]=Math.min(255,pixels[i]+e*c.r+.5)
        pixels[i+1]=Math.min(255,pixels[i+1]+e*c.g+.5)
        pixels[i+2]=Math.min(255,pixels[i+2]+e*c.b+.5)
        pixels[i+3]=255
      }
    }
  }
  function paint() {
    for(const s of stores){
      if(s.dark)continue
      const {x,z,nx,nz,depth,w,style,projecting,reach,seed}=s
      const {light,sign}=shops[style]
      const d=depth+.23
      source(x+nx*d,z+nz*d,1.2+.46*w,light,.094+.093*seed)
      if(projecting){
        source(x+nx*reach*.46,z+nz*reach*.46,1.8,sign,.36)
        source(x+nx*reach,z+nz*reach,2.75,sign,.16)
      }
    }
  }
  paint()
  const texture=new DataTexture(pixels,size,size)
  texture.name='Neon and shop-window irradiance'
  texture.magFilter=texture.minFilter=LinearFilter
  texture.needsUpdate=true
  let uploaded=false
  texture.onUpdate=()=>{uploaded=true}
  function relight(changes){
    // Repaint the affected rectangle in the original order. Subtracting
    // from saturated pixels would also switch off neighbouring shops.
    left=top=size-1
    right=bottom=0
    for(const s of changes){
      const radius=Math.max(s.reach+2.75,s.depth+1.43+.46*s.w)*sx+1
      const x=(s.x-rect[0])*sx-.5,y=(s.z-rect[1])*sz-.5
      left=Math.max(0,Math.min(left,Math.floor(x-radius)))
      right=Math.min(size-1,Math.max(right,Math.ceil(x+radius)))
      top=Math.max(0,Math.min(top,Math.floor(y-radius)))
      bottom=Math.min(size-1,Math.max(bottom,Math.ceil(y+radius)))
    }
    if(bottom-top+texture.updateRanges.length>80){
      texture.clearUpdateRanges()
      uploaded=false
    }
    const width=(right-left+1)*4
    for(let y=top;y<=bottom;y++){
      const start=(size*y+left)*4
      pixels.fill(0,start,start+width)
      if(uploaded)texture.addUpdateRange(start,width)
    }
    paint()
    texture.needsUpdate=true
  }
  return {texture,rect,revision:0,relight}
}
