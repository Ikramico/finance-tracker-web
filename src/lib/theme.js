// Colours come from the CSS tokens in style.css, so one place sets the whole look.
// Order: 0 money in / actual, 1 info, 2 forecast / predicted, 3 extra, 4 money out, then the rest for categories.
export const cssv = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
export const PAL = [];
export const initPalette = () => PAL.splice(0, PAL.length, ...['--in', '--info', '--forecast', '--extra', '--out', '--teal', '--lime', '--pink', '--orange', '--actual', '--indigo', '--sun'].map(cssv));
export const rgba = (hex, a) => {
  const h = hex.replace('#', ''), n = h.length === 3 ? h.replace(/./g, '$&$&') : h;
  return `rgba(${parseInt(n.slice(0, 2), 16)},${parseInt(n.slice(2, 4), 16)},${parseInt(n.slice(4, 6), 16)},${a})`;
};
export const isHex = (v) => typeof v === 'string' && /^#[0-9a-f]{3,6}$/i.test(v);
// A line area is a flat tint of its colour; bars are solid.
export const areaFill = (hex) => rgba(hex, 0.18);
