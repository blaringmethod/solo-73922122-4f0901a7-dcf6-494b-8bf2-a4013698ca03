import type { SolverResult, CornerResult } from './solver';
import { buildSeams, seamGeometry, type AppState } from './model';

export interface BoardCallbacks {
  /** 拖动中每到新的终点格就调用一次；调用方只更新框与试算，不应重绘棋盘本身。 */
  onFrameDrag: (r0: number, c0: number, r1: number, c1: number) => void;
  /** 系统取消拖动且拖前没有框时：清空框选并按当前实况重算。 */
  onFrameDragCancel: () => void;
  onSeamClick: (seamId: number) => void;
}

type FrameRect = NonNullable<AppState['frame']>;

interface DragSession {
  pointerId: number;
  startR: number;
  startC: number;
  lastR: number;
  lastC: number;
  frameBefore: FrameRect | null;
  moved: boolean;
}

const CELL = 128; // 每格像素
const PAD = 26; // 角标留白
const SVG_NS = 'http://www.w3.org/2000/svg';

const sameFrame = (a: FrameRect | null, b: FrameRect | null): boolean =>
  a === b ||
  (a !== null &&
    b !== null &&
    a.r0 === b.r0 &&
    a.c0 === b.c0 &&
    a.r1 === b.r1 &&
    a.c1 === b.c1);

const cloneFrame = (f: FrameRect | null): FrameRect | null =>
  f ? { r0: f.r0, c0: f.c0, r1: f.r1, c1: f.c1 } : null;

/** 按当前框刷新格子高亮、框选虚线、角标与熨向箭头；不重建棋盘，拖动监听始终有效。 */
export function updateBoard(mount: HTMLElement, state: AppState, result: SolverResult): void {
  const board = mount.querySelector<HTMLDivElement>('.board');
  if (!board) return;
  syncBoard(board, state, result);
}

function syncBoard(board: HTMLDivElement, state: AppState, result: SolverResult): void {
  const { cols } = state;
  const frame = state.frame;

  // 格子高亮与布片原层数文案
  board.querySelectorAll<HTMLDivElement>('.cell').forEach((cell) => {
    const r = Number(cell.dataset.row);
    const c = Number(cell.dataset.col);
    const inFrame =
      frame !== null && r >= frame.r0 && r <= frame.r1 && c >= frame.c0 && c <= frame.c1;
    cell.classList.toggle('in-frame', inFrame);
    const idx = r * cols + c;
    const base = cell.querySelector('.cell-base');
    if (base) base.textContent = `原 ${state.baseLayers[idx]} 层`;
  });

  // 框选虚线
  let overlay = board.querySelector<HTMLDivElement>('.frame-overlay');
  if (!frame) {
    overlay?.remove();
  } else {
    if (!overlay) {
      overlay = document.createElement('div');
      overlay.className = 'frame-overlay';
      board.appendChild(overlay);
    }
    overlay.style.left = `${PAD + frame.c0 * CELL}px`;
    overlay.style.top = `${PAD + frame.r0 * CELL}px`;
    overlay.style.width = `${(frame.c1 - frame.c0 + 1) * CELL}px`;
    overlay.style.height = `${(frame.r1 - frame.r0 + 1) * CELL}px`;
  }

  // 角标：无解时连同旧排法一起撤下
  const badgeLayer = board.querySelector<HTMLDivElement>('.badge-layer');
  if (badgeLayer) {
    badgeLayer.innerHTML = '';
    if (result.feasible) {
      const byCell = new Map<number, CornerResult[]>();
      for (const corner of result.corners) {
        const list = byCell.get(corner.cell) ?? [];
        list.push(corner);
        byCell.set(corner.cell, list);
      }
      for (const [cellIdx, list] of byCell) {
        const r = Math.floor(cellIdx / cols);
        const c = cellIdx % cols;
        for (const corner of list) {
          const badge = document.createElement('span');
          badge.className = `corner-badge corner-${corner.corner} ${
            corner.ok ? 'ok' : 'bad'
          } ${corner.inFrame ? 'in-frame' : ''}`;
          const bx = PAD + c * CELL;
          const by = PAD + r * CELL;
          const pos: Record<number, { left: number; top: number }> = {
            0: { left: bx - 12, top: by - 12 },
            1: { left: bx + CELL - 12, top: by - 12 },
            2: { left: bx - 12, top: by + CELL - 12 },
            3: { left: bx + CELL - 12, top: by + CELL - 12 },
          };
          badge.style.left = `${pos[corner.corner].left}px`;
          badge.style.top = `${pos[corner.corner].top}px`;
          badge.textContent = String(corner.value);
          badge.title = `${corner.inFrame ? '框内' : '框外'}布角：${corner.value} 层 / 上限 ${corner.capacity}`;
          badgeLayer.appendChild(badge);
        }
      }
    }
  }

  syncSeams(board, state, result);
}

