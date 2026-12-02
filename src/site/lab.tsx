/*
  The site's copy of the buddy lab, at /buddy-lab: unlinked and noindexed, for
  reviewing the buddy on a pull request's preview. Its page, site/buddy-lab.html,
  has the site's shared header and footer, and site.css brings the font. Built to
  .output/site/buddy-lab.js by `pnpm build:site`.
*/

import { mountLab } from '../lab/mount';

mountLab(document.getElementById('app')!, null);
