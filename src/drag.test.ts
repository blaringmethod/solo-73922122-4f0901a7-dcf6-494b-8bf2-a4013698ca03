// @vitest-environment jsdom
// 拖动框选回归：跨格连续更新、缝线/别的手指/系统取消三类干扰。
import { describe, it, expect, beforeAll } from 'vitest';

beforeAll(async () => {
  document.body.innerHTML = '<div id="app"></div>';
  await import('./main');
});

const CELL = 128;
const PAD = 26;
const WIDTH = 2 * CELL + PAD * 2; // 2×2 棋盘 308px

/** 让 jsdom 里的棋盘有布局，几何换算才可用。 */
function stubBoardLayout(): void {
  const board = document.querySelector<HTMLDivElement>('.board')!;
  board.getBoundingClientRect = () =>
    ({ left: 0, top: 0, right: WIDTH, bottom: WIDTH, width: WIDTH, height: WIDTH }) as DOMRect;
}

interface Point {
  x: number;
  y: number;
}

function cellCenter(r: number, c: number): Point {
  return { x: PAD + c * CELL + CELL / 2, y: PAD + r * CELL + CELL / 2 };
}

function cellElement(r: number, c: number): HTMLDivElement {
  const el = document.querySelector<HTMLDivElement>(`.cell[data-row="${r}"][data-col="${c}"]`);
  if (!el) throw new Error(`找不到格 ${r},${c}`);
  return el;
}

function pointer(
  type: string,
  target: EventTarget,
  point: Point,
  opts: { pointerId?: number; pointerType?: string; button?: number } = {},
): PointerEvent {
  const ev = new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    pointerId: opts.pointerId ?? 1,
    pointerType: opts.pointerType ?? 'touch',
    isPrimary: true,
    button: opts.button ?? (type === 'pointerup' ? -1 : 0),
    clientX: point.x,
    clientY: point.y,
  });
  target.dispatchEvent(ev);
  return ev;
}

function dragStart(r: number, c: number, pointerId = 1, pointerType = 'touch'): void {
  pointer('pointerdown', cellElement(r, c), cellCenter(r, c), { pointerId, pointerType });
}

function dragTo(point: Point, pointerId = 1, target: EventTarget | null = null): void {
  pointer('pointermove', target ?? document.querySelector<HTMLDivElement>('.board')!, point, {
    pointerId,
  });
}

function dragEnd(point: Point, pointerId = 1): void {
  pointer('pointerup', document.querySelector<HTMLDivElement>('.board')!, point, { pointerId });
}

function overlayRect(): { left: number; top: number; width: number; height: number } | null {
  const overlay = document.querySelector<HTMLDivElement>('.frame-overlay');
  if (!overlay) return null;
  const num = (v: string) => Number.parseFloat(v);
  return {
    left: num(overlay.style.left),
    top: num(overlay.style.top),
    width: num(overlay.style.width),
    height: num(overlay.style.height),
  };
}

function frameCells(): string[] {
  return Array.from(document.querySelectorAll<HTMLDivElement>('.cell.in-frame')).map(
    (el) => `${el.dataset.row},${el.dataset.col}`,
  );
}

function lineAt(point: Point): SVGLineElement {
  const lines = document.querySelectorAll<SVGLineElement>('.seam-hit');
  let best: SVGLineElement | null = null;
  let bestDist = Infinity;
  for (const line of lines) {
    const x1 = Number(line.getAttribute('x1'));
    const y1 = Number(line.getAttribute('y1'));
    const x2 = Number(line.getAttribute('x2'));
    const y2 = Number(line.getAttribute('y2'));
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len2 = dx * dx + dy * dy;
    const t = Math.max(0, Math.min(1, ((point.x - x1) * dx + (point.y - y1) * dy) / len2));
    const px = x1 + t * dx;
    const py = y1 + t * dy;
    const dist = Math.hypot(point.x - px, point.y - py);
    if (dist < bestDist) {
      bestDist = dist;
      best = line;
    }
  }
  return best!;
}

function resultText(): string {
  return document.querySelector<HTMLDivElement>('#result-panel')!.textContent ?? '';
}

function clickSeamAt(point: Point): void {
  const hit = lineAt(point);
  hit.dispatchEvent(new MouseEvent('click', { bubbles: true }));
}

function fixSeam(dir: 'a' | 'b'): void {
  const radio = document.querySelector<HTMLInputElement>(`input[name="seam-fixed"][value="${dir}"]`)!;
  radio.checked = true;
  radio.dispatchEvent(new Event('change', { bubbles: true }));
}

function resetAll(): void {
  document.querySelector<HTMLButtonElement>('#reset-btn')!.click();
  stubBoardLayout();
}

beforeAll(() => {
  stubBoardLayout();
});

