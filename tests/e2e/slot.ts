/*
 * Groups of specs can run side by side, each with its own E2E_SLOT (1, 2, ...) and --output folder. A slot has its own
 * server, database and operator, so sign-in codes never mix. Without one, everything is as it always was.
 */
const slot = Number(process.env.E2E_SLOT ?? 0);

export const PORT = 31947 + slot * 10;
export const MODEL_PORT = PORT + 1;
export const DATABASE = slot ? `plank_e2e_${slot}` : "plank_e2e";
export const OPERATOR = slot ? `operator-${slot}@plank.test` : "operator@plank.test";
