// Calibrated for the airspace scale of five metres per world unit.
// The player always remains below the lower shell. Stable stratified
// sampling in dome space keeps highlights from crawling on camera pans.
export const bankVertex = `
 varying vec2 polar;
 void main(){
   polar=uv;
   gl_Position=vec4(position.xy,0.,1.);
 }
`
export const bankFragment = `
uniform highp sampler3D field;
uniform vec3 uEye, uSun;
uniform float uCloud, uNight, uTime;
varying vec2 polar;
const float VAPOUR_Y0=222., VAPOUR_Y1=435.;
float vapourHg(float c, float g) {
    float g2 = g * g;
    float d = max(1.0 + g2 - 2.0 * g * c, 1e-4);
    return (1.0 - g2) / (12.5663706 * d * sqrt(d));
}

float vapourBase(vec3 p, vec3 eye, float t, float ov, highp sampler3D nf, out float hOut) {
    float alt = p.y + dot(p.xz-eye.xz,p.xz-eye.xz)/2548400.0;
    hOut = (alt - VAPOUR_Y0) / (VAPOUR_Y1 - VAPOUR_Y0);
    if (hOut <= 0.0 || hOut >= 1.0) {
        return 0.0;
    }
    vec3 wind = vec3(-1.4, 0.04, 0.78) * t;
    vec2 n0 = texture(nf, (p + wind) * vec3(0.00078, 0.00109, 0.00068)).rg;
    float mass = mix(n0.r, 0.5 * (n0.r + n0.g), 0.35);
    float topCap = mix(0.46, 0.98, clamp(0.45 * ov + 0.65 * n0.r, 0.0, 1.0));
    float prof = smoothstep(0.0, 0.12, hOut) * (1.0 - smoothstep(topCap * 0.62, topCap, hOut));
    float cov = mix(0.57, 0.19, ov);
    return clamp((mass * prof - cov) / max(1.0 - cov, 0.05), 0.0, 1.0);
}

float vapourDensity(vec3 p, vec3 eye, float t, float ov, highp sampler3D nf, out float hOut) {
    float base = vapourBase(p, eye, t, ov, nf, hOut);
    if (base <= 0.001) {
        return 0.0;
    }
    vec3 shear = vec3(-1.48, 0.08, 0.82) * t + vec3(16.0, 0.0, 8.0) * hOut;
    vec2 n1 = texture(nf, (p + shear) * vec3(.0022, .0029, .0024)).rg;
    float detail = mix(n1.r, n1.g, mix(0.35, 0.78, hOut));
    float erode = detail * mix(0.35, 0.17, ov) * (1.0 - base);
    float d = clamp((base - erode) / max(1.0 - erode, 0.05), 0.0, 1.0);
    return d * mix(0.68, 1.18, smoothstep(0.06, 0.55, hOut));
}


// Intersection distance for an observer below an atmospheric shell.
float distanceToHeight(float altitude, float dy) {
    float b = (1274200. + uEye.y) * dy;
    float c = (altitude - uEye.y) * (2548400. + uEye.y + altitude);
    return c / (b + sqrt(b*b+c));
}
vec4 vapour(vec3 rd) {
    vec3 eye=uEye, lightDir=uSun;
    float ov=uCloud, t=uTime;
    float t0=distanceToHeight(VAPOUR_Y0,rd.y);
    float span=min(distanceToHeight(VAPOUR_Y1,rd.y)-t0,3800.);
    float stretch=smoothstep(500.,2600.,span)*.52;
    float jitter=.49;
    float dark=smoothstep(.72,1.,uNight), gold=smoothstep(.10,.67,uNight);
    vec3 directCol=mix(vec3(.748,.677,.579),vec3(1.23,.492,.189),gold);
    directCol=mix(directCol,vec3(.065,.103,.164),dark)*(1.-.81*ov);
    vec3 skyAmb=mix(vec3(.562,.72,1.04),vec3(.69,.36,.35),gold);
    skyAmb=mix(skyAmb,vec3(.04,.065,.145),dark)*(1.-.48*ov);
    vec3 gndAmb=mix(vec3(.115,.16,.237),vec3(.14,.076,.103),gold);
    gndAmb=mix(gndAmb,vec3(.008,.016,.037),dark)*(1.-.45*ov);
    float cosT = dot(rd, lightDir);
    vec3 phases = vec3(
        mix(vapourHg(cosT, 0.72), vapourHg(cosT, -0.22), 0.28),
        mix(vapourHg(cosT, 0.36), vapourHg(cosT, -0.11), 0.28),
        mix(vapourHg(cosT, 0.18), vapourHg(cosT, -0.05), 0.28)
    ) * 12.5663706;
    float powderBias = 0.64 * (1.0 - clamp(cosT, 0.0, 1.0));
    float sigmaE = mix(0.055, 0.12, ov);

    vec3 accum = vec3(0.0);
    float trans = 1.0;
    float wDist = 0.0;
    float wSum = 0.0;
    const int STEPS = 16;

    for (int i = 0; i < STEPS; ++i) {
        float f0 = float(i) / float(STEPS);
        float f1 = float(i + 1) / float(STEPS);
        float d0 = t0 + span * mix(f0, f0 * f0, stretch);
        float d1 = t0 + span * mix(f1, f1 * f1, stretch);
        float ds = d1 - d0;
        float dist = mix(d0, d1, jitter);
        vec3 p = eye + rd * dist;

        float h;
        float dens = vapourDensity(p, eye, t, ov, field, h);
        if (dens > 0.001) {
            float tau = dens * 6.0 * sigmaE;
            float sDist = 12.0;
            float sStep = 18.0;
            for (int j = 0; j < 4; ++j) {
                float sh;
                tau += vapourBase(p + lightDir * sDist, eye, t, ov, field, sh) * sStep * sigmaE * 0.78;
                sDist += sStep;
                sStep *= 1.85;
            }

            vec3 ms = exp(-tau * vec3(1.0, 0.45, 0.20)) * vec3(1.0, 0.50, 0.25);
            float scatter = dot(ms, phases) * (1.0 - powderBias * exp(-tau * 1.8));
            float skyAO = mix(0.28, 1.0, smoothstep(0.0, 0.85, h)) * mix(1.0, 0.55, ov);
            vec3 amb = mix(gndAmb, skyAmb, clamp(h * 1.15, 0.0, 1.0)) * mix(0.45, 1.0, skyAO) * exp(-0.35 * dens);
            vec3 li = directCol * scatter + amb;

            float stepTrans = exp(-dens * sigmaE * ds);
            float contrib = trans * (1.0 - stepTrans);
            accum += contrib * li;
            wDist += contrib * dist;
            wSum += contrib;
            trans *= stepTrans;
            if (trans < 0.015) {
                trans = 0.0;
                break;
            }
        }
    }

    float alpha = clamp(1.0 - trans, 0.0, 1.0);
    if (alpha <= 1e-4) {
        return vec4(0.0);
    }


    float avgDist = wDist/max(wSum,.0001);
    float veil=1.-exp(-avgDist*mix(.00029,.00053,ov));
    vec3 haze=skyAmb*.59+directCol*.22;
    accum=mix(accum,haze*alpha,veil*.86);
    float fade=1.-smoothstep(3400.,9800.,avgDist);
    return vec4(accum,alpha)*fade;
}
void main(){
    float a=(polar.x-.5)*6.2831853;
    float h=polar.y*polar.y*1.5707963;
    vec3 ray=vec3(cos(a)*cos(h),sin(h),sin(a)*cos(h));
    gl_FragColor=vapour(ray);
}
`
