// © HKSAR Government, Lands Department and relevant organisations.
// Adapted from CSDI 3D Visualisation Map (Individualised models), sheet 11-SW-13C, TERRAIN(TB).
// Source https://portal.csdi.gov.hk/csdi-webpage/dataset/landsd_rcd_1671676915450_88604
import { terrainHeight } from './terrain-height.mjs'
const X0 = -360, X1 = -320, Z0 = 424, Z1 = 476, COLS = 41, ROWS = 53, STEP = 0.05
const B64 = `
AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAwICAQD//v7//////f79/fz8/Pv6+vn39/n6
+vv7+/z8+/n5+fn5AAADCAcGA//8+/n6+v36+Pb39vf08O/t6Obp7O3u8fT07/Hu6ujo6PkAAAQJDAoGBf35+O/6/fX0
9Pfz8uzo5+fi3eLj5efs6+rp3d7a19fo+QAABAwRDQkFAQD+8P8K8//6APv49fHs5+Th4eLk5efm5OLUzM3O1uj5AAAF
EBgSEBINCgkIAwX8/Qn8+PXz8Ozm5+Hi5OTk5uXj39XKwsfU6foAAAURGh4gHx0LExUD/wX8Avj39fPv7enl8e3k4+Pl
493Y0cXEyNXr+wAABQ4bIyQhGwwZBQoGCPz6Afj19fLu5+ju8erk4+bk3dbNycjP3e/8AAAEDxweHxYECwH1AgT+/fL6
+Pv3/PDr6vP07enk5+Xe1dDNz9fk9P0AAAUQGxkW/wcK7vUF/fT9+vX8/Pv18O3s7Ovo5ebm5t3V1M/Q1+Pz/AAAAwsU
FQECBwoGDQYC9/Lw7/Xz7ubk4d/o5+Pn5+LZ2dnUz9TZ4+/8AAABBAYLDQMHCxELEAYFAPLn5eXn5uXi5N/g5efm4tzW
zc3Q0tTd6/wAAAAECAkKDA4RDxMXGhYA7ePb0s7U1dfV1Nnf5efj39zZ09LW3ez3/gAAAAIEBQYNEhIUFxsaHAj58Ojg
3N/i4+Hf4uTq8Ozo5N3W0t3l9P//AAD////8AgcKDRIZGRobEAf/+PHs7e/v7ezv8PL79vLs5d7b4+36AgEAAAECAgMI
Cg0PFRUVFhcYEw8HAPz7/Pz6+fv8/fz59O3n4ePu+AMFAgAAAAQHCQwPERQTEhITFBkZGRUPDAkJCAcGCAgCAfr07+np
6vYDCQgDAAD/AwsLDhEUFBMSEhQWGRkXFRMRDQ4ODgwQCwUC+vHu5/Lr/Pz/AgEAAP8BDA0RFBQUERISFRcZFxUTEQ0J
CgoIBgoPDQYB++3m5+z29vf7/wAA/v8EDhMTExISEhIYGRYSEREMCAUGBAH+AwMEBAX77uzr8vgBAwUCAAD9/QAHEhMS
ERISEhkWEAsJCQkF//36+PX09PT3+vr78ez1CQgJCgIAAP37AwIOFBMREREVFhAJBAEAA/rw3tvZ1NTT09EUDgrx9/0A
BAwHAgAA/fr9AwcQExEQERYQCAP9+vXt5t7b2NPOzczKxxcYFAj+BQQHAQUCAAD8+fr9BgsPEREOFhQK+/j28Onh2dbR
y8bG0/oSKiokFxUPEQ0FBAIAAPz39Pf9Bg0RDgwUEwT59vPs5NzUzsnEv7zPCR0ODhsVGxoSCwsIAgAA+/X09vwDCxIQ
DhcD+/Tx6uLa08/JxL+8ueQcCQkJCQkMHB4SDwoDAAD79vHx/gcMFBIQD/v59ufg2NHOysS/vLm3tAkEBAQEBAYJCggS
CgMAAPvz8fgCDRYXFAsA9vTs4drT0c7Iv7y65w0JBP//////AQEBARYJAgAA+/X0/ggRHhkPDAvx6uLb09DOysW/u7m2
CQT/+vr6+vr6+vr8FAgBAAD79fX3AQsbEAUC+fHq4tvRzszJx8K+urgEAfz6+vr69/f39/oVCAEAAPz28fD3/REAAAD7
8eri2M7MycfEwr65tvH//Pr6+vf19fX3+hUKAQAA/ffy8PX8CQAAAPzx6uDWzMnHxcO/vbm03hESFBf39fLy/gYUFQcB
AAD88urq8/sIAAAA/fHn3dPKycfFw8C9Aw8OFx0cGRby9P8NEBIUBwAAAPvu5ODq8wYAAAD98efe1s7MycfFw8C9DAof
HRsZFhADCw0QEBEHAAAA+erb1t/nAQAAAP7x7OPa0M7MycfFwsAIBR0dGxgWDQgLDQ0NDQgBAAD45dPN1t/oAAAA//bx
5tzS0M7LycfEwgUCFx0aGBYUCAsLCwsLBwEAAPjk0MjR2eL+AAAA9/Dn3dPRzszKx8TB//4YHBoYFhQPCAgICAcEAQAA
+ObTydHa4vwAAAD38efe1tTRz8nGw7/9/BYfGhgWExELCAgIBwQBAAD459XM1d3i+QAAAPvx5+DZ1tPNx8TBwf37Ex8a
GBUTEREICAgHBAEAAPnp2NLb4eX1AAAA/vHq4tvX0cvFwsHA/PkPHhoYFRMREggICAcDAQAA+urc2N3h5O8AAAAA9ezl
3djUzcbEw8H69QsfGxoWFSMhEAgIBQIAAAD77uHa3eDk7/wAAAD78eri3djT0c/NzeD3DhQWHRwbLjYnHxgPAAIAAPzy
6OPj5Obx+wAAAP/27+fi3dvY2NjW0/gNEBEZIR0lNjgzLBwPBQAA/Pbv7Ozt7vL+AAAAAP707Ofl4uDg3dva+QcHChUd
IB0xQUA4KRkGAAD9+PTw8fP18wEHAAAAAPnx7+zq5+Xi4N33AQQIEBgeHiAuQUI1HAYAAP/9+/L09fb08woDAAAA//n2
9PHv7Orn5foCBwsTGR8gIyUoMysXBgAAAAH99fb19PLy+BAAAAAAAP/8+fb08e/s/gUMDhUcHB0kKSgmIBUGAAAA/vr0
8/Hv7fHw/wsAAAAAAAAB//77+fcCCwsLGBkZGiAhIiUgEwYAAP359PHv7Orn6fDu9gkBAAAAAAABAwUDAQb/+AYQFRUS
ExUZFxoRBgAA/fn29PHu6+bq8PPx+wMGAAAAAAAAAQQGCQP+AQwKDA4QERQOEA0FAAD9+fz49fTx7vL2+fb9AP8AAQAA
AAAAAAIGBAMB/f8FBggKBwQGCAMAAP7+//79+/r6+/3+/f7/AAAAAQAAAAAAAAABAgEAAAAAAgIBAAABAgAAAAAAAAAA
AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==
`
let field
function load() {
  if (field) return field
  const d = Int8Array.from(atob(B64.replace(/\s+/g, '')), c => c.charCodeAt(0))
  field = new Float32Array(COLS * ROWS)
  let r = 0
  while (r < ROWS) {
    let c = 0
    const z = Z0 + r
    while (c < COLS) {
      const i = r * COLS + c
      field[i] = terrainHeight(X0 + c, z) + d[i] * STEP
      c++
    }
    r++
  }
  return field
}
export function peakGrade(x, z) {
  if (!(x >= X0 && x < X1 && z >= Z0 && z < Z1)) return terrainHeight(x, z)
  const f = load()
  const u = x - X0, v = z - Z0
  const c = Math.floor(u), r = Math.floor(v)
  const a = u - c, b = v - r, i = r * COLS + c
  const nw = f[i], ne = f[i + 1], sw = f[i + COLS]
  if (a + b <= 1) return nw * (1 - a - b) + ne * a + sw * b
  return f[i + COLS + 1] * (a + b - 1) + ne * (1 - b) + sw * (1 - a)
}
