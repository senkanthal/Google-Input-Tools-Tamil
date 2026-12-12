type Scored = { score: number };

/** Replays the ML vector sort for ordered binary32 scores. */
export function sortNativeMlBatch<T extends Scored>(input: readonly T[]): T[] {
  if (input.some(({ score }) => Number.isNaN(score))) {
    throw new RangeError('ML sort requires ordered scores');
  }
  return sortNativeRankedRows(input, (row) => Math.fround(row.score));
}

/** Replays the completion vector sort with the native signed integer comparator. */
export function sortNativeCompletionBatch<T extends { weight: number }>(
  input: readonly T[]
): T[] {
  return sortNativeRankedRows(input, (row) => row.weight | 0);
}

function sortNativeRankedRows<T>(
  input: readonly T[],
  weightOf: (row: T) => number
): T[] {
  const rows = input.slice();
  const score = (index: number) => weightOf(rows[index]!);

  function swap(left: number, right: number) {
    [rows[left], rows[right]] = [rows[right]!, rows[left]!];
  }

  function sortThree(first: number, middle: number, last: number) {
    if (score(first) < score(middle)) swap(first, middle);
    if (score(middle) < score(last)) swap(middle, last);
    if (score(first) < score(middle)) swap(first, middle);
  }

  function partition(first: number, end: number): [number, number] {
    const middle = first + Math.floor((end - first) / 2);
    const last = end - 1;
    if (last - first > 40) {
      const step = Math.floor((end - first) / 8);
      sortThree(first, first + step, first + 2 * step);
      sortThree(middle - step, middle, middle + step);
      sortThree(last - 2 * step, last - step, last);
      sortThree(first + step, middle, last - step);
    } else {
      sortThree(first, middle, last);
    }

    const pivot = score(middle);
    let equalStart = middle;
    let equalEnd = middle + 1;
    while (equalStart > first && score(equalStart - 1) === pivot) equalStart--;
    while (equalEnd < end && score(equalEnd) === pivot) equalEnd++;

    let left = equalStart;
    let right = equalEnd;
    for (;;) {
      for (; right < end; right++) {
        const value = score(right);
        if (value > pivot) break;
        if (value === pivot) swap(equalEnd++, right);
      }
      for (; left > first; left--) {
        const value = score(left - 1);
        if (value < pivot) break;
        if (value === pivot) swap(--equalStart, left - 1);
      }
      if (left === first && right === end) return [equalStart, equalEnd];

      if (left === first) {
        if (equalEnd !== right) swap(equalStart, equalEnd);
        swap(equalStart++, right++);
        equalEnd++;
      } else if (right === end) {
        if (--left !== --equalStart) swap(left, equalStart);
        swap(equalStart, --equalEnd);
      } else {
        swap(right++, --left);
      }
    }
  }

  function heapSort(first: number, end: number) {
    const length = end - first;
    function fillHole(hole: number, size: number, value: T) {
      const floor = hole;
      for (let right = 2 * hole + 2; right <= size; right = 2 * hole + 2) {
        // The native min-heap moves the right child up when both weights tie.
        const child =
          right === size || score(first + right - 1) < score(first + right)
            ? right - 1
            : right;
        rows[first + hole] = rows[first + child]!;
        hole = child;
      }
      while (hole > floor) {
        const parent = Math.floor((hole - 1) / 2);
        if (weightOf(value) >= score(first + parent)) break;
        rows[first + hole] = rows[first + parent]!;
        hole = parent;
      }
      rows[first + hole] = value;
    }
    for (let hole = Math.floor(length / 2) - 1; hole >= 0; hole--) {
      fillHole(hole, length, rows[first + hole]!);
    }
    for (let last = length - 1; last > 0; last--) {
      const value = rows[first + last]!;
      rows[first + last] = rows[first]!;
      fillHole(0, last, value);
    }
  }

  function sort(first: number, end: number, budget: number) {
    while (end - first > 32) {
      if (budget === 0) {
        heapSort(first, end);
        return;
      }
      const [equalStart, equalEnd] = partition(first, end);
      const half = Math.floor(budget / 2);
      budget = half + Math.floor(half / 2);
      if (equalStart - first < end - equalEnd) {
        sort(first, equalStart, budget);
        first = equalEnd;
      } else {
        sort(equalEnd, end, budget);
        end = equalStart;
      }
    }
    for (let index = first + 1; index < end; index++) {
      const row = rows[index]!;
      const weight = score(index);
      let hole = index;
      while (hole > first && score(hole - 1) < weight) {
        rows[hole] = rows[hole - 1]!;
        hole--;
      }
      rows[hole] = row;
    }
  }

  sort(0, rows.length, rows.length);
  return rows;
}
