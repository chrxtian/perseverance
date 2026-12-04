// El rover aterrizó el 18-feb-2021 a las 20:55 UTC (sol 0). Un sol marciano dura 88 775,244 s.
// Las fechas de los sols son aproximadas (error < 1 día): sirven para alinear las gráficas, no para efemérides.
export const LANDING_UTC = Date.UTC(2021, 1, 18, 20, 55);
export const SOL_MS = 88775244;
export const solToUtc = (sol) => LANDING_UTC + sol * SOL_MS;
