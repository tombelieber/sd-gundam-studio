import * as destiny from './destiny.js'
import * as justice from './infinite-justice.js'
import * as legend from './legend.js'
import {commonFor} from './common.js'
export const library={
  destiny:{score:destiny,name:'Destiny',code:'ZGMF-X42S',hero:'blast',pack:'light',labels:['Wings','Flash Edge','Side skirt','Armament','Arondight','Shield','Light wings'],zh:['背翼','閃光刃','側裙甲','武裝','斬艦刀','盾牌','光之翼']},
  'infinite-justice':{score:justice,name:'Infinite Justice',code:'ZGMF-X19A',hero:'griffon',pack:'wingedge',labels:['Fatum-01','Flying wing','Saber rack','Armament','Lacerta','Beam shield','Wing edge'],zh:['飛行器','機翼','劍架','武裝','光劍','光盾','翼刃']},
  legend:{score:legend,name:'Legend',code:'ZGMF-X666S',hero:'legendEx',pack:'formation',labels:['DRAGOON rack','Remote units','Hip launchers','Beam rifle','Twinblade','Beam shield','Beam spikes'],zh:['龍騎兵背盤','龍騎兵','腰側發射器','步槍','雙頭劍','光盾','光刺']}
}
for(const [id,entry] of Object.entries(library)){
  entry.actions=[...entry.score.actions,...commonFor(id)]
  entry.labels=['Helmet','Torso','Waist','Shoulders','Arms','Hands','Legs','Feet',...entry.labels]
  entry.zh=['頭部','胸部','腰部','肩甲','手臂','手掌','腿部','足部',...entry.zh]
}
