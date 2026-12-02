/*
  Numbers as the buddy writes them into SVG attributes: rounded so a frame that has not moved writes the same text
  (the runner skips an attribute whose text is unchanged), and short enough to keep the markup small.
*/

/** Two decimals: coordinates and transforms. */
export const n2 = (x: number) => String(Math.round(x * 100) / 100);
/** Three decimals: the coordinates of a hairline, which two would round to nothing. */
export const n3 = (x: number) => String(Math.round(x * 1000) / 1000);
/**
 * Four decimals: opacities and the paper's outline. At two, a shadow that comes up over a whole fold did so in a
 * couple of dozen visible ticks, each with nothing else moving.
 */
export const n4 = (x: number) => String(Math.round(x * 10000) / 10000);
