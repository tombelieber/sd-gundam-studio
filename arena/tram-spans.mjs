export function elevatedStation(s, by, gL, gC, gR) {
  return (s > 239.0 && s < 243.6) || by - gL > 1.5 || by - gC > 1.5 || by - gR > 1.5;
}

export function spanPier(s, prev, elev, next, last) {
  if (s >= 238.7 && s <= 243.85) return 0;
  if ((!elev && (prev || next)) || (elev && (prev === undefined || next === undefined))) return 2;
  if (elev && next && s - last >= 3.2) return 1;
  return 0;
}