function syncSeams(board: HTMLDivElement, state: AppState, result: SolverResult): void {
  const svg = board.querySelector<SVGSVGElement>('.seam-svg');
  if (!svg) return;

  board.querySelectorAll<SVGLineElement>('.seam-line').forEach((line) => {
    const id = Number(line.dataset.seamId);
    line.classList.toggle('fixed', (state.seamFixed[id] ?? null) !== null);
  });

  const arrowLayer = svg.querySelector<SVGGElement>('.arrow-layer');
  if (!arrowLayer) return;
  arrowLayer.innerHTML = '';
  if (!result.feasible) return; // 无解：旧熨向箭头撤下

  const dirById = new Map<number, 'a' | 'b'>();
  for (const s of result.seams) dirById.set(s.id, s.dir);

  for (const seam of buildSeams(state.rows, state.cols)) {
    const dir = dirById.get(seam.id);
    if (!dir) continue;
    const geo = seamGeometry(seam.id, state.rows, state.cols);
    const x = PAD + geo.col * CELL;
    const y = PAD + geo.row * CELL;
    const cx = x + (geo.horizontal ? CELL / 2 : 0);
    const cy = y + (geo.horizontal ? 0 : CELL / 2);
    const offset = CELL * 0.22;
    let ax = cx;
    let ay = cy;
    if (geo.horizontal) {
      const towardsA = dir === 'a'; // a 在上
      ay = cy + (towardsA ? -offset : offset);
    } else {
      const towardsA = dir === 'a'; // a 在左
      ax = cx + (towardsA ? -offset : offset);
    }
    const arrow = document.createElementNS(SVG_NS, 'line');
    arrow.setAttribute('x1', String(cx));
    arrow.setAttribute('y1', String(cy));
    arrow.setAttribute('x2', String(ax));
    arrow.setAttribute('y2', String(ay));
    arrow.classList.add('seam-arrow');
    arrow.setAttribute('marker-end', 'url(#arrow)');
    arrowLayer.appendChild(arrow);
  }
}

