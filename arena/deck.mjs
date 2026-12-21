import {
  AdditiveBlending, CylinderGeometry, DoubleSide, Group,
  Mesh, PlaneGeometry, ShaderMaterial,
} from 'three'
import { DECK_X, DECK_Z } from './map.mjs'
import { hullParts } from './deck-hull.mjs'
import { deckPaint } from './deck-paint.mjs'
import { deckSurface } from './deck-surface.mjs'
import { planarMirror } from './water-mirror.mjs'

const neutral = 0x85e7ff, cyan = 0x25dfff, coral = 0xff5b4e

function boundary(uniforms) {
  const mat = new ShaderMaterial({
    uniforms:{
      clock:uniforms.deckClock, team:uniforms.deckTeam, fight:uniforms.deckFight,
    },
    vertexShader: `
      varying vec2 panel;
      void main() {
        panel = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
      }
    `,
    fragmentShader: `
      varying vec2 panel;
      uniform vec3 team;
      uniform float clock, fight;
      void main() {
        float h = panel.y;
        float distanceToNode = abs(fract(panel.x*12.+.5)-.5);
        float falloff = (1.-h)*(1.-h);
        float star = exp(-distanceToNode*65.)*falloff;
        float halo = exp(-distanceToNode*11.)*falloff*falloff;
        float scan = pow(fract(panel.x*6.-clock*.55),5.);
        float energy = .26*exp(-h*10.)+star*.56+halo*.42+scan*.17*falloff;
        vec3 glow = mix(team,vec3(1.,.52,.05),fight*(.32+.32*sin(clock*10.)));
        gl_FragColor = vec4(glow*(1.5+star),energy);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    depthWrite:false, transparent:true, side:DoubleSide, blending:AdditiveBlending,
  })
  mat.forceSinglePass=true
  const ring = new Mesh(new CylinderGeometry(11,11,1.62,144,1,true),mat)
  ring.position.y=.82
  ring.userData.noReflection = true
  return ring
}

export function deck(scene, renderer, texture, makeStencils = deckPaint, pacer = null, options = null) {
  const group = new Group()
  group.name = 'Victoria Harbour • flight deck'
  const mirror = planarMirror(scene,renderer,0,false,pacer,{coarseMobile:!!options?.coarseMobile,throttle:options?.mirrorThrottle??null})
  const paint = deckSurface(texture,mirror,makeStencils())
  const u = paint.uniforms
  const plane = new PlaneGeometry(DECK_X*2,DECK_Z*2).rotateX(-Math.PI/2)
  const floor = new Mesh(plane,paint.material)
  floor.receiveShadow = true
  floor.userData.noReflection = true
  const ring=boundary(u)
  group.add(floor,ring)
  hullParts(group,u.deckGrain.value,DECK_X,DECK_Z)
  scene.add(group)
  let quality = 2

  function update(t,dt,camera,weather,state,me) {
    const wet = weather?.wet ?? .58
    const {x,y,z} = camera.position
    // Fade the mirror out over the apron before stopping its extra pass.
    const fade = Math.min(1,(DECK_X+18-Math.abs(x))/15,(DECK_Z+18-Math.abs(z))/15,(32-y)/14)
    mirror.update(t,camera,quality>=2 && fade>0 && y>.12 && wet>.16 ? 1 : 0)
    ring.visible=!state?.relay
    u.deckPoint.value=+ring.visible
    const own = me?.team ?? 0
    const owner = state?.owner ?? -1
    const cap = state?.capture ?? 0
    u.deckTeam.value.setHex(owner===-1 ? neutral : owner===own ? cyan : coral)
    u.deckClaimant.value.setHex((cap<0 ? 0 : 1)===own ? cyan : coral)
    u.deckFight.value = state?.contested ? 1 : 0
    u.deckClaim.value = Math.abs(cap)
    u.deckClock.value = t
    u.deckReflection.value = mirror.active ? fade : 0
    u.deckWind.value.set(weather?.windX ?? 0,weather?.windZ ?? 0)
    u.deckWet.value = wet
    u.deckNight.value = weather?.night ?? 0
    u.deckRain.value = weather?.rain ?? 0
  }

  function dispose() {
    group.removeFromParent()
    for (const mesh of group.children) {
      mesh.geometry.dispose()
      if (mesh !== floor) mesh.material.dispose()
      if (mesh.isInstancedMesh) mesh.dispose()
    }
    paint.dispose()
    mirror.dispose()
  }

  return {update, mirror, setQuality(value){ quality=value }, dispose}
}
