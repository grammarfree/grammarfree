// The buddy lab, in test and dev builds only (wxt.config.ts leaves it out of store builds).
import { mountLab } from '../../src/lab/mount';

mountLab(document.getElementById('app')!, '/');