describe('拼布页拖动框选', () => {
  it('按住起始格拖动时框先落在起始格，再连续跨格更新（拖过缝线也不断）', () => {
    resetAll();
    dragStart(0, 0);
    // 还在起点：框已经落在起始格，试算按这一格进行
    expect(frameCells()).toEqual(['0,0']);
    expect(overlayRect()).toEqual({ left: 26, top: 26, width: 128, height: 128 });
    expect(resultText()).toContain('框内最小层数上限');

    // 第一次移动仍压在起始格：框保持起始格
    dragTo(cellCenter(0, 0));
    expect(frameCells()).toEqual(['0,0']);

    // 先到竖缝那条线上（x = 26+128），再拐到右下角格
    dragTo({ x: PAD + CELL, y: PAD + CELL / 2 });
    expect(frameCells()).toEqual(['0,0', '0,1']);
    expect(overlayRect()).toEqual({ left: 26, top: 26, width: 256, height: 128 });

    // 斜穿到对角格，途中每一步都按当前框更新角标与结果
    dragTo(cellCenter(1, 1));
    expect(frameCells()).toEqual(['0,0', '0,1', '1,0', '1,1']);
    expect(overlayRect()).toEqual({ left: 26, top: 26, width: 256, height: 256 });
    expect(document.querySelectorAll('.corner-badge.in-frame').length).toBe(16);

    // 中途帧里角标与熨向箭头已按当前框刷新，不只停留在起始格
    expect(document.querySelectorAll('.corner-badge').length).toBe(16);
    expect(document.querySelectorAll('.seam-arrow').length).toBe(4);

    dragEnd(cellCenter(1, 1));
    // 松开后保留最后选到的框
    expect(frameCells()).toEqual(['0,0', '0,1', '1,0', '1,1']);
    expect(overlayRect()).toEqual({ left: 26, top: 26, width: 256, height: 256 });
  });

  it('拖动中角标与熨向随终点格变化，无解时撤下旧排法与角标并提示', () => {
    resetAll();
    // 把普通上限压到 1、片 1 提到 3 层：单格框选时可无解
    const limitInput = document.querySelector<HTMLInputElement>('#limit-input')!;
    limitInput.value = '1';
    limitInput.dispatchEvent(new Event('change', { bubbles: true }));
    const base = document.querySelectorAll<HTMLInputElement>('#base-panel input')[0];
    base.value = '3';
    base.dispatchEvent(new Event('change', { bubbles: true }));
    // 先把框恢复成可解状态（普通上限 4）
    limitInput.value = '4';
    limitInput.dispatchEvent(new Event('change', { bubbles: true }));

    dragStart(0, 0);
    dragTo(cellCenter(0, 0));
    expect(frameCells()).toEqual(['0,0']);

    // 拖到第 2 列时框仍是单行，角标已更新到当前框
    dragTo(cellCenter(0, 1));
    expect(frameCells()).toEqual(['0,0', '0,1']);
    const badgeCountOk = document.querySelectorAll('.corner-badge').length;
    expect(badgeCountOk).toBe(16);

    // 同一时刻把上限压到无解：途中更正登记照留，旧排法连同角标撤下
    limitInput.value = '1';
    limitInput.dispatchEvent(new Event('change', { bubbles: true }));
    expect(resultText()).toContain('无解');
    expect(document.querySelectorAll('.corner-badge').length).toBe(0);
    expect(document.querySelectorAll('.seam-arrow').length).toBe(0);
    expect(document.querySelectorAll('tbody tr').length).toBe(0);
    // 途中框选没被登记变更冲掉
    expect(frameCells()).toEqual(['0,0', '0,1']);
    expect(overlayRect()).not.toBeNull();

    // 继续拖到对角：无解状态下框仍随终点格走
    dragTo(cellCenter(1, 1));
    expect(frameCells()).toEqual(['0,0', '0,1', '1,0', '1,1']);

    // 恢复上限，排法回来
    limitInput.value = '4';
    limitInput.dispatchEvent(new Event('change', { bubbles: true }));
    expect(resultText()).toContain('可行');
    expect(document.querySelectorAll('.seam-arrow').length).toBe(4);

    dragEnd(cellCenter(1, 1));
    expect(frameCells()).toEqual(['0,0', '0,1', '1,0', '1,1']);
  });

  it('松开时即使试算无解，也保留最后选到的框', () => {
    resetAll();
    // 普通上限 0、片 1 三层：框住下半两格时，框外的片 1 必然超限 => 无解
    const limitInput = document.querySelector<HTMLInputElement>('#limit-input')!;
    limitInput.value = '0';
    limitInput.dispatchEvent(new Event('change', { bubbles: true }));
    const base = document.querySelectorAll<HTMLInputElement>('#base-panel input')[0];
    base.value = '3';
    base.dispatchEvent(new Event('change', { bubbles: true }));

    dragStart(1, 0);
    dragTo(cellCenter(1, 1));
    expect(resultText()).toContain('无解');
    dragEnd(cellCenter(1, 1));
    expect(frameCells()).toEqual(['1,0', '1,1']);
    expect(overlayRect()).toEqual({ left: 26, top: 26 + 128, width: 256, height: 128 });
    expect(resultText()).toContain('无解');
    expect(document.querySelectorAll('.corner-badge').length).toBe(0);
    // 无解提示里说明旧排法已撤下、实况保留
    expect(resultText()).toContain('保留');
  });

  it('其他手指按下、移动、抬起都不影响本次框选', () => {
    resetAll();
    dragStart(0, 0, 11, 'touch');
    dragTo(cellCenter(0, 1), 11);
    expect(frameCells()).toEqual(['0,0', '0,1']);

    // 第二根手指按下另一格：不接管
    pointer('pointerdown', cellElement(1, 0), cellCenter(1, 0), { pointerId: 22, pointerType: 'touch' });
    expect(frameCells()).toEqual(['0,0', '0,1']);
    // 第二根手指移动到别处：框不动
    dragTo(cellCenter(1, 1), 22);
    expect(frameCells()).toEqual(['0,0', '0,1']);
    // 第二根手指抬起：也不结束本次拖动
    pointer('pointerup', document.querySelector('.board')!, cellCenter(1, 1), { pointerId: 22 });
    expect(overlayRect()).toEqual({ left: 26, top: 26, width: 256, height: 128 });

    // 第一根手指继续拖到对角，框照常扩展
    dragTo(cellCenter(1, 1), 11);
    expect(frameCells()).toEqual(['0,0', '0,1', '1,0', '1,1']);
    dragEnd(cellCenter(1, 1), 11);
    expect(frameCells()).toEqual(['0,0', '0,1', '1,0', '1,1']);
  });

  it('系统取消拖动：回到拖前的框，按当前压线登记重算，途中更正的登记照留', () => {
    resetAll();
    // 先拖出一个框并松开，作为“拖前”的框
    dragStart(1, 0);
    dragTo(cellCenter(1, 1));
    dragEnd(cellCenter(1, 1));
    expect(frameCells()).toEqual(['1,0', '1,1']);

    // 开始第二次拖动，先拖到另一角
    dragStart(0, 0);
    dragTo(cellCenter(0, 1));
    expect(frameCells()).toEqual(['0,0', '0,1']);

    // 拖动途中点开另一条缝、更正压线登记（登记照留）
    clickSeamAt({ x: PAD + CELL / 2, y: PAD + CELL }); // 竖缝 H? 取第一条横缝上的点
    fixSeam('b');
    // 框选仍在，结果按新登记重算
    expect(frameCells()).toEqual(['0,0', '0,1']);
    expect(resultText()).toContain('已压线');

    // 系统取消：回到拖前的框（1,0)-(1,1），不是起点格也不是拖动中的框
    pointer('pointercancel', document.querySelector('.board')!, cellCenter(0, 1), { pointerId: 1 });
    expect(frameCells()).toEqual(['1,0', '1,1']);
    expect(overlayRect()).toEqual({ left: 26, top: 26 + 128, width: 256, height: 128 });
    expect(resultText()).toContain('已压线');
    // 途中更正的登记仍在：再看登记面板里选中的是 b
    const checked = Array.from(
      document.querySelectorAll<HTMLInputElement>('input[name="seam-fixed"]'),
    ).find((r) => r.checked);
    expect(checked?.value).toBe('b');
  });

  it('拖前没有框时系统取消，清空框选且不改动登记', () => {
    resetAll();
    dragStart(0, 0);
    dragTo(cellCenter(1, 1));
    expect(frameCells()).toEqual(['0,0', '0,1', '1,0', '1,1']);

    pointer('pointercancel', document.querySelector('.board')!, cellCenter(1, 1), { pointerId: 1 });
    expect(frameCells()).toEqual([]);
    expect(overlayRect()).toBeNull();
    expect(resultText()).toContain('未选择');
  });

  it('单独点缝线仍可打开登记（不被框选吞掉）', () => {
    resetAll();
    clickSeamAt({ x: PAD + CELL / 2, y: PAD + CELL });
    const panel = document.querySelector<HTMLDivElement>('#seam-panel')!;
    expect(panel.hidden).toBe(false);
    expect(document.querySelector('#seam-panel-title')!.textContent).toContain('缝 1');
  });

  it('同一格内按下又抬起（没有跨格）不改动已有框选', () => {
    resetAll();
    dragStart(0, 0);
    dragTo(cellCenter(1, 1));
    dragEnd(cellCenter(1, 1));
    expect(frameCells()).toEqual(['0,0', '0,1', '1,0', '1,1']);
    // 再在某一格内轻点一下：框不应变成该单格
    pointer('pointerdown', cellElement(1, 0), cellCenter(1, 0), { pointerId: 3 });
    pointer('pointermove', document.querySelector('.board')!, cellCenter(1, 0), { pointerId: 3 });
    pointer('pointerup', document.querySelector('.board')!, cellCenter(1, 0), { pointerId: 3 });
    expect(frameCells()).toEqual(['0,0', '0,1', '1,0', '1,1']);
  });
});
