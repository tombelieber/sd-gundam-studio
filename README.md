<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/logo-light.svg">
    <img alt="SD Gundam Studio" src="./docs/assets/logo-dark.svg" width="480">
  </picture>
</p>

<h3 align="center">I wanted to build a Gundam. Built a 3D studio instead.</h3>
<p align="center">Unofficial Strike Freedom (ZGMF-X20A) WebGL2 studio built with Astra 6.3 &middot; 3D viewer, exploded parts workshop, and frame-by-frame wing studio &middot; offline-capable PWA (WIP).</p>

<p align="center">
  <a href="https://sd-gundam-studio.tomtang3.ai/">Live Studio</a> &middot;
  <a href="./JOURNAL.md">Build Journal (5 videos)</a> &middot;
  <a href="https://tomtang3.ai/blog/sd-gundam-studio/">Build Notes</a> &middot;
  <a href="#try-the-motion-clock-without-the-model">Local Quickstart</a> &middot;
  <a href="#fan-project-disclaimer">Disclaimer</a>
</p>

<p align="center">
  <a href="https://github.com/tombelieber/sd-gundam-studio/stargazers"><img alt="GitHub Stars" src="https://img.shields.io/github/stars/tombelieber/sd-gundam-studio?style=flat-square&color=0284C7&logo=github&logoColor=white&label=Stars"></a>
  <img alt="Three.js + WebGL2" src="https://img.shields.io/badge/Three.js-WebGL2-071525?style=flat-square&logo=threedotjs&logoColor=4FE2FF">
  <img alt="Offline PWA" src="https://img.shields.io/badge/Offline-PWA-478CFF?style=flat-square">
  <img alt="EN / 繁中" src="https://img.shields.io/badge/UI-EN%20%2F%20%E7%B9%81%E4%B8%AD-0F172A?style=flat-square">
  <a href="./LICENSE"><img alt="MIT Code License" src="https://img.shields.io/badge/Code%20License-MIT-E3B341?style=flat-square"></a>
</p>

<p align="center">
  <a href="https://sd-gundam-studio.tomtang3.ai/"><img src="https://img.shields.io/badge/%E2%96%B6%EF%B8%8F%20Open%203D%20Studio-sd--gundam--studio.tomtang3.ai-0284C7?style=for-the-badge&labelColor=071525" alt="Open Interactive Studio" /></a>
  <a href="https://github.com/tombelieber/sd-gundam-studio/releases/download/v0.1.0/sd-gundam-studio-demo.mp4"><img src="https://img.shields.io/badge/Watch%20Promo-1080p%20with%20Sound-0F172A?style=for-the-badge&labelColor=4FE2FF" alt="Watch 1080p Promo" /></a>
  <a href="https://x.com/Tangwingho"><img alt="Follow @Tangwingho on X" src="https://img.shields.io/badge/X%20%40Tangwingho-000000?style=for-the-badge&logo=x&logoColor=white"></a>
  <a href="https://www.threads.com/@tomtang3.ai"><img alt="Follow @tomtang3.ai on Threads" src="https://img.shields.io/badge/Threads%20%40tomtang3.ai-101010?style=for-the-badge&logo=threads&logoColor=white"></a>
</p>

<p align="center">
  &#11088; <em>Star this repo if you’ve ever started a weekend 3D experiment and accidentally built an entire studio around it.</em>
</p>

<div align="center">
  <a href="https://github.com/tombelieber/sd-gundam-studio/releases/download/v0.1.0/sd-gundam-studio-demo.mp4">
    <img src="./docs/assets/demo-reel.gif" alt="SD Gundam Studio 3D Strike Freedom demo reel — Viewer, Parts Workshop, and Wing Studio" width="820" />
  </a>
</div>

<p align="center">
  <a href="https://github.com/tombelieber/sd-gundam-studio/releases/download/v0.1.0/sd-gundam-studio-demo.mp4"><b>Watch 19s 1080p promo with sound</b></a> &middot;
  <a href="https://tomtang3.ai/images/atelier-05/reel.mp4">Watch full 44.7s silent motion reel</a> &middot;
  <a href="./docs/assets/preview-strip.png">4-panel showcase</a> &middot;
  <a href="./JOURNAL.md">5 videos &amp; build journal</a>
</p>

---

## From a whole scene to a single part

I wanted to build a Gundam. Then I spent my time building a studio just to watch Strike Freedom spread its wings. Making this with Astra 6.3 has been ridiculously fun.

