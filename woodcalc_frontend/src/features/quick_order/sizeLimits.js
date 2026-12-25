// Allowed sizes (mm) of a Quick Order line, by what it is. The cabinet catalog
// has no limits of its own (only accessories carry min/max), so these are set
// here: wide enough for every catalog size and the usual custom resizing,
// narrow enough to catch a typo (60 for 600, 6000 for 600). The test checks
// every catalog template falls inside its range.
export const SIZE_LIMITS = {
  base:   { width: [100, 1500], height: [300, 1000], depth: [250, 800] },
  wall:   { width: [100, 1500], height: [150, 1500], depth: [150, 600] },
  tall:   { width: [200, 1500], height: [1200, 2800], depth: [250, 800] },
  corner: { width: [600, 1600], height: [150, 2800], depth: [250, 1200] },
  vanity: { width: [200, 1500], height: [300, 1000], depth: [250, 700] },
  'Side Panel': { width: [10, 60], height: [100, 2800], depth: [100, 1200] },
  Panel:        { width: [10, 60], height: [100, 2800], depth: [100, 1200] },
  'Top Panel':  { width: [100, 3000], height: [10, 60], depth: [100, 1200] },
  Filler:       { width: [10, 600], height: [100, 2800], depth: [20, 1200] },
  Shelf:        { width: [100, 2500], height: [10, 80], depth: [100, 800] },
  'Toe Kick':   { width: [100, 3000], height: [50, 250], depth: [10, 200] },
  appliance:    { width: [300, 1500], height: [300, 2500], depth: [300, 1000] },
}
export const QTY_LIMITS = [1, 500] // the server's own limit too

// The range a line's dimension must fall in, or null when not checked.
export function sizeRange(line, dim) {
  const sub = line?.subtype || ''
  const limits = SIZE_LIMITS[sub] || (sub.startsWith('Freestanding') ? SIZE_LIMITS.appliance : SIZE_LIMITS[line?.category])
  return limits?.[dim] || null
}
