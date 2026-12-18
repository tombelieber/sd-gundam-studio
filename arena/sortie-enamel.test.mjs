import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { coatLights } from './armament-optics-coat.mjs';
import { enamel } from './model.mjs';

const VALID_FIXTURES = [
  ['local uncoated', false, false],
  ['enemy uncoated', true, false],
  ['local coated', false, true],
];

const MAIN_RE = /\bvoid\s+main\s*\(\s*(?:void\s*)?\)\s*\{/g;
const OPAQUE_INCLUDE_RE = /#include\s*<opaque_fragment>/g;

function makeShader() {
  const { vertexShader, fragmentShader, uniforms } = THREE.ShaderLib.standard;
  return {
    vertexShader,
    fragmentShader,
    uniforms: THREE.UniformsUtils.clone(uniforms),
  };
}

function makeArmamentLights() {
  return {
    lightPoint: { value: 0 },
    lightColor: { value: 0 },
    lightCount: { value: 0 },
    pulseLight: { value: 0 },
    strength: { value: 0 },
    scale: { value: 0 },
  };
}

function compile(material) {
  const shader = makeShader();
  material.onBeforeCompile(shader);
  return shader;
}


test('each team, paint and light variant has its own program and retains a single standard output',()=>{
  const keys=new Set()
  for(const [label,enemy,coated] of VALID_FIXTURES){
    const mat=enamel(enemy,coated)
    for(const lights of [false,true]){
      if(lights)coatLights(mat,makeArmamentLights())
      const key=mat.customProgramCacheKey()
      assert.equal(keys.has(key),false,label)
      keys.add(key)
      const {vertexShader,fragmentShader,uniforms}=compile(mat)
      for(const code of [vertexShader,fragmentShader]){
        assert.equal(code.match(MAIN_RE)?.length,1,label)
      }
      assert.equal(fragmentShader.match(OPAQUE_INCLUDE_RE)?.length,1,label)
      assert.equal('paintHero' in uniforms,coated)
      for(const attr of ['studioPoint','studioFinish']){
        const count=vertexShader.split(attr).length-1
        assert.ok(coated?count>=2:count===0,label)
      }
      for(const finish of ['wingFinish','helmetFinish']){
        const call=fragmentShader.lastIndexOf(finish)
        if(!coated){
          assert.equal(call,-1,label)
          continue
        }
        assert.ok(call>fragmentShader.indexOf('void main'),label)
        assert.ok(fragmentShader.indexOf(finish)<fragmentShader.indexOf('void main'),label)
        if(lights)assert.ok(call<fragmentShader.lastIndexOf('armourBounce('),label)
      }
    }
    mat.dispose()
  }
})
test('paintHero uniform binds per local coated pilot without cross contamination', () => {
  const pilotA = enamel(false, true);
  const pilotB = enamel(false, true);
  const localPlain = enamel(false, false);
  const enemyPlain = enamel(true, false);

  assert.deepEqual(pilotA.userData.paintHero, { value: false });
  assert.deepEqual(pilotB.userData.paintHero, { value: false });
  assert.notEqual(pilotA.userData.paintHero, pilotB.userData.paintHero);

  const shaderA = compile(pilotA);
  const shaderB = compile(pilotB);
  assert.equal(shaderA.uniforms.paintHero, pilotA.userData.paintHero);
  assert.equal(shaderB.uniforms.paintHero, pilotB.userData.paintHero);
  assert.notEqual(shaderA.uniforms.paintHero, shaderB.uniforms.paintHero);

  pilotA.userData.paintHero.value = true;
  assert.equal(shaderA.uniforms.paintHero.value, true);
  assert.equal(pilotB.userData.paintHero.value, false);
  assert.equal(shaderB.uniforms.paintHero.value, false);

  coatLights(pilotA, makeArmamentLights());
  coatLights(pilotB, makeArmamentLights());
  const litShaderA = compile(pilotA);
  const litShaderB = compile(pilotB);
  assert.equal(litShaderA.uniforms.paintHero, pilotA.userData.paintHero);
  assert.equal(litShaderB.uniforms.paintHero, pilotB.userData.paintHero);

  pilotA.userData.paintHero.value = false;
  pilotB.userData.paintHero.value = true;
  assert.equal(litShaderA.uniforms.paintHero.value, false);
  assert.equal(litShaderB.uniforms.paintHero.value, true);

  assert.equal('paintHero' in compile(localPlain).uniforms, false);
  assert.equal('paintHero' in compile(enemyPlain).uniforms, false);
});


test('changing seats cannot accumulate armament lights',()=>{
  const m=enamel(false,true)
  const lights=makeArmamentLights()
  coatLights(m,lights)
  const key=m.customProgramCacheKey()
  const first=compile(m)
  coatLights(m,lights)
  const second=compile(m)
  assert.equal(second.fragmentShader,first.fragmentShader)
  assert.equal(second.uniforms.weaponTint,lights.lightColor)
  assert.equal(m.customProgramCacheKey(),key)
  m.dispose()
})