Open the [interactive studio](https://sd-gundam-studio.tomtang3.ai/), press **Play**, then switch to **Parts** or **Wings**. Use **繁中** to switch between US English and Hong Kong Chinese, or **⋯** for install and theme options. No login — once a view finishes loading, you can revisit it offline while your browser retains the cache.

The repository contains frontend code and a standalone example. The hosted viewer loads model data in your browser; Blender source files stay private.

<table>
  <tr>
    <td align="center" width="50%">
      <a href="https://sd-gundam-studio.tomtang3.ai/"><img src="studio/aurora.jpg" alt="Strike Freedom in the 3D viewer at 3.17 seconds" width="400" /></a>
      <br /><b>3D Viewer · Aurora &amp; Dragoons</b>
      <br /><sub>Camera cuts, clip playback, 8 Dragoons &amp; plasma wings at 3.17s</sub>
    </td>
    <td align="center" width="50%">
      <a href="https://sd-gundam-studio.tomtang3.ai/"><img src="studio/pose.jpg" alt="Strike Freedom dual beam sabers pose" width="400" /></a>
      <br /><b>Frame-by-Frame Playback</b>
      <br /><sub>Pause any pose, orbit freely, scrub or inspect joints</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="50%">
      <a href="https://sd-gundam-studio.tomtang3.ai/?view=Kit"><img src="studio/kit.jpg" alt="Head assembly and parts list at 42% separation" width="400" /></a>
      <br /><b>Parts Workshop (Exploded View)</b>
      <br /><sub>Isolate the 23-part / 25,666-tri helmet assembly with separation slider (42%)</sub>
    </td>
    <td align="center" width="50%">
      <a href="https://sd-gundam-studio.tomtang3.ai/?view=Wings"><img src="studio/wing.jpg" alt="Wing studio at 2.4 seconds with motion controls" width="400" /></a>
      <br /><b>Wing Studio (Isolated Glow)</b>
      <br /><sub>Hide the body, orbit the wings, and step through light passes at 1/60 s</sub>
    </td>
  </tr>
</table>

[Read the full build notes on tomtang3.ai →](https://tomtang3.ai/blog/sd-gundam-studio/)

---

## Try the motion clock without the model

With Node 22.18+ and npm, run the standalone Fold Study example directly from this checkout:

```sh
git clone https://github.com/tombelieber/sd-gundam-studio.git
cd sd-gundam-studio
npm ci
npm test
npm run build
```

Open **`dist/index.html`** in a WebGL2 browser. Drag to orbit, scrub to `2.4` seconds, and step forward or back by `1/60 s`. Switch to **Boost** to see alternating panels tilt. The original radial sculpture uses the same [pose function](wing/score.js) as the Wing Studio.

---

## Inside the studio

| Surface | Entry point | What to explore |
| --- | --- | --- |
| **3D Viewer** | [`render.js`](render.js) | Camera cuts, cel-shaded enamel shaders, clip playback, and joint inspection |
| **Parts Workshop** | [`kit/app.js`](kit/app.js) | Part selection, exploded assembly slider, and isolated component views |
| **Wing Studio** | [`wing/app.js`](wing/app.js) | Motion cues, slow playback, Dragoon choreography, and 1/60 s frame stepping |
| **Offline PWA Shell** | [`publish/shell.js`](publish/shell.js) | EN / 繁中 localization, theme toggle, and service-worker cache |

These three frontends compile alongside the standalone demo. They are a work-in-progress source snapshot requiring a specific rig, named parts, and generated manifests (a generic GLB will not work out of the box; only the Fold Study runs standalone).

For a compatible local pipeline, the optional packers read from ignored `output/`. Run `node pack.cjs` with `Freedom.glb`, `Cues.json`, and posters, or `node kit/package.cjs` and `node wing/package.cjs` with `Kit.glb` and `Parts.json`. Keep packed HTML private if it contains assets you cannot share. The reference gallery is disabled in this edition.

---

## Fan project disclaimer

This is my personal, unofficial experiment to show what I could build with Astra 6.3. No copyright infringement intended. I have no affiliation with or endorsement from the Gundam rights holders. Third-party names, designs and characters belong to their respective owners. The [MIT license](LICENSE) covers my original code and sample only. The screenshots and linked recordings document my fan project and are outside the MIT license. The license excludes the hosted model data. Blender files and third-party references stay private. Three.js has its [own license](THREE-LICENSE.txt).

---

<p align="center">
  <a href="./LICENSE">MIT License (code &amp; sample only)</a> &middot; <a href="https://tomtang3.ai">Tom Tang</a> (<a href="https://x.com/Tangwingho">X <code>@Tangwingho</code></a> &middot; <a href="https://www.threads.com/@tomtang3.ai">Threads <code>@tomtang3.ai</code></a> &middot; <a href="https://github.com/tombelieber">GitHub <code>@tombelieber</code></a>)
</p>
