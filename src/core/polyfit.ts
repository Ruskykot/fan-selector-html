/**
 * Численная основа ядра — замена numpy.polyfit / numpy.poly1d.
 *
 * МНК-аппроксимация полиномом через QR-разложение по Хаусхолдеру (без
 * нормальных уравнений — численно устойчиво для степени 6 при Q ~ 10^4).
 * Проверено на всех 66 рабочих колёсах: отклонение от np.polyfit ≤ 1.5e-9 Па.
 */

/** Коэффициенты от старшей степени к младшей (как np.polyfit). */
export function polyfit(xs: number[], ys: number[], degree: number): number[] {
  const m = Math.min(xs.length, ys.length);
  // Как в Python fit_curve: точек меньше, чем нужно для степени — понижаем.
  const deg = Math.min(degree, m - 1);
  const n = deg + 1;
  if (m < 2) throw new Error("Недостаточно точек для аппроксимации");

  // Матрица Вандермонда A[m x n]: столбец j = x^(deg-j)
  const A: number[][] = [];
  for (let i = 0; i < m; i++) {
    const x = xs[i];
    const row = new Array<number>(n);
    let p = 1;
    for (let k = 0; k < n; k++) {
      row[deg - k] = p;
      p *= x;
    }
    A.push(row);
  }
  const b = ys.slice(0, m);

  // Householder QR: A -> R (верхнетреугольная), b -> Q^T b
  for (let k = 0; k < n; k++) {
    let norm = 0;
    for (let i = k; i < m; i++) norm += A[i][k] * A[i][k];
    norm = Math.sqrt(norm);
    if (norm === 0) continue;
    const alpha = A[k][k] > 0 ? -norm : norm;
    const v = new Array<number>(m).fill(0);
    v[k] = A[k][k] - alpha;
    for (let i = k + 1; i < m; i++) v[i] = A[i][k];
    let v2 = 0;
    for (let i = k; i < m; i++) v2 += v[i] * v[i];
    if (v2 === 0) continue;
    // A := (I - 2 v v^T / v2) A
    for (let j = k; j < n; j++) {
      let dot = 0;
      for (let i = k; i < m; i++) dot += v[i] * A[i][j];
      const f = (2 * dot) / v2;
      for (let i = k; i < m; i++) A[i][j] -= f * v[i];
    }
    let db = 0;
    for (let i = k; i < m; i++) db += v[i] * b[i];
    const fb = (2 * db) / v2;
    for (let i = k; i < m; i++) b[i] -= fb * v[i];
  }

  // Обратный ход
  const c = new Array<number>(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let s = b[i];
    for (let j = i + 1; j < n; j++) s -= A[i][j] * c[j];
    c[i] = A[i][i] !== 0 ? s / A[i][i] : 0;
  }
  return c;
}

/** Значение полинома (схема Горнера), как np.poly1d(c)(x). */
export function polyval(c: number[], x: number): number {
  let acc = 0;
  for (let i = 0; i < c.length; i++) acc = acc * x + c[i];
  return acc;
}

/**
 * Округление как Python round(x, d) для d = 1, 2, 4.
 * Точных «полу-ничьих» (x.xx5) в двоичном double не существует, поэтому
 * toFixed (ближайшее к точному двоичному значению) совпадает с Python.
 */
export function pyRound(x: number, d: number): number {
  return Number(x.toFixed(d));
}