export function renderBoard(
  mount: HTMLElement,
  state: AppState,
  result: SolverResult,
  callbacks: BoardCallbacks,
): void {
  const { rows, cols } = state;
  const width = cols * CELL + PAD * 2;
  const height = rows * CELL + PAD * 2;

  mount.innerHTML = '';
  const board = document.createElement('div');
  board.className = 'board';
  board.style.width = `${width}px`;
  board.style.height = `${height}px`;

  // ---- 布片单元格 ----
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const idx = r * cols + c;
      const cell = document.createElement('div');
      cell.className = 'cell';
      cell.style.left = `${PAD + c * CELL}px`;
      cell.style.top = `${PAD + r * CELL}px`;
      cell.style.width = `${CELL}px`;
      cell.style.height = `${CELL}px`;
      cell.dataset.row = String(r);
      cell.dataset.col = String(c);
      cell.innerHTML = `<span class="cell-label">片 ${idx + 1}</span>
        <span class="cell-base">原 ${state.baseLayers[idx]} 层</span>`;
      board.appendChild(cell);
    }
  }

  // ---- 角标层（具体角标由 syncBoard 填充） ----
  const badgeLayer = document.createElement('div');
  badgeLayer.className = 'badge-layer';
  board.appendChild(badgeLayer);

  // ---- 缝份线（SVG）与箭头 ----
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', String(width));
  svg.setAttribute('height', String(height));
  svg.classList.add('seam-svg');

  const defs = document.createElementNS(SVG_NS, 'defs');
  defs.innerHTML = `<marker id="arrow" markerWidth="8" markerHeight="8" refX="6" refY="3"
      orient="auto" markerUnits="strokeWidth">
      <path d="M0,0 L6,3 L0,6 Z" fill="currentColor"></path>
    </marker>`;
  svg.appendChild(defs);

  const arrowLayer = document.createElementNS(SVG_NS, 'g');
  arrowLayer.classList.add('arrow-layer');
  svg.appendChild(arrowLayer);

  for (const seam of buildSeams(rows, cols)) {
    const geo = seamGeometry(seam.id, rows, cols);
    const x = PAD + geo.col * CELL;
    const y = PAD + geo.row * CELL;
    const x1 = x;
    const y1 = y;
    const x2 = geo.horizontal ? x + CELL : x;
    const y2 = geo.horizontal ? y : y + CELL;

    const line = document.createElementNS(SVG_NS, 'line');
    line.setAttribute('x1', String(x1));
    line.setAttribute('y1', String(y1));
    line.setAttribute('x2', String(x2));
    line.setAttribute('y2', String(y2));
    line.dataset.seamId = String(seam.id);
    line.classList.add('seam-line');
    svg.appendChild(line);

    // 点击热区
    const hit = document.createElementNS(SVG_NS, 'line');
    hit.setAttribute('x1', String(x1));
    hit.setAttribute('y1', String(y1));
    hit.setAttribute('x2', String(x2));
    hit.setAttribute('y2', String(y2));
    hit.classList.add('seam-hit');
    hit.addEventListener('click', () => callbacks.onSeamClick(seam.id));
    svg.appendChild(hit);
  }
  board.appendChild(svg);

  // ---- 拖动框选 ----
  // 只认发起这次拖动的那根手指：其它 pointerId 的按下、移动、抬起一律忽略。
  // 拖动中只调 updateBoard 就地刷新高亮与角标，不重建棋盘，
  // 指针捕获与这里的事件监听在整段拖动里都保持有效。
  const cellFromPoint = (clientX: number, clientY: number): { r: number; c: number } | null => {
    if (typeof document.elementFromPoint === 'function') {
      const el = document.elementFromPoint(clientX, clientY) as HTMLElement | null;
      const cellEl = el?.closest?.('.cell') as HTMLElement | null;
      if (cellEl) {
        return { r: Number(cellEl.dataset.row), c: Number(cellEl.dataset.col) };
      }
    }
    // 落在缝线（SVG 热区）或留白上时按几何位置折回格内，拖过缝线也连续选。
    const rect = board.getBoundingClientRect();
    const totalW = cols * CELL + PAD * 2;
    const totalH = rows * CELL + PAD * 2;
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    if (x < 0 || x > totalW || y < 0 || y > totalH) return null;
    const c = Math.max(0, Math.min(cols - 1, Math.floor((x - PAD) / CELL)));
    const r = Math.max(0, Math.min(rows - 1, Math.floor((y - PAD) / CELL)));
    return { r, c };
  };

  const currentRect = (d: DragSession): FrameRect => ({
    r0: Math.min(d.startR, d.lastR),
    r1: Math.max(d.startR, d.lastR),
    c0: Math.min(d.startC, d.lastC),
    c1: Math.max(d.startC, d.lastC),
  });

  let drag: DragSession | null = null;

  const applyEndpoint = (d: DragSession, pos: { r: number; c: number }): void => {
    d.lastR = pos.r;
    d.lastC = pos.c;
    const rect = currentRect(d);
    if (sameFrame(state.frame, rect)) return;
    callbacks.onFrameDrag(rect.r0, rect.c0, rect.r1, rect.c1);
  };

  const endDrag = (e: PointerEvent, cancelled: boolean): void => {
    const session = drag && e.pointerId === drag.pointerId ? drag : null;
    if (!session) return;
    drag = null; // 先清空，后续 updateBoard 触发的重绘不会重入

    if (cancelled) {
      // 系统取消：回到拖前框，按当前（途中可能更正过的）压线登记重算
      if (session.frameBefore) {
        const f = session.frameBefore;
        callbacks.onFrameDrag(f.r0, f.c0, f.r1, f.c1);
      } else {
        // 拖前没框：清空，等同于把拖前状态按实况重算一遍
        callbacks.onFrameDragCancel();
      }
      return;
    }
    if (session.moved) {
      // 保留最后选到的框，即使当前试算无解
      const rect = currentRect(session);
      if (!sameFrame(state.frame, rect)) {
        callbacks.onFrameDrag(rect.r0, rect.c0, rect.r1, rect.c1);
      }
      return;
    }
    // 没挪到别的格：回到拖前框，等同于一次普通点击，不打断已有框选
    if (!sameFrame(state.frame, session.frameBefore)) {
      if (session.frameBefore) {
        const f = session.frameBefore;
        callbacks.onFrameDrag(f.r0, f.c0, f.r1, f.c1);
      } else {
        callbacks.onFrameDragCancel();
      }
    }
  };

  board.addEventListener('pointerdown', (e) => {
    const target = e.target as HTMLElement;
    if (target.closest('.seam-hit')) return; // 单独点缝份线仍打开登记
    const cellEl = target.closest('.cell') as HTMLElement | null;
    if (!cellEl) return;
    if (drag) return; // 已有手指在拖，别的手指不接管这次框选
    const startR = Number(cellEl.dataset.row);
    const startC = Number(cellEl.dataset.col);
    drag = {
      pointerId: e.pointerId,
      startR,
      startC,
      lastR: startR,
      lastC: startC,
      frameBefore: cloneFrame(state.frame),
      moved: false,
    };
    board.setPointerCapture?.(e.pointerId);
    // 触摸/笔按下即落框；鼠标要等指针真的挪到别的格才算拖动，
    // 这样普通单击格子不会闪一下单格框
    if (e.pointerType !== 'mouse') {
      applyEndpoint(drag, { r: startR, c: startC });
    }
    e.preventDefault();
  });

  board.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.pointerId) return;
    const pos = cellFromPoint(e.clientX, e.clientY);
    if (!pos) return;
    if (pos.r === drag.lastR && pos.c === drag.lastC) return; // 还没到新终点格
    drag.moved = true;
    applyEndpoint(drag, pos);
    e.preventDefault();
  });

  board.addEventListener('pointerup', (e) => endDrag(e, false));
  board.addEventListener('pointercancel', (e) => endDrag(e, true));
  board.addEventListener('lostpointercapture', (e) => {
    // 捕获被系统收走等同取消；正常松开时 drag 已清空，不会重复处理
    endDrag(e, true);
  });

  mount.appendChild(board);
  syncBoard(board, state, result);
}
