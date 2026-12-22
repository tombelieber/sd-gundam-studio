import {surfaceLights} from './surface-lights.js'
import {helmetCoat} from './helmet-coat.js'
import * as T from 'three'
import {surfaceData,wingCoat} from './wing-coat.js'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'

// Preserve every moving transform. Consolidate the glTF primitives below each pivot.
export function groupShells(model, material, retainLights=false, authoredOptics=false) {
 // Native fallback meshes have translucent materials. The offline viewer
 // uses the animated filaments on these very same rigid anchor transforms.
 const optics=[]
 model.traverse(o=>{if(o.isMesh&&o.material?.name.startsWith('Light '))optics.push(o)})
 if(!retainLights)for(const o of optics){o.removeFromParent();o.geometry.dispose();o.material.dispose()}
 const parts=new Map()
 model.updateMatrixWorld(true)
 model.traverse(o=>{
   if(!o.isMesh || (retainLights && o.material?.name.startsWith('Light ')))return
   let root=o.parent
   while(root.parent && root.isGroup && root!==model)root=root.parent
   if(!parts.has(root))parts.set(root,[])
   parts.get(root).push(o)
 })
 const meshes=[]
 for(const [root, primitives] of parts){
   const inv=root.matrixWorld.clone().invert()
   const geometryList=[]
   for(const obj of primitives){
     const g=obj.geometry.clone().applyMatrix4(new T.Matrix4().multiplyMatrices(inv,obj.matrixWorld))
     const m=obj.material
     const base=m.color.clone().convertLinearToSRGB()
     const attr=new Float32Array(g.attributes.position.count*4)
     let property=m.metalness
     if(m.name==='K bronze')property=1.51
     if(m.name==='K champagne')property=1.61
     if(m.name==='K silk')property=1.71
     if(m.name==='Clasp shade')property=1.1
     if(m.name==='Clasp crest')property=1.2
     if(m.name==='Clasp lip')property=1.3
     const coat=m.name.replace(/^Head /,'')
     if(coat==='Sensor')property=4
     if(m.name==='Rose'||m.name==='Peach')property=5
     if(coat==='Optic'||coat==='Core')property=3
     // Trim is pale gold on the original kit and slate blue on a second palette.
     const goldTrim=coat==='Trim'&&(!authoredOptics||base.r>base.b)
     if(coat==='Gold'||goldTrim||(authoredOptics&&coat==='Aureole'))property=2
     // New rigs carry their own optical hues. The original rig keeps the
     // calibrated amber visor and cyan camera response from its finish pass.
     if(authoredOptics&&m.emissive?.getHex()&&m.emissiveIntensity>0)property=5
     if(root.name.startsWith('ZGMF')&&m.name==='Gold')property=2.04
     for(let i=0;i<attr.length;i+=4){attr[i]=base.r;attr[i+1]=base.g;attr[i+2]=base.b;attr[i+3]=property}
     g.setAttribute('paint',new T.BufferAttribute(attr,4))
     for(const name of Object.keys(g.attributes))if(!['paint','position','normal'].includes(name))g.deleteAttribute(name)
     geometryList.push(g)
     obj.removeFromParent();obj.geometry.dispose();m.dispose()
   }
   const g=mergeGeometries(geometryList)
   const family=root.userData.name||root.name
   const band=family==='Helmet'?1:family.startsWith('Shoulder')?2:family.startsWith('Elbow')?3:family.startsWith('Upper arm')?4:family.startsWith('ZGMF')?5:family.startsWith('Bloom')?6:family.startsWith('Plume')?7:/^(Fan|Backpack|Dorsal|Leaf|Crest)/.test(family)?8:/^(Pelvis|Skirt|Rear flap|Binder|Trim|Offset|Return|Cameo|Sash)/.test(family)?9:0
   g.setAttribute('zone',surfaceData(g,primitives,band,family))
   g.computeBoundingSphere()
   const result=new T.Mesh(g,material)
   if(band===1)result.userData.helmet=true
   result.name='Surface '+root.name
   root.add(result)
   meshes.push(result)
   for(const g of geometryList)g.dispose()
 }
 return meshes
}

