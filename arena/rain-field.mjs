// Both the puddle normals and the rising bead at impact must agree on the
// same place and time, even when a camera moves to a different deck tile.
export const deckDrops = /* glsl */`
  const float deckDropScale = 1.68;
  float deckHash(vec2 p) {
    vec3 a = fract(p.xyx * vec3(.1031,.11369,.13787));
    a += dot(a,a.yzx+19.19);
    return fract((a.x+a.y)*a.z);
  }
  vec2 deckDropCentre(vec2 tile) {
    float h = deckHash(tile);
    return .34 + vec2(h,fract(h*9.31))*.32;
  }
  float deckDropAge(vec2 tile, float time) {
    return fract(time*1.62+deckHash(tile)*7.);
  }
`
