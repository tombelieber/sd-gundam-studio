import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'

const touchCss = fs.readFileSync(new URL('./input-touch.css', import.meta.url), 'utf8')
const chatCss = fs.readFileSync(new URL('./room-chat.css', import.meta.url), 'utf8')
const wheelCss = fs.readFileSync(new URL('./comm-wheel.css', import.meta.url), 'utf8')

test('mobile landscape touch buttons keep generous thumb-zone insets and >= 46px base size on 390-430px phones', () => {
  // Never regress to max-height: 420px / 390px compact shrink that crushes modern iPhone/Android landscape layouts.
  assert.equal(
    /@media\s*\(\s*max-height:\s*(?:39\d|4[0-9]\d)px\s*\)\s*and\s*\(\s*orientation:\s*landscape\s*\)/.test(touchCss),
    false,
    'Landscape compact shrink must only trigger <= 350px height, never 390-430px modern phones',
  )

  const sizeMatch = touchCss.match(/\.pilot-controls\s*\{[\s\S]*?--size:\s*clamp\((\d+)px,/)
  assert.ok(sizeMatch && Number(sizeMatch[1]) >= 46, `Expected root --size min >= 46px, got ${sizeMatch?.[1]}`)

  const padXMatch = touchCss.match(/--pad-x:\s*clamp\((\d+)px,/)
  assert.ok(padXMatch && Number(padXMatch[1]) >= 22, `Expected --pad-x min >= 22px away from rounded corners, got ${padXMatch?.[1]}`)

  const padYMatch = touchCss.match(/--pad-y:\s*clamp\((\d+)px,/)
  assert.ok(padYMatch && Number(padYMatch[1]) >= 16, `Expected --pad-y min >= 16px, got ${padYMatch?.[1]}`)

  // Safe-area inset must preserve breathing room beyond screen notch/corners.
  assert.match(touchCss, /--left:\s*max\(var\(--pad-x\),\s*calc\(env\(safe-area-inset-left\)\s*\+\s*1[4-9]px\)\)/)
  assert.match(touchCss, /--right:\s*max\(var\(--pad-x\),\s*calc\(env\(safe-area-inset-right\)\s*\+\s*1[4-9]px\)\)/)

  // Right action buttons must stay inside .pilot-actions without negative-left overflow.
  assert.equal(/\.pilot-actions[\s\S]*?left:\s*-\d+%/.test(touchCss), false, 'Right action cluster must not use negative left overflow')

  // Left Chat & Emote pills align cleanly above joystick + defense row in landscape.
  assert.match(chatCss, /@media\s*\(max-height:\s*499px\)\s*and\s*\(orientation:\s*landscape\)\s*\{[\s\S]*?left:\s*max\(2[0-9]px,/)
  assert.match(wheelCss, /@media\s*\(max-height:\s*499px\)\s*and\s*\(orientation:\s*landscape\)\s*\{[\s\S]*?left:\s*max\(2[0-9]px,/)

  // Sniper zoom rail sits strictly left of .pilot-actions (width: 4.4 * --size) so it never overlaps the Ult button.
  assert.match(touchCss, /\.pilot-scope-zoom\s*\{[\s\S]*?right:\s*calc\(var\(--right\)\s*\+\s*var\(--size\)\s*\*\s*4\.4\s*\+\s*\d+px\)/)
})