export function enamel(renderer,camera,scene) {
 const lighting=surfaceLights(renderer,camera,scene)
 const lights=()=>({value:Array.from({length:8},()=>new T.Vector4())})
 const uniforms={opticalCover:{value:0},lightCount:{value:0},lightPoint:lights(),lightColor:lights(),pulseLight:{value:[new T.Vector4(0,0,0,0),new T.Vector4(0,0,0,0)]},...lighting.uniforms,clay:{value:0},energy:{value:0},flash:{value:0}}
 const material=new T.ShaderMaterial({
 uniforms,
 vertexShader:`
 attribute vec4 paint;
 attribute vec4 zone;
 varying vec4 dye;
 varying vec3 coat;
 varying vec4 panelPoint;
 varying vec3 n,v,p;
 varying vec3 plumeAxis,plumeRadial;
 void main(){
  dye=paint;
  panelPoint=vec4(position,zone.x);
  coat=vec3(zone.y,zone.zw/255.);
  vec4 pos=modelViewMatrix*vec4(position,1.);
  gl_Position=projectionMatrix*pos;
  n=normalMatrix*normal;
  plumeAxis=normalize(modelViewMatrix[1].xyz);
  plumeRadial=mat3(modelViewMatrix)*vec3(position.x,0.,position.z);
  v=-pos.xyz;
  p=(modelMatrix*vec4(position,1.)).xyz;
 }`,
 fragmentShader:`
 varying vec4 dye;
 varying vec3 coat;
 varying vec4 panelPoint;
 varying vec3 n,v,p;
 varying vec3 plumeAxis,plumeRadial;
 uniform vec3 key,headKey;
 uniform bool dualKey;
 uniform mat4 headViewToLight;
 uniform highp sampler2DShadow headShadow;
 uniform mat4 viewToLight;
 uniform highp sampler2DShadow shadow;
 uniform float clay,energy,flash;
 uniform vec4 pulseLight[2];
 uniform int lightCount;
 uniform vec4 lightPoint[8],lightColor[8];
 vec3 lightSpill(vec3 N,vec3 V,vec4 point,vec4 color){
    vec3 delta=mat3(viewMatrix)*(point.xyz-p);
    float d2=dot(delta,delta);
    vec3 L=delta*inversesqrt(max(d2,.00001));
    float edge=pow(1.-clamp(dot(N,V),0.,1.),2.);
    float fresnel=pow(clamp(dot(N,normalize(V+L)),0.,1.),12.);
    float power=point.w/(1.+d2*color.w);
    vec3 bounced=color.rgb*(.207+max(dot(N,L),0.)*.783+edge*.64);
    return power*(bounced+mix(color.rgb,vec3(1.),.47)*fresnel*.81);
 }
 vec3 reflected(vec3 c,vec3 N,vec3 V,vec4 light){
    vec3 toLight=mat3(viewMatrix)*(light.xyz-p);
    float r=length(toLight);
    vec3 L=toLight/max(r,.00001);
    float power=light.w/(1.+r*r*.73);
    float angle=max(0.,dot(N,L));
    float glint=pow(max(dot(normalize(V+L),N),0.),9.);
    float edge=pow(1.-clamp(dot(V,N),0.,1.),2.);
    return c+vec3(1.,.65,.198)*power*(.389+angle*.643+.557*edge)
          +vec3(1.,.91,.57)*power*glint*.93;
 }
 ${wingCoat}
 ${helmetCoat}
 float readShadow(vec3 normal, float light, highp sampler2DShadow depthMap, mat4 transform, float radius){
    vec3 q=(transform*vec4(-v+normal*(.014-.008*light),1.)).xyz*.5+.5;
    if(max(abs(q.x-.5),abs(q.y-.5))>.495)return 1.;
    q.z-=.00029;
    float f=0.;
    for(int j=0;j<12;j++){
       float a=float(j)*2.399963;
       float r=(1.2+float(j)*.49)*radius/2048.;
       f+=texture(depthMap,q+vec3(sin(a),cos(a),0.)*r);
    }
    return smoothstep(.02,.99,f/12.);
 }
 vec3 bodyFinish(vec3 N, vec3 V, vec3 lightDir, float f, float lit, float facing, float rim){
    float d=f+.077*N.y+.024*clamp(p.y,-3.,3.);
    vec3 base=mix(dye.rgb,vec3(.81,.834,.904),clay);
    // Separate metallic surfaces. A rigid, recessed shell physically masks them.
    float latch=step(1.05,dye.w)*(1.-step(1.35,dye.w))*(1.-clay);
    float m=mix(min(dye.w,.86),.72,latch)*(1.-clay);
    float white=smoothstep(.52,.88,min(base.g,base.b));
    float dark=1.-smoothstep(.16,.48,max(base.r,base.g));
    float blue=smoothstep(.2,.74,base.b-base.r);
    float gold=abs(dye.w-2.)<.1?1.-clay:latch;
    vec3 shade=mix(vec3(.36,.388,.521),vec3(.579,.614,.752),smoothstep(-.45,-.101,d));
    shade=mix(shade,vec3(.767,.821,.945),smoothstep(.035,.328,d));
    shade=mix(shade,vec3(1.017,1.018,1.045),smoothstep(.505,.888,d));
    shade*=.918+.105*d;
    vec3 shadowTone=vec3(.555,.62,.796)*(.795+.193*max(f,0.));
    vec3 closed=min(shade,shadowTone);
    shade=mix(closed,shade,mix(.335,1.,lit));
    vec3 c=base*shade;
    c=mix(c,c*.504+base*vec3(.4,.398,.377)+vec3(.022,.026,.024),dark);
    c=mix(c,c*vec3(1.13,.953,.939),smoothstep(.34,.71,base.r-base.g));
    c+=vec3(.021,.059,.157)*blue*lit;
    float pearl=white*(1.-blue)*(1.-dark);
    float studio=smoothstep(.087,.908,.15*f+.25*max(0.,N.y)+.65*N.z);
    c+=vec3(.063,.061,.071)*studio*pearl;
    c+=vec3(.014,.009,.026)*(1.-lit)*white;
    c+=vec3(.045,.055,.09)*pow(max(dot(N,normalize(vec3(1.,-.3,.27))),0.),2.)*(.47+.53*dark);
    vec3 refl=reflect(-V,N);
    float line=refl.y+.28*refl.x;
    float strip=smoothstep(.15,.295,line)*(1.-smoothstep(.33,.49,line));
    float spec=pow(max(dot(N,normalize(V+lightDir)),0.),32.);
    float sheen=(spec*.126+strip*.079)*(.243+m)*(.448+.532*lit)*(.98-.27*dark);
    c+=sheen*mix(vec3(1.),base,.72*m);
    c+=vec3(.49,.611,.874)*pow(max(dot(N,normalize(vec3(.79,.54,-.48))),0.),5.)*(.22+.14*lit+energy*.26);
    c+=pow(max(dot(N,normalize(vec3(-.93,.07,-.49))),0.),5.)*vec3(.45,.45,.79)*.52;
    c+=rim*vec3(.142,.21,.371)*clamp(.64+N.x*.33+N.y*.47+energy,0.,1.);
    c+=vec3(.1,.175,.38)*blue*max(0.,.32+f)*pow(max(N.y,0.),3.);
    c+=vec3(.039,.041,.064)*dark*max(.0,d)*lit;
    c+=vec3(.058,.118,.173)*max(0.,-N.z+.38*N.y+.72*abs(N.x))*(energy*.673+.32*flash);
    // A narrow high band trades places with a soft blue bounce as the plate turns.
    float bounce=pow(clamp(.5+.35*N.x-.36*N.y,0.,1.),4.);
    vec3 silk=vec3(.033,.074,.146)*bounce*(.415+.585*lit);
    float roll=pow(max(dot(N,normalize(V+vec3(.36,.72,.61))),0.),76.);
    c+=silk*(.80*pearl+.22*dark+.877*blue);
    c+=vec3(.165,.157,.151)*roll*(.38+.62*lit)*(.7*pearl+.22*dark+.65*blue);
    c=mix(c,c*vec3(.91,.925,.976),.26*pearl);
    c+=vec3(.008,.007,-.006)*dark;
    if(gold>.0){
       vec3 brass=mix(vec3(.532,.296,.038),vec3(.998,.716,.068),smoothstep(-.32,.12,f));
       brass=mix(brass,vec3(.989,.824,.132),smoothstep(.22,.46,d));
       brass+=vec3(1.,.76,.292)*(.105*strip+.184*spec+.012);
       c=mix(c,mix(c,brass,.69+.19*lit),gold);
       if(base.b>.37)c=mix(c,vec3(1.,.867,.142),gold*.683);
       if(dye.w>2.025)c=mix(c,vec3(1.,.827,.067),gold*.47);
       if(p.y>2.04)c=mix(c,c*vec3(.96,.926,.875)+vec3(.064,.086,.084)*lit*max(f,0.),gold*.77);
    }
    // Local shade bands follow the moving shell. The planes below the shoulder and
    // temple turn cooler and darker in top light, while the face reads in low angles.
    if(clay<.5){
      float topView=smoothstep(.065,.43,viewMatrix[1].z);
      float lower=1.-smoothstep(-.16,.07,panelPoint.y);
      vec3 local=panelPoint.xyz;
      float helmet=1.-step(.1,abs(panelPoint.w-1.));
      float pauldron=1.-step(.1,abs(panelPoint.w-2.));
      float forearm=1.-step(.6,abs(panelPoint.w-3.5));
      float central=1.-step(.1,abs(panelPoint.w-5.));
      float face=helmet*smoothstep(.67,1.04,local.z)*lower;

      float under=smoothstep(.335,.392,abs(local.x))*(1.-smoothstep(.51,.59,abs(local.x)));
      float recess=(1.-smoothstep(.32,.39,abs(local.x)))+.78*under;
      vec3 neutral=vec3(.917,.945,.999);
      c=mix(c,c*neutral,pearl*.5);
      c-=vec3(.012,.012,.011)*dark;
      c-=vec3(.012,.022,.052)*pearl*(1.-.45*N.y);
      c*=1.-(1.-gold)*face*mix(.08*recess+.206*topView+.054,.033,smoothstep(.19,.36,base.r-base.g));
      c*=1.-helmet*(.5*topView*gold+.058*topView*pearl);
      // A small plane catches light on each side of the face.
      float guard=face*under*pearl;
      c+=guard*mix(vec3(.212,.207,.19),vec3(.106,.10,.115),topView)*lit;
      // Keep a dark fold along the lower edge of each ivory crest.
      float fin=helmet*pearl*smoothstep(.35,.79,abs(local.x))*smoothstep(.783,.996,local.z)
          *smoothstep(.002,.099,local.y);
      c*=1.-fin*(1.-smoothstep(-.062,.05,local.y-.556*abs(local.x)+.121))*.363;
      c+=forearm*pearl*vec3(.045,.04,.05)*(.5+.5*topView);
      c*=1.-central*pearl*.055;
      float upperPlate=1.-step(.1,abs(panelPoint.w-4.0));
      c+=upperPlate*gold*vec3(.027,.056,.094);
      c+=face*vec3(.107,.021,.017)*smoothstep(.24,.55,base.r-base.g);
      c+=helmet*vec3(.041,.042,.039)*step(.4,local.y)*pearl;
      c-=helmet*pearl*smoothstep(.52,.67,abs(local.x))*(1.-smoothstep(.78,.91,abs(local.x)))*lower*vec3(.076,.051,.053);

      // Brightest reflection across the cheek plane, fading into the duct cut-ins.
      vec3 softbox=normalize(vec3(-.46,.38,.93));
      float lacquer=pow(clamp(dot(N,softbox),0.,1.),4.);
      float nearEye=smoothstep(-.82,-.59,local.y)*(1.-smoothstep(-.167,.028,local.y));
      float jaw=helmet*pearl*(1.-topView*.81)*smoothstep(.35,.65,local.z);
      float sidePlane=smoothstep(.33,.46,abs(local.x))*(1.-smoothstep(.6,.85,abs(local.x)));
      c+=vec3(.242,.231,.218)*jaw*nearEye*(.65+.35*lit)*(.28+.58*sidePlane+.37*lacquer);
      c+=vec3(.068,.065,.072)*guard*(.75+.25*lit);
      c+=vec3(.106,.104,.099)*helmet*pearl*nearEye*smoothstep(.985,1.214,local.z)*(1.-smoothstep(.20,.31,abs(local.x)));
      c+=vec3(.124,.121,.091)*fin*pow(facing,4.)*lit;
      float breast=central*dark*smoothstep(.59,.978,local.z)*(1.-smoothstep(.345,.497,abs(local.x)));
      c+=vec3(.102,.097,.115)*breast*pow(max(0.,dot(N,normalize(vec3(-.79,.2,.73)))),5.);
      float fold=pauldron*pearl*smoothstep(.34,1.39,local.y);
      c=mix(c,c*vec3(.914,.946,.97),fold*.6);
      c+=vec3(.148,.138,.127)*fold*lacquer*(.5+.5*lit);
      c+=vec3(.082,.098,.135)*smoothstep(.65,.87,abs(N.x))*pearl*rim;
      // A cool specular streak accentuates the gold edges on the outer plates.
      float hand=(1.-central)*gold*(1.-helmet);
      c=mix(c,c*vec3(.88,.735,.622)+vec3(.073,.034,.011),hand*(1.-.7*lit));
      c+=hand*vec3(.28,.262,.184)*smoothstep(.62,.756,N.y)*lit;
      if(helmet>.5){
        vec3 hue=vec3(.54,.51,.641);
        float mainLight=clamp(.408+.398*f+.109*N.y+.094*lit+.078*studio,0.,1.);
        vec3 baseCoat=mix(hue,vec3(.97,.967,.992),mainLight);
        baseCoat+=.032*strip+.047*spec+.066*rim;
        baseCoat*=mix(.878,1.,lit);
        baseCoat*=base;
        c=mix(c,baseCoat,.673*pearl);
        vec3 aureate=mix(vec3(.323,.225,.062),vec3(.88,.774,.204),smoothstep(-.115,.518,d));
        aureate=mix(aureate,vec3(1.,.912,.458),.48*max(strip,spec)+.6*rim);
        aureate*=mix(.645,1.,lit);
        c=mix(c,aureate,.917*gold);
        // Pale gold along the outer bevel, deeper bronze along the ridge.
        float peak=clamp((local.y-.012)*.51,0.,1.);
        float feather=abs(local.x)-.126-local.y*.372;
        float foldTone=1.-smoothstep(-.023,.059,feather);
        vec3 vfin=mix(vec3(.394,.281,.072),vec3(1.,.842,.237),.11+.39*peak+.27*lit+.19*foldTone);
        vfin+=vec3(.127,.129,.031)*rim;
        c=mix(c,vfin,gold*(.29+.35*smoothstep(.14,.44,local.y)));
        if(gold>.5&&local.z>1.63)c=mix(c,vec3(.621,.463,.096)+.155*max(f,0.),.737);
        if(pearl>.3&&local.z>.769&&local.y<-.35&&abs(local.x)<.339)c*=vec3(.846,.836,.838);
        if(pearl>.3&&local.z>.632&&local.y>.051&&local.y<.72&&abs(local.x)>.36)c*=.928;
        if(pearl>.39&&local.z>.793&&local.y<-.195&&abs(local.x)>.351&&abs(local.x)<.506)c+=vec3(.072,.071,.071);
        if(pearl>.31&&local.z>.933&&local.y<-.361&&abs(local.x)<.308)c-=vec3(.041,.034,.018)*step(.45,abs(N.x));


        c*=vec3(1.008,.99,.982);
        float red=smoothstep(.29,.57,base.r-base.g)*(1.-gold);
        c=mix(c,c*vec3(.869,.813,.811)+vec3(.013,.046,.081),red);
        if(red>.1&&local.y<-.35)c*=mix(.98,.73,smoothstep(-.891,-.591,-local.z+.57));
        if(gold>.5&&local.y>.167){
           float sideView=smoothstep(.12,.75,abs((viewMatrix*vec4(1.,0.,0.,0.)).z));
           c=mix(c,vec3(.828,.719,.229)+vec3(.067,.058,.043)*lit,sideView*.648);
        }
      }

    }
    if(clay<.5){
      float signal=smoothstep(.446,.763,base.r-base.b)*(1.-gold);
      c=mix(c,c*vec3(.961,.664,.661)-vec3(.0,.017,.018),signal);
      c*=vec3(.98,.983,.983)-.096*dark*vec3(1.,1.09,1.43);
      c+=vec3(.008,.008,.011)*pearl;
    }
    // Keep the satin waist plates readable under the chest shadow.
    if(abs(panelPoint.w-9.)<.1 && clay<.5 && gold<.5){
      float front=smoothstep(-.16,.61,d+.21*N.z);
      float mask=smoothstep(.28,.84,facing);
      float cover=mix(.63,1.,lit);
      vec3 a=mix(vec3(.61,.63,.728),vec3(1.,.995,1.),front);
      a+=vec3(.138,.126,.109)*mask;
      float paper=smoothstep(.64,.93,base.b)*smoothstep(.53,.76,base.r);
      vec3 china=min(vec3(1.),a*mix(vec3(.66,.67,.74),vec3(1.),cover)*base);
      china=mix(china,vec3(1.,.995,1.),(.055+.075*strip+.071*spec)*lit);
      c=mix(c,china,.81*paper);
      float iron=smoothstep(.19,.49,base.r)*(1.-smoothstep(.62,.83,base.r));
      vec3 grey=mix(vec3(.614,.653,.742),vec3(.923,.933,.958),front)*base.r;
      grey*=1.25+.238*mask;
      c=mix(c,grey*mix(.749,1.,cover),iron*.84);
      float ruby=smoothstep(.29,.61,base.r-base.b);
      vec3 candy=mix(vec3(.331,.077,.099),vec3(.805,.252,.257),smoothstep(-.13,.706,d+.13*mask))*cover;
      candy=mix(candy,vec3(1.,.694,.672),lit*(.163*strip+.161*spec+.058*rim));
      c=mix(c,candy,.98*ruby);
    }
    if(abs(panelPoint.w-1.)<.1 && dye.w<2.5 && clay<.5){
       c=helmetFinish(c,base,N,V,f,lit,facing,pearl,gold);
    }
    if(dye.w>2.5){
       vec3 eye=mix(vec3(1.,.632,.19),vec3(1.,.838,.34),smoothstep(.25,.64,base.b));
       vec3 optic=mix(vec3(.028,.591,.836),vec3(.038,.91,.988),smoothstep(.94,2.51,p.y));
       if(abs(panelPoint.w-1.)<.1){
           float t=smoothstep(.0,.28,abs(panelPoint.x));
           // Only the two visible camera panes and eye glass feed the existing bloom.
           optic=mix(vec3(.074,.826,1.),vec3(.448,.965,1.),1.-t);
           optic*=1.-.084*smoothstep(.146,.235,abs(panelPoint.x));
           float core=smoothstep(.175,.245,base.b);
           eye=mix(vec3(1.,.643,.116),vec3(1.,.911,.474),core);
           eye+=vec3(0.,.037,.096)*core*smoothstep(-.33,-.11,panelPoint.y);
       }
       c=mix(dye.w>3.5?optic:eye,c,clay);
    }
    if(dye.w>4.5){
       vec3 tint=base+vec3(.085,.1,.087);
       if(abs(panelPoint.w-6.)<.1){
          // A tapered pigment transition across the ribbon stays centred at oblique angles.
          vec3 side=cross(plumeAxis,V);
          float across=abs(dot(plumeRadial,side))/max(.00001,length(plumeRadial)*length(side));
          float tip=smoothstep(1.2,3.49,panelPoint.y);
          float core=1.-smoothstep(.46-.24*tip,.68-.15*tip,across);
          float radius=length(panelPoint.xz);
          float glitter=smoothstep(.116,.135,radius);
          vec3 ribbon=mix(vec3(1.,.104,.456),vec3(1.,.941,.984),core);
          tint=mix(ribbon,tint,glitter);
       }
       c=mix(tint,c,clay);
    }
    if(abs(panelPoint.w-7.)<.1&&dye.w<2.5&&blue>.07){
       vec3 satin=mix(vec3(.108,.161,.319),vec3(.268,.427,.766),smoothstep(.306,.982,base.b));
       satin*=.656+.22*lit+.17*smoothstep(-.22,.64,f);
       satin*=mix(.54,1.,smoothstep(.454,.823,base.b));
       satin+=vec3(.12,.138,.168)*(sheen*3.3+rim*.93);
       c=mix(c,satin,.753*(1.-clay));
    }
    if(abs(panelPoint.w-8.)<.1){
       float pearlEdge=smoothstep(.1,.39,base.b);
       float lift=dark*(.64+.36*lit)*(.57+.43*smoothstep(-.4,.52,f))*(1.-clay);
       c+=lift*(.22+.78*pearlEdge)*vec3(.091,.096,.093);
       c+=vec3(.062,.082,.105)*rim*lift;
       // Recessed surfaces read as subdued ochre with a narrow pale highlight.
       float glint=step(1.24,dye.w)*latch;
       vec3 hue=mix(vec3(.605,.398,.17),vec3(.952,.776,.382),smoothstep(-.18,.72,d));
       hue+=vec3(.173,.156,.188)*glint+vec3(.091,.085,.081)*rim;
       c=mix(c,hue,latch*.84);
       c=mix(c,c*vec3(.87,.802,.772)+vec3(.029,.032,.044),gold*(1.-latch));
    }
    // Restrict the champagne finish to the inlaid facets. The hot glint
    // shifts in their local frame as the camera arcs around the enamel.
    if(dye.w>1.48&&dye.w<1.76&&clay<.5){
       float a=panelPoint.y+panelPoint.z*.74+.48*abs(N.x)-.17*N.y;
       float slash=pow(max(0.,cos(a*6.37-.44)),32.);
       vec3 polish=base*mix(vec3(.64,.62,.62),vec3(1.,.98,.99),.42+.58*max(f,0.));
       polish+=vec3(.205,.212,.228)*slash*(.65+.35*lit)+vec3(.094,.071,.051)*rim;
       c=mix(polish,base,.18);
    }
    return c;
 }
 void main(){
    vec3 N=normalize(n),V=normalize(v);
    bool portrait=dualKey&&abs(panelPoint.w-1.)<.1;
    vec3 lightDir=portrait?headKey:key;
    float f=dot(N,lightDir);
    float lit=portrait?readShadow(N,clamp(f,0.,1.),headShadow,headViewToLight,2.)
                      :readShadow(N,clamp(f,0.,1.),shadow,viewToLight,1.);
    float facing=clamp(dot(N,V),0.,1.);
    float rim=pow(1.-facing,3.);
    vec3 c=bodyFinish(N,V,lightDir,f,lit,facing,rim);
    if(coat.x>.5 && clay<.5) c=mix(c,wingFinish(N,V,f,lit,rim),.68);
    for(int i=0;i<2;i++){
       if(pulseLight[i].w>.0001)c=reflected(c,N,V,pulseLight[i]);
    }
    for(int i=0;i<8;i++){
       if(i>=lightCount)break;
       c+=lightSpill(N,V,lightPoint[i],lightColor[i]);
    }
    gl_FragColor=vec4(c,1.);
 }`})
 const cast=()=>lighting.cast(uniforms.clay.value)
 return {material,uniforms,cast}
}
