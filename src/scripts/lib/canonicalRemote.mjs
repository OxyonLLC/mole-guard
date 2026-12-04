// Which git remote is the canonical WinLEW repository? The public repo OxyonLLC/mole-guard was published with a
// rewritten history; the old private LewSales/mole-gaurd remains as an archive that has diverged by hundreds of
// commits. Hosts cloned before the move still have `origin` pointing at the archive, so "pull origin main" there
// would fetch the wrong history. Pure: takes `git remote -v` output, returns { name, originIsCanonical } or null.
export const CANONICAL_REPO = /(^|[/:])oxyonllc\/mole-guard(\.git)?\/?$/i;

export function pickCanonicalRemote(remoteV) {
  const remotes = new Map();
  for (const line of String(remoteV || '').split('\n')) {
    const [name, url] = line.trim().split(/\s+/);
    if (name && url && !remotes.has(name)) remotes.set(name, url);
  }
  const canonical = [...remotes].filter(([, url]) => CANONICAL_REPO.test(url)).map(([name]) => name);
  if (!canonical.length) return null;
  const name = canonical.includes('origin') ? 'origin' : canonical[0];
  return { name, originIsCanonical: name === 'origin' };
}
