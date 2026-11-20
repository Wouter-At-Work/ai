/**
 * Dot-grid icons, after new.wouter.codes: filled cells on one shared 11×11 grid
 * (1.1px step, 0.82px dots, 12px box), defined as cell predicates.
 */
export const GRID = { cells: 11, step: 1.1, dot: 0.82, size: 12 } as const;

export type CellTest = (x: number, y: number) => boolean;

function rows(r: string[]): CellTest {
  return (x, y) => r[y]?.[x] === "#";
}

const arrowLeft: CellTest = (x, y) =>
  (y === 5 && x >= 1 && x <= 9) || (x + y === 6 && x >= 1 && x <= 4) || (y - x === 4 && x >= 1 && x <= 4);

export const ICONS = {
  arrowLeft,
  arrowRight: ((x, y) => arrowLeft(10 - x, y)) as CellTest,
  arrowUpRight: ((x, y) =>
    (x + y === 10 && x >= 1 && x <= 9) || (y === 1 && x >= 4 && x <= 9) || (x === 9 && y >= 1 && y <= 6)) as CellTest,
  comment: rows([
    "...........",
    "#########..",
    "#.......#..",
    "#.#####.#..",
    "#.......#..",
    "#.###...#..",
    "#.......#..",
    "####.####..",
    "...#.#.....",
    "...##......",
    "...#.......",
  ]),
  check: ((x, y) => (x - y === -4 && x >= 1 && x <= 4) || (x + y === 12 && x >= 4 && x <= 10)) as CellTest,
  /** Three boxes joined by lines: the flow canvas. */
  flow: rows([
    "...........",
    "###........",
    "###.....###",
    "###.....###",
    ".#......###",
    ".#########.",
    ".#......###",
    "###.....###",
    "###.....###",
    "###........",
    "...........",
  ]),
  /** One framed screen. */
  screen: ((x, y) => x === 0 || x === 10 || y === 1 || y === 9 || (y === 3 && x >= 0 && x <= 10)) as CellTest,
  /** A pin with a ring around it: comment on a point or an area. */
  target: ((x, y) => {
    const d = Math.round(Math.hypot(x - 5, y - 5));
    return d === 5 || d <= 1;
  }) as CellTest,
  /** An arrow that turns back on itself: this link returns to an earlier screen. */
  loop: rows([
    "...........",
    "...#.......",
    "..##.......",
    ".########..",
    "..##.....#.",
    "...#.....#.",
    ".........#.",
    ".........#.",
    "..#######..",
    "...........",
    "...........",
  ]),
  pencil: rows([
    "........##.",
    ".......####",
    "......#.###",
    ".....#...#.",
    "....#...#..",
    "...#...#...",
    "..#...#....",
    ".#...#.....",
    ".#..#......",
    ".###.......",
    "...........",
  ]),
};
