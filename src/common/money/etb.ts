/** Money is kept in santim (1 ETB = 100 santim) as whole numbers, so sums never pick up floating-point errors. */
export const toEtb = (santim: number) => santim / 100
