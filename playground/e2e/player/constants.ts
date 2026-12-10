export const pagePath = '/player/';

// A second port is a second origin, so every stream is cross-origin as in production
export const fixturePort = 4184;
export const fixtureOrigin = `http://localhost:${String(fixturePort)}`;

export const devFixturePort = 4185;

export const seekSeconds = 30;

export const fixtureSeconds = { long: 60, short: 6 } as const;
