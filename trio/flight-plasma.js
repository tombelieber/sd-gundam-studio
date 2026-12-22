// A vacuum plume widens outside the nozzle. The inner column and its cooler
// sheath convect at different rates. The boundary stays inside the optical
// hull even when looking straight up a boot at more than one outlet.
export const driveField=`
 vec4 ions(vec2 hit) {
   float u=hit.x;
   float power=clamp(light.x,0.,1.);
   float hot=sqrt(power);
   float full=step(1.5,phase.y);
   float mainEngine=phase.z;
   float speed=air.x*(22.+6.*full)+seed;
   float front=23.*u;
   float shift=sin(front-speed)*sin(front*1.671-.51*speed);
   float sweep=sin(front*.48-speed*.77+seed);
   float curl=(.33*sweep+.67*shift);
   float lip=nozzle.x/span.y;
   // The throat size is invariant under throttle changes. The accumulating
   // plume spreads rapidly, then disperses into thin, moving tendrils.
   float swell=smoothstep(.0,.32,u);
   float spread=mix(lip,.45+.086*full+.043*curl,swell);
   spread*=1.-.78*smoothstep(.33,1.05,u);
   float r=abs(hit.y+u*(.041*curl+.019*sweep))/max(.01,spread);
   float x=abs(hit.y);
   float lane=sin(17.*r-front*1.45+speed+2.*shift);
   float envelope=(1.-smoothstep(.77,1.,x))*(1.-smoothstep(.65,1.,u));
   float dense=exp(-r*r*(4.83-.74*hot));
   float inner=dense*(1.-smoothstep(.17+.14*hot,.81,u));
   float flame=exp(-1.44*r*r)*(1.-smoothstep(.29,.98,u));
   float t=.67+.094*shift+.031*lane;
   float strand=exp(-(r-t)*(r-t)*56.25)*max(0.,.4+.26*lane+.17*curl);
   float rim=r-.86-.051*sweep;
   float film=exp(-rim*rim*121.);
   vec3 ion=mix(vec3(.0,.14,1.),vec3(.02,.64,1.),.48*(1.-mainEngine)+.28*hot);
   vec3 edgeGlow=mix(vec3(.34,.03,.92),vec3(.16,.57,1.),.5+.46*shift);
   vec3 fringe=(.29*film+.52*strand)*edgeGlow*swell;
   // A running main bell still has a blue corona at cruise throttle.
   // Leave a black interval between the brief pulses of the trim jets.
   float cruise=smoothstep(.06,.42,power)*(1.-smoothstep(.46,.95,power));
   float fade=.44*power+.56*hot+.14*cruise;
   vec3 color=(.49+.43*hot)*ion*flame+fringe*(.86+.34*full);
   float white=smoothstep(.11,.68,inner)*(.49+.51*hot);
   color=mix(color,vec3(1.,1.05,1.10),white);
   // Preserve a visible azure ion shell around the white-hot plume.
   // Less throttle leaves a smaller white centre, even at macro distance.
   color+=vec3(.072,.18,.29)*flame*inner;
   color*=.81+.14*power+.12*full;
   float density=clamp(.54*flame+.69*inner+.17*max(0.,strand),0.,1.);
   // A tiny balance pulse illuminates the combustion chamber first.
   // Keep the unpowered foot dark and leave the metered length intact.
   float trim=nozzle.y*smoothstep(.005,.073,power)*(1.-smoothstep(.115,.25,power));
   float chamber=exp(-r*r*2.72)*(1.-smoothstep(.04,.55,u));
   color+=vec3(.94,1.37,1.75)*trim*chamber;
   color+=vec3(.13,.41,1.25)*trim*flame;
   return vec4(color,density)*fade*envelope;
 }`
