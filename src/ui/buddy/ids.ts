/*
  Ids for the parts of a buddy's SVG that it points at by id: the face it prints
  on every facet and the clip paths that cut it. Ids belong to the whole document,
  and one page can run several bundles that each draw buddies with their own copy
  of this module (the site's buddy.js beside the buddy lab). A plain counter
  would give both a gf-buddy-1, and the second buddy would print the first one's
  face through the first one's clips. So each copy tags its ids at random.
*/

const tag = Math.random().toString(36).slice(2, 8).padEnd(6, '0');
let made = 0;

/** A new id prefix for one buddy, unique in the document. */
export const buddyId = () => `gf-buddy-${tag}-${++made}`;
