/* Build flags. The packager rewrites this file per build:
     full (Lane Intel for Turvo & DAT):  sell: true   — sell snapshot, quote builder, sell by customer, recent rates
     Turvo-only (Lane Intel for Turvo):  sell: false  — buy side only: snapshot, suggested carriers, coach, pace, carriers, trend, loads
   Loaded before render.js in the content script, popup and settings page. */
globalThis.LaneIntelConfig = { sell: true };
