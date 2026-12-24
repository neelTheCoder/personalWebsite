// The browser's back button and links to one screen. Each screen the panel opens is a step in the browser's history, so Back
// returns to the screen before it and leaves the site only from the home screen.

/** `back` undoes one screen, `cancel` closes the search box, `open(hash)` shows the screen a link names. */
export function nav({ back, cancel, open }) {
  let depth = 0, layer = false, stale = false, skip = 0;                                // `layer`: the search box is open on top of a screen. `skip`: steps back we asked for ourselves
  const put = (how, hash) => { try { history[how]({ d: depth }, '', hash || location.pathname + location.search); } catch { /* pages inside a sandbox can't */ } };
  addEventListener('popstate', e => {
    if (skip) { skip--; return; } const d = e.state?.d; if (d === undefined) { if (location.hash.startsWith('#/')) { depth = 0; put('replaceState', location.hash); open(location.hash); } return; }      // someone typed or pasted a link
    if (layer) { layer = stale = false; depth = d; return cancel(); } if (d > depth) { depth = d; return open(location.hash); } while (depth > d) { depth--; back(); }
  });
  return {
    start: () => put('replaceState', location.hash),
    push: hash => { if (layer) { layer = stale = false; put('replaceState', hash); } else { depth++; put('pushState', hash); } },
    set: hash => put('replaceState', hash),
    back: () => depth ? history.back() : back(),
    home: () => { layer = stale = false; if (depth) { skip++; const n = depth; depth = 0; history.go(-n); } },
    over: () => { stale = false; if (!layer) { layer = true; depth++; put('pushState', location.hash); } },
    /** The search box closed. If a new screen opens right away it takes this step's place; if not, step back. */
    done: () => { if (!layer) return; stale = true; setTimeout(() => { if (layer && stale) { layer = stale = false; depth--; skip++; history.back(); } }, 0); },
  };
}
