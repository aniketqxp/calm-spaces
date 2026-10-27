// Text floor plans, shared by the 3D grey-box (placeholder.js) and the home-page thumbnails.
// One character per CELL x CELL square, row 0 = north:
//   #  wall / solid        .  hallway        r  other room        R  destination room
//   S  route start         1-9  route turns, walked in order       G  route end (in the room)
//   t  table   b  bookshelf   c  couch   p  plant   (props stand on whatever floor surrounds them)

export const CELL = 1.5;
export const PROPS = 'tbcp';
const FLOOR_OF = { S: '.', G: 'R' };

export function parseMap(rows) {
  const at = (r, c) => rows[r]?.[c] ?? '#';
  const floorAt = (r, c) => {
    const ch = at(r, c);
    if (FLOOR_OF[ch]) return FLOOR_OF[ch];
    if (/\d/.test(ch)) return '.';
    return ch;
  };

  const floor = rows.map((row, r) =>
    [...row].map((ch, c) => {
      if (!PROPS.includes(ch)) return floorAt(r, c);
      // A prop takes the most common floor among its neighbours.
      const around = [floorAt(r - 1, c), floorAt(r + 1, c), floorAt(r, c - 1), floorAt(r, c + 1)].filter((t) => '.rR'.includes(t));
      return around.sort((a, b) => around.filter((t) => t === b).length - around.filter((t) => t === a).length)[0] ?? '.';
    })
  );

  const props = [];
  const marks = {};
  rows.forEach((row, r) =>
    [...row].forEach((ch, c) => {
      if (PROPS.includes(ch)) props.push({ type: ch, r, c });
      else if (ch === 'S' || ch === 'G' || /\d/.test(ch)) marks[ch] = [r, c];
    })
  );
  const order = ['S', ...'123456789', 'G'].filter((k) => marks[k]);

  return { rows: rows.length, cols: rows[0].length, floor, props, route: order.map((k) => marks[k]) };
}

// Cell [row, col] -> world [x, z] in metres (cell centre).
export const cellCenter = ([r, c]) => [(c + 0.5) * CELL, (r + 0.5) * CELL];

// Flat SVG thumbnail of a plan for the home page cards: floors, props, route and goal.
const THUMB_FILL = { '.': '#f2f6fd', r: '#e1e8f7', R: '#fde7c4' };
export function planSVG(plan) {
  const cells = [];
  plan.floor.forEach((row, r) =>
    row.forEach((t, c) => {
      if (THUMB_FILL[t]) cells.push(`<rect x="${c}" y="${r}" width="1.04" height="1.04" fill="${THUMB_FILL[t]}"/>`);
    })
  );
  const props = plan.props.map(({ r, c }) => `<circle cx="${c + 0.5}" cy="${r + 0.5}" r="0.32" fill="#c9b08f"/>`);
  const pts = plan.route.map(([r, c]) => `${c + 0.5},${r + 0.5}`).join(' ');
  const [gr, gc] = plan.route.at(-1);
  return `<svg viewBox="-0.5 -0.5 ${plan.cols + 1} ${plan.rows + 1}" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
  <rect x="-0.5" y="-0.5" width="${plan.cols + 1}" height="${plan.rows + 1}" fill="#c9d7ee"/>
  ${cells.join('')}${props.join('')}
  <polyline points="${pts}" fill="none" stroke="#3d6fe0" stroke-width="0.6" stroke-linejoin="round" stroke-linecap="round"/>
  <circle cx="${gc + 0.5}" cy="${gr + 0.5}" r="0.9" fill="#3d6fe0" stroke="#fff" stroke-width="0.35"/>
</svg>`;
}
