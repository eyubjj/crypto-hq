import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT } from '../../scripts/lib/validate.ts';

/** Remove Playwright failure artifacts (aria snapshots can capture form state). Errors stay in the list reporter output. */
export default function teardown() {
  rmSync(join(REPO_ROOT, 'test-results'), { recursive: true, force: true });
}
